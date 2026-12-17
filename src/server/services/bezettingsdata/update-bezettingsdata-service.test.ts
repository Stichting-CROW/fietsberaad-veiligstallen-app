import assert from "node:assert/strict";
import test from "node:test";
import { fmsHistorySections } from "./update-bezettingsdata-service";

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
