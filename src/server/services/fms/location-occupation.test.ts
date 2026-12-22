import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_LOCATION_OCCUPATION_ITEMS,
  prepareLocationOccupationBatch,
  resolveLocationOccupationForStalling,
  unknownSectionIds,
} from "./location-occupation";

const instant = "2026-12-17T16:14:31+01:00";

describe("prepareLocationOccupationBatch", () => {
  it("keeps section order and occupation fields", () => {
    const prepared = prepareLocationOccupationBatch({
      data: [
        {
          sectionid: "3500_004_1",
          occupation: 89,
          transactiondate: instant,
          capacity: 372,
          checkins: 0,
          checkouts: 0,
          intervalinminutes: 1,
        },
        { sectionID: "3500_004_2", occupation: "12" },
      ],
    });

    assert.deepEqual(
      prepared.map((item) => item.sectionid),
      ["3500_004_1", "3500_004_2"]
    );
    assert.equal(prepared[0]?.data.occupation, 89);
    assert.equal(prepared[0]?.data.capacity, 372);
    assert.equal(prepared[0]?.data.intervalinminutes, 1);
    assert.equal(prepared[0]?.data.sectionid, undefined);
    assert.equal(prepared[1]?.data.occupation, 12);
    assert.equal(prepared[1]?.data.sectionID, undefined);
  });

  it("accepts a bare array", () => {
    const prepared = prepareLocationOccupationBatch([{ sectionid: "3500_004_1", occupation: 1 }]);
    assert.equal(prepared.length, 1);
  });

  it("rejects an empty list", () => {
    assert.throws(
      () => prepareLocationOccupationBatch({ data: [] }),
      /minstens één sectie/
    );
  });

  it("rejects a single-section object", () => {
    assert.throws(
      () => prepareLocationOccupationBatch({ data: { occupation: 1 } }),
      /lijst van secties/
    );
  });

  it("names every rejected section and the reason", () => {
    assert.throws(
      () =>
        prepareLocationOccupationBatch({
          data: [
            { sectionid: "3500_004_1", occupation: 1 },
            { sectionid: "3500_004_2" },
            { occupation: 3 },
          ],
        }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /Sectie 3500_004_2 afgekeurd: occupation is verplicht/);
        assert.match(error.message, /Sectie op positie 3 afgekeurd: sectionid is verplicht/);
        return true;
      }
    );
  });

  it("rejects a missing occupation", () => {
    assert.throws(
      () => prepareLocationOccupationBatch({ data: [{ sectionid: "3500_004_1" }] }),
      /Sectie 3500_004_1 afgekeurd: occupation is verplicht/
    );
  });

  it("rejects a missing sectionid", () => {
    assert.throws(
      () => prepareLocationOccupationBatch({ data: [{ occupation: 1 }] }),
      /Sectie op positie 1 afgekeurd: sectionid is verplicht/
    );
  });

  it("rejects a duplicate section before any later item is accepted", () => {
    assert.throws(
      () =>
        prepareLocationOccupationBatch({
          data: [
            { sectionid: "3500_004_1", occupation: 1 },
            { sectionid: "3500_004_2", occupation: 2 },
            { sectionid: "3500_004_1", occupation: 3 },
          ],
        }),
      /Sectie 3500_004_1 afgekeurd: sectie 3500_004_1 komt twee keer voor/
    );
  });

  it("rejects bikes and managed transactions", () => {
    assert.throws(
      () =>
        prepareLocationOccupationBatch({
          data: [{ sectionid: "3500_004_1", occupation: 1, bikes: [] }],
        }),
      /aanroep per sectie/
    );
    assert.throws(
      () =>
        prepareLocationOccupationBatch({
          data: [{ sectionid: "3500_004_1", occupation: 1, managedtransactions: [] }],
        }),
      /aanroep per sectie/
    );
  });

  it("rejects a timestamp without Z or offset", () => {
    assert.throws(
      () =>
        prepareLocationOccupationBatch({
          data: [
            { sectionid: "3500_004_1", occupation: 1, transactiondate: "2026-12-17T16:14:31" },
          ],
        }),
      /Sectie 3500_004_1 afgekeurd: transactiondate: Tijdstip moet eindigen op Z of een offset/
    );
  });

  it("rejects a non-positive interval", () => {
    assert.throws(
      () =>
        prepareLocationOccupationBatch({
          data: [{ sectionid: "3500_004_1", occupation: 1, intervalinminutes: 0 }],
        }),
      /Sectie 3500_004_1 afgekeurd: intervalinminutes moet een geheel getal vanaf 1 zijn/
    );
  });

  it("rejects more than the maximum", () => {
    const data = Array.from({ length: MAX_LOCATION_OCCUPATION_ITEMS + 1 }, (_, index) => ({
      sectionid: `3500_004_${index}`,
      occupation: 1,
    }));
    assert.throws(() => prepareLocationOccupationBatch({ data }), /max 100 secties/);
  });
});

describe("unknownSectionIds", () => {
  it("returns every section that is not on this stalling", () => {
    assert.deepEqual(unknownSectionIds(["3500_004_1", "9999_001_1"], ["3500_004_1"]), [
      "9999_001_1",
    ]);
  });

  it("returns nothing when every section belongs to the stalling", () => {
    assert.deepEqual(unknownSectionIds(["3500_004_1", "3500_004_2"], ["3500_004_2", "3500_004_1"]), []);
  });
});

describe("resolveLocationOccupationForStalling", () => {
  it("accepts a successful list of two real sections and keeps their order", () => {
    const prepared = resolveLocationOccupationForStalling(
      "9933_008",
      {
        data: [
          {
            sectionid: "9933_008_1",
            occupation: 12,
            transactiondate: instant,
            capacity: 50,
            checkins: 0,
            checkouts: 0,
          },
          {
            sectionid: "9933_008_2",
            occupation: 3,
            transactiondate: instant,
            capacity: 5,
            checkins: 1,
            checkouts: 0,
          },
        ],
      },
      ["9933_008_1", "9933_008_2", "9933_008_3"]
    );

    assert.deepEqual(
      prepared.map((item) => item.sectionid),
      ["9933_008_1", "9933_008_2"]
    );
    assert.equal(prepared[0]?.data.occupation, 12);
    assert.equal(prepared[1]?.data.occupation, 3);
    assert.equal(prepared[1]?.data.capacity, 5);
  });

  it("refuses the whole list when one of the two sections is not on this stalling", () => {
    assert.throws(
      () =>
        resolveLocationOccupationForStalling(
          "9933_008",
          {
            data: [
              { sectionid: "9933_008_1", occupation: 1 },
              { sectionid: "9933_001_1", occupation: 1 },
            ],
          },
          ["9933_008_1", "9933_008_2"]
        ),
      /Sectie 9933_001_1 afgekeurd: onbekend voor stalling 9933_008/
    );
  });
});
