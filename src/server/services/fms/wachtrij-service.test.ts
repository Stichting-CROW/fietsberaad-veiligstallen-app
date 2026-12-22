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

  it("returns the same bike queue id for a resend with milliseconds", async () => {
    const passID = `${passPrefix}M`;
    const bike = { passID, barcode: `${passPrefix}MF`, biketypeID: 1, transactionDate: "2037-06-01T00:00:01.450Z" };
    const first = await addBikeToWachtrij(bikeparkID, bike);
    const second = await addBikeToWachtrij(bikeparkID, bike);
    assert.equal(second.id, first.id);
  });

  it("returns the same bike queue id for concurrent posts with milliseconds past the half second", async () => {
    const passID = `${passPrefix}H`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        addBikeToWachtrij(bikeparkID, {
          passID,
          barcode: `${passPrefix}HF`,
          biketypeID: 1,
          transactionDate: "2037-06-01T00:00:02.750Z",
        })
      )
    );
    assert.equal(new Set(results.map((row) => row.id)).size, 1);
    const rows = await prisma.new_wachtrij_pasids.findMany({ where: { bikeparkID, passID } });
    assert.equal(rows.length, 1);
  });

  it("treats two instants within one second as the same bike registration", async () => {
    const passID = `${passPrefix}W`;
    const bike = { passID, barcode: `${passPrefix}WF`, biketypeID: 1 };
    const first = await addBikeToWachtrij(bikeparkID, { ...bike, transactionDate: "2037-06-01T00:00:03.300Z" });
    const second = await addBikeToWachtrij(bikeparkID, { ...bike, transactionDate: "2037-06-01T00:00:03.700Z" });
    assert.equal(second.id, first.id);
  });

  it("treats the same instant with Z and with an offset as the same bike registration", async () => {
    const passID = `${passPrefix}O`;
    const bike = { passID, barcode: `${passPrefix}OF`, biketypeID: 1 };
    const first = await addBikeToWachtrij(bikeparkID, { ...bike, transactionDate: "2037-06-01T00:00:04Z" });
    const second = await addBikeToWachtrij(bikeparkID, { ...bike, transactionDate: "2037-06-01T02:00:04+02:00" });
    assert.equal(second.id, first.id);
  });

  it("returns the same saldo queue id for a resend with milliseconds", async () => {
    const saldo = { passID: `${passPrefix}SM`, amount: 5, paymentTypeID: 1, transactionDate: "2037-06-01T00:00:05.450Z" };
    const first = await addSaldoToWachtrij(bikeparkID, saldo);
    const second = await addSaldoToWachtrij(bikeparkID, saldo);
    assert.equal(second.id, first.id);
  });

  it("returns the same saldo queue id for concurrent posts with milliseconds past the half second", async () => {
    const passID = `${passPrefix}SH`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        addSaldoToWachtrij(bikeparkID, { passID, amount: 5, paymentTypeID: 1, transactionDate: "2037-06-01T00:00:06.750Z" })
      )
    );
    assert.equal(new Set(results.map((row) => row.id)).size, 1);
    const rows = await prisma.new_wachtrij_betalingen.findMany({ where: { bikeparkID, passID } });
    assert.equal(rows.length, 1);
  });

  it("keeps top-ups in the same second with another amount or payment type as their own rows", async () => {
    const passID = `${passPrefix}SD`;
    const base = { passID, transactionDate: "2037-06-01T00:00:07.000Z" };
    const results = await Promise.all([
      addSaldoToWachtrij(bikeparkID, { ...base, amount: 5, paymentTypeID: 1 }),
      addSaldoToWachtrij(bikeparkID, { ...base, amount: 7, paymentTypeID: 1 }),
      addSaldoToWachtrij(bikeparkID, { ...base, amount: 5, paymentTypeID: 2 }),
    ]);
    assert.equal(new Set(results.map((row) => row.id)).size, 3);
  });

  it("keeps the same top-up from two passes in the same second as their own rows", async () => {
    const base = { amount: 5, paymentTypeID: 1, transactionDate: "2037-06-01T00:00:08.000Z" };
    const [a, b] = await Promise.all([
      addSaldoToWachtrij(bikeparkID, { ...base, passID: `${passPrefix}SA` }),
      addSaldoToWachtrij(bikeparkID, { ...base, passID: `${passPrefix}SB` }),
    ]);
    assert.notEqual(a.id, b.id);
  });
});
