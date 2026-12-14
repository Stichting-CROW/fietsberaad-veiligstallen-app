/**
 * Write-side test scenarios (Tier A — behavioral golden tests).
 * Current path: docs/analyse-api/fms-write-paths.md.
 *
 * Each scenario seeds a deterministic start state, performs an FMS write through the
 * Next.js input queues (new_wachtrij_*), runs processQueues, and asserts the resulting
 * state in production tables (transacties / accounts / accounts_pasids / ...).
 *
 * SCOPE & SAFETY
 * - Writes go through new_wachtrij_* and then production output, scoped to testgemeente.
 * - Stallingskosten and amountpaid on the visit are totals from the API payload.
 *   The managed processor books the difference: Stallingstransactie or Afwaardering in stalling,
 *   and betaling in stalling, restitutie in stalling or afwaardering in stalling.
 * - All synthetic passIDs are namespaced `WTEST_<runId>_<suffix>`, so seed/teardown can
 *   delete exactly this run's rows by prefix.
 * - The runner additionally guards that the chosen bikepark belongs to the testgemeente
 *   organization (assertTestgemeenteScope) before any write happens.
 *
 * Assertions deliberately avoid `fietsenstalling_sectie.Bezetting` and `fietsenstalling_plek.status`,
 * which are not yet ported (parity prerequisites p1/p4).
 */

import { prisma } from "~/server/db";
import { passTopAccountId } from "~/server/services/queue/account-service";
import { instantToDbDateTime } from "./api-datetime";
import { getBikes } from "./fms-read-service";
import {
  addBikeToWachtrij,
  addManagedTransactionToWachtrij,
  addSaldoToWachtrij,
  addSyncToWachtrij,
} from "./wachtrij-service";

/** Prefix for all synthetic passIDs created by the write tests. */
export const SYNTHETIC_PREFIX = "WTEST_";

/** Queue processor success marker (processor.ts PROCESSED.SUCCESS). */
const PROCESSED_SUCCESS = 1;
/** Queue processor error marker (processor.ts PROCESSED.ERROR). */
const PROCESSED_ERROR = 2;

export type WriteTestContext = {
  /** testgemeente fietsenstalling StallingsID used as the FMS bikeparkID. */
  bikeparkID: string;
  /** Section external id (`${bikeparkID}_1`). */
  sectionID: string;
  /** testgemeente organization contact ID (SiteID). */
  siteID: string;
  /** Unique id for this run, embedded in every synthetic passID. */
  runId: string;
  /** Common prefix of every synthetic passID in this run (`WTEST_<runId>_`). */
  passPrefix: string;
  /** Builds a run-unique synthetic passID for the given suffix. */
  pass: (suffix: string) => string;
  /** Base timestamp (slightly in the past so `transactionDate <= NOW()` holds). */
  baseTime: Date;
  /** new_wachtrij_sync IDs queued during this run (for precise assert/teardown). */
  syncQueueIds: number[];
};

export type AssertionResult = {
  label: string;
  ok: boolean;
  expected: string;
  actual: string;
};

export type Assertion = (ctx: WriteTestContext) => Promise<AssertionResult>;

export type WriteScenarioStep = {
  run: (ctx: WriteTestContext) => Promise<void>;
  /** processQueues runs after this step (default 1). */
  processRuns?: number;
};

export type WriteScenario = {
  id: string;
  label: string;
  description: string;
  /** FMS write methods exercised (for display only). */
  writeMethods: string[];
  /** Optional deterministic seed run before steps/act. */
  seed?: (ctx: WriteTestContext) => Promise<void>;
  /** Performs the write(s) under test (new_wachtrij_* → production). */
  act?: (ctx: WriteTestContext) => Promise<void>;
  /** Multi-phase flows: each step runs, then the queue processor (optional per step). */
  steps?: WriteScenarioStep[];
  /** Number of processQueues() runs after acting (default 1). Ignored when `steps` is set. */
  processRuns?: number;
  /** Golden-state assertions evaluated after processing. */
  assert: Assertion[];
};

// ---------------------------------------------------------------------------
// Assertion helpers
// ---------------------------------------------------------------------------

type WachtrijQueueWithPassID = "pasids" | "betalingen";

async function countQueue(
  queue: WachtrijQueueWithPassID,
  where: { passID: { startsWith: string }; processed?: number }
): Promise<number> {
  switch (queue) {
    case "pasids":
      return prisma.new_wachtrij_pasids.count({ where });
    case "betalingen":
      return prisma.new_wachtrij_betalingen.count({ where });
  }
}

function managedExtId(ctx: WriteTestContext, suffix: string): string {
  return `${ctx.passPrefix}mt_${suffix}`;
}

async function enqueueManaged(
  ctx: WriteTestContext,
  suffix: string,
  fields: Record<string, unknown>
): Promise<void> {
  await addManagedTransactionToWachtrij(ctx.bikeparkID, ctx.sectionID, {
    externaltransactionid: managedExtId(ctx, suffix),
    idcode: ctx.pass(suffix),
    idtype: 0,
    checkintype: "user",
    sectionid: ctx.sectionID,
    ...fields,
  });
}

