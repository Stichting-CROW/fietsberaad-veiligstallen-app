import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { prisma } from "~/server/db";
import { addManagedTransactionToWachtrij, addSaldoToWachtrij } from "~/server/services/fms/wachtrij-service";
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

const prefix = `WSS${Date.now().toString().slice(-8)}`;
const moment = testMoment();
const at = (minutes: number, ms = 0) => minutesFrom(moment, minutes, ms);
const process = () => processPrefix(prefix);

let sectionID = "";

function checkin(externalID: string, passID: string, minutes: number) {
  return {
    externaltransactionid: externalID,
    idcode: passID,
    idtype: 0,
    checkindate: at(minutes),
    checkintype: "user",
    sectionid: sectionID,
  };
}

function checkout(externalID: string, passID: string, checkinMinutes: number, ms = 0) {
  return {
    ...checkin(externalID, passID, checkinMinutes),
    checkoutdate: at(0, ms),
    checkouttype: "user",
    stallingsduur: -checkinMinutes,
    stallingskosten: 3,
    amountpaid: 3,
    paymenttypeid: 1,
  };
}

describe("same-second processing", () => {
  before(async () => {
    sectionID = await firstSectionID();
  });

  after(async () => {
    await cleanupPrefix(prefix);
    await prisma.$disconnect();
  });

  it("has the ledger unique key with transactionKey and betalingKey, and not the old ones", async () => {
    const rows = await prisma.$queryRawUnsafe<{ Key_name: string; Column_name: string }[]>(
      "SHOW INDEX FROM financialtransactions WHERE Key_name IN ('accountID_2', 'accountID_2_visit', 'accountID_2_source')"
    );
    assert.ok(
      rows.some((row) => row.Key_name === "accountID_2_source" && row.Column_name === "transactionKey"),
      "accountID_2_source mist transactionKey"
    );
    assert.ok(
      rows.some((row) => row.Key_name === "accountID_2_source" && row.Column_name === "betalingKey"),
      "accountID_2_source mist betalingKey"
    );
    assert.ok(
      !rows.some((row) => row.Key_name === "accountID_2" || row.Key_name === "accountID_2_visit"),
      "oude sleutel accountID_2 of accountID_2_visit bestaat nog"
    );
  });

  it("books two paid checkouts of one pass in the same second", async () => {
    const passID = `${prefix}P`;
    const visits = [`${prefix}V1`, `${prefix}V2`];
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, checkin(visits[0]!, passID, -60));
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, checkin(visits[1]!, passID, -50));
    await process();
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, checkout(visits[0]!, passID, -60));
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, checkout(visits[1]!, passID, -50));
    await process();

    const queue = await managedQueueRows(visits);
    assert.deepEqual(queue.filter((row) => row.processed !== PROCESSED_OK), []);
    const txs = await prisma.transacties.findMany({
      where: { ExternalTransactionID: { in: visits } },
      select: { ID: true, Date_checkout: true },
    });
    assert.equal(txs.length, 2);
    assert.ok(txs.every((tx) => tx.Date_checkout != null));
    const ledger = await ledgerForVisits(txs.map((tx) => tx.ID));
    assert.equal(ledger.length, 4);
    assert.equal(feeTotal(ledger), -6);
    assert.equal(paidTotal(ledger), 6);
  });

  it("books a resend of the same checkout, posted together, once", async () => {
    const passID = `${prefix}R`;
    const visit = `${prefix}VR`;
    await addManagedTransactionToWachtrij(bikeparkID, sectionID, checkin(visit, passID, -40));
    await process();
    await Promise.all(
      Array.from({ length: 6 }, () =>
        addManagedTransactionToWachtrij(bikeparkID, sectionID, checkout(visit, passID, -40, 640))
      )
    );
    await process();

    const queue = await managedQueueRows([visit]);
    assert.deepEqual(queue.filter((row) => row.processed !== PROCESSED_OK), []);
    const txs = await prisma.transacties.findMany({ where: { ExternalTransactionID: visit }, select: { ID: true } });
    assert.equal(txs.length, 1);
    const archief = await prisma.transacties_archief.findMany({ where: { ID: txs[0]!.ID } });
    assert.equal(archief.length, 1);
    const ledger = await ledgerForVisits([txs[0]!.ID]);
    assert.equal(feeTotal(ledger), -3);
    assert.equal(paidTotal(ledger), 3);
  });

  it("books two top-ups of one pass with another amount in the same second", async () => {
    const passID = `${prefix}S`;
    const when = at(0, 250);
    await Promise.all([
      addSaldoToWachtrij(bikeparkID, { passID, amount: 2, paymentTypeID: 1, transactionDate: when }),
      addSaldoToWachtrij(bikeparkID, { passID, amount: 3, paymentTypeID: 1, transactionDate: when }),
    ]);
    await process();

    const queue = await prisma.new_wachtrij_betalingen.findMany({ where: { passID }, select: { processed: true, error: true } });
    assert.deepEqual(queue.filter((row) => row.processed !== PROCESSED_OK), []);
    assert.equal(await saldoOf(passID), 5);
  });

  it("books the same top-up on two passes of one account in the same second", async () => {
    const passA = `${prefix}A`;
    const passB = `${prefix}B`;
    await addSaldoToWachtrij(bikeparkID, { passID: passA, amount: 1, paymentTypeID: 1, transactionDate: at(-5) });
    await process();
    const pasA = await prisma.accounts_pasids.findFirst({ where: { PasID: passA } });
    assert.ok(pasA, "pas A niet aangemaakt");
    await prisma.accounts_pasids.create({
      data: { ID: `${prefix}PB`, AccountID: pasA.AccountID, SiteID: pasA.SiteID, PasID: passB, Pastype: pasA.Pastype },
    });

    const when = at(0);
    await Promise.all([
      addSaldoToWachtrij(bikeparkID, { passID: passA, amount: 5, paymentTypeID: 1, transactionDate: when }),
      addSaldoToWachtrij(bikeparkID, { passID: passB, amount: 5, paymentTypeID: 1, transactionDate: when }),
    ]);
    await process();

    const queue = await prisma.new_wachtrij_betalingen.findMany({
      where: { passID: { in: [passA, passB] } },
      select: { passID: true, processed: true, error: true },
    });
    assert.deepEqual(queue.filter((row) => row.processed !== PROCESSED_OK), []);
    assert.equal(await saldoOf(passA), 11);
  });

  it("books a top-up queue row processed twice once", async () => {
    const passID = `${prefix}T2`;
    await addSaldoToWachtrij(bikeparkID, { passID, amount: 4, paymentTypeID: 1, transactionDate: at(-2) });
    await process();
    assert.equal(await saldoOf(passID), 4);
    await prisma.new_wachtrij_betalingen.updateMany({ where: { passID }, data: { processed: 0 } });
    await process();
    const queue = await prisma.new_wachtrij_betalingen.findMany({ where: { passID } });
    assert.equal(queue.length, 1);
    assert.equal(queue[0]?.processed, 2);
    assert.equal(await saldoOf(passID), 4);
  });
});
