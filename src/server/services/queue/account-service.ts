/**
 * Account and bikepass operations for queue processor.
 * Mirrors ColdFusion: getBikepassByPassId, addSaldoObject.
 */

import { PrismaClient } from "@prisma/client";
import { randomUUID } from "crypto";
import { prisma as defaultPrisma } from "~/server/db";
import { updateRowsById } from "./batch-sql";
import { passtype2string } from "../fms/fms-idtypes";
import { ledgerPartyId, paymentCopy } from "./stallingskosten-booking";
import { refreshAccountSaldos } from "../saldo/stallingstegoed";

/** UUID without hyphens (32 chars) for VarChar(35) columns. */
function shortUUID(): string {
  return randomUUID().replace(/-/g, "");
}

type Prisma = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$use" | "$extends" | "$transaction"
>;

export type BikepassInfo = {
  ID: string;
  /** gemeenteaccounts.ID (ColdFusion CouncilAccount), as stored in accounts_pasids.AccountID. */
  AccountID: string | null;
  /** accounts.ID behind the pass (BikePass.getTopAccount); use this for saldo and financialtransactions. */
  topAccountID: string | null;
  SiteID: string | null;
  PasID: string;
  Pastype: string;
  barcodeFiets: string | null;
  huidigeFietsenstallingId: string | null;
  huidigeSectieId: string | null;
};

/**
 * accounts_pasids.AccountID holds gemeenteaccounts.ID in ColdFusion data. Older rows written by Next.js
 * hold accounts.ID directly, so an ID without a council account is taken as the account itself.
 */
export async function passTopAccountId(prisma: Prisma, passAccountID: string | null): Promise<string | null> {
  if (!passAccountID) return null;
  const link = await prisma.gemeenteaccounts.findUnique({
    where: { ID: passAccountID },
    select: { AccountID: true },
  });
  return link?.AccountID ?? passAccountID;
}

/** Splits pass AccountIDs into gemeenteaccounts IDs and the accounts IDs behind them (test teardown). */
export async function passAccountIds(
  passAccountIDs: Array<string | null>,
  prisma: Prisma = defaultPrisma
): Promise<{ councilIDs: string[]; accountIDs: string[] }> {
  const ids = [...new Set(passAccountIDs.filter((id): id is string => !!id))];
  if (ids.length === 0) return { councilIDs: [], accountIDs: [] };
  const links: Array<{ ID: string; AccountID: string }> = await prisma.gemeenteaccounts.findMany({
    where: { ID: { in: ids } },
    select: { ID: true, AccountID: true },
  });
  const linked = new Map<string, string>(links.map((l) => [l.ID, l.AccountID]));
  return {
    councilIDs: [...linked.keys()],
    accountIDs: [...new Set(ids.map((id) => linked.get(id) ?? id))],
  };
}

/** BikeparkAccount.getCouncilAccountByCouncil: find or create the account's gemeenteaccounts row. */
export async function councilAccountFor(prisma: Prisma, accountID: string, siteID: string): Promise<string> {
  const where = { AccountID: accountID, SiteID: siteID };
  const existing = await prisma.gemeenteaccounts.findFirst({ where, select: { ID: true } });
  if (existing) return existing.ID;
  const id = shortUUID();
  try {
    await prisma.gemeenteaccounts.create({ data: { ID: id, ...where } });
    return id;
  } catch (error) {
    const raced = await prisma.gemeenteaccounts.findFirst({ where, select: { ID: true } });
    if (raced) return raced.ID;
    throw error;
  }
}

/**
 * Get or create bikepass (accounts_pasids) for passID.
 * SiteID comes from the stalling's SiteID (contacts/gemeente).
 * Creates account and accounts_pasids if they don't exist.
 */
