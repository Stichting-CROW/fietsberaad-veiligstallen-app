/**
 * FMS subscription methods: addSubscription, subscribe.
 * Mirrors ColdFusion BaseFMSService.
 * Writes directly to abonnementen, financialtransactions, accounts (no wachtrij).
 */

import { randomUUID } from "crypto";
import { prisma } from "~/server/db";
import { getBikeparkByExternalID } from "../queue/bikepark-service";
import { councilAccountFor, getBikepassByPassId } from "../queue/account-service";
import { passtype2string } from "./fms-idtypes";
import { refreshAccountSaldos } from "../saldo/stallingstegoed";
import { Prisma, accounts_account_type } from "~/generated/prisma-client";
import { isPrismaUniqueConstraintError } from "~/server/prisma-unique";

function shortUUID(): string {
  return randomUUID().replace(/-/g, "");
}

function parseDate(val: string | undefined): Date {
  if (!val) return new Date();
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return new Date();
  return d;
}

export type AddSubscriptionInput = {
  subscriptiontypeID: number;
  passID?: string;
  /** ColdFusion idtype (0=sleutelhanger, 1=ovchip, 2=cijfercode, …) */
  idtype?: number;
  accountID?: string;
  amount?: number;
  paymentTypeID?: number;
  ingangsdatum?: string;
  afloopdatum?: string;
  transactionDate?: string;
};

/**
 * BaseFMSService.addSubscription ledger: a payment to the subscription type's exploitant,
 * and the matching abonnement row so the account balance nets to zero.
 * A zero cost is not stored (saveFinancialTransaction skips amount 0).
 */
export function subscriptionPurchaseLedger(input: {
  accountID: string;
  amount: number;
  transactionDate: Date;
  siteID: string | null;
  bikeparkID: string;
  subscriptionID: number;
  subscriptiontypeID: number;
  exploitantSiteID: string | null;
  typeName: string | null;
}): Prisma.financialtransactionsCreateManyInput[] {
  if (input.amount === 0) return [];
  const common = {
    accountID: input.accountID,
    transactionDate: input.transactionDate,
    status: "ok",
    siteID: input.siteID,
    bikeparkID: input.bikeparkID,
    subscriptionID: input.subscriptionID,
    subscriptiontypeID: input.subscriptiontypeID,
  };
  const exploitant = input.exploitantSiteID;
  return [
    {
      ...common,
      ID: shortUUID(),
      amount: input.amount,
      description: "Betaling abonnement",
      code: "betaling abonnement exploitant",
      ...(exploitant ? { paidToSiteID: exploitant } : {}),
    },
    {
      ...common,
      ID: shortUUID(),
      amount: -input.amount,
      description: input.typeName ?? "",
      code: "abonnement",
      ...(exploitant ? { sourceSiteID: exploitant, targetSiteID: exploitant } : {}),
    },
  ];
}

/**
 * addSubscription – create new subscription purchased at bikepark.
 * Creates abonnementen, financialtransactions; uses or creates account from passID.
 */
