import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fmsWriteErrorMessage, RejectedItemsError } from "./rejected-items";

describe("RejectedItemsError", () => {
  it("names each rejected transaction and the reason", () => {
    const error = new RejectedItemsError("Transactie", [
      { index: 2, id: "WT1", message: "idcode is verplicht" },
      { index: 4, id: null, message: "externaltransactionid is verplicht" },
    ]);
    assert.equal(
      error.message,
      "Transactie WT1 afgekeurd: idcode is verplicht; Transactie op positie 4 afgekeurd: externaltransactionid is verplicht"
    );
    assert.equal(error.rejected[0]?.id, "WT1");
  });
});

describe("fmsWriteErrorMessage", () => {
  it("keeps a validation message", () => {
    assert.equal(fmsWriteErrorMessage(new Error("checkindate is verplicht")), "checkindate is verplicht");
  });

  it("explains a bike registration that collided on the same second", () => {
    const error = Object.assign(new Error(
      "Invalid `prisma.new_wachtrij_pasids.create()` invocation:\n\nUnique constraint failed on the constraint: `new_wp_uk_transactionDate`"
    ), {
      code: "P2002",
      meta: { modelName: "new_wachtrij_pasids", target: "new_wp_uk_transactionDate" },
    });
    assert.match(fmsWriteErrorMessage(error), /Fietsregistratie afgekeurd: op hetzelfde moment/);
    assert.doesNotMatch(fmsWriteErrorMessage(error), /prisma/);
  });

  it("explains a balance that collided on the same second", () => {
    const error = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
      meta: { modelName: "new_wachtrij_betalingen", target: "new_wb_bikeparkID" },
    });
    assert.match(fmsWriteErrorMessage(error), /Opwaardering afgekeurd/);
  });
});
