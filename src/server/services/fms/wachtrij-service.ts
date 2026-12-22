/**
 * Service for inserting records into new_wachtrij_* queue tables.
 * Records are processed by the Next.js queue processor.
 */

import { createHash } from "node:crypto";
import { prisma } from "~/server/db";
import { parseApiInstant, wholeSecond } from "./api-datetime";
import { isPrismaUniqueConstraintError } from "~/server/prisma-unique";
import {
  isFmsOccupationSource,
  managedOccupationDeltas,
  managedVisitFromPayload,
  managedVisitFromTransactie,
  type ManagedVisitState,
} from "./managed-occupation";

type BikeInput = {
  barcode: string;
  passID: string;
  RFID?: string;
  RFIDBike?: string;
  biketypeID?: number;
  /** ISO timestamp; default is slightly in the past for immediate queue pickup. */
  transactionDate?: string;
};

export type TransactionInput = {
  type: "in" | "out" | "In" | "Out" | "uit" | "Uit" | "afboeking" | "Afboeking";
  typeCheck?: string;
  transactionDate: string;
  idcode?: string;
  passID?: string;
  idtype?: number;
  bikeid?: string;
  barcodeBike?: string;
  price?: number | string;
  placeID?: number;
  externalPlaceID?: string;
  paymenttypeid?: number;
  amountpaid?: number | string;
  paymentTypeID?: number;
  amountPaid?: number | string;
  clienttypeid?: number;
  [key: string]: unknown;
};

type SaldoInput = {
  passID?: string;
  idcode?: string;
  idtype?: number;
  transactionDate: string;
  paymentTypeID?: number;
  paymenttypeid?: number;
  amount: number | string;
};

type SyncInput = {
  bikes: Array<{ idcode?: string; bikeid?: string; idtype?: number; transactiondate?: string }>;
  bikeparkID: string;
  sectionID: string;
  transactionDate: string;
};

/**
 * Timestamp for wachtrij rows. Slightly in the past so the queue processor
 * (`transactionDate <= NOW()`) picks up rows immediately after insert, even when
 * Node and MySQL clocks differ by a second or TIMESTAMP rounds up.
 */
function wachtrijTransactionDate(explicit?: string): Date {
  if (explicit) return parseDate(explicit);
  return wholeSecond(new Date(Date.now() - 2000));
}

function parseDate(val: string | undefined): Date {
  if (!val) return wachtrijTransactionDate();
  return wholeSecond(parseApiInstant(val));
}

function toDecimal(val: number | string | undefined): number | null {
  if (val === undefined || val === null) return null;
  return Number(val);
}

/** Next.js FMS host always enqueues `new_wachtrij_*` (ColdFusion keeps `wachtrij_*`). */

function isUniqueConstraintError(error: unknown): boolean {
  return isPrismaUniqueConstraintError(error);
}

async function existingBikeQueueId(where: {
  transactionDate: Date;
  bikeparkID: string;
  passID: string;
  barcode: string;
}): Promise<number | null> {
  const existing = await prisma.new_wachtrij_pasids.findFirst({
    where,
    select: { ID: true },
  });
  return existing?.ID ?? null;
}

async function existingSaldoQueueId(where: {
  bikeparkID: string;
  passID: string;
  transactionDate: Date;
  paymentTypeID: number;
  amount: number;
}): Promise<number | null> {
  const existing = await prisma.new_wachtrij_betalingen.findFirst({
    where,
    select: { ID: true },
  });
  return existing?.ID ?? null;
}

export async function addBikeToWachtrij(
  bikeparkID: string,
  bike: BikeInput
): Promise<{ id: number }> {
  const transactionDate = bike.transactionDate
    ? parseDate(bike.transactionDate)
    : wachtrijTransactionDate();
  const bikeJson = JSON.stringify(bike);
  const data = {
    transactionDate,
    bikeparkID,
    passID: bike.passID,
    barcode: bike.barcode,
    RFID: bike.RFID ?? "",
    RFIDBike: bike.RFIDBike ?? "",
    biketypeID: bike.biketypeID ?? null,
    bike: bikeJson,
  };
  const key = {
    transactionDate,
    bikeparkID,
    passID: bike.passID,
    barcode: bike.barcode,
  };
  const existingId = await existingBikeQueueId(key);
  if (existingId != null) return { id: existingId };
  try {
    const row = await prisma.new_wachtrij_pasids.create({ data });
    return { id: row.ID };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const racedId = await existingBikeQueueId(key);
    if (racedId != null) return { id: racedId };
    throw error;
  }
}

