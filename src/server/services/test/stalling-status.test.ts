import assert from "node:assert/strict";
import test from "node:test";
import {
  STALLING_STATUS_SCOPE_ALL,
  STALLING_STATUS_SCOPE_ONE,
  archiveVisit,
  assembleStallingStatusRows,
  type StallingStatusPermit,
  type StallingStatusStalling,
} from "./stalling-status";

const utrecht: StallingStatusStalling = {
  id: "stalling-a",
  stallingsId: "99330001",
  title: "Kluis A",
  siteId: "site-utrecht",
  dataOwnerName: "Utrecht",
};

const amsterdam: StallingStatusStalling = {
  id: "stalling-b",
  stallingsId: "99330002",
  title: "Kluis B",
  siteId: "site-amsterdam",
  dataOwnerName: "Amsterdam",
};

test("operators of a gemeente-wide permit and of this stalling are separate lines", () => {
  const permits: StallingStatusPermit[] = [
    {
      operatorId: "op-all",
      operatorName: "Wilmar",
      siteId: "site-utrecht",
      bikeparkId: null,
      permit: "operator",
    },
    {
      operatorId: "op-one",
      operatorName: "NS",
      siteId: "site-utrecht",
      bikeparkId: "stalling-a",
      permit: "dataprovider.type1",
    },
    {
      operatorId: "op-other",
      operatorName: "Andere",
      siteId: "site-amsterdam",
      bikeparkId: "stalling-b",
      permit: "operator",
    },
    {
      operatorId: "op-empty",
      operatorName: "Leeg",
      siteId: "site-utrecht",
      bikeparkId: null,
      permit: "  ",
    },
  ];

  const [row] = assembleStallingStatusRows({
    stallingen: [utrecht],
    parkingByStallingId: new Map(),
    parkingByStallingsId: new Map(),
    parkingCountByStallingId: new Map(),
    financialByStallingsId: new Map(),
    activeSubscriptionsByStallingsId: new Map(),
    permits,
  });

  assert.deepEqual(row?.operators, [
    { name: "NS", scope: STALLING_STATUS_SCOPE_ONE },
    { name: "Wilmar", scope: STALLING_STATUS_SCOPE_ALL },
  ]);
});

test("the later of the live visit and the archive is the last parking transaction", () => {
  const live = new Date(Date.UTC(2026, 0, 2, 10, 0, 0));
  const archived = new Date(Date.UTC(2026, 2, 4, 15, 30, 0));
  const financial = new Date(Date.UTC(2025, 11, 1, 8, 0, 0));

  const rows = assembleStallingStatusRows({
    stallingen: [utrecht, amsterdam],
    parkingByStallingId: new Map([[utrecht.id, live]]),
    parkingByStallingsId: new Map([[utrecht.stallingsId!, archived]]),
    parkingCountByStallingId: new Map([[utrecht.id, 3], [amsterdam.id, 1]]),
    financialByStallingsId: new Map([[utrecht.stallingsId!, financial]]),
    activeSubscriptionsByStallingsId: new Map([[utrecht.stallingsId!, 4]]),
    permits: [],
  });
  const row = rows[0];

  assert.equal(row?.dataOwnerName, "Amsterdam");
  assert.equal(row?.lastParking, null);
  assert.equal(row?.parkingCount, 1);
  assert.equal(row?.activeSubscriptions, 0);
  assert.equal(rows.find((item) => item.stallingId === utrecht.id)?.activeSubscriptions, 4);
  const utrechtRow = assembleStallingStatusRows({
    stallingen: [utrecht],
    parkingByStallingId: new Map([[utrecht.id, live]]),
    parkingByStallingsId: new Map([[utrecht.stallingsId!, archived]]),
    parkingCountByStallingId: new Map([[utrecht.id, 3]]),
    financialByStallingsId: new Map([[utrecht.stallingsId!, financial]]),
    activeSubscriptionsByStallingsId: new Map(),
    permits: [],
  })[0];
  assert.equal(utrechtRow?.lastParking, "2026-03-04 15:30:00");
  assert.equal(utrechtRow?.lastFinancial, "2025-12-01 08:00:00");
  assert.equal(utrechtRow?.parkingCount, 3);
  assert.equal(utrechtRow?.activeSubscriptions, 0);
});

test("archive count adds visits that have no checkout, and a later open check-in stays visible", () => {
  const checkout = new Date(Date.UTC(2025, 8, 17, 7, 20, 44));
  const openCheckin = new Date(Date.UTC(2025, 8, 17, 7, 55, 11));
  const visit = archiveVisit({
    cachedCount: 10,
    openCount: 2,
    latestCheckout: checkout,
    checkoutRowCheckin: new Date(Date.UTC(2025, 8, 16, 18, 28, 44)),
    latestOpenCheckin: openCheckin,
  });

  assert.equal(visit.count, 12);
  assert.equal(visit.checkout?.toISOString(), checkout.toISOString());
  assert.equal(visit.checkin?.toISOString(), openCheckin.toISOString());
  assert.ok(visit.checkin && visit.checkout && visit.checkin > visit.checkout);
});
