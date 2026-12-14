import { prisma } from "~/server/db";
import { stallingstegoedSql } from "~/server/services/saldo/stallingstegoed";
import {
  GOUDA_STALLINGEN,
  type SaldoAnalyseScope,
  type SaldoAnalyseTestaccounts,
  type SaldoBerekening,
} from "./saldo-analyse-scope";
import { TEST_ACCOUNTS } from "./saldo-analyse-testdata";

export type SaldoOverzichtTypeCount = {
  code: string;
  count: number;
};

export type SaldoOverzichtRow = {
  accountID: string;
  email: string | null;
  /** ColdFusion stallingstegoed (vw_stallingstegoeden). */
  saldo: number;
  /** accounts.saldo, the stored copy. */
  saldoOpgeslagen: number;
  /**
   * What the user sees when logged in: ColdFusion recalculates on every page (Application.cfc), always with the
   * ColdFusion rule. Null for accounts that cannot log in (SYSTEM, DELETED).
   */
  gebruiker: number | null;
  /** historischesaldos amount the calculation ignores because the account has no open booking left. */
  gat1: number;
  transactiesPerType: SaldoOverzichtTypeCount[];
  gemeenten: string[];
};

/** Archived financialtransactions that never reached historischesaldos; no longer linked to an account. */
export type SaldoOverzichtVerlies = {
  regels: number;
  bedrag: number;
};

export type SaldoOverzicht = {
  rows: SaldoOverzichtRow[];
  /** Operator Fietsberaad ('1'). */
  gat2: SaldoOverzichtVerlies;
  /** No operator at all (paidToSiteID, paidBySiteID and sourceSiteID empty). */
  gat3: SaldoOverzichtVerlies;
};

/**
 * stallingstegoedSql has a row only for accounts with an open booking; without one, historischesaldos is ignored.
 * With altijdHistorisch every account with historischesaldos has a row, so this is always 0.
 */
const GAP1 = "CASE WHEN s.accountID IS NULL THEN COALESCE(hs.saldo, 0) ELSE 0 END";

type RawRow = {
  accountID: string;
  email: string | null;
  saldo: { toNumber?: () => number } | number | string | null;
  saldoOpgeslagen: { toNumber?: () => number } | number | string | null;
  gebruiker: { toNumber?: () => number } | number | string | null;
  gat1: { toNumber?: () => number } | number | string | null;
  txCode: string | null;
  gemeente: string | null;
  n: bigint | number;
};

function toNumber(value: RawRow["saldo"]): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  return Number(value);
}

export type SaldoOverzichtOptions = {
  scope: SaldoAnalyseScope;
  testaccounts: SaldoAnalyseTestaccounts;
  berekening: SaldoBerekening;
  /** Leaves out accounts whose stallingstegoed and stored saldo are both € 0.00. */
  hideZero: boolean;
};

/**
 * Accounts with a non-zero stallingstegoed, a successful financial transaction, or a gap 1 amount. Counts and municipalities cover the open (non-archived) transactions, at most 18 months back.
 */