function expectManagedQueueProcessed(): Assertion {
  return async (ctx) => {
    const where = { externalTransactionID: { startsWith: ctx.passPrefix } };
    const total = await prisma.new_wachtrij_managed_transacties.count({ where });
    const done = await prisma.new_wachtrij_managed_transacties.count({
      where: { ...where, processed: PROCESSED_SUCCESS },
    });
    return {
      label: "new_wachtrij_managed_transacties: alle rijen verwerkt",
      ok: total > 0 && done === total,
      expected: "alle (>0) synthetische rijen processed=1",
      actual: `${done}/${total} verwerkt`,
    };
  };
}

/** Every synthetic row in the given input queue must have been processed successfully. */
function expectQueueProcessed(queue: WachtrijQueueWithPassID): Assertion {
  return async (ctx) => {
    const total = await countQueue(queue, { passID: { startsWith: ctx.passPrefix } });
    const done = await countQueue(queue, {
      passID: { startsWith: ctx.passPrefix },
      processed: PROCESSED_SUCCESS,
    });
    return {
      label: `new_wachtrij_${queue}: alle rijen verwerkt`,
      ok: total > 0 && done === total,
      expected: "alle (>0) synthetische rijen processed=1",
      actual: `${done}/${total} verwerkt`,
    };
  };
}

/** The sync input queue rows inserted this run must have been processed successfully. */
function expectSyncProcessed(): Assertion {
  return async (ctx) => {
    if (ctx.syncQueueIds.length === 0) {
      return {
        label: "new_wachtrij_sync: rij verwerkt",
        ok: false,
        expected: "≥1 sync-rij in deze run",
        actual: "0 sync-rijen geregistreerd",
      };
    }
    const total = ctx.syncQueueIds.length;
    const done = await prisma.new_wachtrij_sync.count({
      where: { ID: { in: ctx.syncQueueIds }, processed: PROCESSED_SUCCESS },
    });
    return {
      label: "new_wachtrij_sync: rij verwerkt",
      ok: done === total,
      expected: "alle sync-rijen processed=1",
      actual: `${done}/${total} verwerkt`,
    };
  };
}

/** Exactly one open (Date_checkout null) transacties row for the synthetic pass. */
function expectOpenTransactie(passSuffix: string): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const open = await prisma.transacties.count({
      where: { PasID: passID, Date_checkout: null },
    });
    return {
      label: `Open transactie voor ${passSuffix}`,
      ok: open === 1,
      expected: "1 open transactie (Date_checkout = null)",
      actual: `${open} open transactie(s)`,
    };
  };
}

/** At least one closed (Date_checkout set) transacties row for the synthetic pass and no open ones. */
function expectClosedTransactie(passSuffix: string): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const closed = await prisma.transacties.count({
      where: { PasID: passID, Date_checkout: { not: null } },
    });
    const open = await prisma.transacties.count({
      where: { PasID: passID, Date_checkout: null },
    });
    return {
      label: `Afgesloten transactie voor ${passSuffix}`,
      ok: closed >= 1 && open === 0,
      expected: "≥1 afgesloten transactie en 0 open",
      actual: `${closed} afgesloten, ${open} open`,
    };
  };
}

/** Archive rows that share the id of the live transacties row for this external id. */
async function archiefForManaged(externalTransactionID: string) {
  const txs = await prisma.transacties.findMany({
    where: { ExternalTransactionID: externalTransactionID },
    select: { ID: true },
  });
  if (txs.length === 0) return [];
  return prisma.transacties_archief.findMany({
    where: { ID: { in: txs.map((row) => row.ID) } },
  });
}

/** Archief rows for this run's managed visit (same id as transacties). Open visits stay at 0. */
function expectArchiefCount(passSuffix: string, expected: number): Assertion {
  return async (ctx) => {
    const count = (await archiefForManaged(managedExtId(ctx, passSuffix))).length;
    return {
      label: `transacties_archief voor ${passSuffix}`,
      ok: count === expected,
      expected: `${expected} archiefrij(en)`,
      actual: `${count} archiefrij(en)`,
    };
  };
}

async function visitMoney(externalTransactionID: string) {
  const row = await prisma.transacties.findFirst({
    where: { ExternalTransactionID: externalTransactionID },
    select: {
      ID: true,
      Stallingskosten: true,
      AmountPaid: true,
      Date_checkout: true,
      BarcodeFiets_in: true,
    },
  });
  if (!row) return { row: null, financial: [] as { code: string | null; amount: unknown }[] };
  const financial = await prisma.financialtransactions.findMany({
    where: { transactionID: row.ID },
    select: { code: true, amount: true },
    orderBy: { code: "asc" },
  });
  return { row, financial };
}

