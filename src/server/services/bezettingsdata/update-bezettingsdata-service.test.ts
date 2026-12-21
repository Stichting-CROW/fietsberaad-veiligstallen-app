import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateSnapshotsToQuarters,
  fmsHistorySections,
  quarterWindow,
  type OccupationSnapshot,
} from "./update-bezettingsdata-service";

test("a section with check-ins is selected whatever occupation source the stalling uses", () => {
  const rows = fmsHistorySections([{ sectionID: "3500_004_1", bikeparkID: "3500_004" }], []);
  assert.deepEqual(rows, [{ sectionID: "3500_004_1", bikeparkID: "3500_004" }]);
});

test("a section with FMS history and no check-ins in the period stays selected", () => {
  const rows = fmsHistorySections([], [{ sectionID: "3500_016_1", bikeparkID: "3500_016" }]);
  assert.deepEqual(rows, [{ sectionID: "3500_016_1", bikeparkID: "3500_016" }]);
});

test("a section in both lists is selected once", () => {
  const section = { sectionID: "3500_005_1", bikeparkID: "3500_005" };
  assert.deepEqual(fmsHistorySections([section], [section]), [section]);
});

test("an empty section id is left out", () => {
  assert.deepEqual(fmsHistorySections([{ sectionID: "  ", bikeparkID: "3500_005" }], []), []);
});

function snapshot(partial: Partial<OccupationSnapshot> & Pick<OccupationSnapshot, "timestamp" | "occupation">): OccupationSnapshot {
  return {
    checkins: 0,
    checkouts: 0,
    capacity: 40,
    brutoCapacity: 40,
    open: true,
    source: "Lumiguide",
    bikeparkID: "3500_004",
    sectionID: "3500_004_1",
    rawData: null,
    ...partial,
  };
}

test("a snapshot at 10:07 belongs to the quarter 10:00–10:15", () => {
  const window = quarterWindow(new Date(Date.UTC(2026, 11, 17, 10, 7, 31)));
  assert.equal(window.start.toISOString(), "2026-12-17T10:00:00.000Z");
  assert.equal(window.end.toISOString(), "2026-12-17T10:15:00.000Z");
});

test("a snapshot exactly on the quarter hour starts the next quarter", () => {
  const window = quarterWindow(new Date(Date.UTC(2026, 11, 17, 10, 15, 0)));
  assert.equal(window.start.toISOString(), "2026-12-17T10:15:00.000Z");
  assert.equal(window.end.toISOString(), "2026-12-17T10:30:00.000Z");
});

test("snapshots in one quarter keep the last occupation and sum the counts", () => {
  const quarters = aggregateSnapshotsToQuarters([
    snapshot({ timestamp: new Date(Date.UTC(2026, 11, 17, 10, 1, 10)), occupation: 4, checkins: 1 }),
    snapshot({ timestamp: new Date(Date.UTC(2026, 11, 17, 10, 14, 50)), occupation: 7, checkins: 2, checkouts: 1 }),
  ]);
  assert.equal(quarters.length, 1);
  assert.equal(quarters[0]?.timestampStartInterval.toISOString(), "2026-12-17T10:00:00.000Z");
  assert.equal(quarters[0]?.timestamp.toISOString(), "2026-12-17T10:15:00.000Z");
  assert.equal(quarters[0]?.interval, 15);
  assert.equal(quarters[0]?.occupation, 7);
  assert.equal(quarters[0]?.checkins, 3);
  assert.equal(quarters[0]?.checkouts, 1);
});

test("snapshots in different quarters stay separate history rows", () => {
  const quarters = aggregateSnapshotsToQuarters([
    snapshot({ timestamp: new Date(Date.UTC(2026, 11, 17, 10, 14, 0)), occupation: 7 }),
    snapshot({ timestamp: new Date(Date.UTC(2026, 11, 17, 10, 15, 0)), occupation: 8 }),
  ]);
  assert.equal(quarters.length, 2);
});