export async function loadSaldoOverzicht(
  options: SaldoOverzichtOptions = {
    scope: "zonder_gouda",
    testaccounts: "zonder",
    berekening: "coldfusion",
    hideZero: true,
  }
): Promise<SaldoOverzicht> {
  const goudaAccounts = `SELECT accountID FROM financialtransactions
    WHERE bikeparkID IN (${GOUDA_STALLINGEN.map(() => "?").join(", ")}) AND accountID IS NOT NULL`;
  const scopeFilter =
    options.scope === "gouda"
      ? `AND a.ID IN (${goudaAccounts})`
      : options.scope === "zonder_gouda"
        ? `AND a.ID NOT IN (${goudaAccounts})`
        : "";
  const scopeParams = options.scope === "alles" ? [] : [...GOUDA_STALLINGEN];
  const testIds = options.testaccounts === "zonder" ? TEST_ACCOUNTS.map((account) => account.id) : [];
  const testFilter = testIds.length > 0 ? `AND a.ID NOT IN (${testIds.map(() => "?").join(", ")})` : "";
  const zeroFilter = options.hideZero
    ? `AND NOT (ROUND(COALESCE(s.stallingstegoed, 0), 2) = 0 AND ROUND(COALESCE(a.saldo, 0), 2) = 0
        AND ROUND(${GAP1}, 2) = 0)`
    : "";
  const raw = await prisma.$queryRawUnsafe<RawRow[]>(`
    SELECT
      a.ID AS accountID,
      a.Email AS email,
      COALESCE(s.stallingstegoed, 0) AS saldo,
      a.saldo AS saldoOpgeslagen,
      CASE
        WHEN a.account_type <> 'USER' THEN NULL
        WHEN s.heeft_lopend = 1 THEN s.lopend + s.historisch
        ELSE 0
      END AS gebruiker,
      ${GAP1} AS gat1,
      CASE
        WHEN f.ID IS NULL THEN NULL
        ELSE COALESCE(f.code, '(geen code)')
      END AS txCode,
      c.CompanyName AS gemeente,
      COUNT(f.ID) AS n
    FROM accounts a
    LEFT JOIN (${stallingstegoedSql(undefined, { altijdHistorisch: options.berekening === "altijd_historisch" })}) s
      ON s.accountID = a.ID
    LEFT JOIN (
      SELECT accountID, SUM(saldo) AS saldo FROM historischesaldos GROUP BY accountID
    ) hs ON hs.accountID = a.ID
    LEFT JOIN financialtransactions f
      ON f.accountID = a.ID
     AND f.status = 'ok'
    LEFT JOIN contacts c ON c.ID = f.siteID
    WHERE (ROUND(COALESCE(s.stallingstegoed, 0), 2) <> 0 OR f.ID IS NOT NULL OR ROUND(${GAP1}, 2) <> 0)
      ${scopeFilter}
      ${testFilter}
      ${zeroFilter}
    GROUP BY
      a.ID,
      a.Email,
      s.accountID,
      s.heeft_lopend,
      s.lopend,
      s.historisch,
      a.account_type,
      s.stallingstegoed,
      hs.saldo,
      a.saldo,
      CASE
        WHEN f.ID IS NULL THEN NULL
        ELSE COALESCE(f.code, '(geen code)')
      END,
      c.CompanyName
    ORDER BY saldo DESC, a.Email
  `, ...scopeParams, ...testIds);

  const byAccount = new Map<string, SaldoOverzichtRow>();
  for (const row of raw) {
    let account = byAccount.get(row.accountID);
    if (!account) {
      account = {
        accountID: row.accountID,
        email: row.email,
        saldo: toNumber(row.saldo),
        saldoOpgeslagen: toNumber(row.saldoOpgeslagen),
        gebruiker: row.gebruiker == null ? null : toNumber(row.gebruiker),
        gat1: toNumber(row.gat1),
        transactiesPerType: [],
        gemeenten: [],
      };
      byAccount.set(row.accountID, account);
    }
    if (row.txCode) {
      const count = Number(row.n);
      const existing = account.transactiesPerType.find((item) => item.code === row.txCode);
      if (existing) existing.count += count;
      else account.transactiesPerType.push({ code: row.txCode, count });
    }
    if (row.gemeente && !account.gemeenten.includes(row.gemeente)) {
      account.gemeenten.push(row.gemeente);
    }
  }

  const rows = [...byAccount.values()];
  for (const row of rows) {
    row.transactiesPerType.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
    row.gemeenten.sort((a, b) => a.localeCompare(b, "nl"));
  }
  rows.sort((a, b) => b.saldo - a.saldo || (a.email ?? "").localeCompare(b.email ?? ""));

  // ColdFusion's privacy job sets accountID to NULL on archived rows, so these can only be totalled.
  const lost = await prisma.$queryRawUnsafe<{ gat: string; regels: bigint | number; bedrag: RawRow["saldo"] }[]>(`
    SELECT
      IF(COALESCE(paidToSiteID, paidBySiteID, sourceSiteID) IS NULL, 'gat3', 'gat2') AS gat,
      COUNT(*) AS regels,
      ROUND(SUM(amount), 2) AS bedrag
    FROM financialtransactions
    WHERE status = 'archived'
      AND (COALESCE(paidToSiteID, paidBySiteID, sourceSiteID) = '1'
        OR COALESCE(paidToSiteID, paidBySiteID, sourceSiteID) IS NULL)
    GROUP BY gat
  `);
  const archiefVerlies = (gat: string): SaldoOverzichtVerlies => {
    const row = lost.find((item) => item.gat === gat);
    return { regels: row ? Number(row.regels) : 0, bedrag: row ? toNumber(row.bedrag) : 0 };
  };
  return { rows, gat2: archiefVerlies("gat2"), gat3: archiefVerlies("gat3") };
}