function expectVisitTotals(
  passSuffix: string,
  expected: { kosten: number; paid: number; closed: boolean }
): Assertion {
  return async (ctx) => {
    const { row } = await visitMoney(managedExtId(ctx, passSuffix));
    const kosten = row ? Number(row.Stallingskosten ?? 0) : null;
    const paid = row ? Number(row.AmountPaid ?? 0) : null;
    const closed = row?.Date_checkout != null;
    const ok =
      kosten != null &&
      paid != null &&
      Math.abs(kosten - expected.kosten) < 0.005 &&
      Math.abs(paid - expected.paid) < 0.005 &&
      closed === expected.closed;
    return {
      label: `Totalen voor ${passSuffix}`,
      ok,
      expected: `kosten=${expected.kosten.toFixed(2)} paid=${expected.paid.toFixed(2)} closed=${expected.closed}`,
      actual: row
        ? `kosten=${kosten?.toFixed(2)} paid=${paid?.toFixed(2)} closed=${closed}`
        : "geen transactie",
    };
  };
}

function expectFinancialCodes(passSuffix: string, expected: string[]): Assertion {
  return async (ctx) => {
    const { financial } = await visitMoney(managedExtId(ctx, passSuffix));
    const actual = financial.map((entry) => entry.code ?? "").sort();
    const wanted = [...expected].sort();
    return {
      label: `Financiële codes voor ${passSuffix}`,
      ok: actual.length === wanted.length && actual.every((code, index) => code === wanted[index]),
      expected: wanted.join(", ") || "(geen)",
      actual: actual.join(", ") || "(geen)",
    };
  };
}

function expectBikeIn(passSuffix: string, bikeId: string): Assertion {
  return async (ctx) => {
    const { row } = await visitMoney(managedExtId(ctx, passSuffix));
    return {
      label: `bikeid_in voor ${passSuffix}`,
      ok: row?.BarcodeFiets_in === bikeId,
      expected: bikeId,
      actual: row?.BarcodeFiets_in ?? "geen transactie",
    };
  };
}

/** The single archief row matches the closed managed visit (location, source, price). */
function expectArchiefRow(
  passSuffix: string,
  expected: { price: number; source: string }
): Assertion {
  return async (ctx) => {
    const rows = await archiefForManaged(managedExtId(ctx, passSuffix));
    const row = rows[0];
    const price = row ? Number(row.price) : null;
    const ok =
      rows.length === 1 &&
      row != null &&
      row.locationid === ctx.bikeparkID &&
      row.source === expected.source &&
      price != null &&
      Math.abs(price - expected.price) < 0.005 &&
      row.checkoutdate != null;
    return {
      label: `Archiefrij voor ${passSuffix}`,
      ok,
      expected: `1 rij location=${ctx.bikeparkID} source=${expected.source} price=${expected.price.toFixed(2)}`,
      actual:
        rows.length === 0
          ? "geen rij"
          : `${rows.length} rij(en) location=${row?.locationid ?? "?"} source=${row?.source ?? "?"} price=${price?.toFixed(2) ?? "?"}`,
    };
  };
}

/** Total transacties rows for the synthetic pass equals `expected`. */
function expectTransactieCount(passSuffix: string, expected: number): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const count = await prisma.transacties.count({ where: { PasID: passID } });
    return {
      label: `Aantal transacties voor ${passSuffix}`,
      ok: count === expected,
      expected: `${expected} transactie(s)`,
      actual: `${count} transactie(s)`,
    };
  };
}

async function saldoForPass(passID: string): Promise<number | null> {
  const pasid = await prisma.accounts_pasids.findFirst({
    where: { PasID: passID },
    select: { AccountID: true },
  });
  const accountID = await passTopAccountId(prisma, pasid?.AccountID ?? null);
  if (!accountID) return null;
  const acc = await prisma.accounts.findUnique({
    where: { ID: accountID },
    select: { saldo: true },
  });
  return acc ? Number(acc.saldo ?? 0) : null;
}

/** Account saldo for the synthetic pass equals `expected` (within a small epsilon). */
function expectSaldo(passSuffix: string, expected: number): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const saldo = await saldoForPass(passID);
    const ok = saldo != null && Math.abs(saldo - expected) < 0.005;
    return {
      label: `Saldo voor ${passSuffix}`,
      ok,
      expected: `${expected.toFixed(2)}`,
      actual: saldo == null ? "geen account" : saldo.toFixed(2),
    };
  };
}

/** The bikepass row exists for the synthetic pass and its barcodeFiets equals the resolved barcode. */
function expectPasidBarcode(passSuffix: string, barcode: (ctx: WriteTestContext) => string): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const expected = barcode(ctx);
    const pasid = await prisma.accounts_pasids.findFirst({
      where: { PasID: passID },
      select: { barcodeFiets: true },
    });
    return {
      label: `Pas/barcode voor ${passSuffix}`,
      ok: pasid != null && pasid.barcodeFiets === expected,
      expected: `bikepass met barcodeFiets='${expected}'`,
      actual: pasid == null ? "geen bikepass" : `barcodeFiets='${pasid.barcodeFiets ?? ""}'`,
    };
  };
}