// FUTURE REFERENCE — DO NOT DELETE (In/Uit / ColdFusion parity).
// Keep this commented block; do not remove it as unused code.
// v4 check-in/out uses addManagedTransactionToWachtrij / new_wachtrij_managed_transacties.
// export async function addTransactionToWachtrij(
//   bikeparkID: string,
//   sectionID: string,
//   tx: TransactionInput,
//   placeID?: number,
//   externalPlaceID?: string,
//   transactionID?: number
// ): Promise<{ id: number }> {
//   const transactionDate = parseDate(tx.transactionDate);
//   const passID = tx.idcode ?? tx.passID ?? "";
//   if (!passID) {
//     throw new Error("passID or idcode required");
//   }
//   const passtype = tx.idtype === 1 ? "ovchip" : tx.idtype === 2 ? "barcodebike" : "sleutelhanger";
//   const type: string =
//     tx.type === "in" || tx.type === "In"
//       ? "In"
//       : tx.type === "afboeking" || tx.type === "Afboeking"
//         ? "afboeking"
//         : "Uit";
//   const transactionJson = JSON.stringify(tx);
//   const data = {
//     transactionDate,
//     bikeparkID,
//     sectionID,
//     placeID: placeID ?? null,
//     externalPlaceID: externalPlaceID ?? null,
//     transactionID: transactionID ?? 0,
//     passID,
//     passtype,
//     type,
//     typeCheck: tx.typeCheck ?? "user",
//     price: toDecimal(tx.price),
//     transaction: transactionJson,
//   };
//   const row = await prisma.new_wachtrij_transacties.create({ data });
//   const paymentTypeID = tx.paymenttypeid ?? tx.paymentTypeID ?? 1;
//   const amountpaid = Number(tx.amountpaid ?? tx.amountPaid ?? 0);
//   if (paymentTypeID != null && amountpaid > 0) {
//     try {
//       await addSaldoToWachtrij(bikeparkID, {
//         passID,
//         transactionDate: tx.transactionDate ?? transactionDate.toISOString(),
//         paymentTypeID,
//         amount: amountpaid,
//       });
//     } catch (e) {
//       console.warn("Payment at check-in: could not add wachtrij_betalingen", e);
//     }
//   }
//   return { id: row.ID };
// }

export async function addSaldoToWachtrij(
  bikeparkID: string,
  saldo: SaldoInput
): Promise<{ id: number }> {
  const passID = saldo.passID ?? saldo.idcode ?? "";
  if (!passID) throw new Error("passID or idcode required");
  const paymentTypeID = saldo.paymentTypeID ?? saldo.paymenttypeid ?? 1;
  const transactionDate = parseDate(saldo.transactionDate);
  const amount = toDecimal(saldo.amount) ?? 0;
  const data = {
    bikeparkID,
    passID,
    idtype: saldo.idtype ?? null,
    transactionDate,
    paymentTypeID,
    amount,
  };
  const key = {
    bikeparkID,
    passID,
    transactionDate,
    paymentTypeID,
    amount,
  };
  const existingId = await existingSaldoQueueId(key);
  if (existingId != null) return { id: existingId };
  try {
    const row = await prisma.new_wachtrij_betalingen.create({ data });
    return { id: row.ID };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const racedId = await existingSaldoQueueId(key);
    if (racedId != null) return { id: racedId };
    throw error;
  }
}

export type ManagedTransactionPayload = Record<string, unknown>;

type OccupationDb = Pick<
  typeof prisma,
  "fietsenstallingen" | "fietsenstalling_sectie" | "new_wachtrij_managed_transacties" | "transacties"
>;

/** One chain per visit in this process, so concurrent posts of the same visit run in order. */
const occupationTail = new Map<string, Promise<unknown>>();

function enqueueExclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = occupationTail.get(key) ?? Promise.resolve();
  const run = previous.then(work, work);
  occupationTail.set(
    key,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

function occupationLockName(bikeparkID: string, externalTransactionID: string): string {
  return `occ:${createHash("sha256").update(`${bikeparkID}\0${externalTransactionID}`).digest("hex").slice(0, 40)}`;
}

function mysqlScalar(rows: unknown): number | null {
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row || typeof row !== "object") return null;
  const value = Object.values(row as Record<string, unknown>)[0];
  return value == null ? null : Number(value);
}

