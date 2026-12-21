/**
 * V3 REST write operations (ColdFusion fms_service.cfc + BaseRestService).
 */

import { prisma } from "~/server/db";
import { getBikeparkByExternalID } from "../queue/bikepark-service";
import { passTopAccountId } from "../queue/account-service";
import { takeOverSystemAccount } from "~/modules/citizen-accounts/service";
import { addSubscription, resolveSubscriptionScan, subscribe } from "./subscription-service";
import { isAllowedToUse, updateLocker } from "./fms-locker-service";
import { reportOccupationData } from "./report-occupation-service";
import { prepareLocationOccupationBatch, unknownSectionIds } from "./location-occupation";
import { fmsWriteErrorMessage, RejectedItemsError, throwIfRejected, type RejectedItem } from "./rejected-items";
import {
  addBikeToWachtrij,
  addManagedTransactionToWachtrij,
  addSaldoToWachtrij,
  addSyncToWachtrij,
} from "./wachtrij-service";
import {
  applyManagedCheckoutDefaults,
  validateManagedTransaction,
  type ManagedTransactionInput,
} from "../queue/managed-transaction-service";
import { assertLocationInCity } from "./fms-v3-protected-reads";
import { passtype2integer, passtype2string } from "./fms-idtypes";
import { loadOpenExternalTransactionIds } from "./open-transaction-ids";
import { logFmsCall } from "./webservice-log";
import { instantToDbDateTime, parseApiInstant, parseApiInstantOrNow, parseRequiredApiInstant } from "./api-datetime";
import {
  ARCHIEF_SOURCE_V3_COMPLETED,
  writeTransactiesArchiefFromManaged,
} from "../queue/transacties-archief-service";

export type FmsOkResult = {
  message: string;
  status: number;
  id?: number;
  ids?: number[];
  subscriptionid?: number;
  /** External ids still open in the section. Only set on POST …/occupation. */
  opentransactionids?: string[];
};

export function okResult(extra?: {
  id?: number;
  ids?: number[];
  subscriptionid?: number;
  opentransactionids?: string[];
}): FmsOkResult {
  return { message: "OK", status: 1, ...extra };
}

/** Max items per client POST on …/managedtransactions. The queue processor drains a larger batch on its own. */
export const MAX_MANAGED_TRANSACTIONS_BATCH = 500;

/** Max managed transactions posted together with one occupation scan list. */
export const MAX_OCCUPATION_MANAGED_TRANSACTIONS = 2500;

export function errorResult(message: string): FmsOkResult {
  return { message, status: 0 };
}

function parseDate(val: unknown): Date {
  const instant = val == null || String(val).trim() === "" ? new Date() : parseApiInstant(val);
  return instantToDbDateTime(instant);
}

// KEEP FOR REFERENCE — used by commented-out uploadTransactionV3.
// function mapV3Transaction(tx: Record<string, unknown>): TransactionInput {
//   const rawType = String(tx.type ?? "in").toLowerCase();
//   return {
//     type: rawType === "in" ? "in" : "out",
//     typeCheck: String(tx.typecheck ?? tx.typeCheck ?? "user"),
//     transactionDate: String(
//       tx.transactiondate ?? tx.transactionDate ?? new Date().toISOString()
//     ),
//     idcode: String(tx.idcode ?? ""),
//     idtype: Number(tx.idtype ?? 0),
//     bikeid: tx.bikeid != null ? String(tx.bikeid) : undefined,
//     price: tx.price as number | string | undefined,
//     paymenttypeid: Number(tx.paymenttypeid ?? tx.paymentTypeID ?? 1),
//     amountpaid: tx.price as number | string | undefined,
//     clienttypeid: Number(tx.clienttypeid ?? 1),
//   };
// }

async function getCouncilSiteId(citycode: string): Promise<string | null> {
  const council = await prisma.contacts.findFirst({
    where: { ZipID: citycode, ItemType: "organizations", Status: "1" },
    select: { ID: true },
  });
  return council?.ID ?? null;
}

