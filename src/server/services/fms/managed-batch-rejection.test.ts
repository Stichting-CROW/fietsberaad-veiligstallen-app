import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prepareManagedBatch } from "./fms-v3-write-service";
import { RejectedItemsError } from "./rejected-items";

const valid = {
  externaltransactionid: "WT-OK",
  idcode: "PAS1",
  checkindate: "2026-12-17T16:14:31+01:00",
  checkintype: "user",
};

describe("prepareManagedBatch", () => {
  it("names each rejected transaction and why, and writes nothing", () => {
    assert.throws(
      () =>
        prepareManagedBatch(
          [
            valid,
            { externaltransactionid: "WT-NO-PASS", checkindate: "2026-12-17T16:14:31+01:00", checkintype: "user" },
            { idcode: "PAS2", checkindate: "2026-12-17T16:14:31+01:00", checkintype: "user" },
          ],
          "9933_001_1",
          500
        ),
      (error: unknown) => {
        assert.ok(error instanceof RejectedItemsError);
        assert.match(error.message, /Transactie WT-NO-PASS afgekeurd: idcode is verplicht/);
        assert.match(error.message, /Transactie op positie 3 afgekeurd: externaltransactionid is verplicht/);
        assert.equal(error.rejected.length, 2);
        assert.equal(error.rejected[0]?.index, 2);
        return true;
      }
    );
  });
});
