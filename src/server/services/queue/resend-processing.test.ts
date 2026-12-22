import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { prisma } from "~/server/db";
import {
  addBikeToWachtrij,
  addManagedTransactionToWachtrij,
  addSaldoToWachtrij,
} from "~/server/services/fms/wachtrij-service";
import { reportOccupationData } from "~/server/services/fms/report-occupation-service";
import { addSubscription, subscribe } from "~/server/services/fms/subscription-service";
import {
  PROCESSED_OK,
  TEST_BIKEPARK_ID as bikeparkID,
  cleanupPrefix,
  feeTotal,
  firstSectionID,
  ledgerForVisits,
  managedQueueRows,
  minutesFrom,
  paidTotal,
  processPrefix,
  saldoOf,
  testMoment,
} from "./db-test-helpers";

const prefix = `WRS${Date.now().toString().slice(-8)}`;
const moment = testMoment();
const at = (minutes: number, ms = 0) => minutesFrom(moment, minutes, ms);
const process = () => processPrefix(prefix);

let sectionID = "";
let stallingID = "";
let bronBefore: string | null = null;
const subscriptionIDs: number[] = [];

function visit(externalID: string, passID: string) {
  return {
    externaltransactionid: externalID,
    idcode: passID,
    idtype: 0,
    checkindate: at(-30),
    checkintype: "user",
    sectionid: sectionID,
  };
}

function closed(externalID: string, passID: string = externalID, price = 3) {
  return {
    ...visit(externalID, passID),
    checkoutdate: at(0),
    checkouttype: "user",
    stallingsduur: 30,
    stallingskosten: price,
    amountpaid: price,
    paymenttypeid: 1,
  };
}

async function bezetting(): Promise<number> {
  const row = await prisma.fietsenstalling_sectie.findFirst({
    where: { externalId: sectionID },
    select: { Bezetting: true },
  });
  return row?.Bezetting ?? -1;
}

async function visitRows(externalID: string) {
  return prisma.transacties.findMany({
    where: { ExternalTransactionID: externalID },
    select: { ID: true, Date_checkout: true },
  });
}