/** Barcode used by the save-bike scenario (run-unique). */
const bikeBarcode = (ctx: WriteTestContext): string => "BC-" + ctx.runId;

/** Barcode that must show up in barcoderegister / GET bikes. */
const registerBarcode = (ctx: WriteTestContext): string => "BC-" + ctx.runId + "-reg";

function expectPassCount(passSuffix: string, expected: number): Assertion {
  return async (ctx) => {
    const count = await prisma.accounts_pasids.count({
      where: { PasID: ctx.pass(passSuffix), SiteID: ctx.siteID },
    });
    return {
      label: `Aantal passen voor ${passSuffix}`,
      ok: count === expected,
      expected: String(expected),
      actual: String(count),
    };
  };
}

function expectSystemSaldo(passSuffix: string, expected: number): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const passes = await prisma.accounts_pasids.findMany({
      where: { PasID: passID, SiteID: ctx.siteID },
      select: { AccountID: true },
    });
    const accountID = passes.length === 1 ? await passTopAccountId(prisma, passes[0]?.AccountID ?? null) : null;
    const acc = accountID
      ? await prisma.accounts.findUnique({
          where: { ID: accountID },
          select: { saldo: true, account_type: true },
        })
      : null;
    const saldo = acc != null ? Number(acc.saldo ?? 0) : null;
    const ok =
      passes.length === 1 &&
      acc?.account_type === "SYSTEM" &&
      saldo != null &&
      Math.abs(saldo - expected) < 0.005;
    return {
      label: `Systeemaccount en saldo voor ${passSuffix}`,
      ok,
      expected: `1 pas, SYSTEM, ${expected.toFixed(2)}`,
      actual:
        passes.length !== 1
          ? `${passes.length} pas(sen)`
          : `${acc?.account_type ?? "geen account"} ${saldo == null ? "?" : saldo.toFixed(2)}`,
    };
  };
}

function expectRegisteredBike(barcode: (ctx: WriteTestContext) => string): Assertion {
  return async (ctx) => {
    const expected = barcode(ctx);
    const bikes = await getBikes(ctx.bikeparkID);
    const found = bikes.some((bike) => bike.barcode === expected);
    return {
      label: "GET bikes bevat de barcode",
      ok: found,
      expected: expected,
      actual: found ? expected : `${bikes.length} fiets(en), barcode ontbreekt`,
    };
  };
}

function minutesAfter(ctx: WriteTestContext, minutes: number): Date {
  return new Date(ctx.baseTime.getTime() + minutes * 60 * 1000);
}

/** An open visit as the old API left it: no external id and no checkout. */
async function seedOpenVisitWithoutExternalId(
  ctx: WriteTestContext,
  passSuffix: string,
  checkin: Date
): Promise<void> {
  await prisma.transacties.create({
    data: {
      FietsenstallingID: ctx.bikeparkID,
      SectieID: ctx.sectionID,
      PasID: ctx.pass(passSuffix),
      Pastype: 0,
      Date_checkin: instantToDbDateTime(checkin),
      Type_checkin: "user",
      dateModified: new Date(),
    },
  });
}

/** The old open visit is the only visit for this pass, closed and carrying the v4 id. */
function expectOpenVisitTakenOver(passSuffix: string): Assertion {
  return async (ctx) => {
    const rows = await prisma.transacties.findMany({
      where: { PasID: ctx.pass(passSuffix) },
      select: { ExternalTransactionID: true, Date_checkout: true },
    });
    const row = rows[0];
    const externalId = managedExtId(ctx, passSuffix);
    return {
      label: `Oud open bezoek voor ${passSuffix} overgenomen`,
      ok: rows.length === 1 && row?.ExternalTransactionID === externalId && row.Date_checkout != null,
      expected: `1 transactie, id ${externalId}, afgesloten`,
      actual:
        rows.length === 0
          ? "geen transactie"
          : `${rows.length} transactie(s), id ${row?.ExternalTransactionID ?? "leeg"}, ${row?.Date_checkout ? "afgesloten" : "open"}`,
    };
  };
}

function expectOpenCount(passSuffix: string, expected: number): Assertion {
  return async (ctx) => {
    const open = await prisma.transacties.count({
      where: { PasID: ctx.pass(passSuffix), Date_checkout: null },
    });
    return {
      label: `Open transacties voor ${passSuffix}`,
      ok: open === expected,
      expected: `${expected} open`,
      actual: `${open} open`,
    };
  };
}