export async function addSubscription(
  bikeparkID: string,
  input: AddSubscriptionInput
): Promise<{ status: number; message: string; id?: number }> {
  const bikepark = await getBikeparkByExternalID(bikeparkID);
  if (!bikepark?.ID || !bikepark?.SiteID) {
    return { status: 0, message: "Unknown bikepark " + bikeparkID };
  }

  const subscriptiontypeID = input.subscriptiontypeID;
  if (!subscriptiontypeID) {
    return { status: 0, message: "subscriptiontypeID required" };
  }

  // Verify subscription type is available for this bikepark
  const link = await prisma.abonnementsvorm_fietsenstalling.findFirst({
    where: {
      SubscriptiontypeID: subscriptiontypeID,
      BikeparkID: bikepark.ID,
    },
  });
  if (!link) {
    return { status: 0, message: "Subscription type not available for this bikepark" };
  }

  const form = await prisma.abonnementsvormen.findUnique({
    where: { ID: subscriptiontypeID },
    select: { naam: true, siteID: true, exploitantSiteID: true },
  });
  if (!form) {
    return { status: 0, message: "Abonnementstype niet gevonden" };
  }

  let accountID = input.accountID;
  let bikepassID: string | null = null;

  if (input.passID) {
    const pastype =
      input.idtype != null ? passtype2string(input.idtype) : "sleutelhanger";
    const bikepass = await getBikepassByPassId(
      prisma,
      input.passID,
      bikepark.SiteID,
      pastype
    );
    accountID = bikepass.topAccountID ?? undefined;
    bikepassID = bikepass.ID;
  } else if (!accountID) {
    // Subscription purchased before pass is linked (subscribe flow).
    accountID = shortUUID();
    await prisma.accounts.create({
      data: {
        ID: accountID,
        saldo: 0,
        account_type: accounts_account_type.SYSTEM,
      },
    });
  }

  if (!accountID) {
    return { status: 0, message: "accountID or passID required" };
  }

  const ingangsdatum = parseDate(input.ingangsdatum ?? input.transactionDate);
  const afloopdatum = parseDate(input.afloopdatum);
  const amount = input.amount ?? 0;

  const abonnementBikeparkID = bikepark.StallingsID ?? bikeparkID;

  const abonnement = await prisma.abonnementen.create({
    data: {
      subscriptiontypeID,
      AccountID: accountID,
      bikepassID,
      bikeparkID: abonnementBikeparkID,
      siteID: bikepark.SiteID,
      exploitantID: bikepark.ExploitantID ?? undefined,
      ingangsdatum,
      afloopdatum,
      prijsInclBtw: amount,
      isActief: true,
      isBetaald: amount <= 0,
      koppelingsdatum: bikepassID ? new Date() : undefined,
    },
  });

  const ledger = subscriptionPurchaseLedger({
    accountID,
    amount,
    transactionDate: ingangsdatum,
    siteID: form.siteID,
    bikeparkID: abonnementBikeparkID,
    subscriptionID: abonnement.ID,
    subscriptiontypeID,
    exploitantSiteID: form.exploitantSiteID,
    typeName: form.naam,
  });
  if (ledger.length > 0) {
    await prisma.financialtransactions.createMany({ data: ledger });
    await refreshAccountSaldos(prisma, [accountID]);
  }

  return { status: 1, message: "Ok", id: abonnement.ID };
}

export type SubscribeInput = {
  subscriptionID: number;
  passID: string;
  /** ColdFusion idtype (0=sleutelhanger, 1=ovchip, 2=cijfercode, …) */
  idtype?: number;
};

type BikeparkScope = { ID: string; StallingsID: string | null };

/** Subscription row this stalling may link: its own bikeparkID, or a website row whose type is offered here. */
function subscriptionAtStallingWhere(id: number, bikepark: BikeparkScope, locationid: string) {
  const storedBikeparkID = bikepark.StallingsID ?? locationid;
  return {
    ID: id,
    OR: [
      { bikeparkID: storedBikeparkID },
      {
        bikeparkID: null,
        abonnementsvormen: {
          abonnementsvorm_fietsenstalling: { some: { BikeparkID: bikepark.ID } },
        },
      },
    ],
  };
}

export type SubscriptionScanPlan =
  | { kind: "subscription"; subscriptionID: number }
  | { kind: "koppelpas"; idtype: 3 | 4; idcode: string };

/**
 * v2 BaseFMSService.subscribe: a barcode that belongs to a subscription links that
 * subscription. A numeric id does the same when it is a subscription at this stalling.
 * Anything else is a temporary pass for koppelpas (`#` is idtype 3, otherwise 4).
 */
export function planSubscriptionScan(
  code: string,
  barcodeSubscriptionId: number | null,
  numericSubscriptionId: number | null
): SubscriptionScanPlan {
  if (barcodeSubscriptionId != null) {
    return { kind: "subscription", subscriptionID: barcodeSubscriptionId };
  }
  if (numericSubscriptionId != null) {
    return { kind: "subscription", subscriptionID: numericSubscriptionId };
  }
  const raw = code.trim();
  if (raw.startsWith("#")) {
    return { kind: "koppelpas", idtype: 3, idcode: raw.slice(1) };
  }
  return { kind: "koppelpas", idtype: 4, idcode: raw };
}

