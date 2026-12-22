/**
 * Phase 2.2 — HTTP write sequences on testgemeente.
 * Derived from Utrecht Vredenburg (3500_005) CF wachtrij patterns, mapped to v4 twins.
 * POST /api/fms/v4 → new_wachtrij_* / new_bezettingsdata_tmp → processQueues → production tables.
 */

import { prisma } from "~/server/db";
import { passAccountIds, passTopAccountId } from "~/server/services/queue/account-service";
import { processQueuesForPassPrefix } from "~/server/services/queue/processor";
import { processLumiguidePath } from "~/server/services/bezettingsdata/update-bezettingsdata-service";
import {
  fmsHttp,
  occupationHistoryTimestamp,
  occupationSnapshotTimestamp,
  occupationSourceForRun,
  v4LocationPath,
  type ApiWriteScenario,
  type ApiWriteTestContext,
  type AssertionResult,
} from "./api-write-test-scenarios";

const PROCESSED_OK = 1;

function minutesAfter(ctx: ApiWriteTestContext, minutes: number): Date {
  return new Date(ctx.baseTime.getTime() + minutes * 60 * 1000);
}

function extId(ctx: ApiWriteTestContext, suffix: string): string {
  return `${ctx.passPrefix}mt_${suffix}`;
}

/** Snapshot row in new_bezettingsdata_tmp for this run. */
function occTmpWhere(ctx: ApiWriteTestContext) {
  return {
    bikeparkID: ctx.bikeparkID,
    sectionID: ctx.sectionID,
    source: occupationSourceForRun(ctx),
    timestamp: occupationSnapshotTimestamp(ctx.baseTime),
  };
}

/** History row after the 15-minute rollup. */
function occHistoryWhere(ctx: ApiWriteTestContext) {
  return {
    bikeparkID: ctx.bikeparkID,
    sectionID: ctx.sectionID,
    source: occupationSourceForRun(ctx),
    timestamp: occupationHistoryTimestamp(ctx.baseTime),
  };
}

function syncMinDate(ctx: ApiWriteTestContext): Date {
  return new Date(ctx.baseTime.getTime() - 2000);
}

async function processThisRun(ctx: ApiWriteTestContext): Promise<void> {
  await processQueuesForPassPrefix(ctx.passPrefix, {
    bikeparkID: ctx.bikeparkID,
    minTransactionDate: syncMinDate(ctx),
  });
}

async function processUntilSyncDone(ctx: ApiWriteTestContext): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await processThisRun(ctx);
    if (!ctx.createdSyncId) return;
    const row = await prisma.new_wachtrij_sync.findUnique({ where: { ID: ctx.createdSyncId } });
    if (row?.processed === PROCESSED_OK) return;
  }
}

async function requireOk(
  ctx: ApiWriteTestContext,
  method: string,
  path: string,
  body?: unknown
): Promise<Record<string, unknown>> {
  const res = await fmsHttp(ctx, method, path, body);
  if (!res.ok || (res.body.status != null && Number(res.body.status) === 0)) {
    throw new Error(`${method} ${path} failed: ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

async function postBike(ctx: ApiWriteTestContext, suffix: string): Promise<void> {
  await requireOk(
    ctx,
    "POST",
    v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(ctx.pass(suffix))}/bike`),
    { bikeid: `BC_${ctx.runId}_${suffix}`, biketypeid: 1, transactiondate: ctx.baseTime.toISOString() }
  );
}

async function postManaged(
  ctx: ApiWriteTestContext,
  suffix: string,
  fields: Record<string, unknown>
): Promise<void> {
  await requireOk(
    ctx,
    "POST",
    v4LocationPath(ctx, `/sections/${ctx.sectionID}/managedtransactions`),
    {
      managedtransaction: {
        externaltransactionid: extId(ctx, suffix),
        idcode: ctx.pass(suffix),
        idtype: 0,
        checkintype: "user",
        sectionid: ctx.sectionID,
        ...fields,
      },
    }
  );
}

function rememberSyncId(ctx: ApiWriteTestContext, body: Record<string, unknown>): void {
  const id = Number(body.id);
  ctx.createdSyncId = Number.isFinite(id) && id > 0 ? id : undefined;
}