function expectManagedQueueError(pattern: RegExp): Assertion {
  return async (ctx) => {
    const rows = await prisma.new_wachtrij_managed_transacties.findMany({
      where: { externalTransactionID: { startsWith: ctx.passPrefix } },
      select: { processed: true, error: true },
    });
    const failed = rows.filter((row) => row.processed === PROCESSED_ERROR && pattern.test(row.error ?? ""));
    return {
      label: "new_wachtrij_managed_transacties: rij in fout",
      ok: rows.length > 0 && failed.length === rows.length,
      expected: `alle rijen processed=${PROCESSED_ERROR}, fout ${pattern.source}`,
      actual: rows.map((row) => `processed=${row.processed} ${row.error ?? ""}`.trim()).join("; ") || "geen rijen",
    };
  };
}

async function addSyncBikes(
  ctx: WriteTestContext,
  when: Date,
  passSuffixes: string[]
): Promise<void> {
  const { id } = await addSyncToWachtrij(
    {
      bikeparkID: ctx.bikeparkID,
      sectionID: ctx.sectionID,
      transactionDate: when.toISOString(),
      bikes: passSuffixes.map((suffix) => ({
        idcode: ctx.pass(suffix),
        idtype: 0,
        transactiondate: when.toISOString(),
      })),
    },
  );
  ctx.syncQueueIds.push(id);
}

async function addEmptySync(ctx: WriteTestContext, when: Date): Promise<void> {
  const { id } = await addSyncToWachtrij(
    {
      bikeparkID: ctx.bikeparkID,
      sectionID: ctx.sectionID,
      transactionDate: when.toISOString(),
      bikes: [],
    },
  );
  ctx.syncQueueIds.push(id);
}

async function latestTransactie(passID: string) {
  return prisma.transacties.findFirst({
    where: { PasID: passID },
    orderBy: { Date_checkin: "desc" },
    select: {
      Type_checkin: true,
      Type_checkout: true,
      Date_checkout: true,
    },
  });
}

async function isParkedInSection(ctx: WriteTestContext, passID: string): Promise<boolean> {
  const pasid = await prisma.accounts_pasids.findFirst({
    where: { PasID: passID },
    select: { huidigeFietsenstallingId: true, huidigeSectieId: true },
  });
  return (
    pasid?.huidigeFietsenstallingId === ctx.bikeparkID && pasid?.huidigeSectieId === ctx.sectionID
  );
}

/** Pass is (not) marked as parked in the test section (huidigeFietsenstallingId/SectieId). */
function expectParked(passSuffix: string, expected: boolean): Assertion {
  return async (ctx) => {
    const passID = ctx.pass(passSuffix);
    const parked = await isParkedInSection(ctx, passID);
    return {
      label: `Geparkeerd in sectie voor ${passSuffix}`,
      ok: parked === expected,
      expected: expected ? "geparkeerd in sectie" : "niet geparkeerd in sectie",
      actual: parked ? "geparkeerd in sectie" : "niet geparkeerd in sectie",
    };
  };
}

function expectTypeCheckin(passSuffix: string, expected: string): Assertion {
  return async (ctx) => {
    const tx = await latestTransactie(ctx.pass(passSuffix));
    return {
      label: `Type_checkin voor ${passSuffix}`,
      ok: tx?.Type_checkin === expected,
      expected,
      actual: tx?.Type_checkin ?? "geen transactie",
    };
  };
}

function expectTypeCheckout(passSuffix: string, expected: string): Assertion {
  return async (ctx) => {
    const tx = await latestTransactie(ctx.pass(passSuffix));
    return {
      label: `Type_checkout voor ${passSuffix}`,
      ok: tx?.Type_checkout === expected,
      expected,
      actual: tx?.Type_checkout ?? "geen transactie",
    };
  };
}

/** Count of sync queue rows registered for this run. */
function expectSyncRowCount(expected: number): Assertion {
  return async (ctx) => {
    const count = ctx.syncQueueIds.length;
    return {
      label: "Aantal sync-wachtrijrijen deze run",
      ok: count === expected,
      expected: `${expected}`,
      actual: `${count}`,
    };
  };
}

// ---------------------------------------------------------------------------
// Scenario registry (first batch)
// ---------------------------------------------------------------------------

