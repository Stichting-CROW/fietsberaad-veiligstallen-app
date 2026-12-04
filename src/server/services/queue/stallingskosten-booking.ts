/**
 * Books the stalling fee ColdFusion writes in createStallingstransaction.
 * The visit total is already on transacties.Stallingskosten. This books only the
 * difference against existing fee rows, so a repeated upload does not charge twice.
 */

import { Prisma, PrismaClient } from "~/generated/prisma-client";
import { randomUUID } from "crypto";
import { updateRowsById } from "./batch-sql";
import { paymentMovements } from "./managed-visit-merge";
import { instantToDbDateTime } from "../fms/api-datetime";

const FEE_CODES = ["Stallingstransactie", "Afwaardering in stalling"] as const;
const PAYMENT_CODES = ["betaling in stalling", "restitutie in stalling", "afwaardering in stalling"] as const;
const VAT_PERCENTAGE = 21;

type PrismaDb = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$use" | "$extends" | "$transaction"
>;

export type ManagedFeeVisit = {
  transactionID: number;
  /** Visit total already stored on transacties.Stallingskosten. */
  stallingskosten: number;
  eventDate: Date;
  /** Short stalling id (fietsenstallingen.StallingsID), stored as financialtransactions.bikeparkID. */
  stallingsID: string;
  sectionExternalId: string;
  bikeTypeID: number;
  placeID: bigint | null;
  siteID: string;
  passID: string;
  pastype: string;
  /** False for controle, system, sync, reservation and for client types other than a day visitor. */
  bookMoney?: boolean;
  /** Desired payment total stored on the visit. Omitted means there is no payment to book. */
  amountPaid?: number;
  paymentTypeID?: number | null;
  /** Set when this post moves the visit to another pass. */
  previousPassID?: string | null;
  previousPastype?: string | null;
  /** Payment type of the rows already booked for this visit. */
  previousPaymentTypeID?: number | null;
};

export function moneyDelta(total: number, alreadyBooked: number): number {
  return Math.round((total - alreadyBooked) * 100) / 100;
}

/** First booking keeps the visit time. A later delta is dated when that mutation is booked. */
export function financialTransactionDate(eventDate: Date, mutation: boolean, bookedAt: Date): Date {
  return mutation ? bookedAt : eventDate;
}

/** Inclusive VAT, rounded to cents the way ColdFusion Round() does for this amount. */
export function vatIncluded(amount: number, percentage = VAT_PERCENTAGE): number {
  const raw = amount - amount / (percentage / 100 + 1);
  return Math.round(raw * 100) / 100;
}

/** BikeparkSection.getDisplayName. */
export function sectionDisplayName(input: {
  sectionCount: number;
  sectionTitle: string;
  stallingTitle: string | null;
  stallingType: string | null;
  city: string | null;
  councilName: string | null;
}): string {
  const title = input.stallingTitle ?? "";
  let name: string;
  if (input.sectionCount === 1) {
    name = title;
  } else if (input.stallingType === "fietskluizen") {
    name = `kluis ${input.sectionTitle}`;
  } else {
    name = `sector ${input.sectionTitle}`;
  }
  if (input.sectionCount !== 1 && title.length > 0) {
    name += ` van locatie ${title}`;
  }
  const place = input.city && input.city.length > 0 ? input.city : (input.councilName ?? "");
  return `${name} te ${place}`;
}

function mutationDescription(description: string, mutation: boolean): string {
  if (!mutation) return description.slice(0, 255);
  return `Mutatie op bestaande stallingstransactie: ${description}`.slice(0, 255);
}

