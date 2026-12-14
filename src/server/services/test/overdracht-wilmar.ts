import { Prisma } from "~/generated/prisma-client";
import { prisma } from "~/server/db";
import { serializeDbDateTime } from "~/utils/datetime-nl";

export type OverdrachtStalling = {
  stallingId: string;
  stallingsId: string | null;
  title: string | null;
  plaats: string | null;
  dataOwnerId: string | null;
  dataOwnerName: string | null;
  aantal: number;
  eersteStart: string | null;
  laatsteEinde: string | null;
};

export type OverdrachtCountRow = {
  dataOwnerId: string | null;
  dataOwnerName: string;
  aantal: number;
};

export type OverdrachtAbonnementRow = OverdrachtCountRow & {
  actief: number;
};

export type OverdrachtMollieRow = {
  dataOwnerId: string | null;
  dataOwnerName: string;
  counts: Record<string, number>;
  total: number;
};

export type OverdrachtSaldoRow = {
  dataOwnerId: string | null;
  dataOwnerName: string;
  accountCount: number;
  stallingstegoed: number;
  deficitAccounts: number;
  deficitSum: number;
  surplusAccounts: number;
  surplusSum: number;
};

export type OverdrachtSection<T> = { data: T } | { error: string };

export type OverdrachtWilmarReport = {
  generatedAt: string;
  periodStart: string;
  bulkreserveringen: OverdrachtSection<OverdrachtStalling[]>;
  abonnementen: OverdrachtSection<OverdrachtAbonnementRow[]>;
  mollie: OverdrachtSection<{ types: string[]; rows: OverdrachtMollieRow[] }>;
  opwaardeerproducten: OverdrachtSection<OverdrachtCountRow[]>;
  stallingstegoed: OverdrachtSection<OverdrachtSaldoRow[]>;
};

type RawRow = Record<string, unknown>;

function sqlText(query: Prisma.Sql): string {
  const raw = query as Prisma.Sql & { sql?: string; strings?: string[] };
  if (typeof raw.sql === "string" && raw.sql.trim() !== "") return raw.sql;
  return (raw.strings ?? []).join(" ");
}

function assertSelectOnly(query: Prisma.Sql): void {
  const compact = sqlText(query)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/^select\b/i.test(compact)) {
    throw new Error("Only SELECT queries are allowed");
  }
  if (
    /\b(insert|update|delete|drop|alter|create|truncate|replace|grant|revoke|into\s+outfile|load\s+data)\b/i.test(
      compact
    )
  ) {
    throw new Error("Write SQL is not allowed");
  }
}

async function selectOnly<T>(query: Prisma.Sql): Promise<T> {
  assertSelectOnly(query);
  return prisma.$queryRaw<T>(query);
}

function toNumber(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  if (typeof value === "object" && value !== null && "toNumber" in value) {
    const decimal = value as { toNumber: () => number };
    if (typeof decimal.toNumber === "function") return decimal.toNumber();
  }
  return Number(value);
}

function toText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value);
  return text === "" ? null : text;
}

function toIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return serializeDbDateTime(value);
  return String(value);
}

function ownerName(name: unknown, id: unknown): string {
  return toText(name) ?? (toText(id) ? `Onbekend (${String(id)})` : "(geen data-eigenaar)");
}

async function loadBulkreserveringen(): Promise<OverdrachtStalling[]> {
  const rows = await selectOnly<RawRow[]>(Prisma.sql`
    SELECT
      f.ID AS stallingId,
      f.StallingsID AS stallingsId,
      f.Title AS title,
      f.Plaats AS plaats,
      c.ID AS dataOwnerId,
      c.CompanyName AS dataOwnerName,
      COUNT(*) AS aantal,
      MIN(b.Startdatumtijd) AS eersteStart,
      MAX(b.Einddatumtijd) AS laatsteEinde
    FROM bulkreservering b
    INNER JOIN fietsenstallingen f ON f.ID = COALESCE(
      (
        SELECT s.fietsenstallingsId
        FROM fietsenstalling_sectie s
        WHERE s.sectieId = b.SectieID
        LIMIT 1
      ),
      (
        SELECT fx.ID
        FROM fietsenstallingen fx
        WHERE fx.StallingsID = b.BikeparkExternalID
        LIMIT 1
      )
    )
    LEFT JOIN contacts c ON c.ID = f.SiteID
    WHERE COALESCE(b.Einddatumtijd, NOW()) >= DATE_SUB(NOW(), INTERVAL 1 YEAR)
      AND COALESCE(b.Startdatumtijd, b.Einddatumtijd, '1970-01-01') <= NOW()
    GROUP BY f.ID, f.StallingsID, f.Title, f.Plaats, c.ID, c.CompanyName
    ORDER BY c.CompanyName, f.Title
  `);

  return rows.map((row) => ({
    stallingId: String(row.stallingId ?? ""),
    stallingsId: toText(row.stallingsId),
    title: toText(row.title),
    plaats: toText(row.plaats),
    dataOwnerId: toText(row.dataOwnerId),
    dataOwnerName: toText(row.dataOwnerName),
    aantal: toNumber(row.aantal),
    eersteStart: toIso(row.eersteStart),
    laatsteEinde: toIso(row.laatsteEinde),
  }));
}

