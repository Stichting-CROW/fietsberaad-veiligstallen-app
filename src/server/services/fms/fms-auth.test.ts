import assert from "node:assert/strict";
import test from "node:test";
import { hasAnyPermit, permitsForBikepark } from "./fms-auth";

const rows = [
  { permit: "operator", bikeparkID: "3500_004" },
  { permit: "dataprovider.type1", bikeparkID: "3500_005" },
  { permit: "dataprovider.type2, dataprovider.type1", bikeparkID: "3500_006" },
];

test("operator on one stalling does not carry over to another stalling of the same account", () => {
  const permits = permitsForBikepark(rows, "3500_005");
  assert.deepEqual(permits, ["dataprovider.type1"]);
  assert.equal(hasAnyPermit(permits!, "operator"), false);
});

test("the stalling's own permits apply, including a comma-separated list", () => {
  assert.deepEqual(permitsForBikepark(rows, "3500_004"), ["operator"]);
  assert.deepEqual(permitsForBikepark(rows, "3500_006"), ["dataprovider.type2", "dataprovider.type1"]);
});

test("a stalling without a permit row has no access", () => {
  assert.equal(permitsForBikepark(rows, "9933_001"), null);
});

test("a gemeente-wide permit row per stalling applies to that stalling", () => {
  const gemeenteWide = [
    { permit: "operator", bikeparkID: "9933_001" },
    { permit: "operator", bikeparkID: "9933_002" },
  ];
  assert.deepEqual(permitsForBikepark(gemeenteWide, "9933_002"), ["operator"]);
});