// KEEP FOR REFERENCE — In/Uit HTTP is 410 on v4. Do not call from the public router.
// export async function uploadTransactionV3(
//   locationid: string,
//   sectionid: string,
//   transaction: Record<string, unknown>,
//   placeid?: number
// ): Promise<FmsOkResult> {
//   if (!transaction.transactiondate && !transaction.transactionDate) {
//     throw new Error("Transactiondate is verplicht");
//   }
//   const tx = mapV3Transaction(transaction);
//   const result = await addTransactionToWachtrij(
//     locationid,
//     sectionid,
//     tx,
//     placeid
//   );
//   void logFmsCall(
//     "uploadTransaction",
//     locationid,
//     `${sectionid} place=${placeid ?? ""} id=${result.id}`
//   );
//   return okResult({ id: result.id });
// }

function mapV3ManagedTransaction(raw: Record<string, unknown>): ManagedTransactionInput {
  return {
    externaltransactionid: String(raw.externaltransactionid ?? raw.externalTransactionID ?? ""),
    idcode: String(raw.idcode ?? ""),
    idtype: raw.idtype != null ? Number(raw.idtype) : 0,
    checkindate: String(raw.checkindate ?? raw.checkInDate ?? ""),
    checkintype: String(raw.checkintype ?? raw.checkInType ?? "user"),
    checkoutdate:
      raw.checkoutdate != null
        ? String(raw.checkoutdate)
        : raw.checkOutDate != null
          ? String(raw.checkOutDate)
          : null,
    checkouttype:
      raw.checkouttype != null
        ? String(raw.checkouttype)
        : raw.checkOutType != null
          ? String(raw.checkOutType)
          : null,
    stallingsduur: raw.stallingsduur != null ? Number(raw.stallingsduur) : null,
    stallingskosten: raw.stallingskosten as number | string | null | undefined,
    amountpaid:
      raw.amountpaid != null
        ? (raw.amountpaid as number | string)
        : raw.amountPaid != null
          ? (raw.amountPaid as number | string)
          : undefined,
    paymenttypeid:
      raw.paymenttypeid != null
        ? Number(raw.paymenttypeid)
        : raw.paymentTypeID != null
          ? Number(raw.paymentTypeID)
          : undefined,
    sectionid_checkin:
      raw.sectionid_checkin != null
        ? String(raw.sectionid_checkin)
        : raw.sectionid != null
          ? String(raw.sectionid)
          : undefined,
    sectionid_out: raw.sectionid_out != null ? String(raw.sectionid_out) : undefined,
    placeid: raw.placeid != null ? Number(raw.placeid) : undefined,
    externalplaceid: raw.externalplaceid != null ? String(raw.externalplaceid) : undefined,
    bikeid_in:
      raw.bikeid_in != null ? String(raw.bikeid_in) : raw.bikeidIn != null ? String(raw.bikeidIn) : undefined,
    bikeid_out:
      raw.bikeid_out != null ? String(raw.bikeid_out) : raw.bikeidOut != null ? String(raw.bikeidOut) : undefined,
    biketypeid: raw.biketypeid != null ? Number(raw.biketypeid) : undefined,
    clienttypeid: raw.clienttypeid != null ? Number(raw.clienttypeid) : undefined,
    tariefstaffels: raw.tariefstaffels != null ? String(raw.tariefstaffels) : undefined,
    reserveringsduur: raw.reserveringsduur != null ? Number(raw.reserveringsduur) : undefined,
    passuuid: raw.passuuid != null ? String(raw.passuuid) : undefined,
  };
}

export type ParsedManagedTransactionsBody =
  | { mode: "single"; item: Record<string, unknown> }
  | { mode: "batch"; items: Record<string, unknown>[] };

/** Single object, `{ managedtransaction }`, or batch array / `{ managedtransactions: [...] }`. */
export function parseManagedTransactionsBody(body: unknown): ParsedManagedTransactionsBody {
  if (Array.isArray(body)) {
    return { mode: "batch", items: body as Record<string, unknown>[] };
  }
  if (!body || typeof body !== "object") {
    throw new Error("Request body moet een object of array zijn");
  }
  const obj = body as Record<string, unknown>;
  if (Array.isArray(obj.managedtransactions)) {
    return { mode: "batch", items: obj.managedtransactions as Record<string, unknown>[] };
  }
  if (obj.managedtransaction != null && typeof obj.managedtransaction === "object") {
    return { mode: "single", item: obj.managedtransaction as Record<string, unknown> };
  }
  if (obj.externaltransactionid != null || obj.externalTransactionID != null) {
    return { mode: "single", item: obj };
  }
  throw new Error("managedtransaction of managedtransactions is verplicht");
}