describe("resending the same message", () => {
  before(async () => {
    sectionID = await firstSectionID();
    const stalling = await prisma.fietsenstallingen.findFirst({
      where: { StallingsID: bikeparkID },
      select: { ID: true, BronBezettingsdata: true },
    });
    stallingID = stalling!.ID;
    bronBefore = stalling!.BronBezettingsdata ?? null;
    await prisma.fietsenstallingen.update({ where: { ID: stallingID }, data: { BronBezettingsdata: "FMS" } });
  });

  after(async () => {
    await prisma.fietsenstallingen.update({ where: { ID: stallingID }, data: { BronBezettingsdata: bronBefore } });
    for (const id of subscriptionIDs) {
      const sub = await prisma.abonnementen.findUnique({ where: { ID: id }, select: { AccountID: true } });
      await prisma.abonnementen.update({ where: { ID: id }, data: { bikepassID: null } }).catch(() => undefined);
      await prisma.financialtransactions.deleteMany({ where: { subscriptionID: id } });
      await prisma.abonnementen.delete({ where: { ID: id } }).catch(() => undefined);
      await prisma.accounts_pasids.deleteMany({ where: { PasID: { startsWith: prefix } } });
      if (sub?.AccountID) {
        await prisma.gemeenteaccounts.deleteMany({ where: { AccountID: sub.AccountID } }).catch(() => undefined);
        await prisma.accounts.deleteMany({ where: { ID: sub.AccountID, account_type: "SYSTEM" } }).catch(() => undefined);
      }
    }
    await cleanupPrefix(prefix);
    await prisma.$disconnect();
  });

  /** The race shows up in a few percent of rounds, so each test runs many. */
  const ROUNDS = 20;
  const roundID = (round: number) => `${prefix}CI${round}`;

  it("moves the section occupation once for a check-in sent 12 times together", async () => {
    const moves: number[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const before = await bezetting();
      await Promise.all(
        Array.from({ length: 12 }, () =>
          addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(roundID(round), roundID(round)))
        )
      );
      moves.push((await bezetting()) - before);
    }
    await process();
    assert.deepEqual(moves.filter((move) => move !== 1), [], `bezetting per ronde: ${moves.join(",")}`);
    for (let round = 0; round < ROUNDS; round++) {
      assert.equal((await visitRows(roundID(round))).length, 1);
    }
  });

  it("moves the section occupation back once for a checkout sent 12 times together", async () => {
    const moves: number[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const before = await bezetting();
      await Promise.all(
        Array.from({ length: 12 }, () =>
          addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(roundID(round), roundID(round)))
        )
      );
      moves.push((await bezetting()) - before);
    }
    await process();
    assert.deepEqual(moves.filter((move) => move !== -1), [], `bezetting per ronde: ${moves.join(",")}`);
    for (let round = 0; round < ROUNDS; round++) {
      const rows = await visitRows(roundID(round));
      assert.equal(rows.length, 1);
      assert.ok(rows[0]!.Date_checkout);
    }
  });

  it("books a checkout resent after processing once", async () => {
    const externalID = `${prefix}LATE`;
    const passID = `${prefix}LATE`;
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(externalID, passID));
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(externalID, passID));
    await process();
    const saldo = await saldoOf(passID);
    const before = await bezetting();

    await addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(externalID, passID));
    await process();

    assert.deepEqual((await managedQueueRows([externalID])).filter((row) => row.processed !== PROCESSED_OK), []);
    const rows = await visitRows(externalID);
    assert.equal(rows.length, 1);
    assert.equal((await prisma.transacties_archief.findMany({ where: { ID: rows[0]!.ID } })).length, 1);
    const ledger = await ledgerForVisits([rows[0]!.ID]);
    assert.equal(feeTotal(ledger), -3);
    assert.equal(paidTotal(ledger), 3);
    assert.equal(await saldoOf(passID), saldo);
    assert.equal(await bezetting(), before);
  });

  it("books only the difference when a checkout is resent with another price", async () => {
    const externalID = `${prefix}CHG`;
    const passID = `${prefix}CHG`;
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(externalID, passID));
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(externalID, passID, 3));
    await process();
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(externalID, passID, 4.5));
    await process();

    const rows = await visitRows(externalID);
    assert.equal(rows.length, 1);
    const ledger = await ledgerForVisits([rows[0]!.ID]);
    assert.equal(feeTotal(ledger), -4.5);
    assert.equal(paidTotal(ledger), 4.5);
    assert.equal(await saldoOf(passID), 0);
  });

  it("keeps a closed visit closed when its old check-in is resent", async () => {
    const externalID = `${prefix}OLD`;
    const passID = `${prefix}OLD`;
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(externalID, passID));
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(externalID, passID));
    await process();
    const before = await bezetting();

    await addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(externalID, passID));
    assert.equal(await bezetting(), before, "bezetting telt de oude check-in opnieuw");
    await process();

    const rows = await visitRows(externalID);
    assert.equal(rows.length, 1);
    assert.ok(rows[0]!.Date_checkout, "bezoek staat weer open");
    const ledger = await ledgerForVisits([rows[0]!.ID]);
    assert.equal(feeTotal(ledger), -3);
    assert.equal(paidTotal(ledger), 3);
  });

  it("raises the saldo once for a top-up resent after processing", async () => {
    const passID = `${prefix}TOP`;
    const saldo = { passID, amount: 6, paymentTypeID: 1, transactionDate: at(-1) };
    const first = await addSaldoToWachtrij(bikeparkID, saldo);
    await process();
    const again = await addSaldoToWachtrij(bikeparkID, saldo);
    await process();

    assert.equal(again.id, first.id);
    assert.equal(await saldoOf(passID), 6);
  });

  it("creates one pass and account for an unknown pass topped up 6 times together", async () => {
    const passID = `${prefix}NEW`;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        addSaldoToWachtrij(bikeparkID, { passID, amount: 2, paymentTypeID: 1, transactionDate: at(-1) })
      )
    );
    await process();

    assert.equal(await prisma.accounts_pasids.count({ where: { PasID: passID } }), 1);
    assert.equal(await saldoOf(passID), 2);
  });

  it("registers a bike resent after processing once", async () => {
    const passID = `${prefix}BIKE`;
    const bike = { passID, barcode: `${prefix}BIKEF`, biketypeID: 1, transactionDate: at(-1) };
    const first = await addBikeToWachtrij(bikeparkID, bike);
    await process();
    const again = await addBikeToWachtrij(bikeparkID, bike);
    await process();

    assert.equal(again.id, first.id);
    assert.equal(await prisma.barcoderegister.count({ where: { Barcode: bike.barcode } }), 1);
    assert.equal(await prisma.accounts_pasids.count({ where: { PasID: passID } }), 1);
  });

  it("stores one occupation snapshot for the same report sent 6 times together", async () => {
    const source = `${prefix}OCC`.slice(0, 25);
    const timestamp = at(-3, 400);
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        reportOccupationData(bikeparkID, sectionID, { source, timestamp, occupation: 7, capacity: 40 })
      )
    );
    const rows = await prisma.new_bezettingsdata_tmp.findMany({ where: { bikeparkID, sectionID, source } });
    await prisma.new_bezettingsdata_tmp.deleteMany({ where: { bikeparkID, sectionID, source } });

    const rejected = results.flatMap((r) => (r.status === "rejected" ? [String(r.reason).slice(0, 160)] : []));
    assert.deepEqual(rejected, []);
    assert.equal(rows.length, 1);
  });

  it("links one pass when the same subscribe is sent 6 times together", async () => {
    const link = await prisma.abonnementsvorm_fietsenstalling.findFirst({
      where: { BikeparkID: stallingID },
      select: { SubscriptiontypeID: true },
      orderBy: { SubscriptiontypeID: "asc" },
    });
    assert.ok(link, "geen abonnementsvorm voor de teststalling");
    const created = await addSubscription(bikeparkID, {
      subscriptiontypeID: link.SubscriptiontypeID,
      ingangsdatum: at(0),
      amount: 0,
    });
    assert.equal(created.status, 1, created.message);
    subscriptionIDs.push(created.id!);

    const passID = `${prefix}SUB`;
    const results = await Promise.all(
      Array.from({ length: 6 }, () => subscribe(bikeparkID, { subscriptionID: created.id!, passID, idtype: 0 }))
    );

    assert.deepEqual(results.filter((r) => r.status !== 1), []);
    assert.equal(await prisma.accounts_pasids.count({ where: { PasID: passID } }), 1);
  });

  it("books a valid visit and a top-up when another visit in the same run is invalid", async () => {
    const bad = `${prefix}BAD`;
    const good = `${prefix}GOOD`;
    const saldoPass = `${prefix}OKS`;
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(bad, bad));
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, visit(good, good));
    await process();
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, { ...closed(bad), paymenttypeid: 99 });
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, closed(good));
    await addSaldoToWachtrij(bikeparkID, { passID: saldoPass, amount: 8, paymentTypeID: 1, transactionDate: at(-1) });
    await process();

    const queue = await managedQueueRows([bad, good]);
    const dump = queue.map((row) => `${row.processed}:${(row.error ?? "").slice(0, 120)}`).join(" | ");
    assert.ok(
      queue.some((row) => row.processed === 2),
      `geen foutrij: ${dump}`
    );
    const goodRows = await visitRows(good);
    assert.equal(goodRows.length, 1);
    assert.ok(goodRows[0]!.Date_checkout);
    assert.equal(await saldoOf(saldoPass), 8);
  });
});
