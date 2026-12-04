import assert from "node:assert/strict";
import test from "node:test";
import { planSubscriptionScan } from "./subscription-service";

test("a penning barcode links that subscription", () => {
  const plan = planSubscriptionScan("U10164311201", 44, null);
  assert.deepEqual(plan, { kind: "subscription", subscriptionID: 44 });
});

test("a barcode match wins over a numeric reading of the same code", () => {
  const plan = planSubscriptionScan("000000000044", 44, 44);
  assert.deepEqual(plan, { kind: "subscription", subscriptionID: 44 });
});

test("a numeric subscription id links when no barcode row exists", () => {
  const plan = planSubscriptionScan("44", null, 44);
  assert.deepEqual(plan, { kind: "subscription", subscriptionID: 44 });
});

test("an unknown scan is a temporary key fob", () => {
  const plan = planSubscriptionScan("U10164311201", null, null);
  assert.deepEqual(plan, { kind: "koppelpas", idtype: 4, idcode: "U10164311201" });
});

test("a hash prefix is a temporary ov-chip", () => {
  const plan = planSubscriptionScan("#2008", null, null);
  assert.deepEqual(plan, { kind: "koppelpas", idtype: 3, idcode: "2008" });
});
