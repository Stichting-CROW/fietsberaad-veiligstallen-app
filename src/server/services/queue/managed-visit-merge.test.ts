import assert from "node:assert/strict";
import test from "node:test";
import { mergeManagedVisitMoney, paymentMovements, type StoredVisitMoney } from "./managed-visit-merge";

const closed: StoredVisitMoney = {
  pasID: "PAS-1",
  pastype: 0,
  closed: true,
  stallingskosten: 3,
  amountPaid: 3,
  paymentTypeID: 1,
};

const userCheckout = {
  hasCheckout: true,
  stallingskosten: 3,
  amountPaid: 3,
  paymentTypeID: 1,
  pasID: "PAS-1",
  pastype: 0,
  checkoutType: "user",
  clientTypeID: 1,
};

test("a check-in stores no totals and books nothing", () => {
  const merged = mergeManagedVisitMoney(null, {
    ...userCheckout,
    hasCheckout: false,
    stallingskosten: null,
    amountPaid: null,
    paymentTypeID: null,
  });
  assert.equal(merged.hasCheckout, false);
  assert.equal(merged.stallingskosten, 0);
  assert.equal(merged.amountPaid, 0);
  assert.equal(merged.bookMoney, false);
});

test("a paid user checkout books the posted totals", () => {
  const merged = mergeManagedVisitMoney(null, userCheckout);
  assert.equal(merged.bookMoney, true);
  assert.equal(merged.stallingskosten, 3);
  assert.equal(merged.amountPaid, 3);
  assert.equal(merged.paymentTypeID, 1);
});

test("an omitted amount on a closed visit keeps the stored total", () => {
  const merged = mergeManagedVisitMoney(closed, {
    ...userCheckout,
    stallingskosten: null,
    amountPaid: null,
    paymentTypeID: null,
  });
  assert.equal(merged.stallingskosten, 3);
  assert.equal(merged.amountPaid, 3);
  assert.equal(merged.paymentTypeID, 1);
  assert.equal(merged.bookMoney, true);
});

test("an explicit zero is a new total", () => {
  const merged = mergeManagedVisitMoney(closed, { ...userCheckout, stallingskosten: 0, amountPaid: 0 });
  assert.equal(merged.stallingskosten, 0);
  assert.equal(merged.amountPaid, 0);
});

test("a post without checkoutdate keeps a closed visit closed and unbooked", () => {
  const merged = mergeManagedVisitMoney(closed, {
    ...userCheckout,
    hasCheckout: false,
    stallingskosten: null,
    amountPaid: null,
    pasID: "OTHER",
  });
  assert.equal(merged.preserveCheckout, true);
  assert.equal(merged.hasCheckout, true);
  assert.equal(merged.pasID, "PAS-1");
  assert.equal(merged.stallingskosten, 3);
  assert.equal(merged.bookMoney, false);
});

test("a sync checkout does not replace a paid user checkout", () => {
  const merged = mergeManagedVisitMoney(closed, { ...userCheckout, checkoutType: "sync", stallingskosten: 0, amountPaid: 0 });
  assert.equal(merged.bookMoney, false);
  assert.equal(merged.stallingskosten, 3);
  assert.equal(merged.amountPaid, 3);
  assert.equal(merged.pasID, "PAS-1");
});

test("a subscription checkout stores the price and does not book", () => {
  const merged = mergeManagedVisitMoney(null, { ...userCheckout, clientTypeID: 2 });
  assert.equal(merged.bookMoney, false);
  assert.equal(merged.stallingskosten, 3);
});

test("a local subscription checkout stores the price and does not book", () => {
  const merged = mergeManagedVisitMoney(null, { ...userCheckout, clientTypeID: 3 });
  assert.equal(merged.bookMoney, false);
  assert.equal(merged.stallingskosten, 3);
  assert.equal(merged.amountPaid, 3);
});

test("a first checkout without paymenttypeid uses type 1 when an amount was paid", () => {
  const merged = mergeManagedVisitMoney(null, { ...userCheckout, paymentTypeID: null });
  assert.equal(merged.paymentTypeID, 1);
  assert.equal(merged.bookMoney, true);
  assert.equal(merged.amountPaid, 3);
});

test("a first checkout without paymenttypeid and without a payment stores no payment type", () => {
  const merged = mergeManagedVisitMoney(null, { ...userCheckout, paymentTypeID: null, amountPaid: 0 });
  assert.equal(merged.paymentTypeID, null);
  assert.equal(merged.bookMoney, true);
  assert.equal(merged.amountPaid, 0);
});

test("the same payment total books nothing more", () => {
  assert.deepEqual(
    paymentMovements({ booked: 3, newTotal: 3, previousType: 1, newType: 1, passChanged: false }),
    []
  );
});

test("a higher pin books only the extra", () => {
  assert.deepEqual(
    paymentMovements({ booked: 3, newTotal: 4, previousType: 1, newType: 1, passChanged: false }),
    [{ side: "current", paymentTypeID: 1, amount: 1 }]
  );
});

test("a lower pin reverses the difference", () => {
  assert.deepEqual(
    paymentMovements({ booked: 3, newTotal: 1, previousType: 1, newType: 1, passChanged: false }),
    [{ side: "current", paymentTypeID: 1, amount: -2 }]
  );
});

test("a payment type change reverses the old code and books the new total", () => {
  assert.deepEqual(
    paymentMovements({ booked: 3, newTotal: 3, previousType: 1, newType: 2, passChanged: false }),
    [
      { side: "current", paymentTypeID: 1, amount: -3 },
      { side: "current", paymentTypeID: 2, amount: 3 },
    ]
  );
});

test("a pass change reverses the previous pass and charges the new one", () => {
  assert.deepEqual(
    paymentMovements({ booked: 3, newTotal: 3, previousType: 1, newType: 1, passChanged: true }),
    [
      { side: "previous", paymentTypeID: 1, amount: -3 },
      { side: "current", paymentTypeID: 1, amount: 3 },
    ]
  );
});
