/**
 * Managed transaction upsert — bypasses motorblok In/Uit matching.
 * Maps payload 1:1 to transacties; upsert key = (FietsenstallingID, ExternalTransactionID).
 * FietsenstallingID is the short StallingsID, matching ColdFusion.
 */

import type { PrismaClient } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import {
  findPlacesInSections,
  getBikeparkByExternalID,
  getBikeparkSectionByExternalID,
  getPlace,
  type BikeparkBatch,
  type SectionBatch,
} from "./bikepark-service";
import { bikepassKey, findBikepassIds, getBikepassByPassId } from "./account-service";
import { passtype2integer } from "../fms/fms-idtypes";
import { instantToDbDateTime, parseApiInstant } from "../fms/api-datetime";
import { updateRowsById } from "./batch-sql";
import {
  ARCHIEF_SOURCE_V4_MANAGED,
  deleteManagedTransactiesArchief,
  deleteManagedTransactiesArchiefMany,
  writeTransactiesArchiefBatch,
  writeTransactiesArchiefFromManaged,
  type WriteTransactiesArchiefInput,
} from "./transacties-archief-service";
import { mergeManagedVisitMoney } from "./managed-visit-merge";
import { bookManagedVisitFees, type ManagedFeeVisit } from "./stallingskosten-booking";

type Prisma = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$use" | "$extends" | "$transaction"
>;

/** Queue `tx` is the generated client at runtime; this module's Prisma alias is `@prisma/client`. */
type ArchiefDb = Parameters<typeof writeTransactiesArchiefFromManaged>[0];
function archiefDb(tx: Prisma): ArchiefDb {
  return tx as unknown as ArchiefDb;
}
type FeeDb = Parameters<typeof bookManagedVisitFees>[0];
function feeDb(tx: Prisma): FeeDb {
  return tx as unknown as FeeDb;
}

const CHECK_TYPES = new Set(["user", "controle", "system", "sync", "reservation"]);

export type ManagedTransactionInput = {
  externaltransactionid: string;
  idcode: string;
  idtype?: number;
  checkindate: string | Date;
  checkintype: string;
  checkoutdate?: string | Date | null;
  checkouttype?: string | null;
  stallingsduur?: number | null;
  stallingskosten?: number | string | null;
  /** Total paid at the stalling for this visit, pin or cash. Not an extra on top of an earlier post. */
  amountpaid?: number | string | null;
  /** 1 = betaling in de stalling, 2 = kwijtschelding. Defaults to 1 when amountpaid is set. */
  paymenttypeid?: number | null;
  sectionid?: string;
  sectionid_checkin?: string;
  sectionid_out?: string;
  placeid?: number | null;
  externalplaceid?: string | null;
  bikeid_in?: string | null;
  bikeid_out?: string | null;
  biketypeid?: number;
  clienttypeid?: number;
  tariefstaffels?: string | null;
  reserveringsduur?: number | null;
  passuuid?: string | null;
};

export type PutManagedTransactionInput = {
  bikeparkID: string;
  sectionID: string;
  managed: ManagedTransactionInput;
  /** Distinct stallings for this queue batch. Skips a lookup when the id is present. */
  bikeparks?: BikeparkBatch;
  /** Distinct sections for this queue batch, including sectionid_out. */
  sections?: SectionBatch;
};

/** Client timestamp: Z or offset. A Date is already that instant. */
function instantOf(val: string | Date | null | undefined): Date {
  if (val == null || String(val).trim() === "") throw new Error("Datum is verplicht");
  return val instanceof Date ? val : parseApiInstant(val);
}

/** Instant → DATETIME digits (Amsterdam wall clock on the UTC components). */
function storedOf(val: string | Date | null | undefined): Date {
  return instantToDbDateTime(instantOf(val));
}

