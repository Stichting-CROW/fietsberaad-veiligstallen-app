import assert from "node:assert/strict";
import test from "node:test";
import { projectOpenExternalIds, type QueuedManaged, type StoredVisit } from "./open-transaction-ids";

const section = "9933_001_1";

function open(id: string, sectionid = section): StoredVisit {
  return { externaltransactionid: id, sectionid, closed: false };
}

function closed(id: string, sectionid = section): StoredVisit {
  return { externaltransactionid: id, sectionid, closed: true };
}

function queue(id: string, hasCheckout: boolean, sectionid = section): QueuedManaged {
  return { externaltransactionid: id, sectionid, hasCheckout };
}

test("returns external ids open in this section", () => {
  const ids = projectOpenExternalIds([open("b"), open("a"), open("c", "other")], [], section);
  assert.deepEqual(ids, ["a", "b"]);
});

test("a queued checkout drops the id and a queued check-in adds it", () => {
  const ids = projectOpenExternalIds(
    [open("stay"), open("gone")],
    [queue("gone", true), queue("new", false)],
    section
  );
  assert.deepEqual(ids, ["new", "stay"]);
});

test("a checkout already in this request is not listed", () => {
  const ids = projectOpenExternalIds([], [queue("just-in", false), queue("just-in", true)], section);
  assert.deepEqual(ids, []);
});

test("a later message without a checkout does not reopen a closed visit", () => {
  const fromStore = projectOpenExternalIds(
    [closed("done")],
    [queue("done", false)],
    section
  );
  const fromQueue = projectOpenExternalIds(
    [],
    [queue("done", true), queue("done", false)],
    section
  );
  assert.deepEqual(fromStore, []);
  assert.deepEqual(fromQueue, []);
});

test("a check-in that moves the visit follows the new section", () => {
  const here = projectOpenExternalIds([open("move")], [queue("move", false, "other")], section);
  const there = projectOpenExternalIds([open("move")], [queue("move", false, "other")], "other");
  assert.deepEqual(here, []);
  assert.deepEqual(there, ["move"]);
});

test("a message without a section is ignored", () => {
  const ids = projectOpenExternalIds([open("stay")], [queue("stay", true, "  "), queue("", false)], section);
  assert.deepEqual(ids, ["stay"]);
});