async function loadAbonnementen(): Promise<OverdrachtAbonnementRow[]> {
  const rows = await selectOnly<RawRow[]>(Prisma.sql`
    SELECT
      a.siteID AS dataOwnerId,
      c.CompanyName AS dataOwnerName,
      COUNT(*) AS aantal,
      SUM(CASE WHEN a.isActief = 1 THEN 1 ELSE 0 END) AS actief
    FROM abonnementen a
    LEFT JOIN contacts c ON c.ID = a.siteID
    GROUP BY a.siteID, c.CompanyName
    HAVING COUNT(*) > 0
    ORDER BY c.CompanyName
  `);

  return rows.map((row) => ({
    dataOwnerId: toText(row.dataOwnerId),
    dataOwnerName: ownerName(row.dataOwnerName, row.dataOwnerId),
    aantal: toNumber(row.aantal),
    actief: toNumber(row.actief),
  }));
}

async function loadMollie(): Promise<{ types: string[]; rows: OverdrachtMollieRow[] }> {
  const rows = await selectOnly<RawRow[]>(Prisma.sql`
    SELECT
      ft.siteID AS dataOwnerId,
      c.CompanyName AS dataOwnerName,
      COALESCE(NULLIF(ft.code, ''), '(geen type)') AS transactionType,
      COUNT(*) AS aantal
    FROM financialtransactions ft
    LEFT JOIN contacts c ON c.ID = ft.siteID
    WHERE ft.mollieTransactionID IS NOT NULL
      AND ft.mollieTransactionID <> ''
      AND ft.transactionDate >= DATE_SUB(NOW(), INTERVAL 1 YEAR)
    GROUP BY ft.siteID, c.CompanyName, COALESCE(NULLIF(ft.code, ''), '(geen type)')
    HAVING COUNT(*) > 0
    ORDER BY c.CompanyName, transactionType
  `);

  const byOwner = new Map<string, OverdrachtMollieRow>();
  const types = new Set<string>();

  for (const row of rows) {
    const dataOwnerId = toText(row.dataOwnerId);
    const key = dataOwnerId ?? "";
    const transactionType = toText(row.transactionType) ?? "(geen type)";
    const aantal = toNumber(row.aantal);
    if (aantal === 0) continue;
    types.add(transactionType);
    const existing = byOwner.get(key) ?? {
      dataOwnerId,
      dataOwnerName: ownerName(row.dataOwnerName, row.dataOwnerId),
      counts: {},
      total: 0,
    };
    existing.counts[transactionType] = (existing.counts[transactionType] ?? 0) + aantal;
    existing.total += aantal;
    byOwner.set(key, existing);
  }

  return {
    types: [...types].sort((a, b) => a.localeCompare(b, "nl")),
    rows: [...byOwner.values()].sort((a, b) => a.dataOwnerName.localeCompare(b.dataOwnerName, "nl")),
  };
}

async function loadOpwaardeerproducten(): Promise<OverdrachtCountRow[]> {
  const rows = await selectOnly<RawRow[]>(Prisma.sql`
    SELECT
      src.dataOwnerId AS dataOwnerId,
      c.CompanyName AS dataOwnerName,
      COUNT(DISTINCT src.txId) AS aantal
    FROM (
      SELECT
        ft.ID AS txId,
        CASE
          WHEN ft.siteID IS NOT NULL AND ft.siteID <> '' THEN ft.siteID
          ELSE g.SiteID
        END AS dataOwnerId
      FROM financialtransactions ft
      LEFT JOIN gemeenteaccounts g
        ON (ft.siteID IS NULL OR ft.siteID = '')
        AND g.AccountID = ft.accountID
      WHERE ft.code = 'betaling website'
        AND ft.status = 'ok'
    ) src
    LEFT JOIN contacts c ON c.ID = src.dataOwnerId
    GROUP BY src.dataOwnerId, c.CompanyName
    HAVING COUNT(DISTINCT src.txId) > 0
    ORDER BY c.CompanyName
  `);

  return rows.map((row) => ({
    dataOwnerId: toText(row.dataOwnerId),
    dataOwnerName: ownerName(row.dataOwnerName, row.dataOwnerId),
    aantal: toNumber(row.aantal),
  }));
}

