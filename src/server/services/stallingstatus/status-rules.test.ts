import assert from "node:assert/strict";
import test from "node:test";
import {
  amsterdamDay,
  bucketByHour,
  delayStats,
  errorPattern,
  hourStarts,
  percentile,
  queueRowState,
  recentDays,
  rejectedStatusOf,
  stallingStatus,
} from "./status-rules";
import { rejectedCallEntry } from "../fms/fms-rejected-call-log";
import { verloopWindow } from "../../../types/stallingstatus";

const none = { queueErrors: 0, queueWaiting: 0, openWithoutExternalId: 0, occupationMismatch: 0 };

test("no counts is in orde", () => {
  assert.deepEqual(stallingStatus({ counts: none, hasV4Traffic: true, bronBezettingsdata: "FMS" }), {
    status: "in orde",
    reasons: [],
  });
});

test("queue error wins over attention and both reasons are listed", () => {
  const result = stallingStatus({
    counts: { ...none, queueErrors: 2, openWithoutExternalId: 3 },
    hasV4Traffic: true,
    bronBezettingsdata: "FMS",
  });
  assert.equal(result.status, "fout");
  assert.deepEqual(result.reasons, ["2 wachtrijfouten", "3 open zonder externaltransactionid"]);
});

test("waiting rows alone make fout", () => {
  const result = stallingStatus({ counts: { ...none, queueWaiting: 1 }, hasV4Traffic: true, bronBezettingsdata: null });
  assert.equal(result.status, "fout");
  assert.deepEqual(result.reasons, ["1 wacht langer dan 5 min"]);
});

test("open visits without external id only count with v4 traffic", () => {
  const counts = { ...none, openWithoutExternalId: 5 };
  assert.equal(stallingStatus({ counts, hasV4Traffic: false, bronBezettingsdata: "FMS" }).status, "in orde");
  assert.equal(stallingStatus({ counts, hasV4Traffic: true, bronBezettingsdata: "FMS" }).status, "aandacht");
});

test("occupation mismatch only counts for source FMS with v4 traffic", () => {
  const counts = { ...none, occupationMismatch: 1 };
  assert.equal(stallingStatus({ counts, hasV4Traffic: true, bronBezettingsdata: "Lumiguide" }).status, "in orde");
  assert.equal(stallingStatus({ counts, hasV4Traffic: false, bronBezettingsdata: "FMS" }).status, "in orde");
  const result = stallingStatus({ counts, hasV4Traffic: true, bronBezettingsdata: "FMS" });
  assert.equal(result.status, "aandacht");
  assert.deepEqual(result.reasons, ["1 sectie met afwijkende bezetting"]);
});

test("queue row state follows processed", () => {
  assert.equal(queueRowState(0), "wacht");
  assert.equal(queueRowState(1), "verwerkt");
  assert.equal(queueRowState(2), "fout");
});

test("error pattern replaces digits so different passes group", () => {
  assert.equal(
    errorPattern("2 open transacties zonder externaltransactionid voor pas 12345 in stalling 9933_001"),
    errorPattern("3 open transacties zonder externaltransactionid voor pas 777 in stalling 9933_001"),
  );
  assert.equal(errorPattern(null), "(geen melding)");
  assert.equal(errorPattern("Sectie niet gevonden: 9933_001_1"), "Sectie niet gevonden: #_#_#");
});

test("percentile uses the nearest rank", () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(values, 50), 5);
  assert.equal(percentile(values, 95), 10);
  assert.equal(percentile([], 50), null);
});

test("delay stats in seconds", () => {
  assert.deepEqual(delayStats([1000, 3000, 2000]), { count: 3, medianSec: 2, p95Sec: 3, maxSec: 3 });
  assert.deepEqual(delayStats([]), { count: 0, medianSec: null, p95Sec: null, maxSec: null });
});

test("verloop window accepts 4, 12, 24 and 72 hours", () => {
  assert.equal(verloopWindow("4"), 4);
  assert.equal(verloopWindow("12"), 12);
  assert.equal(verloopWindow(72), 72);
  assert.equal(verloopWindow("48"), 24);
  assert.equal(verloopWindow(undefined), 24);
});

