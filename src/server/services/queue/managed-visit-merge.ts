/**
 * How a new managed post combines with the visit already stored.
 * Amounts are totals for the externaltransactionid. An omitted amount keeps the
 * stored total. A post without checkoutdate does not reopen a closed visit.
 */

export type StoredVisitMoney = {
  pasID: string;
  pastype: number;
  closed: boolean;
  stallingskosten: number;
  amountPaid: number;
  paymentTypeID: number | null;
};

export type IncomingVisitMoney = {
  hasCheckout: boolean;
  /** Null when the post left the field out. Zero is an explicit total. */
  stallingskosten: number | null;
  amountPaid: number | null;
  paymentTypeID: number | null;
  pasID: string;
  pastype: number;
  checkoutType: string;
  clientTypeID: number;
};

export type MergedVisitMoney = {
  /** The post has no checkoutdate and the visit was already closed. */
  preserveCheckout: boolean;
  hasCheckout: boolean;
  stallingskosten: number;
  amountPaid: number;
  paymentTypeID: number | null;
  pasID: string;
  pastype: number;
  /** User checkout of a day visitor. Other checkout types store a price and do not move saldo. */
  bookMoney: boolean;
};

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function provided(value: number | null): number | null {
  if (value == null || Number.isNaN(value)) return null;
  return roundMoney(value);
}

export function mergeManagedVisitMoney(
  existing: StoredVisitMoney | null,
  incoming: IncomingVisitMoney
): MergedVisitMoney {
  const closed = existing?.closed === true;

  if (!incoming.hasCheckout) {
    if (!closed || !existing) {
      return {
        preserveCheckout: false,
        hasCheckout: false,
        stallingskosten: 0,
        amountPaid: 0,
        paymentTypeID: null,
        pasID: incoming.pasID,
        pastype: incoming.pastype,
        bookMoney: false,
      };
    }
    return {
      preserveCheckout: true,
      hasCheckout: true,
      stallingskosten: roundMoney(existing.stallingskosten),
      amountPaid: roundMoney(existing.amountPaid),
      paymentTypeID: existing.paymentTypeID,
      pasID: existing.pasID,
      pastype: existing.pastype,
      bookMoney: false,
    };
  }

  const bookMoney = incoming.checkoutType === "user" && incoming.clientTypeID === 1;
  if (closed && existing && !bookMoney) {
    return {
      preserveCheckout: false,
      hasCheckout: true,
      stallingskosten: roundMoney(existing.stallingskosten),
      amountPaid: roundMoney(existing.amountPaid),
      paymentTypeID: existing.paymentTypeID,
      pasID: existing.pasID,
      pastype: existing.pastype,
      bookMoney: false,
    };
  }

  const stallingskosten = provided(incoming.stallingskosten) ?? (closed && existing ? roundMoney(existing.stallingskosten) : 0);
  const amountPaid = provided(incoming.amountPaid) ?? (closed && existing ? roundMoney(existing.amountPaid) : 0);
  const paymentTypeID =
    incoming.paymentTypeID ??
    (closed && existing?.paymentTypeID != null ? existing.paymentTypeID : amountPaid !== 0 ? 1 : null);

  return {
    preserveCheckout: false,
    hasCheckout: true,
    stallingskosten,
    amountPaid,
    paymentTypeID,
    pasID: incoming.pasID,
    pastype: incoming.pastype,
    bookMoney,
  };
}

export type PaymentMovement = {
  /** "previous" is the pass already on the visit, used when that pass or payment type changes. */
  side: "previous" | "current";
  paymentTypeID: number;
  /** Signed amount written on financialtransactions. */
  amount: number;
};

/**
 * Payment rows for one visit. `booked` is the net already stored on financialtransactions
 * for this transaction id (sum of amount), not the total column on the visit.
 */
export function paymentMovements(input: {
  booked: number;
  newTotal: number;
  previousType: number | null;
  newType: number;
  passChanged: boolean;
}): PaymentMovement[] {
  const booked = roundMoney(input.booked);
  const newTotal = roundMoney(input.newTotal);
  const typeChanged = input.previousType != null && input.previousType !== input.newType && booked !== 0;
  if (input.passChanged || typeChanged) {
    const movements: PaymentMovement[] = [];
    if (booked !== 0) {
      movements.push({
        side: input.passChanged ? "previous" : "current",
        paymentTypeID: input.previousType ?? 1,
        amount: roundMoney(-booked),
      });
    }
    if (newTotal !== 0) {
      movements.push({ side: "current", paymentTypeID: input.newType, amount: newTotal });
    }
    return movements;
  }
  const delta = roundMoney(newTotal - booked);
  if (delta === 0) return [];
  return [{ side: "current", paymentTypeID: input.newType, amount: delta }];
}
