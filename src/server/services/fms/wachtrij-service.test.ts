import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "~/server/db";
import { addBikeToWachtrij, addSaldoToWachtrij } from "./wachtrij-service";

const bikeparkID = "9933_001";
const passPrefix = `WDUP${Date.now().toString().slice(-8)}`;
/** Future second, still inside MySQL TIMESTAMP. The queue processor only takes rows due now. */
const transactionDate = "2037-06-01T00:00:00.000Z";

async function cleanup() {
  await prisma.new_wachtrij_pasids.deleteMany({ where: { passID: { startsWith: passPrefix } } });
  await prisma.new_wachtrij_betalingen.deleteMany({ where: { passID: { startsWith: passPrefix } } });
}

describe("wachtrij duplicate posts", () => {
  after(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it("returns the same bike queue id when the same registration arrives together", async () => {
    const passID = `${passPrefix}B`;
    const barcode = `${passPrefix}F`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        addBikeToWachtrij(bikeparkID, {
          passID,
          barcode,
          biketypeID: 1,
          transactionDate,
        })
      )
    );
    const ids = new Set(results.map((row) => row.id));
    assert.equal(ids.size, 1);
    const rows = await prisma.new_wachtrij_pasids.findMany({
      where: { bikeparkID, passID, barcode },
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.ID, results[0]?.id);
  });

  it("keeps a second bike on the same pass in the same second as its own row", async () => {
    const passID = `${passPrefix}B`;
    const first = await addBikeToWachtrij(bikeparkID, {
      passID,
      barcode: `${passPrefix}F`,
      biketypeID: 1,
      transactionDate,
    });
    const second = await addBikeToWachtrij(bikeparkID, {
      passID,
      barcode: `${passPrefix}G`,
      biketypeID: 1,
      transactionDate,
    });
    assert.notEqual(second.id, first.id);
  });

  it("returns the same saldo queue id when the same top-up arrives together", async () => {
    const passID = `${passPrefix}S`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        addSaldoToWachtrij(bikeparkID, {
          passID,
          amount: 20,
          paymentTypeID: 1,
          transactionDate,
        })
      )
    );
    const ids = new Set(results.map((row) => row.id));
    assert.equal(ids.size, 1);
    const rows = await prisma.new_wachtrij_betalingen.findMany({
      where: { bikeparkID, passID, amount: 20 },
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.ID, results[0]?.id);
  });
});
