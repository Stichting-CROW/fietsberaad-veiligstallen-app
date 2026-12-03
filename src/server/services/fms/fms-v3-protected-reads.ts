/**
 * V3 protected read endpoints (operator / dataprovider).
 * Mirrors ColdFusion BaseRestService + fms_service.cfc.
 */

import { prisma } from "~/server/db";
import { getBikeparkByExternalID } from "../queue/bikepark-service";
import {
  isValidIdCode,
  passtype2integer,
  passtype2string,
} from "./fms-idtypes";
import { formatApiInstant, formatApiOffset } from "./api-datetime";
import { isAllowedToUse } from "./fms-locker-service";
import { getPlace } from "./fms-v3-service";

export type V3BalanceEntry = {
  idcode: string;
  idtype: number;
  balance: number;
};

export type V3SubscriptionEntry = {
  idcode: string;
  idtype: number;
  subscriptiontypeid: number;
  startdate: string;
  expirationdate: string;
  price?: number;
  placeid?: number;
};

export type V3BikeUpdateEntry = {
  idcode: string;
  idtype: string | number;
  barcodebike?: string;
  biketypeid?: number;
  locationid?: string;
  balance?: number;
  status: string;
  datemodified: string;
};

export type V3BikeUpdatesResponse = {
  citycode: string;
  from: string;
  data: V3BikeUpdateEntry[];
};

async function getCouncilSiteId(citycode: string): Promise<string | null> {
  const council = await prisma.contacts.findFirst({
    where: {
      ZipID: citycode,
      ItemType: "organizations",
      Status: "1",
    },
    select: { ID: true },
  });
  return council?.ID ?? null;
}

export async function assertLocationInCity(
  locationid: string,
  citycode: string
): Promise<{ bikeparkInternalId: string; zipId: string }> {
  const active = await prisma.fietsenstallingen.findFirst({
    where: { StallingsID: locationid, Status: "1" },
    select: { ID: true, contacts_fietsenstallingen_SiteIDTocontacts: { select: { ZipID: true } } },
  });
  const zipId = active?.contacts_fietsenstallingen_SiteIDTocontacts?.ZipID ?? null;
  if (!active || !zipId) {
    throw new Error("Stalling niet gevonden");
  }
  if (zipId !== citycode) {
    throw new Error(
      `Locatie ${locationid} niet gevonden in gemeente met citycode ${citycode}. Bedoelde u citycode ${zipId}?`
    );
  }
  return { bikeparkInternalId: active.ID, zipId };
}

/**
 * GET …/locations/{locationid}/balances
 * ColdFusion: BaseRestService.getBalances(citycode) — all non-zero balances in the city.
 */
export async function getBalances(citycode: string): Promise<V3BalanceEntry[]> {
  const siteId = await getCouncilSiteId(citycode);
  if (!siteId) return [];

  const rows = await prisma.$queryRaw<
    Array<{ idcode: string; pasType: string; saldo: unknown }>
  >`
    SELECT ap.PasID AS idcode, ap.Pastype AS pasType, a.saldo AS saldo
    FROM accounts_pasids ap
    INNER JOIN gemeenteaccounts g ON ap.AccountID = g.ID AND g.siteID = ${siteId}
    INNER JOIN accounts a ON a.ID = g.AccountID
    WHERE a.saldo != 0
  `;

  return rows.map((r) => ({
    idcode: r.idcode,
    idtype: passtype2integer(r.pasType),
    balance: Number(r.saldo ?? 0),
  }));
}

/**
 * GET …/idcodes/{idtype}/{idcode}/balance
 * ColdFusion: BaseRestService.getBalance
 */
export async function getBalance(
  citycode: string,
  idtype: number,
  idcode: string
): Promise<V3BalanceEntry> {
  const siteId = await getCouncilSiteId(citycode);
  if (!siteId) {
    return { idcode, idtype, balance: 0 };
  }

  const pasType = passtype2string(idtype);
  const rows = await prisma.$queryRaw<
    Array<{ saldo: unknown }>
  >`
    SELECT a.saldo AS saldo
    FROM accounts_pasids ap
    INNER JOIN gemeenteaccounts g ON ap.AccountID = g.ID AND g.siteID = ${siteId}
    INNER JOIN accounts a ON a.ID = g.AccountID
    WHERE ap.PasID = ${idcode}
      AND ap.Pastype = ${pasType}
    LIMIT 1
  `;

  const balance = rows.length > 0 ? Number(rows[0]!.saldo ?? 0) : 0;
  return { idcode, idtype, balance };
}