/** addSaldoObject description and code for a payment made at the stalling. `delta` is the signed saldo change. */
export function paymentCopy(
  paymentTypeID: number,
  delta: number,
  stallingTitle: string,
  mutation = false
): { code: string; description: string; paidTo: boolean; paidBy: boolean; sourceTarget: boolean } {
  const title = stallingTitle.slice(0, 140);
  if (paymentTypeID === 2) {
    return {
      code: "afwaardering in stalling",
      description: mutationDescription(`Afwaardering door beheerder in ${title}`, mutation),
      paidTo: false,
      paidBy: false,
      sourceTarget: true,
    };
  }
  if (paymentTypeID !== 1) {
    throw new Error(`Ongeldige paymenttypeid ${paymentTypeID}`);
  }
  if (delta < 0) {
    return {
      code: "restitutie in stalling",
      description: mutationDescription(`Uitbetaling in ${title}`, mutation),
      paidTo: false,
      paidBy: true,
      sourceTarget: false,
    };
  }
  return {
    code: "betaling in stalling",
    description: mutationDescription(`Betaling in ${title}`, mutation),
    paidTo: true,
    paidBy: false,
    sourceTarget: false,
  };
}

/** createStallingstransaction description and code. A negative delta lowers a fee already booked. */
export function stallingFeeCopy(
  delta: number,
  bikeTypeName: string,
  stallingType: string | null,
  displayName: string,
  mutation = false
): { code: string; description: string } {
  if (delta < 0) {
    return {
      code: "Afwaardering in stalling",
      description: mutationDescription(`Correctie betaling stalling in ${displayName}`, mutation),
    };
  }
  if (stallingType === "fietskluizen") {
    return {
      code: "Stallingstransactie",
      description: mutationDescription(`Stalling in kluis ${displayName}`, mutation),
    };
  }
  return {
    code: "Stallingstransactie",
    description: mutationDescription(`Stalling ${bikeTypeName.toLowerCase()} in ${displayName}`, mutation),
  };
}

function shortUUID(): string {
  return randomUUID().replace(/-/g, "");
}

function passKey(siteID: string, passID: string, pastype: string): string {
  return `${siteID}\0${passID}\0${pastype}`;
}

/**
 * After the visit row is saved: book the fee and payment differences, set the pass's current cost,
 * and set accounts.saldo to the same total as vw_stallingstegoeden (financial rows plus historischesaldos).
 */