export function validateManagedTransaction(managed: ManagedTransactionInput): void {
  const externalId = (managed.externaltransactionid ?? "").trim();
  if (!externalId) throw new Error("externaltransactionid is verplicht");
  if (externalId.length > 100) throw new Error("externaltransactionid max 100 tekens");

  const idcode = (managed.idcode ?? "").trim();
  if (!idcode) throw new Error("idcode is verplicht");

  if (!managed.checkindate) throw new Error("checkindate is verplicht");
  instantOf(managed.checkindate);

  const checkintype = (managed.checkintype ?? "").toLowerCase();
  if (!CHECK_TYPES.has(checkintype)) {
    throw new Error(`checkintype '${managed.checkintype}' niet toegestaan`);
  }

  if (managed.checkoutdate != null && String(managed.checkoutdate).trim() !== "") {
    const checkouttype = (managed.checkouttype ?? "").toLowerCase();
    if (!CHECK_TYPES.has(checkouttype)) {
      throw new Error(`checkouttype '${managed.checkouttype}' niet toegestaan`);
    }
    const checkin = instantOf(managed.checkindate);
    const checkout = instantOf(managed.checkoutdate);
    if (checkout.getTime() < checkin.getTime()) {
      throw new Error("checkoutdate moet >= checkindate zijn");
    }
  }
}

/** Fill stallingsduur / stallingskosten when a client sends checkout without them. */
export function applyManagedCheckoutDefaults(managed: ManagedTransactionInput): ManagedTransactionInput {
  const next = { ...managed };
  const hasCheckout = next.checkoutdate != null && String(next.checkoutdate).trim() !== "";
  if (!hasCheckout) return next;
  if (next.checkouttype == null || String(next.checkouttype).trim() === "") {
    next.checkouttype = "user";
  }
  if (next.stallingsduur == null && next.checkindate) {
    const checkin = instantOf(next.checkindate);
    const checkout = instantOf(next.checkoutdate);
    next.stallingsduur = Math.max(0, Math.floor((checkout.getTime() - checkin.getTime()) / 60000));
  }
  return next;
}

export async function putManagedTransaction(
  tx: Prisma,
  input: PutManagedTransactionInput
): Promise<{ transactionID: number; created: boolean }> {
  const bikepark = await getBikeparkByExternalID(input.bikeparkID, input.bikeparks);
  if (!bikepark?.StallingsID) {
    throw new Error(`Locatie ${input.bikeparkID} niet gevonden`);
  }
  const stallingsID = bikepark.StallingsID;

  const sectionId =
    input.managed.sectionid_checkin ?? input.managed.sectionid ?? input.sectionID;
  const section = await getBikeparkSectionByExternalID(sectionId, input.sections);
  if (!section) {
    throw new Error(`Sectie niet gevonden: ${sectionId}`);
  }

  if (input.managed.sectionid_out) {
    const sectionOut = await getBikeparkSectionByExternalID(input.managed.sectionid_out, input.sections);
    if (!sectionOut) {
      throw new Error(`Sectie niet gevonden: ${input.managed.sectionid_out}`);
    }
  }

  if (input.managed.placeid != null) {
    const place = await getPlace(input.managed.placeid, sectionId, input.sections);
    if (!place) {
      throw new Error(`Plek niet gevonden: ${input.managed.placeid}`);
    }
  }

  const existingRow = await tx.transacties.findFirst({
    where: {
      FietsenstallingID: stallingsID,
      ExternalTransactionID: input.managed.externaltransactionid.trim(),
    },
    select: { ID: true, ...EXISTING_MANAGED_SELECT },
  });
  const places = new Set<string>();
  if (input.managed.placeid != null) places.add(`${input.managed.placeid}:${section.sectieId}`);
  const plan = await planManagedWrite(input, places, existingRow);

  const saved = existingRow
    ? await tx.transacties.update({
        where: { ID: existingRow.ID },
        data: plan.rowData,
      })
    : await tx.transacties.create({ data: plan.rowData });

  if (plan.parked) {
    const bikepass = await getBikepassByPassId(tx, plan.parked.passID, plan.parked.siteID, plan.parked.pastype);
    await tx.accounts_pasids.update({
      where: { ID: bikepass.ID },
      data: {
        huidigeFietsenstallingId: plan.parked.parked ? plan.parked.stallingsID : null,
        huidigeSectieId: plan.parked.parked ? plan.parked.sectionID : null,
        dateModified: new Date(),
      },
    });
  }

  if (plan.archief) {
    await writeTransactiesArchiefFromManaged(archiefDb(tx), { ...plan.archief, transactionId: saved.ID });
  } else {
    await deleteManagedTransactiesArchief(archiefDb(tx), saved.ID);
  }

  if (plan.parked) {
    await bookManagedVisitFees(feeDb(tx), [
      feeVisitFromRow(plan.rowData, saved.ID, plan.parked.siteID, plan.parked.pastype, plan.money),
    ]);
  }

  return { transactionID: saved.ID, created: !existingRow };
}