export async function addManagedTransactionToWachtrij(
  bikeparkID: string,
  sectionID: string,
  managed: ManagedTransactionPayload
): Promise<{ id: number }> {
  const externalTransactionID = String(
    managed.externaltransactionid ?? managed.externalTransactionID ?? ""
  ).trim();
  if (!externalTransactionID) {
    throw new Error("externaltransactionid is verplicht");
  }

  const payload = JSON.stringify({ ...managed, sectionid: managed.sectionid ?? sectionID });
  const data = {
    bikeparkID,
    externalTransactionID,
    payload,
  };

  return enqueueExclusive(`${bikeparkID}:${externalTransactionID}`, () =>
    prisma.$transaction(
      async (tx) => {
        const lockName = occupationLockName(bikeparkID, externalTransactionID);
        const locked = mysqlScalar(await tx.$queryRaw`SELECT GET_LOCK(${lockName}, 15) AS v`);
        if (locked !== 1) {
          throw new Error("bezettingslock niet verkregen");
        }
        try {
          const row = await tx.new_wachtrij_managed_transacties.create({ data });
          try {
            await applyManagedOccupation(
              {
                bikeparkID,
                sectionID,
                managed,
                externalTransactionID,
                queueId: row.ID,
              },
              tx
            );
          } catch (e) {
            console.warn("Managed transaction: bezetting niet bijgewerkt", e);
          }
          return { id: row.ID };
        } finally {
          await tx.$queryRaw`SELECT RELEASE_LOCK(${lockName})`;
        }
      },
      { timeout: 20_000, isolationLevel: "ReadCommitted" }
    )
  );
}

/**
 * Move section occupation by what this queued managed transaction changes in
 * the visit: +1 on the check-in section when a visit opens, −1 on the
 * check-out section when it closes. Only for stallingen whose occupation
 * source is FMS (trimmed, case-insensitive). processQueues leaves Bezetting unchanged.
 *
 * The visit before this message is the newest earlier queue row for the same
 * external id (lower ID), else the transacties row, so a resend of the same
 * state moves nothing.
 */
async function applyManagedOccupation(
  input: {
    bikeparkID: string;
    sectionID: string;
    managed: ManagedTransactionPayload;
    externalTransactionID: string;
    queueId: number;
  },
  db: OccupationDb = prisma
): Promise<void> {
  const stalling = await db.fietsenstallingen.findFirst({
    where: { StallingsID: input.bikeparkID },
    select: { BronBezettingsdata: true },
  });
  if (!isFmsOccupationSource(stalling?.BronBezettingsdata)) return;

  const after = managedVisitFromPayload(input.managed, input.sectionID);
  const before = await managedVisitBefore(input, db);
  const deltas = managedOccupationDeltas(before, after);

  for (const [sectionID, delta] of deltas) {
    const where = {
      externalId: sectionID,
      fietsenstalling: { StallingsID: input.bikeparkID },
    };
    if (delta > 0) {
      await db.fietsenstalling_sectie.updateMany({
        where,
        data: { Bezetting: { increment: delta } },
      });
    } else {
      for (let i = 0; i < -delta; i++) {
        await db.fietsenstalling_sectie.updateMany({
          where: { ...where, Bezetting: { gt: 0 } },
          data: { Bezetting: { decrement: 1 } },
        });
      }
    }
  }
}

async function managedVisitBefore(
  input: {
    bikeparkID: string;
    sectionID: string;
    externalTransactionID: string;
    queueId: number;
  },
  db: OccupationDb
): Promise<ManagedVisitState | null> {
  const priorQueue = await db.new_wachtrij_managed_transacties.findFirst({
    where: {
      bikeparkID: input.bikeparkID,
      externalTransactionID: input.externalTransactionID,
      ID: { lt: input.queueId },
    },
    orderBy: { ID: "desc" },
    select: { payload: true },
  });
  if (priorQueue) {
    const payload = parseManagedQueuePayload(priorQueue.payload);
    if (payload) return managedVisitFromPayload(payload, input.sectionID);
  }

  const existingTx = await db.transacties.findFirst({
    where: {
      FietsenstallingID: input.bikeparkID,
      ExternalTransactionID: input.externalTransactionID,
    },
    select: { SectieID: true, SectieID_uit: true, Date_checkout: true },
  });
  return existingTx ? managedVisitFromTransactie(existingTx) : null;
}

function parseManagedQueuePayload(payload: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function addSyncToWachtrij(sync: SyncInput): Promise<{ id: number }> {
  const transactionDate = parseDate(sync.transactionDate);
  const bikesJson = JSON.stringify(sync.bikes);
  const data = {
    bikes: bikesJson,
    bikeparkID: sync.bikeparkID,
    sectionID: sync.sectionID,
    transactionDate,
  };
  const row = await prisma.new_wachtrij_sync.create({ data });
  return { id: row.ID };
}