export async function bookManagedVisitFees(db: PrismaDb, visits: ManagedFeeVisit[]): Promise<void> {
  if (visits.length === 0) return;

  const stallingsIDs = [...new Set(visits.map((visit) => visit.stallingsID))];
  const sectionIDs = [...new Set(visits.map((visit) => visit.sectionExternalId))];
  const bikeTypeIDs = [...new Set(visits.map((visit) => visit.bikeTypeID))];
  const transactionIDs = [...new Set(visits.map((visit) => visit.transactionID))];

  const [stallings, sections, bikeTypes, bookedFees, bookedPayments] = await Promise.all([
    db.fietsenstallingen.findMany({
      where: { StallingsID: { in: stallingsIDs } },
      select: {
        StallingsID: true,
        Title: true,
        Plaats: true,
        Type: true,
        ExploitantID: true,
        contacts_fietsenstallingen_SiteIDTocontacts: { select: { CompanyName: true } },
        _count: { select: { fietsenstalling_secties: true } },
      },
    }),
    db.fietsenstalling_sectie.findMany({
      where: { externalId: { in: sectionIDs } },
      select: { externalId: true, titel: true },
    }),
    db.fietstypen.findMany({
      where: { ID: { in: bikeTypeIDs } },
      select: { ID: true, Name: true },
    }),
    db.financialtransactions.groupBy({
      by: ["transactionID"],
      where: { transactionID: { in: transactionIDs }, code: { in: [...FEE_CODES] } },
      _sum: { amount: true },
    }),
    db.financialtransactions.groupBy({
      by: ["transactionID"],
      where: { transactionID: { in: transactionIDs }, code: { in: [...PAYMENT_CODES] } },
      _sum: { amount: true },
    }),
  ]);

  const stallingOf = new Map(
    stallings.filter((row) => row.StallingsID).map((row) => [row.StallingsID as string, row])
  );
  const sectionTitleOf = new Map(sections.map((row) => [row.externalId, row.titel ?? ""]));
  const bikeTypeOf = new Map(bikeTypes.map((row) => [row.ID, row.Name ?? ""]));
  const bookedFeeOf = new Map(
    bookedFees
      .filter((row) => row.transactionID != null)
      .map((row) => [row.transactionID as number, row._sum.amount == null ? 0 : -Number(row._sum.amount)])
  );
  const bookedPaymentOf = new Map(
    bookedPayments
      .filter((row) => row.transactionID != null)
      .map((row) => [row.transactionID as number, row._sum.amount == null ? 0 : Number(row._sum.amount)])
  );

  const passLookups = visits.flatMap((visit) => {
    const keys = [{ SiteID: visit.siteID, PasID: visit.passID, Pastype: visit.pastype }];
    if (visit.previousPassID && visit.previousPastype) {
      keys.push({ SiteID: visit.siteID, PasID: visit.previousPassID, Pastype: visit.previousPastype });
    }
    return keys;
  });
  const passes = await db.accounts_pasids.findMany({
    where: { OR: passLookups },
    select: { ID: true, SiteID: true, PasID: true, Pastype: true, AccountID: true, dateLastCheck: true },
  });
  const passOf = new Map(
    passes
      .filter((pass): pass is typeof pass & { SiteID: string } => pass.SiteID != null)
      .map((pass) => [passKey(pass.SiteID, pass.PasID, pass.Pastype), pass])
  );
  const passAccountIDs = [...new Set(passes.map((pass) => pass.AccountID).filter((id): id is string => !!id))];
  const links = passAccountIDs.length === 0
    ? []
    : await db.gemeenteaccounts.findMany({
        where: { ID: { in: passAccountIDs } },
        select: { ID: true, AccountID: true },
      });
  const topAccountOf = new Map(links.map((link) => [link.ID, link.AccountID]));

  const feeRows: Prisma.financialtransactionsCreateManyInput[] = [];
  const passState = new Map<string, { cost: number; eventDate: Date; storedLastCheck: Date | null }>();
  const touchedAccounts = new Set<string>();

  for (const visit of visits) {
    const pass = passOf.get(passKey(visit.siteID, visit.passID, visit.pastype));
    const stalling = stallingOf.get(visit.stallingsID);
    const accountID = pass?.AccountID ? (topAccountOf.get(pass.AccountID) ?? pass.AccountID) : null;
    if (!pass || !stalling || !accountID) continue;

    const previous = passState.get(pass.ID);
    passState.set(pass.ID, {
      cost: visit.stallingskosten,
      eventDate:
        previous && previous.eventDate.getTime() > visit.eventDate.getTime()
          ? previous.eventDate
          : visit.eventDate,
      storedLastCheck: pass.dateLastCheck,
    });

    if (visit.bookMoney === false) continue;

    const previousPass = visit.previousPassID && visit.previousPastype
      ? passOf.get(passKey(visit.siteID, visit.previousPassID, visit.previousPastype))
      : undefined;
    const previousAccountID = previousPass?.AccountID
      ? (topAccountOf.get(previousPass.AccountID) ?? previousPass.AccountID)
      : null;
    const passChanged = previousPass != null && previousAccountID != null && previousAccountID !== accountID;
    if (visit.previousPassID && !previousAccountID) {
      throw new Error(`Geen account gevonden voor passID ${visit.previousPassID}`);
    }

    const displayName = sectionDisplayName({
      sectionCount: stalling._count.fietsenstalling_secties,
      sectionTitle: sectionTitleOf.get(visit.sectionExternalId) ?? "",
      stallingTitle: stalling.Title,
      stallingType: stalling.Type,
      city: stalling.Plaats,
      councilName: stalling.contacts_fietsenstallingen_SiteIDTocontacts?.CompanyName ?? null,
    });
    const party = stalling.ExploitantID ?? visit.siteID;
    const bookedFee = bookedFeeOf.get(visit.transactionID) ?? 0;
    const bookedPayment = bookedPaymentOf.get(visit.transactionID) ?? 0;
    const mutation = bookedFee !== 0 || bookedPayment !== 0;
    const transactionDate = financialTransactionDate(visit.eventDate, mutation, instantToDbDateTime(new Date()));
    const feeDeltas: { accountID: string; delta: number }[] = passChanged
      ? [
          ...(bookedFee !== 0 ? [{ accountID: previousAccountID as string, delta: moneyDelta(0, bookedFee) }] : []),
          ...(visit.stallingskosten !== 0 ? [{ accountID, delta: visit.stallingskosten }] : []),
        ]
      : [{ accountID, delta: moneyDelta(visit.stallingskosten, bookedFee) }];
    for (const fee of feeDeltas) {
      if (fee.delta === 0) continue;
      const copy = stallingFeeCopy(
        fee.delta,
        bikeTypeOf.get(visit.bikeTypeID) ?? "",
        stalling.Type,
        displayName,
        mutation
      );
      feeRows.push({
        ID: shortUUID(),
        accountID: fee.accountID,
        transactionDate,
        amount: -fee.delta,
        btw: vatIncluded(-fee.delta),
        btwPercentage: VAT_PERCENTAGE,
        status: "ok",
        code: copy.code,
        description: copy.description,
        transactionID: visit.transactionID,
        bikeparkID: visit.stallingsID,
        siteID: visit.siteID,
        sectionID: visit.sectionExternalId.length <= 13 ? visit.sectionExternalId : null,
        sourceSiteID: party,
        targetSiteID: party,
        placeID: visit.placeID,
      });
      touchedAccounts.add(fee.accountID);
    }

    const movements = paymentMovements({
      booked: bookedPayment,
      newTotal: visit.amountPaid ?? 0,
      previousType: visit.previousPaymentTypeID ?? null,
      newType: visit.paymentTypeID ?? 1,
      passChanged,
    });
    const title = stalling.Title ?? "";
    for (const movement of movements) {
      const copy = paymentCopy(movement.paymentTypeID, movement.amount, title, mutation);
      const movementAccount = movement.side === "previous" ? (previousAccountID as string) : accountID;
      feeRows.push({
        ID: shortUUID(),
        accountID: movementAccount,
        transactionDate,
        amount: movement.amount,
        status: "ok",
        code: copy.code,
        description: copy.description,
        transactionID: visit.transactionID,
        bikeparkID: visit.stallingsID,
        siteID: visit.siteID,
        sectionID: visit.sectionExternalId.length <= 13 ? visit.sectionExternalId : null,
        ...(copy.paidTo ? { paidToSiteID: party } : {}),
        ...(copy.paidBy ? { paidBySiteID: party } : {}),
        ...(copy.sourceTarget ? { sourceSiteID: party, targetSiteID: party } : {}),
        placeID: visit.placeID,
      });
      touchedAccounts.add(movementAccount);
    }
  }

  if (feeRows.length > 0) {
    await db.financialtransactions.createMany({ data: feeRows });
  }

  const passUpdates = [...passState.entries()].map(([id, state]) => {
    const newer = state.storedLastCheck == null || state.storedLastCheck.getTime() < state.eventDate.getTime();
    return {
      id,
      set: {
        huidigeStallingskosten: state.cost,
        ...(newer ? { dateLastCheck: state.eventDate } : {}),
      },
    };
  });
  if (passUpdates.length > 0) {
    await updateRowsById(db, "accounts_pasids", "ID", passUpdates);
  }
  if (touchedAccounts.size === 0) return;

  const accountIDs = [...touchedAccounts];
  const saldos = await db.$queryRaw<Array<{ accountID: string; stallingstegoed: unknown }>>(
    Prisma.sql`
      SELECT a.ID AS accountID,
        COALESCE((
          SELECT SUM(ft.amount)
          FROM financialtransactions ft
          WHERE ft.accountID = a.ID
            AND ft.code <> 'overboeking'
            AND ft.status = 'ok'
        ), 0)
        + COALESCE((
          SELECT SUM(h.saldo) FROM historischesaldos h WHERE h.accountID = a.ID
        ), 0) AS stallingstegoed
      FROM accounts a
      WHERE a.ID IN (${Prisma.join(accountIDs)})
    `
  );
  const saldoOf = new Map(saldos.map((row) => [row.accountID, Number(row.stallingstegoed)]));
  await updateRowsById(
    db,
    "accounts",
    "ID",
    accountIDs.map((id) => ({ id, set: { saldo: saldoOf.get(id) ?? 0 } })),
    { dateLastSaldoUpdate: new Date() }
  );
}
