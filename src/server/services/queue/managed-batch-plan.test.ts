import assert from "node:assert/strict";
import test from "node:test";
import { Decimal } from "@prisma/client/runtime/library";
import type { BikeparkBatch, SectionBatch } from "./bikepark-service";
import {
  planManagedBatch,
  type ExistingManagedRow,
  type ManagedTransactionInput,
} from "./managed-transaction-service";

const bikeparks: BikeparkBatch = new Map([
  [
    "9933_001",
    {
      ID: "STALLING-1",
      StallingsID: "9933_001",
      SiteID: "SITE-1",
      ZipID: "9933",
      ExploitantID: null,
      dayBeginsAt: null,
      BerekentStallingskosten: true,
      Type: "bewaakt",
      hasUniSectionPrices: false,
      hasUniBikeTypePrices: false,
    },
  ],
]);
const sections: SectionBatch = new Map([
  ["9933_001_1", { sectieId: 1, externalId: "9933_001_1", fietsenstallingsId: "STALLING-1", isKluis: false }],
]);

function item(queueID: number, managed: Partial<ManagedTransactionInput>) {
  return {
    queueID,
    input: {
      bikeparkID: "9933_001",
      sectionID: "9933_001_1",
      bikeparks,
      sections,
      managed: {
        externaltransactionid: "TX-1",
        idcode: "PAS-B",
        idtype: 0,
        checkindate: "2026-12-01T09:00:00+01:00",
        checkintype: "user",
        ...managed,
      },
    },
  };
}

const checkout = {
  checkoutdate: "2026-12-01T11:00:00+01:00",
  checkouttype: "user",
  stallingskosten: 3,
  amountpaid: 3,
};

function stored(overrides: Partial<ExistingManagedRow>): ExistingManagedRow {
  return {
    FietsenstallingID: "9933_001",
    ExternalTransactionID: "TX-1",
    PasID: "PAS-B",
    Pastype: 0,
    Date_checkout: null,
    Type_checkout: null,
    Stallingsduur: null,
    Stallingskosten: new Decimal(0),
    AmountPaid: new Decimal(0),
    PaymentTypeID: null,
    BarcodeFiets_uit: null,
    SectieID_uit: null,
    ClientTypeID: 1,
    BikeTypeID: 1,
    Tariefstaffels: null,
    Reserveringsduur: null,
    ...overrides,
  };
}

test("a later post without checkoutdate keeps a checkout from earlier in the same batch", async () => {
  const { planned, failed } = await planManagedBatch(
    [item(1, checkout), item(2, {})],
    new Set(),
    [stored({})]
  );
  assert.deepEqual(failed, []);
  const last = planned[1]!;
  assert.ok(last.rowData.Date_checkout);
  assert.equal(last.rowData.Type_checkout, "user");
  assert.equal(last.hasCheckout, true);
  assert.ok(last.archief);
  assert.equal(Number(last.rowData.AmountPaid), 3);
  assert.equal(last.parked?.parked, false);
});

test("check-in and checkout in one batch end closed", async () => {
  const { planned } = await planManagedBatch([item(1, {}), item(2, checkout)], new Set(), []);
  const last = planned[1]!;
  assert.ok(last.rowData.Date_checkout);
  assert.equal(Number(last.rowData.Stallingskosten), 3);
});

test("a pass change earlier in the batch is still refunded from the stored pass", async () => {
  const { planned } = await planManagedBatch(
    [item(1, checkout), item(2, checkout)],
    new Set(),
    [stored({ PasID: "PAS-A", Date_checkout: new Date(Date.UTC(2026, 11, 1, 11)), Type_checkout: "user", Stallingskosten: new Decimal(3), AmountPaid: new Decimal(3), PaymentTypeID: 1 })]
  );
  for (const plan of planned) {
    assert.equal(plan.money.previousPassID, "PAS-A");
    assert.equal(plan.money.previousPaymentTypeID, 1);
  }
});