export type PassHistoryAccount = {
  id: string;
  type: string;
  saldo: number;
};

export type PassHistoryVisit = {
  externaltransactionid: string | null;
  checkindate: string;
  checkoutdate: string | null;
  checkintype: string | null;
  checkouttype: string | null;
  stallingskosten: number;
  amountpaid: number;
  paymenttypeid: number | null;
  clienttypeid: number;
  locationid: string;
};

export type PassHistoryFinancial = {
  id: string;
  date: string | null;
  code: string | null;
  amount: number;
  description: string | null;
  status: string | null;
  externaltransactionid: string | null;
};

export type PassHistory = {
  idcode: string;
  idtype: number;
  account: PassHistoryAccount | null;
  visits: PassHistoryVisit[];
  financial: PassHistoryFinancial[];
};

function iso(value: Date | null | undefined): string | null {
  if (!value) return null;
  return formatApiInstant(value);
}

/**
 * GET …/idcodes/{idtype}/{idcode}/history
 * Account, stallingsbezoeken and financial rows for one pass in this municipality.
 * Visits and bookings are newest first. Not part of the published Wilmar contract.
 */
export async function getPassHistory(
  citycode: string,
  idtype: number,
  idcode: string
): Promise<PassHistory> {
  const empty: PassHistory = { idcode, idtype, account: null, visits: [], financial: [] };
  const code = idcode.trim();
  if (!code) return empty;

  const siteId = await getCouncilSiteId(citycode);
  const pasType = passtype2string(idtype);

  let account: PassHistoryAccount | null = null;
  let topAccountId: string | null = null;
  if (siteId) {
    const pass = await prisma.accounts_pasids.findFirst({
      where: { PasID: code, Pastype: pasType, SiteID: siteId },
      select: { AccountID: true },
    });
    if (pass?.AccountID) {
      const link = await prisma.gemeenteaccounts.findFirst({
        where: { ID: pass.AccountID, SiteID: siteId },
        select: { AccountID: true },
      });
      topAccountId = link?.AccountID ?? null;
      if (topAccountId) {
        const row = await prisma.accounts.findUnique({
          where: { ID: topAccountId },
          select: { ID: true, account_type: true, saldo: true },
        });
        if (row) {
          account = {
            id: row.ID,
            type: String(row.account_type ?? ""),
            saldo: row.saldo == null ? 0 : Number(row.saldo),
          };
        }
      }
    }
  }

  const parks = siteId
    ? await prisma.fietsenstallingen.findMany({
        where: { SiteID: siteId },
        select: { StallingsID: true },
      })
    : [];
  const stallingIds = parks.map((park) => park.StallingsID).filter((id): id is string => !!id);
  const visitRows = await prisma.transacties.findMany({
    where: {
      PasID: code,
      Pastype: idtype,
      OR: [
        { ZipID: citycode },
        ...(stallingIds.length > 0 ? [{ FietsenstallingID: { in: stallingIds } }] : []),
      ],
    },
    orderBy: { Date_checkin: "desc" },
    take: 200,
  });

  const financialRows = topAccountId
    ? await prisma.financialtransactions.findMany({
        where: { accountID: topAccountId },
        orderBy: [{ transactionDate: "desc" }, { dateCreated: "desc" }],
        take: 200,
      })
    : [];
  const linkedIds = [
    ...new Set(financialRows.map((row) => row.transactionID).filter((id): id is number => id != null)),
  ];
  const linked = linkedIds.length
    ? await prisma.transacties.findMany({
        where: { ID: { in: linkedIds } },
        select: { ID: true, ExternalTransactionID: true },
      })
    : [];
  const externalByTx = new Map(linked.map((row) => [row.ID, row.ExternalTransactionID]));

  return {
    idcode: code,
    idtype,
    account,
    visits: visitRows.map((row) => ({
      externaltransactionid: row.ExternalTransactionID,
      checkindate: formatApiInstant(row.Date_checkin),
      checkoutdate: iso(row.Date_checkout),
      checkintype: row.Type_checkin,
      checkouttype: row.Type_checkout,
      stallingskosten: row.Stallingskosten == null ? 0 : Number(row.Stallingskosten),
      amountpaid: Number(row.AmountPaid ?? 0),
      paymenttypeid: row.PaymentTypeID,
      clienttypeid: row.ClientTypeID,
      locationid: row.FietsenstallingID,
    })),
    financial: financialRows.map((row) => ({
      id: row.ID,
      date: iso(row.transactionDate),
      code: row.code,
      amount: row.amount == null ? 0 : Number(row.amount),
      description: row.description,
      status: row.status,
      externaltransactionid: row.transactionID == null ? null : (externalByTx.get(row.transactionID) ?? null),
    })),
  };
}