export const WRITE_SCENARIOS: WriteScenario[] = [
  {
    id: "save-bike",
    label: "Fiets/pas registreren (queue pasids)",
    description:
      "Voegt een pas met barcode toe via de pasids-wachtrij en controleert dat na verwerking de bikepass bestaat met de juiste barcode.",
    writeMethods: ["queue pasids"],
    act: async (ctx) => {
      await addBikeToWachtrij(
        ctx.bikeparkID,
        {
          barcode: bikeBarcode(ctx),
          passID: ctx.pass("bike"),
          biketypeID: 1,
          transactionDate: ctx.baseTime.toISOString(),
        },
      );
    },
    assert: [expectQueueProcessed("pasids"), expectPasidBarcode("bike", bikeBarcode)],
  },
  {
    id: "checkin",
    label: "Check-in (managedtransactions-wachtrij)",
    description:
      "Boekt een check-in via de managed-transacties-wachtrij en controleert dat er precies één open transactie ontstaat.",
    writeMethods: ["queue managedtransactions"],
    act: async (ctx) => {
      await enqueueManaged(ctx, "ci", { checkindate: ctx.baseTime.toISOString() });
    },
    assert: [
      expectManagedQueueProcessed(),
      expectOpenTransactie("ci"),
      expectArchiefCount("ci", 0),
    ],
  },
  {
    id: "checkin-checkout",
    label: "Check-in + check-out (managedtransactions-wachtrij)",
    description:
      "Boekt één managed transactie met check-in en check-out (zelfde externaltransactionid) en controleert dat de transactie wordt afgesloten.",
    writeMethods: ["queue managedtransactions"],
    act: async (ctx) => {
      const checkout = new Date(ctx.baseTime.getTime() + 30 * 60 * 1000);
      await enqueueManaged(ctx, "co", {
        checkindate: ctx.baseTime.toISOString(),
        checkoutdate: checkout.toISOString(),
        checkouttype: "user",
        stallingsduur: 30,
        stallingskosten: 0,
      });
    },
    assert: [
      expectManagedQueueProcessed(),
      expectClosedTransactie("co"),
      expectTransactieCount("co", 1),
      expectArchiefCount("co", 1),
      expectArchiefRow("co", { price: 0, source: "fms-v4-managed" }),
    ],
  },
  {
    id: "checkin-checkout-archief-resync",
    label: "Check-out archief blijft één rij bij opnieuw versturen",
    description:
      "Open check-in schrijft geen archief. Check-out schrijft één transacties_archief-rij. Opnieuw versturen van hetzelfde externaltransactionid werkt prijs en check-out bij en maakt geen tweede rij.",
    writeMethods: ["queue managedtransactions"],
    steps: [
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "arch", { checkindate: minutesAfter(ctx, 0).toISOString() });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "arch", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 30).toISOString(),
            checkouttype: "user",
            stallingsduur: 30,
            stallingskosten: 1.5,
          });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "arch", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 45).toISOString(),
            checkouttype: "user",
            stallingsduur: 45,
            stallingskosten: 2,
          });
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectManagedQueueProcessed(),
      expectClosedTransactie("arch"),
      expectTransactieCount("arch", 1),
      expectArchiefCount("arch", 1),
      expectArchiefRow("arch", { price: 2, source: "fms-v4-managed" }),
    ],
  },
  {
    id: "managed-saldo-pin",
    label: "Uitcheck boekt stallingskosten en amountpaid",
    description:
      "Een uitcheck van €3 die ook €3 pint laat het saldo staan: één Stallingstransactie −3 en één betaling in stalling +3. Dezelfde post nog eens voegt geen rij toe.",
    writeMethods: ["queue managedtransactions"],
    steps: [
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "pin", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 30).toISOString(),
            checkouttype: "user",
            stallingsduur: 30,
            stallingskosten: 3,
            amountpaid: 3,
            paymenttypeid: 1,
          });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "pin", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 30).toISOString(),
            checkouttype: "user",
            stallingsduur: 30,
            stallingskosten: 3,
            amountpaid: 3,
            paymenttypeid: 1,
          });
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectManagedQueueProcessed(),
      expectClosedTransactie("pin"),
      expectVisitTotals("pin", { kosten: 3, paid: 3, closed: true }),
      expectFinancialCodes("pin", ["Stallingstransactie", "betaling in stalling"]),
      expectSaldo("pin", 0),
    ],
  },
  {
    id: "managed-saldo-correctie",
    label: "Lagere stallingskosten boekt alleen het verschil",
    description: "Een uitcheck van €3 zonder pin, daarna dezelfde transactie op €2, laat het saldo op −2 uitkomen.",
    writeMethods: ["queue managedtransactions"],
    steps: [
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "corr", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 20).toISOString(),
            checkouttype: "user",
            stallingsduur: 20,
            stallingskosten: 3,
            amountpaid: 0,
          });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "corr", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 20).toISOString(),
            checkouttype: "user",
            stallingsduur: 20,
            stallingskosten: 2,
            amountpaid: 0,
          });
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectManagedQueueProcessed(),
      expectVisitTotals("corr", { kosten: 2, paid: 0, closed: true }),
      expectFinancialCodes("corr", ["Stallingstransactie", "Afwaardering in stalling"]),
      expectSaldo("corr", -2),
    ],
  },
  {
    id: "managed-no-reopen",
    label: "Post zonder checkoutdate heropent een gesloten bezoek niet",
    description:
      "Na een betaalde uitcheck blijft een latere post zonder checkoutdate dicht, met dezelfde totalen, het archief en het saldo. bikeid_in wordt wel bijgewerkt.",
    writeMethods: ["queue managedtransactions"],
    steps: [
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "reopen", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 15).toISOString(),
            checkouttype: "user",
            stallingsduur: 15,
            stallingskosten: 3,
            amountpaid: 3,
            paymenttypeid: 1,
          });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "reopen", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            bikeid_in: "LATE-BIKE",
          });
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectManagedQueueProcessed(),
      expectClosedTransactie("reopen"),
      expectArchiefCount("reopen", 1),
      expectVisitTotals("reopen", { kosten: 3, paid: 3, closed: true }),
      expectFinancialCodes("reopen", ["Stallingstransactie", "betaling in stalling"]),
      expectSaldo("reopen", 0),
      expectBikeIn("reopen", "LATE-BIKE"),
    ],
  },
  {
    id: "saldo",
    label: "Saldo opwaarderen (queue betalingen)",
    description:
      "Registreert eerst een pas en voegt daarna €10,00 saldo toe via de betalingen-wachtrij. Controleert dat het accountsaldo €10,00 is.",
    writeMethods: ["queue pasids", "queue betalingen"],
    act: async (ctx) => {
      await addBikeToWachtrij(
        ctx.bikeparkID,
        {
          barcode: "",
          passID: ctx.pass("saldo"),
          biketypeID: 1,
          transactionDate: ctx.baseTime.toISOString(),
        },
      );
      await addSaldoToWachtrij(
        ctx.bikeparkID,
        {
          passID: ctx.pass("saldo"),
          transactionDate: ctx.baseTime.toISOString(),
          paymentTypeID: 1,
          amount: 10,
        },
      );
    },
    assert: [
      expectQueueProcessed("pasids"),
      expectQueueProcessed("betalingen"),
      expectSaldo("saldo", 10),
    ],
  },
  {
    id: "saldo-unknown-pass",
    label: "Saldo opwaarderen zonder bestaande pas",
    description:
      "Een bekende pas krijgt saldo zonder tweede account. Een pas die nog niet bestaat krijgt een systeemaccount en het saldo.",
    writeMethods: ["queue pasids", "queue betalingen"],
    steps: [
      {
        run: async (ctx) => {
          await addBikeToWachtrij(ctx.bikeparkID, {
            barcode: "",
            passID: ctx.pass("known"),
            biketypeID: 1,
            transactionDate: ctx.baseTime.toISOString(),
          });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await addSaldoToWachtrij(ctx.bikeparkID, {
            passID: ctx.pass("known"),
            transactionDate: ctx.baseTime.toISOString(),
            paymentTypeID: 1,
            amount: 10,
          });
          await addSaldoToWachtrij(ctx.bikeparkID, {
            passID: ctx.pass("fresh"),
            idtype: 0,
            transactionDate: ctx.baseTime.toISOString(),
            paymentTypeID: 1,
            amount: 10,
          });
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectQueueProcessed("betalingen"),
      expectPassCount("known", 1),
      expectSaldo("known", 10),
      expectSystemSaldo("fresh", 10),
    ],
  },
  {
    id: "save-bike-register",
    label: "Gekoppelde fiets in GET bikes",
    description:
      "Een pas met barcode schrijft barcoderegister. getBikes voor de stalling geeft die barcode terug.",
    writeMethods: ["queue pasids"],
    act: async (ctx) => {
      await addBikeToWachtrij(ctx.bikeparkID, {
        barcode: registerBarcode(ctx),
        passID: ctx.pass("register"),
        biketypeID: 1,
        transactionDate: ctx.baseTime.toISOString(),
      });
    },
    assert: [
      expectQueueProcessed("pasids"),
      expectPasidBarcode("register", registerBarcode),
      expectRegisteredBike(registerBarcode),
    ],
  },
  {
    id: "sync",
    label: "Sector synchronisatie (queue sync)",
    description:
      "Stuurt een sync voor de sectie met één aanwezige fiets en controleert dat de sync-wachtrij verwerkt is.",
    writeMethods: ["queue sync"],
    act: async (ctx) => {
      await addSyncBikes(ctx, ctx.baseTime, ["sync"]);
    },
    assert: [expectSyncProcessed()],
  },
  {
    id: "sync-rescan-present",
    label: "Scanlijst maakt geen transactie",
    description:
      "Twee inventarisaties met dezelfde pas in de scanlijst bewaren twee sync-rijen en openen geen transactie.",
    writeMethods: ["queue sync"],
    steps: [
      {
        run: async (ctx) => {
          await addSyncBikes(ctx, minutesAfter(ctx, 0), ["rescan"]);
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await addSyncBikes(ctx, minutesAfter(ctx, 5), ["rescan"]);
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectSyncRowCount(2),
      expectSyncProcessed(),
      expectTransactieCount("rescan", 0),
      expectParked("rescan", false),
    ],
  },
  {
    id: "checkin-taken-sync-absent",
    label: "Scanlijst sluit een open check-in niet",
    description:
      "Na een managed check-in laat een lege scanlijst de transactie open. De uitcheck komt als managed transactie.",
    writeMethods: ["queue managedtransactions", "queue sync"],
    steps: [
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "gone", { checkindate: minutesAfter(ctx, 0).toISOString() });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await addEmptySync(ctx, minutesAfter(ctx, 5));
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "gone", {
            checkindate: minutesAfter(ctx, 0).toISOString(),
            checkoutdate: minutesAfter(ctx, 5).toISOString(),
            checkouttype: "controle",
            stallingsduur: 5,
            stallingskosten: 0,
          });
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectManagedQueueProcessed(),
      expectSyncProcessed(),
      expectClosedTransactie("gone"),
      expectTransactieCount("gone", 1),
      expectTypeCheckin("gone", "user"),
      expectTypeCheckout("gone", "controle"),
      expectParked("gone", false),
    ],
  },
  {
    id: "sync-inventory-ok",
    label: "Inventarisatie klopt (check-in + scan aanwezig)",
    description:
      "Na een managed check-in bevestigt een inventarisatie met de pas in de scanlijst dat alles klopt: open transactie blijft, fiets blijft geparkeerd.",
    writeMethods: ["queue managedtransactions", "queue sync"],
    steps: [
      {
        run: async (ctx) => {
          await enqueueManaged(ctx, "ok", { checkindate: minutesAfter(ctx, 0).toISOString() });
        },
        processRuns: 1,
      },
      {
        run: async (ctx) => {
          await addSyncBikes(ctx, minutesAfter(ctx, 5), ["ok"]);
        },
        processRuns: 1,
      },
    ],
    assert: [
      expectManagedQueueProcessed(),
      expectSyncProcessed(),
      expectOpenTransactie("ok"),
      expectTransactieCount("ok", 1),
      expectTypeCheckin("ok", "user"),
      expectParked("ok", true),
    ],
  },
  {
    id: "open-visit-takeover",
    label: "Uitcheck neemt een open bezoek zonder externaltransactionid over",
    description:
      "Een open bezoek uit de oude API (geen externaltransactionid) wordt afgesloten door een v4-uitcheck met een nieuw id en dezelfde check-in op de seconde. Er ontstaat geen tweede transactie.",
    writeMethods: ["queue managedtransactions"],
    seed: async (ctx) => {
      await seedOpenVisitWithoutExternalId(ctx, "take", minutesAfter(ctx, 0));
    },
    act: async (ctx) => {
      await enqueueManaged(ctx, "take", {
        checkindate: minutesAfter(ctx, 0).toISOString(),
        checkoutdate: minutesAfter(ctx, 40).toISOString(),
        checkouttype: "user",
        stallingsduur: 40,
        stallingskosten: 0,
      });
    },
    assert: [
      expectManagedQueueProcessed(),
      expectOpenVisitTakenOver("take"),
      expectArchiefCount("take", 1),
      expectParked("take", false),
    ],
  },
  {
    id: "open-visit-several",
    label: "Uitcheck faalt bij meerdere open bezoeken op dezelfde seconde",
    description:
      "Twee open bezoeken zonder externaltransactionid met dezelfde pas en check-in. De v4-uitcheck kiest er geen: de wachtrijrij gaat in fout en beide bezoeken blijven open.",
    writeMethods: ["queue managedtransactions"],
    seed: async (ctx) => {
      await seedOpenVisitWithoutExternalId(ctx, "dup", minutesAfter(ctx, 0));
      await seedOpenVisitWithoutExternalId(ctx, "dup", minutesAfter(ctx, 0));
    },
    act: async (ctx) => {
      await enqueueManaged(ctx, "dup", {
        checkindate: minutesAfter(ctx, 0).toISOString(),
        checkoutdate: minutesAfter(ctx, 40).toISOString(),
        checkouttype: "user",
        stallingsduur: 40,
        stallingskosten: 0,
      });
    },
    assert: [
      expectManagedQueueError(/open transacties zonder externaltransactionid/),
      expectTransactieCount("dup", 2),
      expectOpenCount("dup", 2),
    ],
  },
  {
    id: "open-visit-checkin-new",
    label: "Check-in met nieuw id koppelt niet aan een open bezoek",
    description:
      "Een v4-check-in met een onbekend id en dezelfde check-in als een open bezoek uit de oude API maakt een nieuwe transactie. Alleen een uitcheck neemt een oud bezoek over.",
    writeMethods: ["queue managedtransactions"],
    seed: async (ctx) => {
      await seedOpenVisitWithoutExternalId(ctx, "cin", minutesAfter(ctx, 0));
    },
    act: async (ctx) => {
      await enqueueManaged(ctx, "cin", { checkindate: minutesAfter(ctx, 0).toISOString() });
    },
    assert: [
      expectManagedQueueProcessed(),
      expectTransactieCount("cin", 2),
      expectOpenCount("cin", 2),
    ],
  },
];

export function getScenarioById(id: string): WriteScenario | undefined {
  return WRITE_SCENARIOS.find((s) => s.id === id);
}
