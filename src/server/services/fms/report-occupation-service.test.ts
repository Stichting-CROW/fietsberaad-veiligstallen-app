import assert from "node:assert/strict";
import test from "node:test";
import { occupationReportEffect, writesLiveOccupation } from "./report-occupation-service";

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
