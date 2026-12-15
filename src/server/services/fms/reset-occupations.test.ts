import assert from "node:assert/strict";
import test from "node:test";
import { queuedVisitDeltas, resetOccupationTargets, stallingenForOccupationReset } from "./reset-occupations";

function bezetting(input: Parameters<typeof resetOccupationTargets>[0], sectionID: string): number | undefined {
  return resetOccupationTargets(input).find((row) => row.sectionID === sectionID)?.bezetting;
}

test("open visits with nothing queued become the board number", () => {
  assert.equal(
    bezetting(
      { openVisits: [{ bikeparkID: "3500_005", sectionID: "A", count: 3 }], queueDeltas: [], knownSections: [] },
      "A"
    ),
    3
  );
});

test("queued check-ins add and queued check-outs subtract", () => {
  assert.equal(
    bezetting(
      {
        openVisits: [{ bikeparkID: "3500_005", sectionID: "A", count: 3 }],
        queueDeltas: [
          { bikeparkID: "3500_005", sectionID: "A", delta: 1 },
          { bikeparkID: "3500_005", sectionID: "A", delta: -2 },
        ],
        knownSections: [],
      },
      "A"
    ),
    2
  );
});

test("more queued check-outs than open visits stay at 0", () => {
  assert.equal(
    bezetting(
      {
        openVisits: [{ bikeparkID: "3500_005", sectionID: "A", count: 1 }],
        queueDeltas: [{ bikeparkID: "3500_005", sectionID: "A", delta: -4 }],
        knownSections: [],
      },
      "A"
    ),
    0
  );
});

test("a section with no open visit becomes 0", () => {
  assert.equal(
    bezetting(
      {
        openVisits: [{ bikeparkID: "3500_005", sectionID: "A", count: 3 }],
        queueDeltas: [],
        knownSections: [
          { bikeparkID: "3500_005", sectionID: "A" },
          { bikeparkID: "3500_005", sectionID: "B" },
        ],
      },
      "B"
    ),
    0
  );
});

test("a stalling set to Lumiguide is not reset", () => {
  const rows = stallingenForOccupationReset([
    { id: "3500_005", bron: "FMS" },
    { id: "3500_004", bron: "Lumiguide" },
    { id: "3500_006", bron: " fms " },
  ]);
  assert.deepEqual(
    rows.map((row) => row.id),
    ["3500_005", "3500_006"]
  );
});

test("an unprocessed open and a later close of the same visit cancel out", () => {
  const deltas = queuedVisitDeltas(null, [
    { sectionID: "A", payload: { sectionid: "A" } },
    { sectionID: "A", payload: { sectionid: "A", checkoutdate: "2026-12-15T10:00:00Z" } },
  ]);
  assert.equal(deltas.get("A") ?? 0, 0);
});

test("an unprocessed close of an open visit subtracts one", () => {
  const deltas = queuedVisitDeltas(
    { checkinSection: "A", checkoutSection: null },
    [{ sectionID: "A", payload: { sectionid: "A", checkoutdate: "2026-12-15T10:00:00Z" } }]
  );
  assert.equal(deltas.get("A"), -1);
});