export type V3IsAllowedToUseResult = {
  allowed: boolean;
  messagecode: string;
  idcode: string;
  idtype: number;
  saldo?: number;
};

/**
 * GET …/locations/{locationid}/sections/{sectionid}/places/{placeid}/idcodes/{idtype}/{idcode}
 * ColdFusion: REST v3 fms_service.isAllowedToUse → place.isAllowedToUse, struct lowercased,
 * with idcode/idtype echoed back. idtype 3 (tijdelijk) prefixes the idcode with "#" for the lookup.
 */
export async function isAllowedToUseV3(
  citycode: string,
  locationid: string,
  sectionid: string,
  placeid: string,
  idtype: number,
  idcode: string
): Promise<V3IsAllowedToUseResult> {
  if (!isValidIdCode(idcode, idtype)) {
    return { allowed: false, messagecode: "INVALID_ID", idcode, idtype };
  }

  // Validate place belongs to the given section/location/city.
  await assertLocationInCity(locationid, citycode);
  const place = await getPlace(locationid, sectionid, placeid);
  if (!place) {
    return { allowed: false, messagecode: "INVALID_ID", idcode, idtype };
  }

  const lookupCode = idtype === 3 ? `#${idcode}` : idcode;
  const result = await isAllowedToUse(locationid, sectionid, placeid, lookupCode);

  const out: V3IsAllowedToUseResult = {
    allowed: result.allowed,
    messagecode: result.messageCode,
    idcode,
    idtype,
  };
  if (result.saldo != null) out.saldo = result.saldo;
  return out;
}

/**
 * GET …/locations/{locationid}/subscriptions
 * ColdFusion: BaseRestService.getSubscriptions. The subscription-type collection only
 * includes rows that are active today: isActief = 1, ingangsdatum <= now, afloopdatum >= now.
 */
export async function getSubscriptions(locationid: string): Promise<V3SubscriptionEntry[]> {
  const bikepark = await getBikeparkByExternalID(locationid);
  if (!bikepark?.ID) {
    throw new Error("Stalling niet gevonden");
  }

  const now = new Date();
  const rows = await prisma.abonnementen.findMany({
    where: {
      bikepassID: { not: null },
      isActief: true,
      ingangsdatum: { lte: now },
      afloopdatum: { gte: now },
      abonnementsvormen: {
        abonnementsvorm_fietsenstalling: {
          some: { BikeparkID: bikepark.ID },
        },
      },
    },
    select: {
      subscriptiontypeID: true,
      ingangsdatum: true,
      afloopdatum: true,
      prijsInclBtw: true,
      plekID: true,
      accounts_pasids: {
        select: { PasID: true, Pastype: true },
      },
    },
  });

  const result: V3SubscriptionEntry[] = [];
  for (const row of rows) {
    const pass = row.accounts_pasids;
    if (!pass?.PasID || row.subscriptiontypeID == null) continue;
    if (!row.ingangsdatum || !row.afloopdatum) continue;

    const entry: V3SubscriptionEntry = {
      idcode: pass.PasID,
      idtype: passtype2integer(pass.Pastype),
      subscriptiontypeid: row.subscriptiontypeID,
      startdate: formatApiOffset(row.ingangsdatum),
      expirationdate: formatApiOffset(row.afloopdatum),
    };
    if (row.prijsInclBtw != null) {
      entry.price = Number(row.prijsInclBtw);
    }
    if (row.plekID != null) {
      entry.placeid = Number(row.plekID);
    }
    result.push(entry);
  }
  return result;
}