test("hour starts end with the current Amsterdam hour", () => {
  const now = new Date("2026-12-14T10:42:00Z"); // 11:42 in Amsterdam
  const starts = hourStarts(now);
  assert.equal(starts.length, 24);
  assert.equal(hourStarts(now, 4).length, 4);
  assert.equal(hourStarts(now, 72).length, 72);
  assert.equal(starts[23]!.toISOString(), "2026-12-14T10:00:00.000Z");
  assert.equal(starts[0]!.toISOString(), "2026-12-13T11:00:00.000Z");
});

test("bucket by hour ignores instants outside the window and honours the offset", () => {
  const starts = hourStarts(new Date("2026-12-14T10:42:00Z"), 2);
  const instants = [
    new Date("2026-12-14T09:10:00Z"),
    new Date("2026-12-14T10:05:00Z"),
    new Date("2026-12-14T10:59:59Z"),
    new Date("2026-12-14T08:59:00Z"),
  ];
  assert.deepEqual(bucketByHour(starts, instants), [1, 2]);
  const weekMs = 7 * 24 * 3_600_000;
  const lastWeek = [new Date(new Date("2026-12-14T09:30:00Z").getTime() - weekMs)];
  assert.deepEqual(bucketByHour(starts, lastWeek, weekMs), [1, 0]);
});

test("amsterdam day and recent days", () => {
  assert.equal(amsterdamDay(new Date("2026-12-13T23:30:00Z")), "2026-12-14");
  assert.deepEqual(recentDays(new Date("2026-12-14T10:00:00Z"), 3), ["2026-12-14", "2026-12-13", "2026-12-12"]);
});

test("rejected status is read from the log text", () => {
  assert.equal(rejectedStatusOf("401 POST managedtransactions: Unauthorized"), 401);
  assert.equal(rejectedStatusOf("iets anders"), null);
});

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

test("rejected write is logged with status, path, message and login but no password", () => {
  const entry = rejectedCallEntry({
    method: "POST",
    path: ["9933", "locations", "9933_001", "managedtransactions"],
    status: 401,
    message: "Unauthorized",
    authorization: basic("wilmar", "geheim"),
  });
  assert.deepEqual(entry, {
    bikeparkID: "9933_001",
    logtekst: "401 POST managedtransactions: Unauthorized",
    login: "wilmar",
  });
  assert.ok(!JSON.stringify(entry).includes("geheim"));
});

test("accepted calls, unknown paths and public read errors are not logged", () => {
  const base = { message: "x", authorization: undefined };
  assert.equal(rejectedCallEntry({ ...base, method: "POST", path: ["9933", "locations", "9933_001"], status: 200 }), null);
  assert.equal(rejectedCallEntry({ ...base, method: "POST", path: ["9933", "locations", "9933_001"], status: 404 }), null);
  assert.equal(rejectedCallEntry({ ...base, method: "POST", path: ["9933"], status: 400 }), null);
  assert.equal(rejectedCallEntry({ ...base, method: "GET", path: ["9933", "locations", "9933_001"], status: 400 }), null);
  assert.equal(rejectedCallEntry({ ...base, method: "OPTIONS", path: ["9933", "locations", "9933_001"], status: 401 }), null);
});

test("protected read with a wrong login and a removed endpoint are logged", () => {
  const read = rejectedCallEntry({
    method: "GET",
    path: ["9933", "locations", "9933_001", "subscriptions"],
    status: 401,
    message: "",
    authorization: undefined,
  });
  assert.deepEqual(read, { bikeparkID: "9933_001", logtekst: "401 GET subscriptions: (geen melding)", login: null });
  const removed = rejectedCallEntry({
    method: "POST",
    path: ["9933", "locations", "9933_001", "sections", "9933_001_1", "transactions"],
    status: 410,
    message: "Dit endpoint is verwijderd in API v4.",
    authorization: basic("op", "pw"),
  });
  assert.equal(removed?.logtekst, "410 POST sections/9933_001_1/transactions: Dit endpoint is verwijderd in API v4.");
});