function feeVisitFromRow(
  row: ManagedRowData,
  transactionID: number,
  siteID: string,
  pastype: string,
  money: VisitMoney
): ManagedFeeVisit {
  return {
    transactionID,
    stallingskosten: Number(row.Stallingskosten),
    eventDate: row.Date_checkout ?? row.Date_checkin,
    stallingsID: row.FietsenstallingID,
    sectionExternalId: row.SectieID_uit ?? row.SectieID,
    bikeTypeID: row.BikeTypeID,
    placeID: row.PlaceID,
    siteID,
    passID: row.PasID,
    pastype,
    bookMoney: money.bookMoney,
    amountPaid: money.amountPaid,
    paymentTypeID: money.paymentTypeID,
    previousPassID: money.previousPassID,
    previousPastype: money.previousPastype,
    previousPaymentTypeID: money.previousPaymentTypeID,
  };
}

function amountOrNull(value: number | string | null | undefined): number | null {
  if (value == null || String(value).trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error("Ongeldig bedrag");
  return parsed;
}

function pastypeFromIdtype(idtype: number): string {
  if (idtype === 1) return "ovchip";
  if (idtype === 2) return "barcodebike";
  return "sleutelhanger";
}

function pastypeStringFromStored(pastype: number | null): string {
  return pastypeFromIdtype(pastype ?? 0);
}

const TRANSACTIE_COLUMNS = [
  "ZipID",
  "FietsenstallingID",
  "SectieID",
  "SectieID_uit",
  "PlaceID",
  "ExternalPlaceID",
  "ExternalTransactionID",
  "PassUUID",
  "PasID",
  "Pastype",
  "BarcodeFiets_in",
  "BarcodeFiets_uit",
  "Date_checkin",
  "Date_checkout",
  "Stallingsduur",
  "Type_checkin",
  "Type_checkout",
  "Stallingskosten",
  "AmountPaid",
  "PaymentTypeID",
  "Tariefstaffels",
  "BikeTypeID",
  "ClientTypeID",
  "Reserveringsduur",
  "ExploitantID",
  "dateModified",
] as const;

type ManagedRowData = {
  ZipID: string | null;
  FietsenstallingID: string;
  SectieID: string;
  SectieID_uit: string | null;
  PlaceID: bigint | null;
  ExternalPlaceID: string | null;
  ExternalTransactionID: string;
  PassUUID: string | null;
  PasID: string;
  Pastype: number;
  BarcodeFiets_in: string | null;
  BarcodeFiets_uit: string | null;
  Date_checkin: Date;
  Date_checkout: Date | null;
  Stallingsduur: number | null;
  Type_checkin: string;
  Type_checkout: string | null;
  Stallingskosten: Decimal;
  AmountPaid: Decimal;
  PaymentTypeID: number | null;
  Tariefstaffels: string | null;
  BikeTypeID: number;
  ClientTypeID: number;
  Reserveringsduur: number | null;
  ExploitantID: string | null;
  dateModified: Date;
};

export type ExistingManaged = {
  PasID: string;
  Pastype: number | null;
  Date_checkout: Date | null;
  Type_checkout: string | null;
  Stallingsduur: number | null;
  Stallingskosten: Decimal | null;
  AmountPaid: Decimal | null;
  PaymentTypeID: number | null;
  BarcodeFiets_uit: string | null;
  SectieID_uit: string | null;
  ClientTypeID: number;
  BikeTypeID: number;
  Tariefstaffels: string | null;
  Reserveringsduur: number | null;
};

export type ExistingManagedRow = ExistingManaged & {
  FietsenstallingID: string;
  ExternalTransactionID: string | null;
};

function existingFromRow(row: ManagedRowData): ExistingManaged {
  return {
    PasID: row.PasID,
    Pastype: row.Pastype,
    Date_checkout: row.Date_checkout,
    Type_checkout: row.Type_checkout,
    Stallingsduur: row.Stallingsduur,
    Stallingskosten: row.Stallingskosten,
    AmountPaid: row.AmountPaid,
    PaymentTypeID: row.PaymentTypeID,
    BarcodeFiets_uit: row.BarcodeFiets_uit,
    SectieID_uit: row.SectieID_uit,
    ClientTypeID: row.ClientTypeID,
    BikeTypeID: row.BikeTypeID,
    Tariefstaffels: row.Tariefstaffels,
    Reserveringsduur: row.Reserveringsduur,
  };
}

const EXISTING_MANAGED_SELECT = {
  FietsenstallingID: true,
  ExternalTransactionID: true,
  PasID: true,
  Pastype: true,
  Date_checkout: true,
  Type_checkout: true,
  Stallingsduur: true,
  Stallingskosten: true,
  AmountPaid: true,
  PaymentTypeID: true,
  BarcodeFiets_uit: true,
  SectieID_uit: true,
  ClientTypeID: true,
  BikeTypeID: true,
  Tariefstaffels: true,
  Reserveringsduur: true,
} as const;

type VisitMoney = {
  bookMoney: boolean;
  amountPaid: number;
  paymentTypeID: number | null;
  previousPassID: string | null;
  previousPastype: string | null;
  previousPaymentTypeID: number | null;
};

type PlannedManaged = {
  queueID: number;
  rowData: ManagedRowData;
  hasCheckout: boolean;
  money: VisitMoney;
  archief: WriteTransactiesArchiefInput | null;
  parked: {
    siteID: string;
    passID: string;
    pastype: string;
    stallingsID: string;
    sectionID: string;
    parked: boolean;
  } | null;
};

function managedWriteKey(row: ManagedRowData): string {
  return `${row.FietsenstallingID}\0${row.ExternalTransactionID}`;
}

/**
 * Same checks and row shape as putManagedTransaction, without writing.
 * `existing` is the visit as this post finds it (an earlier post in the same batch counts).
 * `stored` is the row in the database, which the booked money belongs to.
 */
async function planManagedWrite(
  input: PutManagedTransactionInput,
  places: Set<string>,
  existing: ExistingManaged | null,
  stored: ExistingManaged | null = existing
): Promise<Omit<PlannedManaged, "queueID">> {
  const managed = applyManagedCheckoutDefaults(input.managed);
  validateManagedTransaction(managed);

  const bikepark = await getBikeparkByExternalID(input.bikeparkID, input.bikeparks);
  if (!bikepark?.StallingsID) {
    throw new Error(`Locatie ${input.bikeparkID} niet gevonden`);
  }
  const stallingsID = bikepark.StallingsID;
  const sectionId = managed.sectionid_checkin ?? managed.sectionid ?? input.sectionID;
  const section = await getBikeparkSectionByExternalID(sectionId, input.sections);
  if (!section) throw new Error(`Sectie niet gevonden: ${sectionId}`);
  if (managed.sectionid_out) {
    const sectionOut = await getBikeparkSectionByExternalID(managed.sectionid_out, input.sections);
    if (!sectionOut) throw new Error(`Sectie niet gevonden: ${managed.sectionid_out}`);
  }
  if (managed.placeid != null && !places.has(`${managed.placeid}:${section.sectieId}`)) {
    throw new Error(`Plek niet gevonden: ${managed.placeid}`);
  }

  const externalTransactionID = managed.externaltransactionid.trim();
  const checkindate = storedOf(managed.checkindate);
  const postedCheckout = managed.checkoutdate != null && String(managed.checkoutdate).trim() !== "";
  const pastype = passtype2integer(managed.idtype ?? 0);
  const merged = mergeManagedVisitMoney(
    existing
      ? {
          pasID: existing.PasID,
          pastype: existing.Pastype ?? 0,
          closed: existing.Date_checkout != null,
          stallingskosten: Number(existing.Stallingskosten ?? 0),
          amountPaid: Number(existing.AmountPaid ?? 0),
          paymentTypeID: existing.PaymentTypeID,
        }
      : null,
    {
      hasCheckout: postedCheckout,
      stallingskosten: amountOrNull(input.managed.stallingskosten),
      amountPaid: amountOrNull(input.managed.amountpaid),
      paymentTypeID: input.managed.paymenttypeid ?? null,
      pasID: managed.idcode.trim(),
      pastype,
      checkoutType: (managed.checkouttype ?? "user").toLowerCase(),
      clientTypeID: managed.clienttypeid ?? 1,
    }
  );
  const hasCheckout = merged.hasCheckout;
  const rowData: ManagedRowData = {
    ZipID: bikepark.ZipID ?? null,
    FietsenstallingID: stallingsID,
    SectieID: sectionId,
    SectieID_uit: managed.sectionid_out ?? null,
    PlaceID: managed.placeid != null ? BigInt(managed.placeid) : null,
    ExternalPlaceID: managed.externalplaceid ?? null,
    ExternalTransactionID: externalTransactionID,
    PassUUID: managed.passuuid ?? null,
    PasID: merged.pasID,
    Pastype: merged.pastype,
    BarcodeFiets_in: managed.bikeid_in ?? null,
    BarcodeFiets_uit: managed.bikeid_out ?? null,
    Date_checkin: checkindate,
    Date_checkout: postedCheckout ? storedOf(managed.checkoutdate) : null,
    Stallingsduur: postedCheckout ? managed.stallingsduur ?? null : null,
    Type_checkin: managed.checkintype.toLowerCase(),
    Type_checkout: postedCheckout ? (managed.checkouttype ?? "user").toLowerCase() : null,
    Stallingskosten: new Decimal(merged.stallingskosten),
    AmountPaid: new Decimal(merged.amountPaid),
    PaymentTypeID: merged.paymentTypeID,
    Tariefstaffels: managed.tariefstaffels ?? null,
    BikeTypeID: managed.biketypeid ?? 1,
    ClientTypeID: managed.clienttypeid ?? 1,
    Reserveringsduur: managed.reserveringsduur ?? null,
    ExploitantID: bikepark.ExploitantID ?? null,
    dateModified: new Date(),
  };
  if (merged.preserveCheckout && existing) {
    rowData.Date_checkout = existing.Date_checkout;
    rowData.Type_checkout = existing.Type_checkout;
    rowData.Stallingsduur = existing.Stallingsduur;
    rowData.BarcodeFiets_uit = existing.BarcodeFiets_uit;
    rowData.SectieID_uit = existing.SectieID_uit;
    rowData.ClientTypeID = existing.ClientTypeID;
    rowData.BikeTypeID = existing.BikeTypeID;
    rowData.Tariefstaffels = existing.Tariefstaffels;
    rowData.Reserveringsduur = existing.Reserveringsduur;
  }

  let archief: WriteTransactiesArchiefInput | null = null;
  if (hasCheckout && rowData.Date_checkout) {
    const citycode = (bikepark.ZipID ?? "").trim();
    if (!citycode) throw new Error(`Geen citycode (ZipID) voor locatie ${stallingsID}`);
    archief = {
      citycode,
      locationid: stallingsID,
      sectionid: sectionId,
      sectionidOut: rowData.SectieID_uit,
      placeid: managed.placeid ?? null,
      externalplaceid: managed.externalplaceid ?? null,
      checkindate,
      checkoutdate: rowData.Date_checkout,
      checkintype: rowData.Type_checkin,
      checkouttype: rowData.Type_checkout ?? "user",
      price: merged.stallingskosten,
      clienttypeid: rowData.ClientTypeID,
      biketypeid: rowData.BikeTypeID,
      exploitantid: bikepark.ExploitantID ?? null,
      reservationtime: rowData.Reserveringsduur,
      source: ARCHIEF_SOURCE_V4_MANAGED,
      daybeginsat: bikepark.dayBeginsAt ?? undefined,
    };
  }

  const parked = bikepark.SiteID
    ? {
        siteID: bikepark.SiteID,
        passID: rowData.PasID,
        pastype: pastypeStringFromStored(rowData.Pastype),
        stallingsID: input.bikeparkID,
        sectionID: sectionId,
        parked: !hasCheckout,
      }
    : null;
  const passChanged =
    stored != null &&
    (stored.PasID !== merged.pasID || (stored.Pastype ?? 0) !== merged.pastype);
  const money: VisitMoney = {
    bookMoney: merged.bookMoney,
    amountPaid: merged.amountPaid,
    paymentTypeID: merged.paymentTypeID,
    previousPassID: passChanged && stored ? stored.PasID : null,
    previousPastype: passChanged && stored ? pastypeStringFromStored(stored.Pastype) : null,
    previousPaymentTypeID: stored?.PaymentTypeID ?? null,
  };

  return { rowData, hasCheckout, money, archief, parked };
}

/**
 * Plan a batch in queue order. A post sees the visit as the earlier posts in this batch left it,
 * so a later post without checkoutdate does not reopen a visit closed earlier in the same batch.
 */
export async function planManagedBatch(
  items: { queueID: number; input: PutManagedTransactionInput }[],
  places: Set<string>,
  existingRows: ExistingManagedRow[]
): Promise<{ planned: PlannedManaged[]; failed: { queueID: number; error: string }[] }> {
  const storedByKey = new Map<string, ExistingManaged>(
    existingRows.map((row) => [`${row.FietsenstallingID}\0${row.ExternalTransactionID ?? ""}`, row])
  );
  const currentByKey = new Map<string, ExistingManaged>(storedByKey);
  const planned: PlannedManaged[] = [];
  const failed: { queueID: number; error: string }[] = [];
  for (const item of items) {
    try {
      const bikepark = await getBikeparkByExternalID(item.input.bikeparkID, item.input.bikeparks);
      const key = `${bikepark?.StallingsID ?? ""}\0${item.input.managed.externaltransactionid.trim()}`;
      const plan = await planManagedWrite(
        item.input,
        places,
        currentByKey.get(key) ?? null,
        storedByKey.get(key) ?? null
      );
      currentByKey.set(managedWriteKey(plan.rowData), existingFromRow(plan.rowData));
      planned.push({ queueID: item.queueID, ...plan });
    } catch (e) {
      failed.push({ queueID: item.queueID, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { planned, failed };
}

async function upsertTransactiesBatch(tx: Prisma, rows: ManagedRowData[]): Promise<void> {
  if (rows.length === 0) return;
  const params: unknown[] = [];
  const tuples = rows.map((row) => {
    const values = TRANSACTIE_COLUMNS.map((column) => {
      const value = row[column];
      if (column === "Stallingskosten" || column === "AmountPaid") return value instanceof Decimal ? value.toString() : value;
      if (column === "PlaceID") return value == null ? null : value.toString();
      return value;
    });
    params.push(...values);
    return `(${TRANSACTIE_COLUMNS.map(() => "?").join(",")})`;
  });
  const updates = TRANSACTIE_COLUMNS.filter(
    (column) => column !== "FietsenstallingID" && column !== "ExternalTransactionID"
  ).map((column) => `\`${column}\` = newrow.\`${column}\``);
  const sql =
    `INSERT INTO transacties (${TRANSACTIE_COLUMNS.map((column) => `\`${column}\``).join(",")}) ` +
    `VALUES ${tuples.join(",")} AS newrow ON DUPLICATE KEY UPDATE ${updates.join(",")}`;
  await (tx as unknown as { $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<unknown> }).$executeRawUnsafe(
    sql,
    ...params
  );
}

/**
 * Write a managed-transaction batch in a handful of statements.
 * Rows that fail validation are returned; the rest are upserted.
 * A later row with the same stalling and externaltransactionid wins.
 */
export async function putManagedTransactionsBatch(
  tx: Prisma,
  items: { queueID: number; input: PutManagedTransactionInput }[]
): Promise<{ ok: number[]; failed: { queueID: number; error: string }[] }> {
  const failed: { queueID: number; error: string }[] = [];
  if (items.length === 0) return { ok: [], failed };

  const placePairs: { placeId: number; sectieId: number }[] = [];
  for (const item of items) {
    const managed = item.input.managed;
    const sectionId = managed.sectionid_checkin ?? managed.sectionid ?? item.input.sectionID;
    const section = item.input.sections?.get(sectionId);
    if (managed.placeid != null && section) {
      placePairs.push({ placeId: managed.placeid, sectieId: section.sectieId });
    }
  }
  const places = await findPlacesInSections(placePairs);
  const externalIds = [...new Set(
    items.map((item) => item.input.managed.externaltransactionid.trim()).filter((id) => id.length > 0)
  )];
  const existingRows: ExistingManagedRow[] = externalIds.length === 0
    ? []
    : await tx.transacties.findMany({
        where: { ExternalTransactionID: { in: externalIds } },
        select: EXISTING_MANAGED_SELECT,
      });
  const plannedBatch = await planManagedBatch(items, places, existingRows);
  const planned = plannedBatch.planned;
  failed.push(...plannedBatch.failed);

  const passIds = await findBikepassIds(
    tx,
    planned.flatMap((item) =>
      item.parked ? [{ siteID: item.parked.siteID, passID: item.parked.passID, pastype: item.parked.pastype }] : []
    )
  );
  const writable: PlannedManaged[] = [];
  for (const item of planned) {
    if (!item.parked) {
      writable.push(item);
      continue;
    }
    const key = bikepassKey(item.parked.siteID, item.parked.passID, item.parked.pastype);
    if (passIds.has(key)) {
      writable.push(item);
      continue;
    }
    try {
      const created = await getBikepassByPassId(tx, item.parked.passID, item.parked.siteID, item.parked.pastype);
      passIds.set(key, created.ID);
      writable.push(item);
    } catch (e) {
      failed.push({ queueID: item.queueID, error: e instanceof Error ? e.message : String(e) });
    }
  }

  const byVisit = new Map<string, PlannedManaged>();
  const okIds = new Set<number>();
  for (const item of writable) {
    byVisit.set(managedWriteKey(item.rowData), item);
    okIds.add(item.queueID);
  }
  const visits = [...byVisit.values()];
  const ok = [...okIds];

  await upsertTransactiesBatch(tx, visits.map((item) => item.rowData));
  const savedIds: { ID: number; FietsenstallingID: string; ExternalTransactionID: string | null }[] = visits.length === 0
    ? []
    : await tx.transacties.findMany({
        where: {
          OR: visits.map((item) => ({
            FietsenstallingID: item.rowData.FietsenstallingID,
            ExternalTransactionID: item.rowData.ExternalTransactionID,
          })),
        },
        select: { ID: true, FietsenstallingID: true, ExternalTransactionID: true },
      });
  const idByVisit = new Map(
    savedIds.map((row) => [`${row.FietsenstallingID}\0${row.ExternalTransactionID ?? ""}`, row.ID])
  );
  const transactionIdOf = (item: PlannedManaged) =>
    idByVisit.get(`${item.rowData.FietsenstallingID}\0${item.rowData.ExternalTransactionID}`);

  await writeTransactiesArchiefBatch(
    archiefDb(tx),
    visits.flatMap((item) => {
      if (!item.archief) return [];
      const transactionId = transactionIdOf(item);
      if (transactionId == null) return [];
      return [{ ...item.archief, transactionId }];
    })
  );
  await deleteManagedTransactiesArchiefMany(
    archiefDb(tx),
    visits.flatMap((item) => {
      if (item.hasCheckout) return [];
      const transactionId = transactionIdOf(item);
      return transactionId == null ? [] : [transactionId];
    })
  );

  const now = new Date();
  await updateRowsById(
    tx as unknown as Parameters<typeof updateRowsById>[0],
    "accounts_pasids",
    "ID",
    visits.flatMap((item) => {
      if (!item.parked) return [];
      const id = passIds.get(bikepassKey(item.parked.siteID, item.parked.passID, item.parked.pastype));
      if (!id) return [];
      return [{
        id,
        set: {
          huidigeFietsenstallingId: item.parked.parked ? item.parked.stallingsID : null,
          huidigeSectieId: item.parked.parked ? item.parked.sectionID : null,
        },
      }];
    }),
    { dateModified: now }
  );

  await bookManagedVisitFees(
    feeDb(tx),
    visits.flatMap((item) => {
      const transactionID = transactionIdOf(item);
      if (typeof transactionID !== "number" || !item.parked) return [];
      return [feeVisitFromRow(item.rowData, transactionID, item.parked.siteID, item.parked.pastype, item.money)];
    })
  );

  return { ok, failed };
}