export async function getBikepassByPassId(
  prisma: Prisma,
  passID: string,
  siteID: string,
  pastype: string
): Promise<BikepassInfo> {
  const pasidsModel = prisma.accounts_pasids;
  const accountsModel = prisma.accounts;

  const existing = await pasidsModel.findFirst({
    where: { SiteID: siteID, PasID: passID, Pastype: pastype },
  });

  if (existing) {
    return {
      ID: existing.ID,
      AccountID: existing.AccountID,
      topAccountID: await passTopAccountId(prisma, existing.AccountID),
      SiteID: existing.SiteID,
      PasID: existing.PasID,
      Pastype: existing.Pastype,
      barcodeFiets: existing.barcodeFiets,
      huidigeFietsenstallingId: existing.huidigeFietsenstallingId,
      huidigeSectieId: existing.huidigeSectieId,
    };
  }

  // service.getBikepassByPassId: a pass already known in another municipality gets a row here on the same
  // account and with the same name; an unknown pass gets a new SYSTEM account (getNewSystemAccount(council)).
  const elsewhere = await pasidsModel.findFirst({
    where: { PasID: passID, Pastype: pastype, NOT: { SiteID: siteID } },
    select: { AccountID: true, Naam: true },
  });
  let accountID = elsewhere ? await passTopAccountId(prisma, elsewhere.AccountID) : null;
  if (accountID && !(await accountsModel.findUnique({ where: { ID: accountID }, select: { ID: true } }))) accountID = null;
  if (!accountID) {
    accountID = shortUUID();
    await accountsModel.create({
      data: {
        ID: accountID,
        saldo: 0,
        account_type: "SYSTEM",
        DateRegistration: new Date(),
      },
    });
  }
  const councilAccountID = await councilAccountFor(prisma, accountID, siteID);

  const bikepassID = shortUUID();
  await pasidsModel.create({
    data: {
      ID: bikepassID,
      AccountID: councilAccountID,
      SiteID: siteID,
      PasID: passID,
      Pastype: pastype,
      Naam: elsewhere?.Naam ?? null,
    },
  });

  return {
    ID: bikepassID,
    AccountID: councilAccountID,
    topAccountID: accountID,
    SiteID: siteID,
    PasID: passID,
    Pastype: pastype,
    barcodeFiets: null,
    huidigeFietsenstallingId: null,
    huidigeSectieId: null,
  };
}

export type BikepassLookup = {
  siteID: string;
  passID: string;
  pastype: string;
};

export function bikepassKey(siteID: string, passID: string, pastype: string): string {
  return `${siteID}\0${passID}\0${pastype}`;
}

/** Existing passes for a queue batch, grouped so each site/pastype is one indexed IN query. */
export async function findBikepassIds(
  prisma: Prisma,
  keys: BikepassLookup[]
): Promise<Map<string, string>> {
  const unique = new Map<string, BikepassLookup>();
  for (const key of keys) {
    if (!key.siteID || !key.passID) continue;
    unique.set(bikepassKey(key.siteID, key.passID, key.pastype), key);
  }
  const found = new Map<string, string>();
  const groups = new Map<string, BikepassLookup[]>();
  for (const key of unique.values()) {
    const groupKey = `${key.siteID}\0${key.pastype}`;
    const group = groups.get(groupKey) ?? [];
    group.push(key);
    groups.set(groupKey, group);
  }
  for (const group of groups.values()) {
    const siteID = group[0]?.siteID;
    const pastype = group[0]?.pastype;
    if (!siteID || pastype == null) continue;
    const rows = await prisma.accounts_pasids.findMany({
      where: { SiteID: siteID, Pastype: pastype, PasID: { in: group.map((key) => key.passID) } },
      select: { ID: true, PasID: true },
    });
    for (const row of rows) {
      found.set(bikepassKey(siteID, row.PasID, pastype), row.ID);
    }
  }
  return found;
}

/** Set bike fields on many passes in one UPDATE. Empty barcode/RFID values are left unchanged. */
export async function updatePasidBikes(
  prisma: Prisma,
  rows: {
    id: string;
    barcode?: string;
    rfid?: string;
    rfidBike?: string;
    biketypeID: number;
  }[]
): Promise<void> {
  const now = new Date();
  await updateRowsById(
    prisma as unknown as Parameters<typeof updateRowsById>[0],
    "accounts_pasids",
    "ID",
    rows.map((row) => {
      const set: Record<string, unknown> = { BikeTypeID: row.biketypeID };
      if (row.barcode) set.barcodeFiets = row.barcode;
      if (row.rfid) set.RFID = row.rfid;
      if (row.rfidBike) set.RFIDBike = row.rfidBike;
      return { id: row.id, set };
    }),
    { dateLastIdUpdate: now, dateModified: now }
  );
}

/**
 * ColdFusion saveBikeObject: the barcode lives in barcoderegister for the municipality.
 * A barcode already on another pass in that municipality is cleared there first.
 */
