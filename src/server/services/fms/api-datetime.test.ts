import assert from "node:assert/strict";
import test from "node:test";
import {
  dbDateTimeToInstant,
  formatApiInstant,
  formatApiOffset,
  instantToDbDateTime,
  parseApiInstant,
  parseRequiredApiInstant,
  wholeSecond,
} from "./api-datetime";
import { applyManagedCheckoutDefaults, validateManagedTransaction } from "../queue/managed-transaction-service";

function utcDigits(stored: Date): string {
  return stored.toISOString().slice(0, 19);
}

test("summer Z and +02:00 store the same Amsterdam clock", () => {
  const fromZ = instantToDbDateTime(parseApiInstant("2026-08-24T08:00:00Z"));
  const fromOffset = instantToDbDateTime(parseApiInstant("2026-08-24T10:00:00+02:00"));
  assert.equal(utcDigits(fromZ), "2026-08-24T10:00:00");
  assert.equal(utcDigits(fromOffset), "2026-08-24T10:00:00");
  assert.equal(formatApiInstant(fromZ), "2026-08-24T08:00:00.000Z");
});

test("winter Z stores the CET clock", () => {
  const stored = instantToDbDateTime(parseApiInstant("2026-01-15T09:00:00Z"));
  assert.equal(utcDigits(stored), "2026-01-15T10:00:00");
  assert.equal(formatApiInstant(stored), "2026-01-15T09:00:00.000Z");
});

test("the spring gap maps the instant onto the clock that exists", () => {
  const stored = instantToDbDateTime(parseApiInstant("2026-03-29T02:30:00+01:00"));
  assert.equal(utcDigits(stored), "2026-03-29T03:30:00");
});

test("the autumn overlap keeps both instants as the same clock and a 60 minute duration", () => {
  const earlier = instantToDbDateTime(parseApiInstant("2026-10-25T02:30:00+02:00"));
  const later = instantToDbDateTime(parseApiInstant("2026-10-25T02:30:00+01:00"));
  assert.equal(utcDigits(earlier), "2026-10-25T02:30:00");
  assert.equal(utcDigits(later), "2026-10-25T02:30:00");
  assert.equal(formatApiInstant(earlier), formatApiInstant(later));

  const managed = applyManagedCheckoutDefaults({
    externaltransactionid: "fold",
    idcode: "p",
    checkindate: "2026-10-25T02:30:00+02:00",
    checkintype: "user",
    checkoutdate: "2026-10-25T02:30:00+01:00",
    checkouttype: "user",
  });
  assert.equal(managed.stallingsduur, 60);
});

test("a missing transactiondate is rejected", () => {
  assert.throws(() => parseRequiredApiInstant(undefined), /verplicht/);
  assert.throws(() => parseRequiredApiInstant(""), /verplicht/);
  assert.equal(
    parseRequiredApiInstant("2026-08-24T08:00:00Z").toISOString(),
    "2026-08-24T08:00:00.000Z"
  );
});

test("a timestamp without a zone is rejected", () => {
  assert.throws(() => parseApiInstant("2026-08-24T10:00:00"), /Z/);
  assert.throws(() => parseApiInstant("2026-08-24 10:00:00"), /Z/);
  assert.throws(
    () =>
      validateManagedTransaction({
        externaltransactionid: "a",
        idcode: "b",
        checkindate: "2026-08-24T10:00:00",
        checkintype: "user",
      }),
    /Z/
  );
});

test("a subscription midnight keeps its civil date in the offset", () => {
  const stored = instantToDbDateTime(parseApiInstant("2026-08-24T00:00:00+02:00"));
  assert.equal(formatApiOffset(stored), "2026-08-24T00:00:00+02:00");
  assert.equal(dbDateTimeToInstant(stored).toISOString(), "2026-08-23T22:00:00.000Z");
});

test("an instant is cut off to the second it falls in, not rounded", () => {
  assert.equal(wholeSecond(parseApiInstant("2026-12-18T07:43:50.999Z")).toISOString(), "2026-12-18T07:43:50.000Z");
  assert.equal(wholeSecond(parseApiInstant("2026-12-18T08:43:50.500+01:00")).toISOString(), "2026-12-18T07:43:50.000Z");
  assert.equal(wholeSecond(parseApiInstant("2026-12-18T07:43:50Z")).toISOString(), "2026-12-18T07:43:50.000Z");
});