/**
 * GET …/locations/{locationid}/bikeupdates?from=…
 * ColdFusion: BaseRestService.getBikeUpdates (struct with citycode, from, data).
 */
export async function getBikeUpdatesV3(
  citycode: string,
  locationid: string,
  fromDate: Date
): Promise<V3BikeUpdatesResponse> {
  await assertLocationInCity(locationid, citycode);

  const bikepark = await getBikeparkByExternalID(locationid);
  if (!bikepark?.SiteID || !bikepark.ZipID) {
    return { citycode, from: fromDate.toISOString(), data: [] };
  }

  const maxLookBack = new Date();
  maxLookBack.setDate(maxLookBack.getDate() - 7);
  const from = fromDate < maxLookBack ? maxLookBack : fromDate;

  const zipPrefix = `${bikepark.ZipID}%`;

  const rows = await prisma.transacties.findMany({
    where: {
      dateModified: { gte: from },
      FietsenstallingID: { startsWith: zipPrefix },
    },
    orderBy: { dateModified: "asc" },
    select: {
      PasID: true,
      Pastype: true,
      BarcodeFiets_in: true,
      FietsenstallingID: true,
      Date_checkout: true,
      Date_checkin: true,
      BikeTypeID: true,
      dateModified: true,
    },
  });

  if (rows.length === 0) {
    return { citycode, from: from.toISOString(), data: [] };
  }

  const pasIds = [...new Set(rows.map((r) => r.PasID))];
  const pasLinks = await prisma.accounts_pasids.findMany({
    where: { PasID: { in: pasIds }, SiteID: bikepark.SiteID },
    select: { PasID: true, Pastype: true, AccountID: true },
  });
  const pasByPasId = new Map(pasLinks.map((p) => [p.PasID, p]));

  const councilIds = [
    ...new Set(pasLinks.map((p) => p.AccountID).filter((id): id is string => !!id)),
  ];
  // accounts_pasids.AccountID is gemeenteaccounts.ID; the saldo lives on gemeenteaccounts.AccountID.
  const gemeenteLinks =
    councilIds.length > 0
      ? await prisma.gemeenteaccounts.findMany({
          where: { SiteID: bikepark.SiteID, ID: { in: councilIds } },
          select: { ID: true, AccountID: true },
        })
      : [];
  const topAccountByCouncilId = new Map(gemeenteLinks.map((g) => [g.ID, g.AccountID]));

  const saldoAccountIds = [...new Set(topAccountByCouncilId.values())];
  const accounts =
    saldoAccountIds.length > 0
      ? await prisma.accounts.findMany({
          where: { ID: { in: saldoAccountIds } },
          select: { ID: true, saldo: true },
        })
      : [];
  const saldoByAccountId = new Map(accounts.map((a) => [a.ID, Number(a.saldo ?? 0)]));

  const bikes = new Map<string, V3BikeUpdateEntry>();

  for (const t of rows) {
    const link = pasByPasId.get(t.PasID);
    const topAccountId = link?.AccountID ? topAccountByCouncilId.get(link.AccountID) : undefined;
    if (!link || !topAccountId) continue;
    if (!t.dateModified) continue;

    const status = t.Date_checkout == null ? "In" : "Uit";
    const saldo = saldoByAccountId.get(topAccountId) ?? 0;

    const entry: V3BikeUpdateEntry = {
      idcode: t.PasID,
      idtype: t.Pastype ?? 99,
      barcodebike: t.BarcodeFiets_in ?? "",
      biketypeid: t.BikeTypeID ?? undefined,
      status,
      datemodified: t.dateModified.toISOString(),
    };
    if (status === "In" && t.FietsenstallingID) {
      entry.locationid = t.FietsenstallingID;
    }
    if (saldo !== 0) {
      entry.balance = saldo;
    }
    bikes.set(t.PasID, entry);
  }

  return {
    citycode,
    from: from.toISOString(),
    data: [...bikes.values()],
  };
}