export async function registerLinkedBarcodes(
  prisma: Prisma,
  rows: { id: string; siteID: string; barcode?: string; biketypeID: number }[]
): Promise<void> {
  const now = new Date();
  for (const row of rows) {
    const barcode = row.barcode?.trim() ?? "";
    if (!barcode || !row.siteID) continue;
    await prisma.accounts_pasids.updateMany({
      where: { SiteID: row.siteID, barcodeFiets: barcode, NOT: { ID: row.id } },
      data: { barcodeFiets: null, dateModified: now },
    });
    const existing = await prisma.barcoderegister.findFirst({
      where: { Barcode: barcode, SiteID: row.siteID },
      select: { ID: true },
    });
    if (existing) {
      await prisma.barcoderegister.update({
        where: { ID: existing.ID },
        data: { BikeTypeID: row.biketypeID },
      });
    } else {
      await prisma.barcoderegister.create({
        data: { Barcode: barcode, SiteID: row.siteID, BikeTypeID: row.biketypeID },
      });
    }
  }
}

/**
 * ColdFusion addSaldoObject: a pass already in this municipality keeps its account.
 * A missing pass gets a new SYSTEM account here, not one reused from another municipality.
 * idtype null and 0 are sleutelhanger, matching GET balance.
 */
async function accountForSaldo(
  prisma: Prisma,
  passID: string,
  siteID: string,
  idtype: number | null
): Promise<string> {
  const pastype = passtype2string(idtype ?? 0);
  const rows: { AccountID: string | null; Pastype: string }[] = await prisma.accounts_pasids.findMany({
    where: { SiteID: siteID, PasID: passID },
    select: { AccountID: true, Pastype: true },
  });
  const match = rows.find((row) => row.Pastype === pastype);
  const chosen = rows.length === 1 ? rows[0] : match;
  if (rows.length > 1 && !chosen) {
    throw new Error(`Meerdere passen voor passID ${passID} in gemeente ${siteID}`);
  }
  if (chosen) {
    const accountID = await passTopAccountId(prisma, chosen.AccountID);
    if (!accountID) throw new Error(`Geen account gevonden voor passID ${passID}`);
    return accountID;
  }

  const accountID = shortUUID();
  await prisma.accounts.create({
    data: {
      ID: accountID,
      saldo: 0,
      account_type: "SYSTEM",
      DateRegistration: new Date(),
    },
  });
  const councilAccountID = await councilAccountFor(prisma, accountID, siteID);
  await prisma.accounts_pasids.create({
    data: {
      ID: shortUUID(),
      AccountID: councilAccountID,
      SiteID: siteID,
      PasID: passID,
      Pastype: pastype,
    },
  });
  return accountID;
}

/**
 * Add saldo to account (from wachtrij_betalingen).
 * Creates the financialtransactions record, then recalculates accounts.saldo (saveFinancialTransaction).
 */
export async function addSaldoObject(
  prisma: Prisma,
  passID: string,
  amount: number,
  transactionDate: Date,
  paymentTypeID: number,
  bikeparkID: string,
  siteID: string,
  idtype: number | null = null,
  betalingID: number | null = null
): Promise<void> {
  const accountsModel = prisma.accounts;
  const ftModel = prisma.financialtransactions;

  const accountID = await accountForSaldo(prisma, passID, siteID, idtype);

  const account = await accountsModel.findUnique({
    where: { ID: accountID },
    select: { ID: true },
  });

  if (!account) {
    throw new Error(`Account ${accountID} niet gevonden`);
  }

  const stalling = await prisma.fietsenstallingen.findFirst({
    where: { StallingsID: bikeparkID },
    select: { Title: true, ExploitantID: true },
  });
  const copy = paymentCopy(paymentTypeID, amount, stalling?.Title ?? bikeparkID);
  const party = ledgerPartyId(stalling?.ExploitantID, siteID);

  await ftModel.create({
    data: {
      ID: shortUUID(),
      accountID,
      amount,
      transactionDate,
      siteID,
      bikeparkID,
      paymentMethod: paymentTypeID === 1 ? "betaald" : "kwijtschelding",
      code: copy.code,
      description: copy.description,
      status: "ok",
      ...(betalingID != null ? { betalingID } : {}),
      ...(copy.paidTo && party ? { paidToSiteID: party } : {}),
      ...(copy.paidBy && party ? { paidBySiteID: party } : {}),
      ...(copy.sourceTarget && party ? { sourceSiteID: party, targetSiteID: party } : {}),
    },
  });
  await refreshAccountSaldos(prisma as unknown as Parameters<typeof refreshAccountSaldos>[0], [accountID]);
}