/** Duplicate externaltransactionid in one request: last array entry wins. */
export function dedupeManagedTransactionsLastWins(
  items: Record<string, unknown>[]
): Record<string, unknown>[] {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const item of items) {
    const key = String(item.externaltransactionid ?? item.externalTransactionID ?? "")
      .trim()
      .toLowerCase();
    if (!key) continue;
    byKey.set(key, item);
  }
  return [...byKey.values()];
}

type PreparedManagedTransaction = {
  raw: Record<string, unknown>;
  managed: ManagedTransactionInput;
  sectionid: string;
};

export function prepareManagedBatch(
  managedRaws: Record<string, unknown>[],
  defaultSectionid: string,
  maxItems: number
): PreparedManagedTransaction[] {
  if (managedRaws.length === 0) {
    throw new Error("managedtransactions mag niet leeg zijn");
  }
  if (managedRaws.length > maxItems) {
    throw new Error(`max ${maxItems} managedtransactions per request`);
  }

  const rejected: RejectedItem[] = [];
  const accepted: { raw: Record<string, unknown>; managed: ManagedTransactionInput }[] = [];

  managedRaws.forEach((raw, index) => {
    const position = index + 1;
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
      rejected.push({ index: position, id: null, message: "elk item moet een object zijn" });
      return;
    }
    const record = raw as Record<string, unknown>;
    const externalId = String(record.externaltransactionid ?? record.externalTransactionID ?? "").trim() || null;
    try {
      const managed = applyManagedCheckoutDefaults(mapV3ManagedTransaction(record));
      validateManagedTransaction(managed);
      accepted.push({ raw: record, managed });
    } catch (error) {
      rejected.push({
        index: position,
        id: externalId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });
  throwIfRejected("Transactie", rejected);

  const deduped = dedupeManagedTransactionsLastWins(accepted.map((item) => item.raw));
  if (deduped.length === 0) {
    throw new Error("managedtransactions mag niet leeg zijn");
  }
  return deduped.map((raw) => {
    const managed = applyManagedCheckoutDefaults(mapV3ManagedTransaction(raw));
    const sectionid = String(managed.sectionid_checkin ?? raw.sectionid ?? defaultSectionid);
    return { raw, managed, sectionid };
  });
}

async function enqueuePreparedManaged(
  locationid: string,
  prepared: PreparedManagedTransaction[]
): Promise<number[]> {
  const ids: number[] = [];
  for (const { raw, managed, sectionid } of prepared) {
    const result = await addManagedTransactionToWachtrij(
      locationid,
      sectionid,
      { ...raw, ...managed, sectionid: managed.sectionid_checkin ?? sectionid }
    );
    ids.push(result.id);
  }
  return ids;
}

export async function uploadManagedTransactionsV3(
  locationid: string,
  defaultSectionid: string,
  managedRaws: Record<string, unknown>[],
  maxItems = MAX_MANAGED_TRANSACTIONS_BATCH
): Promise<FmsOkResult> {
  const prepared = prepareManagedBatch(managedRaws, defaultSectionid, maxItems);

  const ids = await enqueuePreparedManaged(locationid, prepared);

  void logFmsCall(
    "uploadManagedTransactions",
    locationid,
    `${prepared.length} item(s) ids=${ids.join(",")}`
  );
  return okResult({ ids });
}

export async function uploadManagedTransactionV3(
  locationid: string,
  sectionid: string,
  managedRaw: Record<string, unknown>
): Promise<FmsOkResult> {
  const managed = applyManagedCheckoutDefaults(mapV3ManagedTransaction(managedRaw));
  try {
    validateManagedTransaction(managed);
  } catch (error) {
    const externalId = managed.externaltransactionid.trim() || null;
    throw new RejectedItemsError("Transactie", [
      {
        index: 1,
        id: externalId,
        message: error instanceof Error ? error.message : String(error),
      },
    ]);
  }

  const result = await addManagedTransactionToWachtrij(
    locationid,
    sectionid,
    { ...managedRaw, ...managed, sectionid: managed.sectionid_checkin ?? sectionid }
  );
  void logFmsCall(
    "uploadManagedTransaction",
    locationid,
    `${sectionid} ext=${managed.externaltransactionid} id=${result.id}`
  );
  return okResult({ id: result.id });
}

export async function uploadManagedTransactionsRequestV3(
  locationid: string,
  defaultSectionid: string,
  body: unknown
): Promise<FmsOkResult> {
  const parsed = parseManagedTransactionsBody(body);
  if (parsed.mode === "single") {
    const sectionid = String(
      parsed.item.sectionid ?? parsed.item.sectionid_checkin ?? defaultSectionid
    );
    return uploadManagedTransactionV3(locationid, sectionid, parsed.item);
  }
  return uploadManagedTransactionsV3(locationid, defaultSectionid, parsed.items);
}

type CompletedTxInput = Record<string, unknown>;

export async function uploadCompletedTransactionV3(
  citycode: string,
  locationid: string,
  completed: CompletedTxInput,
  sectionid?: string,
  placeid?: number
): Promise<FmsOkResult> {
  const bikepark = await getBikeparkByExternalID(locationid);
  if (!bikepark) {
    throw new Error(`Locatie ${locationid} niet gevonden`);
  }

  await writeTransactiesArchiefFromManaged(prisma, {
    citycode,
    locationid,
    sectionid: sectionid ?? locationid,
    sectionidOut: sectionid ?? null,
    placeid: placeid ?? null,
    checkindate: parseDate(completed.checkindate),
    checkoutdate: parseDate(completed.checkoutdate),
    checkintype: String(completed.checkintype ?? completed.typecheckin ?? "user"),
    checkouttype: String(completed.typecheckout ?? completed.checkouttype ?? "user"),
    price: Number(completed.price ?? 0),
    clienttypeid: Number(completed.clienttypeid ?? 0),
    biketypeid: Number(completed.biketypeid ?? 1),
    exploitantid: bikepark.ExploitantID ?? null,
    source: ARCHIEF_SOURCE_V3_COMPLETED,
  });

  return okResult();
}

export async function addSubscriptionV3(
  citycode: string,
  locationid: string,
  subscription: Record<string, unknown>,
  options?: { sectionid?: string; placeid?: string }
): Promise<FmsOkResult> {
  await assertLocationInCity(locationid, citycode);

  const subscriptiontypeID = Number(
    subscription.subscriptiontypeid ?? subscription.subscriptionTypeID ?? 0
  );
  if (!subscriptiontypeID) {
    return errorResult("subscriptiontypeid required");
  }
  const rawIdcode = subscription.idcode != null ? String(subscription.idcode).trim() : "";
  const idcode = rawIdcode.length > 0 ? rawIdcode : undefined;

  const result = await addSubscription(locationid, {
    subscriptiontypeID,
    passID: idcode,
    idtype: subscription.idtype != null ? Number(subscription.idtype) : undefined,
    amount: Number(subscription.cost ?? subscription.price ?? 0),
    ingangsdatum: subscription.startdate
      ? String(subscription.startdate)
      : undefined,
    afloopdatum: subscription.expirationdate
      ? String(subscription.expirationdate)
      : undefined,
    paymentTypeID: 1,
  });

  if (result.status !== 1 || !result.id) {
    return { message: result.message, status: result.status };
  }

  if (options?.placeid) {
    const placeIdNum = parseInt(options.placeid, 10);
    if (!Number.isNaN(placeIdNum)) {
      await prisma.abonnementen.update({
        where: { ID: result.id },
        data: { plekID: BigInt(placeIdNum) },
      });
    }
  }

  return {
    message: result.message,
    status: result.status,
    subscriptionid: result.id,
  };
}

export async function subscribeV3(
  citycode: string,
  locationid: string,
  subscriptionid: number,
  body: Record<string, unknown>
): Promise<FmsOkResult> {
  await assertLocationInCity(locationid, citycode);
  const idcode = String(body.idcode ?? body.passID ?? "");
  if (!subscriptionid || !idcode) {
    return errorResult("subscriptionid and idcode required");
  }
  const result = await subscribe(locationid, {
    subscriptionID: subscriptionid,
    passID: idcode,
    idtype: body.idtype != null ? Number(body.idtype) : undefined,
  });
  void logFmsCall("subscribe", locationid, `subscription=${subscriptionid} passID=${idcode}`);
  return { message: result.message, status: result.status };
}

/**
 * v2 subscribe: barcodeSubscription + passID.
 * A penning that is abonnementen.barcode (or a numeric subscription id at this stalling)
 * links that subscription. Otherwise the scan is a temporary pass and koppelpas runs.
 */
export async function subscribeByScanV3(
  citycode: string,
  locationid: string,
  body: Record<string, unknown>
): Promise<FmsOkResult> {
  await assertLocationInCity(locationid, citycode);
  const barcode = String(body.barcode ?? body.barcodeSubscription ?? "").trim();
  const idcode = String(body.idcode ?? body.passID ?? "").trim();
  if (!barcode || !idcode) {
    return errorResult("barcode and idcode required");
  }
  const idtype = body.idtype != null ? Number(body.idtype) : 0;
  if (!Number.isInteger(idtype)) {
    return errorResult("Invalid idtype");
  }

  const resolved = await resolveSubscriptionScan(locationid, barcode);
  if (resolved.status === 0) {
    return { message: resolved.message, status: 0 };
  }

  if (resolved.plan.kind === "subscription") {
    const result = await subscribe(locationid, {
      subscriptionID: resolved.plan.subscriptionID,
      passID: idcode,
      idtype,
    });
    void logFmsCall(
      "subscribe",
      locationid,
      `barcode=${barcode} subscription=${resolved.plan.subscriptionID} passID=${idcode}`
    );
    return {
      message: result.message,
      status: result.status,
      subscriptionid: result.status === 1 ? resolved.plan.subscriptionID : undefined,
    };
  }

  return koppelpasV3(citycode, locationid, resolved.plan.idtype, resolved.plan.idcode, {
    idtype,
    idcode,
  });
}

export async function addSaldoV3(
  citycode: string,
  locationid: string,
  idtype: number,
  idcode: string,
  body: Record<string, unknown>
): Promise<FmsOkResult> {
  await assertLocationInCity(locationid, citycode);
  const amount = Number(body.amount ?? body.cost ?? 0);
  if (!idcode || !Number.isFinite(amount) || amount === 0) {
    return errorResult("idcode and nonzero amount required");
  }
  const result = await addSaldoToWachtrij(locationid, {
    passID: idcode,
    idcode,
    idtype,
    amount,
    paymentTypeID: Number(body.paymenttypeid ?? body.paymentTypeID ?? 1),
    transactionDate: parseRequiredApiInstant(body.transactiondate ?? body.transactionDate).toISOString(),
  });
  void logFmsCall("addSaldo", locationid, `${idcode} amount=${amount} id=${result.id}`);
  return okResult({ id: result.id });
}

export async function saveBikeV3(
  citycode: string,
  locationid: string,
  idtype: number,
  idcode: string,
  body: Record<string, unknown>
): Promise<FmsOkResult> {
  await assertLocationInCity(locationid, citycode);
  const barcode = String(body.bikeid ?? body.barcode ?? "");
  if (!idcode || !barcode) {
    return errorResult("idcode and bikeid required");
  }
  const result = await addBikeToWachtrij(locationid, {
    passID: idcode,
    barcode,
    RFID: body.RFID != null ? String(body.RFID) : undefined,
    RFIDBike: body.RFIDBike != null ? String(body.RFIDBike) : undefined,
    biketypeID: body.biketypeid != null ? Number(body.biketypeid) : undefined,
    transactionDate: parseRequiredApiInstant(body.transactiondate ?? body.transactionDate).toISOString(),
  });
  void logFmsCall("saveBike", locationid, `${idcode} bike=${barcode} id=${result.id}`);
  return okResult({ id: result.id });
}

export async function updatePlaceV3(
  locationid: string,
  sectionid: string,
  placeid: string,
  properties: Record<string, unknown>
): Promise<FmsOkResult> {
  const placeIdNum = parseInt(placeid, 10);
  if (Number.isNaN(placeIdNum)) {
    return errorResult("Unknown place " + placeid);
  }

  const sectie = await prisma.fietsenstalling_sectie.findFirst({
    where: {
      externalId: sectionid,
      fietsenstalling: { StallingsID: locationid, Status: "1" },
    },
    select: { sectieId: true },
  });
  if (!sectie) {
    return errorResult("Unknown section " + sectionid);
  }

  const place = await prisma.fietsenstalling_plek.findFirst({
    where: { id: BigInt(placeIdNum), sectie_id: BigInt(sectie.sectieId) },
    select: { id: true },
  });
  if (!place) {
    return errorResult("Unknown place " + placeid);
  }

  const data: Record<string, unknown> = {};
  if (properties.urlwebservice != null) {
    data.urlwebservice = String(properties.urlwebservice);
  }
  if (properties.name != null) {
    data.titel = String(properties.name);
  }
  if (properties.username != null) {
    data.username = String(properties.username);
  }
  if (properties.password != null) {
    data.password = String(properties.password);
  }

  if (properties.statuscode != null) {
    const statuscode = Number(properties.statuscode);
    const transactionDate = properties.transactiondate
      ? String(properties.transactiondate)
      : new Date().toISOString();
    const lockerResult = await updateLocker(locationid, sectionid, placeid, {
      statuscode,
      transactionDate,
      cost: properties.cost != null ? Number(properties.cost) : undefined,
      paymentTypeID:
        properties.paymenttypeid != null
          ? Number(properties.paymenttypeid)
          : undefined,
    });
    if (lockerResult.status !== 1) {
      return lockerResult;
    }
  }

  if (Object.keys(data).length > 0) {
    await prisma.fietsenstalling_plek.update({
      where: { id: place.id },
      data: data as {
        urlwebservice?: string;
        titel?: string;
        username?: string;
        password?: string;
      },
    });
  }

  return okResult();
}

const LOG_TYPES = new Set([
  "debug",
  "info",
  "warning",
  "error",
  "critical",
  "notice",
]);

export async function logPlaceV3(
  locationid: string,
  sectionid: string | undefined,
  placeid: string | undefined,
  properties: Record<string, unknown>
): Promise<FmsOkResult> {
  const logType = String(properties.type ?? "info").toLowerCase();
  const typeEnum = LOG_TYPES.has(logType)
    ? (logType as "debug" | "info" | "warning" | "error" | "critical" | "notice")
    : "info";

  let plekIdInt: number | null = null;
  if (placeid) {
    const n = parseInt(placeid, 10);
    if (!Number.isNaN(n)) plekIdInt = n;
  }

  await prisma.fmsservicelog.create({
    data: {
      StallingsID: locationid,
      SectieID: sectionid ?? null,
      PlekID: plekIdInt,
      Actie: properties.action != null ? String(properties.action) : null,
      ActieID:
        properties.actionid != null ? Number(properties.actionid) : null,
      Type: typeEnum,
      PasID: properties.idcode != null ? String(properties.idcode) : null,
      Pastype:
        properties.idtype != null
          ? passtype2string(Number(properties.idtype))
          : null,
      Omschrijving:
        properties.description != null
          ? String(properties.description)
          : null,
      Tijdstip: properties.timestamp
        ? parseDate(properties.timestamp)
        : new Date(),
    },
  });

  return okResult();
}

export async function syncSectorV3(
  locationid: string,
  sectionid: string,
  data: Record<string, unknown>
): Promise<FmsOkResult> {
  const bikes = (data.bikes as Array<Record<string, unknown>>) ?? [];
  const transactionDate = parseApiInstantOrNow(data.transactiondate ?? data.transactionDate).toISOString();
  const mapped = bikes.map((b) => ({
    idcode: b.idcode != null ? String(b.idcode) : undefined,
    bikeid: b.bikeid != null ? String(b.bikeid) : undefined,
    idtype: b.idtype != null ? Number(b.idtype) : undefined,
    transactiondate:
      b.transactiondate != null && String(b.transactiondate).trim() !== ""
        ? parseApiInstant(b.transactiondate).toISOString()
        : undefined,
  }));
  const result = await addSyncToWachtrij({
    bikes: mapped,
    bikeparkID: locationid,
    sectionID: sectionid,
    transactionDate,
  });
  return okResult({ id: result.id });
}

/** `login` is the FMS user that reports; it is stored as the occupation source. */
export async function setOccupationV3(
  locationid: string,
  sectionid: string,
  data: Record<string, unknown>,
  login: string
): Promise<FmsOkResult> {
  const transactionDate = parseDate(data.transactiondate ?? data.transactionDate);
  const payload = {
    occupation: Number(data.occupation),
    timestamp: transactionDate,
    capacity: data.capacity != null && data.capacity !== "" ? Number(data.capacity) : undefined,
    checkins: data.checkins != null ? Number(data.checkins) : undefined,
    checkouts: data.checkouts != null ? Number(data.checkouts) : undefined,
    source: login,
    rawData: JSON.stringify(data).slice(0, 255),
  };
  const result = await reportOccupationData(locationid, sectionid, payload);
  return okResult({ id: result.tmpId });
}

/**
 * Occupation numbers for every section of one stalling.
 * The list is validated, including that every section belongs to this stalling, before the first write.
 */
export async function reportLocationOccupationV3(
  locationid: string,
  body: unknown,
  login: string
): Promise<FmsOkResult> {
  const prepared = prepareLocationOccupationBatch(body);
  const sections = await prisma.fietsenstalling_sectie.findMany({
    where: {
      externalId: { in: prepared.map((item) => item.sectionid) },
      fietsenstalling: { StallingsID: locationid },
    },
    select: { externalId: true },
  });
  const known = sections.map((section) => section.externalId).filter((id): id is string => id != null);
  const missing = unknownSectionIds(
    prepared.map((item) => item.sectionid),
    known
  );
  if (missing.length > 0) {
    throw new RejectedItemsError(
      "Sectie",
      missing.map((sectionid) => ({
        index: prepared.findIndex((item) => item.sectionid === sectionid) + 1,
        id: sectionid,
        message: `onbekend voor stalling ${locationid}`,
      }))
    );
  }

  const ids: number[] = [];
  for (const [index, item] of prepared.entries()) {
    try {
      const result = await setOccupationV3(locationid, item.sectionid, item.data, login);
      if (result.id != null) ids.push(result.id);
    } catch (error) {
      throw new RejectedItemsError("Sectie", [
        { index: index + 1, id: item.sectionid, message: fmsWriteErrorMessage(error) },
      ]);
    }
  }
  return okResult({ ids });
}

function occupationManagedRaws(data: Record<string, unknown>): Record<string, unknown>[] | null {
  if (data.managedtransactions == null) return null;
  if (!Array.isArray(data.managedtransactions)) {
    throw new Error("managedtransactions moet een array zijn");
  }
  return data.managedtransactions as Record<string, unknown>[];
}

export async function occupationAndSyncV3(
  locationid: string,
  sectionid: string,
  data: Record<string, unknown>,
  login: string
): Promise<FmsOkResult> {
  const managedRaws = occupationManagedRaws(data);
  const prepared =
    managedRaws != null && managedRaws.length > 0
      ? prepareManagedBatch(managedRaws, sectionid, MAX_OCCUPATION_MANAGED_TRANSACTIONS)
      : [];

  let last: FmsOkResult = okResult();
  if (data.bikes != null) {
    last = await syncSectorV3(locationid, sectionid, data);
    if (last.status !== 1) return last;
  }
  if (prepared.length > 0) {
    const ids = await enqueuePreparedManaged(locationid, prepared);
    last = okResult({ id: last.id, ids });
    void logFmsCall(
      "occupationManagedTransactions",
      locationid,
      `${sectionid} ${prepared.length} item(s) ids=${ids.join(",")}`
    );
  }
  if (data.occupation != null) {
    const occupation = await setOccupationV3(locationid, sectionid, data, login);
    last = okResult({ id: occupation.id ?? last.id, ids: last.ids });
  }
  const opentransactionids = await loadOpenExternalTransactionIds(locationid, sectionid);
  return okResult({ id: last.id, ids: last.ids, opentransactionids });
}

/**
 * ColdFusion BaseRestService.koppelpas.
 * An unknown fob replaces the temporary pass in place, so it stays on that account
 * (the citizen after an account purchase, a SYSTEM account after a counter sale).
 * A fob that already sits on a SYSTEM account is taken over by the temporary pass's account.
 */
export async function koppelpasV3(
  citycode: string,
  locationid: string,
  idtype: number,
  idcode: string,
  newidcodes: Record<string, unknown>,
  place?: { sectionid: string; placeid: string }
): Promise<FmsOkResult> {
  if (idtype !== 3 && idtype !== 4) {
    throw new Error("Alleen tijdelijke passen (idtype=3 of 4) kunnen worden omgezet");
  }

  const siteId = await getCouncilSiteId(citycode);
  if (!siteId) {
    throw new Error(`Gemeente ${citycode} niet gevonden`);
  }

  let tempPassId = idcode;
  if (idtype === 3) {
    tempPassId = `#${idcode}`;
  }

  const tempPasstype = idtype === 4 ? "tmp_sleutelhanger" : "tijdelijk";

  if (place) {
    const allowed = await isAllowedToUse(locationid, place.sectionid, place.placeid, tempPassId);
    if (!allowed.allowed) {
      throw new Error(`ID ${idtype}/${idcode} mag deze plek niet gebruiken`);
    }
  }

  const tempBikepass = await prisma.accounts_pasids.findFirst({
    where: { SiteID: siteId, PasID: tempPassId, Pastype: tempPasstype },
    select: { ID: true, PasID: true, Pastype: true, AccountID: true },
  });
  if (!tempBikepass) {
    throw new Error(`ID met id ${idcode} niet gevonden`);
  }

  const newIdcode = String(newidcodes.idcode ?? "");
  const newIdtype = Number(newidcodes.idtype ?? 1);
  if (!newIdcode) {
    return errorResult("newidcodes.idcode required");
  }
  const newPasstype = passtype2string(newIdtype);

  const existing = await prisma.accounts_pasids.findFirst({
    where: { SiteID: siteId, PasID: newIdcode, Pastype: newPasstype },
    select: { ID: true, PasID: true, AccountID: true },
  });

  if (!existing) {
    await prisma.accounts_pasids.update({
      where: { ID: tempBikepass.ID },
      data: { PasID: newIdcode, Pastype: newPasstype },
    });
  } else {
    const tempTop = await passTopAccountId(prisma, tempBikepass.AccountID);
    const newTop = await passTopAccountId(prisma, existing.AccountID);
    const newAccount = newTop
      ? await prisma.accounts.findUnique({ where: { ID: newTop }, select: { account_type: true } })
      : null;
    if (
      place &&
      newAccount &&
      newAccount.account_type !== "SYSTEM" &&
      newTop &&
      tempTop &&
      newTop !== tempTop
    ) {
      throw new Error(
        `Kan pas ${existing.PasID} niet koppelen aan deze plek, want de pas is gekoppeld aan een ander account dan de tijdelijke pas van de reservering op plek ${place.placeid}`
      );
    }
    if (newAccount?.account_type === "SYSTEM" && newTop && tempTop) {
      await takeOverSystemAccount(tempTop, newTop);
    }
    await prisma.abonnementen.updateMany({
      where: { bikepassID: tempBikepass.ID },
      data: { bikepassID: existing.ID },
    });
    await prisma.fietsenstalling_plek.updateMany({
      where: { bikeParked: tempBikepass.ID },
      data: { bikeParked: existing.ID },
    });
    await prisma.accounts_pasids.delete({ where: { ID: tempBikepass.ID } });
  }

  await prisma.transacties.updateMany({
    where: { PasID: tempPassId, Date_checkout: null },
    data: { PasID: newIdcode, Pastype: passtype2integer(newPasstype) },
  });

  void logFmsCall(
    "koppelpas",
    locationid,
    `${tempPassId} -> ${newIdcode} (${newPasstype})`
  );

  return okResult();
}