async function postOccupationBikes(
  ctx: ApiWriteTestContext,
  when: Date,
  suffixes: string[],
  managedtransactions?: Record<string, unknown>[]
): Promise<void> {
  const body = await requireOk(ctx, "POST", v4LocationPath(ctx, `/sections/${ctx.sectionID}/occupation`), {
    data: {
      transactiondate: when.toISOString(),
      bikes: suffixes.map((suffix) => ({
        idcode: ctx.pass(suffix),
        idtype: 0,
        transactiondate: when.toISOString(),
      })),
      ...(managedtransactions ? { managedtransactions } : {}),
    },
  });
  rememberSyncId(ctx, body);
}

async function findRunSync(ctx: ApiWriteTestContext) {
  if (ctx.createdSyncId) {
    return prisma.new_wachtrij_sync.findUnique({ where: { ID: ctx.createdSyncId } });
  }
  return prisma.new_wachtrij_sync.findFirst({
    where: { bikeparkID: ctx.bikeparkID, transactionDate: { gte: syncMinDate(ctx) } },
    orderBy: { ID: "desc" },
  });
}

function ok(label: string, pass: boolean, expected: string, actual: string): AssertionResult {
  return { label, ok: pass, expected, actual };
}

async function archiefForExternal(externalTransactionID: string) {
  const txs = await prisma.transacties.findMany({
    where: { ExternalTransactionID: externalTransactionID },
    select: { ID: true },
  });
  if (txs.length === 0) return [];
  return prisma.transacties_archief.findMany({
    where: { ID: { in: txs.map((row) => row.ID) } },
  });
}

async function archiefAssertions(
  ctx: ApiWriteTestContext,
  suffix: string,
  price: number
): Promise<AssertionResult[]> {
  const rows = await archiefForExternal(extId(ctx, suffix));
  const row = rows[0];
  const actualPrice = row ? Number(row.price) : null;
  return [
    ok("transacties_archief één rij", rows.length === 1, "1", String(rows.length)),
    ok(
      "archief location + source + price",
      rows.length === 1 &&
        row?.locationid === ctx.bikeparkID &&
        row?.source === "fms-v4-managed" &&
        actualPrice != null &&
        Math.abs(actualPrice - price) < 0.005,
      `${ctx.bikeparkID} fms-v4-managed ${price.toFixed(2)}`,
      row
        ? `${row.locationid} ${row.source ?? "?"} ${actualPrice?.toFixed(2) ?? "?"}`
        : "geen rij"
    ),
  ];
}

async function latestTx(passID: string) {
  return prisma.transacties.findFirst({
    where: { PasID: passID },
    orderBy: { Date_checkin: "desc" },
  });
}

/** An instant in the base second with milliseconds past the half second. */
function sameSecond(ctx: ApiWriteTestContext): string {
  return new Date(Math.floor(ctx.baseTime.getTime() / 1000) * 1000 + 750).toISOString();
}

/** 12 posts of the same message, at most 6 at a time. */
async function resendSameSecond(ctx: ApiWriteTestContext, path: string, body: unknown): Promise<void> {
  ctx.sameSecondResponses = [];
  for (let wave = 0; wave < 2; wave++) {
    const results = await Promise.all(Array.from({ length: 6 }, () => fmsHttp(ctx, "POST", path, body)));
    for (const res of results) {
      const id = Number(res.body.id);
      ctx.sameSecondResponses.push({
        status: res.status,
        ok: res.ok && Number(res.body.status) === 1,
        id: Number.isFinite(id) && id > 0 ? id : null,
      });
    }
  }
}

function sameSecondAssertions(ctx: ApiWriteTestContext): AssertionResult[] {
  const responses = ctx.sameSecondResponses ?? [];
  const failed = responses.filter((r) => !r.ok);
  const ids = new Set(responses.map((r) => r.id));
  return [
    ok(
      "12 keer HTTP 200 status 1",
      responses.length === 12 && failed.length === 0,
      "12 OK",
      `${responses.length - failed.length} OK, fout: ${failed.map((r) => r.status).join(",") || "geen"}`
    ),
    ok("één wachtrij-id", ids.size === 1 && !ids.has(null), "1 id", [...ids].join(",")),
  ];
}

