import assert from "node:assert/strict";
import test from "node:test";
import { Decimal } from "@prisma/client/runtime/library";
import type { BikeparkBatch, SectionBatch } from "./bikepark-service";
import {
  matchOpenVisit,
  planManagedBatch,
  type ExistingManagedRow,
  type ManagedTransactionInput,
  type OpenVisitWithoutExternalId,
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

/** 2026-12-01 09:00:00 Amsterdam, as stored in DATETIME. */
const CHECKIN_STORED = new Date(Date.UTC(2026, 11, 1, 9, 0, 0));
const CHECKIN_POSTED = "2026-12-01T09:00:00+01:00";

function openVisit(overrides: Partial<OpenVisitWithoutExternalId> = {}): OpenVisitWithoutExternalId {
  return {
    ID: 100,
    FietsenstallingID: "9933_001",
    ExternalTransactionID: null,
    Date_checkin: CHECKIN_STORED,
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

const key = { stallingsID: "9933_001", passID: "PAS-B", checkin: CHECKIN_STORED };

function item(queueID: number, managed: Partial<ManagedTransactionInput>) {
  return {
    queueID,
    input: {
      bikeparkID: "9933_001",
      sectionID: "9933_001_1",
      bikeparks,
      sections,
      managed: {
        externaltransactionid: "V4-1",
        idcode: "PAS-B",
        idtype: 0,
        checkindate: CHECKIN_POSTED,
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
};

test("one open visit with the same stalling, pass and check-in second matches", () => {
  const match = matchOpenVisit([openVisit()], key);
  assert.equal(match.kind, "one");
  assert.equal(match.kind === "one" && match.visit.ID, 100);
});

test("no open visit gives none", () => {
  assert.equal(matchOpenVisit([], key).kind, "none");
});

test("two open visits for the same second give several", () => {
  const match = matchOpenVisit([openVisit(), openVisit({ ID: 101 })], key);
  assert.deepEqual(match, { kind: "several", count: 2 });
});

test("a different second, case, stalling, closed visit or existing id does not match", () => {
  const candidates = [
    openVisit({ ID: 1, Date_checkin: new Date(CHECKIN_STORED.getTime() + 1000) }),
    openVisit({ ID: 2, PasID: "pas-b" }),
    openVisit({ ID: 3, FietsenstallingID: "9933_002" }),
    openVisit({ ID: 4, Date_checkout: new Date(Date.UTC(2026, 11, 1, 10)) }),
    openVisit({ ID: 5, ExternalTransactionID: "OTHER" }),
  ];
  assert.equal(matchOpenVisit(candidates, key).kind, "none");
});

test("a visit claimed earlier in the batch is skipped", () => {
  assert.equal(matchOpenVisit([openVisit()], key, new Set([100])).kind, "none");
});

test("a checkout with an unknown id takes over the open visit", async () => {
  const { planned, failed } = await planManagedBatch([item(1, checkout)], new Set(), [], [openVisit()]);
  assert.deepEqual(failed, []);
  assert.equal(planned[0]!.openVisitID, 100);
  assert.equal(planned[0]!.rowData.ExternalTransactionID, "V4-1");
  assert.ok(planned[0]!.rowData.Date_checkout);
});

test("a check-in with an unknown id does not take over the open visit", async () => {
  const { planned } = await planManagedBatch([item(1, {})], new Set(), [], [openVisit()]);
  assert.equal(planned[0]!.openVisitID, null);
});

test("a known external id keeps its own visit", async () => {
  const stored: ExistingManagedRow = { ...openVisit(), ExternalTransactionID: "V4-1" };
  const { planned } = await planManagedBatch([item(1, checkout)], new Set(), [stored], [openVisit({ ID: 200 })]);
  assert.equal(planned[0]!.openVisitID, null);
});

test("several open visits fail that queue item", async () => {
  const { planned, failed } = await planManagedBatch(
    [item(1, checkout)],
    new Set(),
    [],
    [openVisit(), openVisit({ ID: 101 })]
  );
  assert.equal(planned.length, 0);
  assert.equal(failed.length, 1);
  assert.match(failed[0]!.error, /2 open transacties zonder externaltransactionid voor pas PAS-B/);
});

test("two new ids in one batch do not both take the same open visit", async () => {
  const { planned } = await planManagedBatch(
    [item(1, checkout), item(2, { ...checkout, externaltransactionid: "V4-2" })],
    new Set(),
    [],
    [openVisit()]
  );
  assert.equal(planned[0]!.openVisitID, 100);
  assert.equal(planned[1]!.openVisitID, null);
});

test("a later post with the same id keeps the open visit", async () => {
  const { planned } = await planManagedBatch(
    [item(1, checkout), item(2, { ...checkout, stallingskosten: 2 })],
    new Set(),
    [],
    [openVisit()]
  );
  assert.equal(planned[1]!.openVisitID, 100);
  assert.equal(Number(planned[1]!.rowData.Stallingskosten), 2);
});
