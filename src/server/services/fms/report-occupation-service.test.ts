import assert from "node:assert/strict";
import test from "node:test";
import {
  occupationCapacity,
  occupationReportEffect,
  sectionOccupationCapacity,
  snapshotTimestamp,
  writesLiveOccupation,
} from "./report-occupation-service";

test("a Lumiguide report on an FMS stalling does not change the board number", () => {
  assert.equal(writesLiveOccupation("FMS", "Lumiguide"), false);
});

test("a report from the chosen source changes the board number", () => {
  assert.equal(writesLiveOccupation("Lumiguide", "Lumiguide"), true);
  assert.equal(writesLiveOccupation("Lumiguide ", "lumiguide"), true);
});

test("an empty occupation source never changes the board number", () => {
  assert.equal(writesLiveOccupation("", "Lumiguide"), false);
  assert.equal(writesLiveOccupation(null, "Lumiguide"), false);
});

test("the history row keeps the login for the chosen source and for any other login", () => {
  const chosen = occupationReportEffect("FMS", "FMS");
  const other = occupationReportEffect("FMS", "Lumiguide");
  assert.equal(chosen.history, true);
  assert.equal(chosen.live, true);
  assert.equal(chosen.source, "FMS");
  assert.equal(other.history, true);
  assert.equal(other.live, false);
  assert.equal(other.source, "Lumiguide");
});

test("a snapshot keeps the reported second", () => {
  const reported = new Date(Date.UTC(2026, 11, 17, 16, 14, 31, 250));
  assert.equal(snapshotTimestamp(reported).toISOString(), "2026-12-17T16:14:31.000Z");
});

test("occupation capacity is the sum of the section bike-type capacities", () => {
  assert.equal(sectionOccupationCapacity([{ Capaciteit: 40 }, { Capaciteit: 10 }]), 50);
  assert.equal(sectionOccupationCapacity([{ Capaciteit: null }]), 0);
  assert.equal(sectionOccupationCapacity([]), 0);
});

test("a reported capacity is stored, and an omitted capacity uses the section value", () => {
  assert.equal(occupationCapacity(372, 394), 372);
  assert.equal(occupationCapacity(undefined, 394), 394);
});