export type SubscriptionScanResolution =
  | { status: 0; message: string }
  | { status: 1; plan: SubscriptionScanPlan };

/** Resolve a scanned penning before linking. A barcode of another stalling is not a temporary pass. */
export async function resolveSubscriptionScan(
  locationid: string,
  code: string
): Promise<SubscriptionScanResolution> {
  const raw = code.trim();
  if (!raw) return { status: 0, message: "barcode required" };

  const bikepark = await getBikeparkByExternalID(locationid);
  if (!bikepark?.ID) return { status: 0, message: "Unknown bikepark " + locationid };

  let barcodeSubscriptionId: number | null = null;
  if (raw.length <= 12) {
    const byBarcode = await prisma.abonnementen.findFirst({
      where: { barcode: raw },
      select: { ID: true },
      orderBy: { ID: "desc" },
    });
    if (byBarcode) {
      const visible = await prisma.abonnementen.findFirst({
        where: subscriptionAtStallingWhere(byBarcode.ID, bikepark, locationid),
        select: { ID: true },
      });
      if (!visible) return { status: 0, message: "Subscription not found" };
      barcodeSubscriptionId = visible.ID;
    }
  }

  let numericSubscriptionId: number | null = null;
  if (barcodeSubscriptionId == null && /^\d+$/.test(raw)) {
    const id = Number(raw);
    if (Number.isSafeInteger(id) && id > 0) {
      const visible = await prisma.abonnementen.findFirst({
        where: subscriptionAtStallingWhere(id, bikepark, locationid),
        select: { ID: true },
      });
      numericSubscriptionId = visible?.ID ?? null;
    }
  }

  return {
    status: 1,
    plan: planSubscriptionScan(raw, barcodeSubscriptionId, numericSubscriptionId),
  };
}

/**
 * subscribe – link key fob (passID) to existing subscription.
 * Creates the pass on the subscription account when it does not exist yet
 * (buy first, hand out fob later). Updates abonnementen.bikepassID.
 */
export async function subscribe(
  bikeparkID: string,
  input: SubscribeInput
): Promise<{ status: number; message: string }> {
  const bikepark = await getBikeparkByExternalID(bikeparkID);
  if (!bikepark?.ID || !bikepark?.SiteID) {
    return { status: 0, message: "Unknown bikepark " + bikeparkID };
  }

  const { subscriptionID, passID } = input;
  if (!subscriptionID || !passID) {
    return { status: 0, message: "subscriptionID and passID required" };
  }

  const abonnement = await prisma.abonnementen.findFirst({
    where: subscriptionAtStallingWhere(subscriptionID, bikepark, bikeparkID),
  });
  if (!abonnement) {
    return { status: 0, message: "Subscription not found" };
  }

  const pastype =
    input.idtype != null ? passtype2string(input.idtype) : "sleutelhanger";

  let bikepass = await prisma.accounts_pasids.findFirst({
    where: {
      PasID: passID,
      SiteID: bikepark.SiteID,
    },
  });

  if (!bikepass) {
    const accountID = abonnement.AccountID;
    if (!accountID) {
      return { status: 0, message: "Subscription has no account to attach pass" };
    }
    try {
      bikepass = await prisma.accounts_pasids.create({
        data: {
          ID: shortUUID(),
          AccountID: await councilAccountFor(prisma, accountID, bikepark.SiteID),
          SiteID: bikepark.SiteID,
          PasID: passID,
          Pastype: pastype,
          dateLastSubscriptionUpdate: new Date(),
        },
      });
    } catch (error) {
      if (!isPrismaUniqueConstraintError(error)) throw error;
      bikepass = await prisma.accounts_pasids.findFirst({
        where: { PasID: passID, SiteID: bikepark.SiteID },
      });
      if (!bikepass) throw error;
    }
  }

  await prisma.$transaction([
    prisma.abonnementen.update({
      where: { ID: subscriptionID },
      data: {
        bikepassID: bikepass.ID,
        koppelingsdatum: new Date(),
      },
    }),
    prisma.accounts_pasids.update({
      where: { ID: bikepass.ID },
      data: { dateLastSubscriptionUpdate: new Date() },
    }),
  ]);

  return { status: 1, message: "Ok" };
}