async function teardownSequence(ctx: ApiWriteTestContext): Promise<void> {
  const prefix = ctx.passPrefix;
  const pasids = await prisma.accounts_pasids.findMany({
    where: { PasID: { startsWith: prefix } },
    select: { AccountID: true },
  });
  const { councilIDs, accountIDs } = await passAccountIds(pasids.map((p) => p.AccountID));
  if (accountIDs.length > 0) {
    await prisma.financialtransactions.deleteMany({ where: { accountID: { in: accountIDs } } });
  }
  const txs = await prisma.transacties.findMany({
    where: { PasID: { startsWith: prefix } },
    select: { ID: true },
  });
  if (txs.length > 0) {
    await prisma.transacties_archief.deleteMany({
      where: { ID: { in: txs.map((row) => row.ID) } },
    });
  }
  await prisma.transacties.deleteMany({ where: { PasID: { startsWith: prefix } } });
  await prisma.accounts_pasids.deleteMany({ where: { PasID: { startsWith: prefix } } });
  if (councilIDs.length > 0) {
    await prisma.gemeenteaccounts.deleteMany({ where: { ID: { in: councilIDs } } });
  }
  if (accountIDs.length > 0) {
    await prisma.accounts.deleteMany({ where: { ID: { in: accountIDs } } });
  }
  await prisma.new_wachtrij_pasids.deleteMany({ where: { passID: { startsWith: prefix } } });
  await prisma.new_wachtrij_betalingen.deleteMany({ where: { passID: { startsWith: prefix } } });
  await prisma.new_wachtrij_managed_transacties.deleteMany({
    where: { externalTransactionID: { startsWith: prefix } },
  });
  await prisma.new_wachtrij_sync.deleteMany({
    where: { bikeparkID: ctx.bikeparkID, transactionDate: { gte: ctx.baseTime } },
  });
  await prisma.bezettingsdata.deleteMany({ where: occHistoryWhere(ctx) });
  await prisma.new_bezettingsdata_tmp.deleteMany({ where: occTmpWhere(ctx) });
  await prisma.barcoderegister.deleteMany({ where: { Barcode: { startsWith: `BC_${ctx.runId}` } } });
}

