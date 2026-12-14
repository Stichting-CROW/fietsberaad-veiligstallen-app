import assert from "node:assert/strict";
import test from "node:test";
import { subscriptionPurchaseLedger } from "./subscription-service";

const when = new Date("2026-12-04T08:00:00.000Z");

test("a stalling subscription purchase books the payment and the offsetting abonnement", () => {
  const rows = subscriptionPurchaseLedger({
    accountID: "account-1",
    amount: 12.5,
    transactionDate: when,
    siteID: "gemeente-1",
    bikeparkID: "ST001",
    subscriptionID: 4,
    subscriptiontypeID: 9,
    exploitantSiteID: "exploitant-1",
    typeName: "Maand",
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.code, "betaling abonnement exploitant");
  assert.equal(rows[0]?.amount, 12.5);
  assert.equal(rows[0]?.paidToSiteID, "exploitant-1");
  assert.equal(rows[0]?.paidBySiteID, undefined);
  assert.equal(rows[0]?.sourceSiteID, undefined);
  assert.equal(rows[0]?.siteID, "gemeente-1");
  assert.equal(rows[0]?.status, "ok");
  assert.equal(rows[1]?.code, "abonnement");
  assert.equal(rows[1]?.amount, -12.5);
  assert.equal(rows[1]?.description, "Maand");
  assert.equal(rows[1]?.sourceSiteID, "exploitant-1");
  assert.equal(rows[1]?.targetSiteID, "exploitant-1");
  assert.equal(rows[0]?.amount + (rows[1]?.amount ?? 0), 0);
});

test("a free subscription writes no ledger rows", () => {
  const rows = subscriptionPurchaseLedger({
    accountID: "account-1",
    amount: 0,
    transactionDate: when,
    siteID: "gemeente-1",
    bikeparkID: "ST001",
    subscriptionID: 4,
    subscriptiontypeID: 9,
    exploitantSiteID: "exploitant-1",
    typeName: "Maand",
  });
  assert.deepEqual(rows, []);
});