async function loadStallingstegoed(): Promise<OverdrachtSaldoRow[]> {
  // Same figures as vw_stallingstegoedenexploitant. That view references
  // paidToSiteID inside a grouped select, which MySQL rejects under
  // ONLY_FULL_GROUP_BY (error 1055) on the local acc_docker database.
  const rows = await selectOnly<RawRow[]>(Prisma.sql`
    SELECT
      perAccount.siteID AS dataOwnerId,
      c.CompanyName AS dataOwnerName,
      COUNT(*) AS accountCount,
      SUM(perAccount.saldo) AS stallingstegoed,
      SUM(CASE WHEN perAccount.saldo < 0 THEN 1 ELSE 0 END) AS deficitAccounts,
      SUM(CASE WHEN perAccount.saldo < 0 THEN perAccount.saldo ELSE 0 END) AS deficitSum,
      SUM(CASE WHEN perAccount.saldo > 0 THEN 1 ELSE 0 END) AS surplusAccounts,
      SUM(CASE WHEN perAccount.saldo > 0 THEN perAccount.saldo ELSE 0 END) AS surplusSum
    FROM (
      SELECT
        byAccount.siteID AS siteID,
        byAccount.accountID AS accountID,
        SUM(byAccount.stallingstegoed) AS saldo
      FROM (
        SELECT
          tx.siteID AS siteID,
          tx.accountID AS accountID,
          tx.lopend + COALESCE(hist.saldo, 0) AS stallingstegoed
        FROM (
          SELECT
            ft.accountID AS accountID,
            ft.siteID AS siteID,
            COALESCE(ft.paidToSiteID, ft.paidBySiteID, ft.sourceSiteID) AS exploitantID,
            COALESCE(SUM(ft.amount), 0) AS lopend
          FROM financialtransactions ft
          WHERE COALESCE(ft.paidToSiteID, ft.paidBySiteID, ft.sourceSiteID) <> '1'
            AND ft.status = 'ok'
          GROUP BY
            ft.accountID,
            ft.siteID,
            COALESCE(ft.paidToSiteID, ft.paidBySiteID, ft.sourceSiteID)
        ) tx
        LEFT JOIN (
          SELECT
            h.accountID AS accountID,
            h.exploitantID AS exploitantID,
            COALESCE(SUM(h.saldo), 0) AS saldo
          FROM historischesaldos h
          GROUP BY h.accountID, h.exploitantID
        ) hist
          ON hist.accountID = tx.accountID
          AND hist.exploitantID = tx.exploitantID
      ) byAccount
      GROUP BY byAccount.siteID, byAccount.accountID
      HAVING SUM(byAccount.stallingstegoed) <> 0
    ) perAccount
    LEFT JOIN contacts c ON c.ID = perAccount.siteID
    GROUP BY perAccount.siteID, c.CompanyName
    ORDER BY c.CompanyName
  `);

  return rows.map((row) => ({
    dataOwnerId: toText(row.dataOwnerId),
    dataOwnerName: ownerName(row.dataOwnerName, row.dataOwnerId),
    accountCount: toNumber(row.accountCount),
    stallingstegoed: toNumber(row.stallingstegoed),
    deficitAccounts: toNumber(row.deficitAccounts),
    deficitSum: toNumber(row.deficitSum),
    surplusAccounts: toNumber(row.surplusAccounts),
    surplusSum: toNumber(row.surplusSum),
  }));
}

function sectionErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Query mislukt";
  const line =
    error.message
      .split("\n")
      .map((part) => part.trim())
      .find((part) => part.length > 0 && !part.startsWith("Invalid `")) ?? "Query mislukt";
  return line.slice(0, 300);
}

async function loadSection<T>(loader: () => Promise<T>): Promise<OverdrachtSection<T>> {
  try {
    return { data: await loader() };
  } catch (error) {
    console.error("[overdracht-wilmar]", error);
    return { error: sectionErrorMessage(error) };
  }
}

export async function loadOverdrachtWilmarReport(): Promise<OverdrachtWilmarReport> {
  const periodStart = new Date();
  periodStart.setFullYear(periodStart.getFullYear() - 1);

  const [bulkreserveringen, abonnementen, mollie, opwaardeerproducten, stallingstegoed] =
    await Promise.all([
      loadSection(loadBulkreserveringen),
      loadSection(loadAbonnementen),
      loadSection(loadMollie),
      loadSection(loadOpwaardeerproducten),
      loadSection(loadStallingstegoed),
    ]);

  return {
    generatedAt: new Date().toISOString(),
    periodStart: periodStart.toISOString(),
    bulkreserveringen,
    abonnementen,
    mollie,
    opwaardeerproducten,
    stallingstegoed,
  };
}