export const SEQUENCE_WRITE_SCENARIOS: ApiWriteScenario[] = [
  {
    id: "seq-full-visit",
    label: "Full bike visit (register + check-in + check-out)",
    description:
      "POST bike → managed check-in → managed check-out (same externaltransactionid) → resend check-out → processQueues. One transacties_archief row.",
    writeMethods: ["v4 saveBike", "v4 managedtransactions"],
    act: async (ctx) => {
      await postBike(ctx, "visit");
      await processThisRun(ctx);
      await postManaged(ctx, "visit", { checkindate: minutesAfter(ctx, 0).toISOString() });
      await processThisRun(ctx);
      await postManaged(ctx, "visit", {
        checkindate: minutesAfter(ctx, 0).toISOString(),
        checkoutdate: minutesAfter(ctx, 30).toISOString(),
        checkouttype: "user",
        stallingsduur: 30,
        stallingskosten: 1.25,
      });
      await processThisRun(ctx);
      await postManaged(ctx, "visit", {
        checkindate: minutesAfter(ctx, 0).toISOString(),
        checkoutdate: minutesAfter(ctx, 40).toISOString(),
        checkouttype: "user",
        stallingsduur: 40,
        stallingskosten: 2.5,
      });
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const passID = ctx.pass("visit");
      const bikeQ = await prisma.new_wachtrij_pasids.findFirst({
        where: { passID },
        orderBy: { ID: "desc" },
      });
      const mtQ = await prisma.new_wachtrij_managed_transacties.findMany({
        where: { externalTransactionID: extId(ctx, "visit") },
      });
      const tx = await latestTx(passID);
      return [
        ok("new_wachtrij_pasids processed", bikeQ?.processed === PROCESSED_OK, "1", String(bikeQ?.processed ?? "geen rij")),
        ok(
          "new_wachtrij_managed_transacties processed",
          mtQ.length >= 1 && mtQ.every((r) => r.processed === PROCESSED_OK),
          "all processed=1",
          `${mtQ.filter((r) => r.processed === PROCESSED_OK).length}/${mtQ.length}`
        ),
        ok("transacties closed", !!tx?.Date_checkout, "Date_checkout set", tx?.Date_checkout ? "set" : "open/geen rij"),
        ok("Type_checkin", tx?.Type_checkin?.toLowerCase() === "user", "user", tx?.Type_checkin ?? "geen"),
        ok("Type_checkout", tx?.Type_checkout?.toLowerCase() === "user", "user", tx?.Type_checkout ?? "geen"),
        ok(
          "ExternalTransactionID",
          tx?.ExternalTransactionID === extId(ctx, "visit"),
          extId(ctx, "visit"),
          tx?.ExternalTransactionID ?? "geen"
        ),
        ...(await archiefAssertions(ctx, "visit", 2.5)),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-visit-inventory-ok",
    label: "Visit + inventory OK",
    description:
      "Managed check-in, then occupation sync with that pass still in bikes[]. Check-in stays open.",
    writeMethods: ["v4 managedtransactions", "v4 occupationAndSync"],
    act: async (ctx) => {
      await postManaged(ctx, "ok", { checkindate: minutesAfter(ctx, 0).toISOString() });
      await processThisRun(ctx);
      await postOccupationBikes(ctx, minutesAfter(ctx, 5), ["ok"]);
      await processUntilSyncDone(ctx);
    },
    assert: async (ctx) => {
      const passID = ctx.pass("ok");
      const sync = await findRunSync(ctx);
      const tx = await latestTx(passID);
      return [
        ok("new_wachtrij_sync processed", sync?.processed === PROCESSED_OK, "1", String(sync?.processed ?? "geen rij")),
        ok("transacties still open", !!tx && tx.Date_checkout == null, "Date_checkout null", tx?.Date_checkout ? "closed" : tx ? "open" : "geen"),
        ok("Type_checkin", tx?.Type_checkin?.toLowerCase() === "user", "user", tx?.Type_checkin ?? "geen"),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-visit-bike-gone",
    label: "Visit + bike gone (managed checkout on occupation)",
    description:
      "Managed check-in, then occupation with empty bikes and a managed checkout. Expect Type_checkout=controle.",
    writeMethods: ["v4 managedtransactions", "v4 occupationAndSync"],
    act: async (ctx) => {
      await postManaged(ctx, "gone", { checkindate: minutesAfter(ctx, 0).toISOString() });
      await processThisRun(ctx);
      await postOccupationBikes(ctx, minutesAfter(ctx, 5), [], [
        {
          externaltransactionid: extId(ctx, "gone"),
          idcode: ctx.pass("gone"),
          idtype: 0,
          checkindate: minutesAfter(ctx, 0).toISOString(),
          checkintype: "user",
          checkoutdate: minutesAfter(ctx, 5).toISOString(),
          checkouttype: "controle",
          stallingsduur: 5,
          stallingskosten: 0,
          sectionid: ctx.sectionID,
        },
      ]);
      await processUntilSyncDone(ctx);
    },
    assert: async (ctx) => {
      const tx = await latestTx(ctx.pass("gone"));
      return [
        ok("transacties closed", !!tx?.Date_checkout, "Date_checkout set", tx?.Date_checkout ? "set" : "open/geen rij"),
        ok("Type_checkout", tx?.Type_checkout?.toLowerCase() === "controle", "controle", tx?.Type_checkout ?? "geen"),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-sync-only",
    label: "Scanlijst zonder transactie",
    description: "Occupation data.bikes only. The scan list is stored and does not open a transactie.",
    writeMethods: ["v4 occupationAndSync"],
    act: async (ctx) => {
      await postOccupationBikes(ctx, minutesAfter(ctx, 1), ["sync"]);
      await processUntilSyncDone(ctx);
    },
    assert: async (ctx) => {
      const sync = await findRunSync(ctx);
      const tx = await latestTx(ctx.pass("sync"));
      return [
        ok("new_wachtrij_sync processed", sync?.processed === PROCESSED_OK, "1", String(sync?.processed ?? "geen rij")),
        ok("geen transactie uit de scanlijst", tx == null, "geen rij", tx ? "transactie aanwezig" : "geen rij"),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-lumiguide",
    label: "Lumiguide occupation",
    description:
      "POST occupation with data.occupation → new_bezettingsdata_tmp → rollup to bezettingsdata.",
    writeMethods: ["v4 occupation"],
    act: async (ctx) => {
      const res = await fmsHttp(ctx, "POST", v4LocationPath(ctx, `/sections/${ctx.sectionID}/occupation`), {
        data: {
          transactiondate: ctx.baseTime.toISOString(),
          occupation: 12,
          capacity: 40,
          checkins: 0,
          checkouts: 0,
        },
      });
      if (!res.ok || Number(res.body.status) !== 1) {
        throw new Error(`occupation failed: ${JSON.stringify(res.body)}`);
      }
      const tmp = await prisma.new_bezettingsdata_tmp.findFirst({
        where: occTmpWhere(ctx),
        orderBy: { ID: "desc" },
      });
      const tmpId = tmp?.ID ?? Number(res.body.id);
      ctx.createdBezettingTmpId = Number.isFinite(tmpId) && tmpId > 0 ? tmpId : undefined;
      await processLumiguidePath([ctx.bikeparkID]);
    },
    assert: async (ctx) => {
      const row = await prisma.bezettingsdata.findFirst({
        where: occHistoryWhere(ctx),
        orderBy: { ID: "desc" },
      });
      const tmpAfter = await prisma.new_bezettingsdata_tmp.findFirst({
        where: occTmpWhere(ctx),
      });
      return [
        ok(
          "new_bezettingsdata_tmp enqueued",
          ctx.createdBezettingTmpId != null && ctx.createdBezettingTmpId > 0,
          "tmp row before rollup",
          ctx.createdBezettingTmpId ? `id=${ctx.createdBezettingTmpId}` : "geen rij"
        ),
        ok("bezettingsdata rollup", row?.occupation === 12, "occupation=12", row ? `occupation=${row.occupation}` : "geen rij"),
        ok("new_bezettingsdata_tmp consumed", tmpAfter == null, "geen rij na rollup", tmpAfter ? `id=${tmpAfter.ID}` : "geen rij"),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-saldo",
    label: "Saldo top-up",
    description: "Register pass, POST balance, processQueues, assert account saldo.",
    writeMethods: ["v4 saveBike", "v4 addSaldo"],
    act: async (ctx) => {
      await postBike(ctx, "saldo");
      await processThisRun(ctx);
      await requireOk(
        ctx,
        "POST",
        v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(ctx.pass("saldo"))}/balance`),
        {
          amount: 10,
          paymenttypeid: 1,
          transactiondate: minutesAfter(ctx, 1).toISOString(),
        }
      );
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const q = await prisma.new_wachtrij_betalingen.findFirst({
        where: { passID: ctx.pass("saldo") },
        orderBy: { ID: "desc" },
      });
      const pasid = await prisma.accounts_pasids.findFirst({
        where: { PasID: ctx.pass("saldo") },
        select: { AccountID: true },
      });
      const saldoAccountID = await passTopAccountId(prisma, pasid?.AccountID ?? null);
      const acc = saldoAccountID
        ? await prisma.accounts.findUnique({ where: { ID: saldoAccountID }, select: { saldo: true } })
        : null;
      const saldo = acc != null ? Number(acc.saldo ?? 0) : null;
      return [
        ok("new_wachtrij_betalingen processed", q?.processed === PROCESSED_OK, "1", String(q?.processed ?? "geen rij")),
        ok("accounts.saldo", saldo != null && Math.abs(saldo - 10) < 0.005, "10.00", saldo == null ? "geen account" : saldo.toFixed(2)),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-saldo-unknown-pass",
    label: "Saldo top-up of an unregistered pass",
    description:
      "GET balance of a new pass is 0 and creates no row. POST balance, processQueues, GET balance returns the amount on a SYSTEM account.",
    writeMethods: ["v4 addSaldo", "v4 getBalance"],
    act: async (ctx) => {
      const pass = ctx.pass("fresh");
      const before = await fmsHttp(
        ctx,
        "GET",
        v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(pass)}/balance`)
      );
      ctx.unknownPassBalanceBefore = Number(before.body.balance);
      ctx.unknownPassRowsBefore = await prisma.accounts_pasids.count({
        where: { PasID: pass },
      });
      await requireOk(
        ctx,
        "POST",
        v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(pass)}/balance`),
        {
          amount: 10,
          paymenttypeid: 1,
          transactiondate: minutesAfter(ctx, 1).toISOString(),
        }
      );
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const pass = ctx.pass("fresh");
      const after = await fmsHttp(
        ctx,
        "GET",
        v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(pass)}/balance`)
      );
      const balance = Number(after.body.balance);
      const pasid = await prisma.accounts_pasids.findFirst({
        where: { PasID: pass },
        select: { AccountID: true },
      });
      const accountID = await passTopAccountId(prisma, pasid?.AccountID ?? null);
      const acc = accountID
        ? await prisma.accounts.findUnique({
            where: { ID: accountID },
            select: { account_type: true },
          })
        : null;
      return [
        ok("GET balance voor opwaarderen", ctx.unknownPassBalanceBefore === 0, "0", String(ctx.unknownPassBalanceBefore)),
        ok("geen pas voor opwaarderen", ctx.unknownPassRowsBefore === 0, "0", String(ctx.unknownPassRowsBefore)),
        ok("GET balance na verwerking", Number.isFinite(balance) && Math.abs(balance - 10) < 0.005, "10", String(after.body.balance ?? "geen")),
        ok("SYSTEM account", acc?.account_type === "SYSTEM", "SYSTEM", acc?.account_type ?? "geen account"),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-save-bike-visible",
    label: "Linked bike is visible on GET bikes",
    description: "POST bike, processQueues, GET bikes contains the posted bikeid.",
    writeMethods: ["v4 saveBike", "v4 getBikes"],
    act: async (ctx) => {
      await postBike(ctx, "visible");
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const barcode = `BC_${ctx.runId}_visible`;
      const res = await fmsHttp(ctx, "GET", v4LocationPath(ctx, "/bikes"));
      const bikes = Array.isArray(res.body) ? (res.body as { barcode?: string }[]) : [];
      const found = bikes.some((bike) => bike.barcode === barcode);
      return [
        ok("GET bikes bevat de barcode", res.ok && found, barcode, found ? barcode : `${res.status} ${bikes.length} fiets(en)`),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-same-second-bike",
    label: "Dezelfde fietskoppeling 12 keer in één seconde",
    description:
      "12 keer POST bike met dezelfde pas, fiets en transactiondate met milliseconden, maximaal 6 tegelijk. Elke aanroep OK met hetzelfde id, één wachtrijrij, fiets in het register.",
    writeMethods: ["v4 saveBike"],
    act: async (ctx) => {
      await resendSameSecond(
        ctx,
        v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(ctx.pass("ssbike"))}/bike`),
        { bikeid: `BC_${ctx.runId}_ssbike`, biketypeid: 1, transactiondate: sameSecond(ctx) }
      );
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const rows = await prisma.new_wachtrij_pasids.findMany({ where: { passID: ctx.pass("ssbike") } });
      const register = await prisma.barcoderegister.findFirst({ where: { Barcode: `BC_${ctx.runId}_ssbike` } });
      return [
        ...sameSecondAssertions(ctx),
        ok("één rij in new_wachtrij_pasids", rows.length === 1, "1", String(rows.length)),
        ok(
          "verwerkt",
          rows.length === 1 && rows[0]?.processed === PROCESSED_OK,
          "1",
          rows.map((r) => `${r.processed}${r.error ? ` ${r.error.slice(0, 80)}` : ""}`).join(",") || "geen rij"
        ),
        ok("fiets in barcoderegister", !!register, `BC_${ctx.runId}_ssbike`, register ? "aanwezig" : "geen rij"),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-same-second-saldo",
    label: "Dezelfde opwaardering 12 keer in één seconde",
    description:
      "12 keer POST balance met dezelfde pas, hetzelfde bedrag en transactiondate met milliseconden, maximaal 6 tegelijk. Elke aanroep OK met hetzelfde id, saldo één keer omhoog.",
    writeMethods: ["v4 addSaldo"],
    act: async (ctx) => {
      await resendSameSecond(
        ctx,
        v4LocationPath(ctx, `/idcodes/0/${encodeURIComponent(ctx.pass("sssaldo"))}/balance`),
        { amount: 4, paymenttypeid: 1, transactiondate: sameSecond(ctx) }
      );
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const rows = await prisma.new_wachtrij_betalingen.findMany({ where: { passID: ctx.pass("sssaldo") } });
      const pasid = await prisma.accounts_pasids.findFirst({
        where: { PasID: ctx.pass("sssaldo") },
        select: { AccountID: true },
      });
      const accountID = await passTopAccountId(prisma, pasid?.AccountID ?? null);
      const acc = accountID
        ? await prisma.accounts.findUnique({ where: { ID: accountID }, select: { saldo: true } })
        : null;
      const saldo = acc != null ? Number(acc.saldo ?? 0) : null;
      return [
        ...sameSecondAssertions(ctx),
        ok("één rij in new_wachtrij_betalingen", rows.length === 1, "1", String(rows.length)),
        ok("accounts.saldo", saldo != null && Math.abs(saldo - 4) < 0.005, "4.00", saldo == null ? "geen account" : saldo.toFixed(2)),
      ];
    },
    teardown: teardownSequence,
  },
  {
    id: "seq-same-second-checkouts",
    label: "Twee betaalde uitchecks van één pas in dezelfde seconde",
    description:
      "Twee fietsen op één pas ingecheckt, daarna één batch met beide uitchecks op hetzelfde moment, allebei € 3 betaald. Beide bezoeken dicht en in het archief.",
    writeMethods: ["v4 managedtransactions"],
    act: async (ctx) => {
      const passID = ctx.pass("sscheckout");
      const visit = (suffix: string, checkinMinutes: number) => ({
        externaltransactionid: extId(ctx, suffix),
        idcode: passID,
        idtype: 0,
        checkindate: minutesAfter(ctx, checkinMinutes).toISOString(),
        checkintype: "user",
        sectionid: ctx.sectionID,
      });
      const path = v4LocationPath(ctx, `/sections/${ctx.sectionID}/managedtransactions`);
      await requireOk(ctx, "POST", path, { managedtransactions: [visit("ss1", 0), visit("ss2", 5)] });
      await processThisRun(ctx);
      const checkout = { checkoutdate: minutesAfter(ctx, 30).toISOString(), checkouttype: "user", stallingskosten: 3, amountpaid: 3, paymenttypeid: 1 };
      await requireOk(ctx, "POST", path, {
        managedtransactions: [
          { ...visit("ss1", 0), ...checkout, stallingsduur: 30 },
          { ...visit("ss2", 5), ...checkout, stallingsduur: 25 },
        ],
      });
      await processThisRun(ctx);
    },
    assert: async (ctx) => {
      const ids = [extId(ctx, "ss1"), extId(ctx, "ss2")];
      const queue = await prisma.new_wachtrij_managed_transacties.findMany({
        where: { externalTransactionID: { in: ids } },
      });
      const txs = await prisma.transacties.findMany({ where: { ExternalTransactionID: { in: ids } } });
      const archief = txs.length
        ? await prisma.transacties_archief.findMany({ where: { ID: { in: txs.map((t) => t.ID) } } })
        : [];
      return [
        ok(
          "new_wachtrij_managed_transacties processed",
          queue.length === 4 && queue.every((r) => r.processed === PROCESSED_OK),
          "4/4",
          `${queue.filter((r) => r.processed === PROCESSED_OK).length}/${queue.length}`
        ),
        ok("beide bezoeken dicht", txs.length === 2 && txs.every((t) => !!t.Date_checkout), "2 dicht", `${txs.filter((t) => t.Date_checkout).length}/${txs.length}`),
        ok("twee archiefrijen", archief.length === 2, "2", String(archief.length)),
      ];
    },
    teardown: teardownSequence,
  },
];

export function getSequenceWriteScenarioById(id: string): ApiWriteScenario | undefined {
  return SEQUENCE_WRITE_SCENARIOS.find((s) => s.id === id);
}
