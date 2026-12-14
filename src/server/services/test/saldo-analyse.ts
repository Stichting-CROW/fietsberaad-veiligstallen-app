import { Prisma } from "~/generated/prisma-client";
import { prisma } from "~/server/db";
import { serializeDbDateTime } from "~/utils/datetime-nl";
import { stallingstegoedSql } from "~/server/services/saldo/stallingstegoed";
import {
  GOUDA_STALLINGEN,
  type SaldoAnalyseScope,
  type SaldoAnalyseTestaccounts,
  type SaldoBerekening,
} from "./saldo-analyse-scope";
import { TEST_ACCOUNTS, TEST_PASSES } from "./saldo-analyse-testdata";

export type SaldoAnalyseFormat = "text" | "count" | "euro" | "date" | "account" | "fms_account";

export type SaldoAnalyseColumn = {
  key: string;
  label: string;
  format: SaldoAnalyseFormat;
};

export type SaldoAnalyseValue = string | number | null;

export type SaldoAnalyseSection = {
  key: string;
  title: string;
  description: string;
  columns: SaldoAnalyseColumn[];
} & ({ rows: Record<string, SaldoAnalyseValue>[] } | { error: string });

export type SaldoAnalyseReport = {
  generatedAt: string;
  durationMs: number;
  scope: SaldoAnalyseScope;
  testaccounts: SaldoAnalyseTestaccounts;
  berekening: SaldoBerekening;
  sections: SaldoAnalyseSection[];
};

/** Session-scoped: only visible on the connection of the interactive transaction below. */
const TEMP_TABLE = "tmp_saldo_analyse";
const GOUDA_TABLE = "tmp_saldo_gouda";
const PAS_TABLE = "tmp_saldo_pas";

const FEE_CODES = "'Stallingstransactie', 'Afwaardering in stalling'";
const PAYMENT_CODES = "'betaling in stalling', 'restitutie in stalling', 'afwaardering in stalling'";

// financialtransactions has no index on bikeparkID, so the accounts are collected once.
const CREATE_GOUDA_TABLE = `
  CREATE TEMPORARY TABLE ${GOUDA_TABLE} AS
  SELECT DISTINCT accountID
  FROM financialtransactions
  WHERE bikeparkID IN (${GOUDA_STALLINGEN.map((id) => `'${id}'`).join(", ")})
    AND accountID IS NOT NULL
`;

type AccountFilter = (column: string) => string;

const sqlList = (values: readonly string[]) => values.map((value) => `'${value.replace(/'/g, "''")}'`).join(", ");

function scopeFilter(scope: SaldoAnalyseScope): AccountFilter {
  if (scope === "gouda") return (column) => `${column} IN (SELECT accountID FROM ${GOUDA_TABLE})`;
  if (scope === "zonder_gouda") {
    return (column) => `(${column} IS NULL OR ${column} NOT IN (SELECT accountID FROM ${GOUDA_TABLE}))`;
  }
  return () => "1 = 1";
}

function accountFilter(scope: SaldoAnalyseScope, testaccounts: SaldoAnalyseTestaccounts): AccountFilter {
  const byScope = scopeFilter(scope);
  if (testaccounts === "met" || TEST_ACCOUNTS.length === 0) return byScope;
  const ids = sqlList(TEST_ACCOUNTS.map((account) => account.id));
  return (column) => `${byScope(column)} AND (${column} IS NULL OR ${column} NOT IN (${ids}))`;
}

function createTempTable(filter: AccountFilter, berekening: SaldoBerekening): string {
  return `
    CREATE TEMPORARY TABLE ${TEMP_TABLE} AS
    SELECT
      a.ID AS accountID,
      a.account_type,
      a.saldo AS saldo_opgeslagen,
      s.lopend,
      s.historisch,
      s.stallingstegoed,
      s.laatste
    FROM (${stallingstegoedSql(undefined, { altijdHistorisch: berekening === "altijd_historisch" })}) s
    JOIN accounts a ON a.ID = s.accountID
    WHERE s.stallingstegoed <> 0
      AND ${filter("a.ID")}
  `;
}

type SectionQuery = {
  key: string;
  title: string;
  description: string;
  columns: SaldoAnalyseColumn[];
  /** Sections that do not read the temp table apply the scope themselves. */
  sql: string | ((filter: AccountFilter) => string);
  /** Adds a "Totaal" row summing these columns. */
  grandTotal?: { sumKeys: string[]; countKeys?: string[] };
};

const col = (key: string, label: string, format: SaldoAnalyseFormat = "text"): SaldoAnalyseColumn => ({
  key,
  label,
  format,
});

// Passes are collected from the (small) temp table outward, via the accountID indexes on accounts_pasids and
// gemeenteaccounts. accounts_pasids.AccountID holds either accounts.ID or gemeenteaccounts.ID.
// MySQL cannot reopen a temporary table in one statement, hence two inserts instead of a UNION.
function createPasTable(testaccounts: SaldoAnalyseTestaccounts): string[] {
  const passFilter =
    testaccounts === "zonder" && TEST_PASSES.length > 0 ? `WHERE p.PasID NOT IN (${sqlList(TEST_PASSES)})` : "";
  return [
    `CREATE TEMPORARY TABLE ${PAS_TABLE} AS
      SELECT p.ID AS passRowID, p.SiteID AS dataeigenaarID, p.PasID, p.Pastype, t.accountID, t.stallingstegoed
      FROM ${TEMP_TABLE} t
      JOIN accounts_pasids p ON p.AccountID = t.accountID
      ${passFilter}`,
    `INSERT INTO ${PAS_TABLE}
      SELECT p.ID, p.SiteID, p.PasID, p.Pastype, t.accountID, t.stallingstegoed
      FROM ${TEMP_TABLE} t
      JOIN gemeenteaccounts ga ON ga.AccountID = t.accountID
      JOIN accounts_pasids p ON p.AccountID = ga.ID
      ${passFilter}`,
    `ALTER TABLE ${PAS_TABLE} ADD INDEX idx_account (accountID)`,
  ];
}

function passList(key: string, title: string, sign: "> 0" | "< 0"): SectionQuery {
  return {
    key,
    title,
    description:
      "Eén regel per pas. Het saldo is het stallingstegoed van het gekoppelde account; heeft een account meerdere passen, dan staat hetzelfde bedrag bij elke pas.",
    columns: [
      col("dataeigenaar", "Data-eigenaar"),
      col("pasID", "Pasnummer"),
      col("pastype", "Pastype"),
      col("accountID", "Account", "account"),
      col("fms", "FMS", "fms_account"),
      col("email", "E-mail"),
      col("saldo", "Saldo", "euro"),
    ],
    sql: `
      SELECT
        COALESCE(c.CompanyName, '(onbekend)') AS dataeigenaar,
        p.PasID AS pasID,
        p.Pastype AS pastype,
        p.accountID,
        p.accountID AS fms,
        a.Email AS email,
        p.stallingstegoed AS saldo
      FROM ${PAS_TABLE} p
      JOIN accounts a ON a.ID = p.accountID
      LEFT JOIN contacts c ON c.ID = p.dataeigenaarID
      WHERE p.stallingstegoed ${sign}
      ORDER BY dataeigenaar, ABS(p.stallingstegoed) DESC, p.PasID
    `,
  };
}

const RAPPORT_SECTIONS: SectionQuery[] = [
  {
    key: "rapport_dataeigenaar",
    title: "Saldo per data-eigenaar",
    description:
      "Per data-eigenaar van de pas: accounts met tegoed of schuld en de som daarvan, elk account één keer per data-eigenaar. Een account met passen bij meerdere data-eigenaren telt bij elk van hen mee. Accounts met saldo maar zonder pas staan onder '(geen pas)'.",
    columns: [
      col("dataeigenaar", "Data-eigenaar"),
      col("accounts_tegoed", "Accounts met tegoed", "count"),
      col("som_tegoed", "Som tegoed", "euro"),
      col("accounts_schuld", "Accounts met schuld", "count"),
      col("som_schuld", "Som schuld", "euro"),
      col("netto", "Netto", "euro"),
    ],
    grandTotal: {
      sumKeys: ["som_tegoed", "som_schuld", "netto"],
      countKeys: ["accounts_tegoed", "accounts_schuld"],
    },
    sql: `
      SELECT
        CASE WHEN x.accountID IS NULL THEN '(geen pas)' ELSE COALESCE(c.CompanyName, '(onbekend)') END AS dataeigenaar,
        SUM(t.stallingstegoed > 0) AS accounts_tegoed,
        ROUND(SUM(CASE WHEN t.stallingstegoed > 0 THEN t.stallingstegoed ELSE 0 END), 2) AS som_tegoed,
        SUM(t.stallingstegoed < 0) AS accounts_schuld,
        ROUND(SUM(CASE WHEN t.stallingstegoed < 0 THEN t.stallingstegoed ELSE 0 END), 2) AS som_schuld,
        ROUND(SUM(t.stallingstegoed), 2) AS netto
      FROM ${TEMP_TABLE} t
      LEFT JOIN (SELECT DISTINCT dataeigenaarID, accountID FROM ${PAS_TABLE}) x ON x.accountID = t.accountID
      LEFT JOIN contacts c ON c.ID = x.dataeigenaarID
      GROUP BY dataeigenaar
      ORDER BY dataeigenaar
    `,
  },
];

const PAS_SECTIONS: SectionQuery[] = [
  passList("pas_tegoed", "Passen met positief saldo", "> 0"),
  passList("pas_schuld", "Passen met negatief saldo", "< 0"),
];

const DETAIL_SECTIONS: SectionQuery[] = [
  {
    key: "totalen",
    title: "Totalen per accounttype",
    description:
      "Stallingstegoed zoals ColdFusion het berekent (vw_stallingstegoeden): lopende boekingen (status ok, geen overboeking) plus historischesaldos, alleen voor accounts met minstens één lopende boeking. Positief is tegoed, negatief is tekort.",
    columns: [
      col("account_type", "Accounttype"),
      col("accounts", "Accounts", "count"),
      col("met_tegoed", "Met tegoed", "count"),
      col("met_tekort", "Met tekort", "count"),
      col("som_tegoed", "Som tegoed", "euro"),
      col("som_tekort", "Som tekort", "euro"),
      col("netto", "Netto", "euro"),
    ],
    sql: `
      SELECT
        IF(GROUPING(account_type), 'totaal', account_type) AS account_type,
        COUNT(*) AS accounts,
        SUM(stallingstegoed > 0) AS met_tegoed,
        SUM(stallingstegoed < 0) AS met_tekort,
        ROUND(SUM(CASE WHEN stallingstegoed > 0 THEN stallingstegoed ELSE 0 END), 2) AS som_tegoed,
        ROUND(SUM(CASE WHEN stallingstegoed < 0 THEN stallingstegoed ELSE 0 END), 2) AS som_tekort,
        ROUND(SUM(stallingstegoed), 2) AS netto
      FROM ${TEMP_TABLE}
      GROUP BY account_type WITH ROLLUP
    `,
  },
  {
    key: "leeftijd",
    title: "Tekort naar leeftijd",
    description: "Ingedeeld op de laatste lopende boeking van het account.",
    columns: [
      col("account_type", "Accounttype"),
      col("leeftijd", "Laatste boeking"),
      col("accounts", "Accounts", "count"),
      col("tekort", "Tekort", "euro"),
    ],
    sql: `
      SELECT
        account_type,
        CASE
          WHEN laatste >= NOW() - INTERVAL 3 MONTH THEN '1 < 3 maanden'
          WHEN laatste >= NOW() - INTERVAL 1 YEAR THEN '2 3-12 maanden'
          WHEN laatste >= NOW() - INTERVAL 18 MONTH THEN '3 12-18 maanden'
          ELSE '4 > 18 maanden'
        END AS leeftijd,
        COUNT(*) AS accounts,
        ROUND(SUM(stallingstegoed), 2) AS tekort
      FROM ${TEMP_TABLE}
      WHERE stallingstegoed < 0
      GROUP BY account_type, leeftijd
      ORDER BY account_type, leeftijd
    `,
  },
  {
    key: "grootte",
    title: "Tekort naar grootte",
    description: "Veel kleine tekorten of een paar uitschieters.",
    columns: [
      col("account_type", "Accounttype"),
      col("klasse", "Klasse"),
      col("accounts", "Accounts", "count"),
      col("tekort", "Tekort", "euro"),
    ],
    sql: `
      SELECT
        account_type,
        CASE
          WHEN stallingstegoed >= -5 THEN '1 0 tot -5'
          WHEN stallingstegoed >= -25 THEN '2 -5 tot -25'
          WHEN stallingstegoed >= -100 THEN '3 -25 tot -100'
          WHEN stallingstegoed >= -500 THEN '4 -100 tot -500'
          ELSE '5 < -500'
        END AS klasse,
        COUNT(*) AS accounts,
        ROUND(SUM(stallingstegoed), 2) AS tekort
      FROM ${TEMP_TABLE}
      WHERE stallingstegoed < 0
      GROUP BY account_type, klasse
      ORDER BY account_type, klasse
    `,
  },
  {
    key: "tegoed_leeftijd",
    title: "Tegoed naar leeftijd",
    description: "Ingedeeld op de laatste lopende boeking van het account.",
    columns: [
      col("account_type", "Accounttype"),
      col("leeftijd", "Laatste boeking"),
      col("accounts", "Accounts", "count"),
      col("tegoed", "Tegoed", "euro"),
    ],
    sql: `
      SELECT
        account_type,
        CASE
          WHEN laatste >= NOW() - INTERVAL 3 MONTH THEN '1 < 3 maanden'
          WHEN laatste >= NOW() - INTERVAL 1 YEAR THEN '2 3-12 maanden'
          WHEN laatste >= NOW() - INTERVAL 18 MONTH THEN '3 12-18 maanden'
          ELSE '4 > 18 maanden'
        END AS leeftijd,
        COUNT(*) AS accounts,
        ROUND(SUM(stallingstegoed), 2) AS tegoed
      FROM ${TEMP_TABLE}
      WHERE stallingstegoed > 0
      GROUP BY account_type, leeftijd
      ORDER BY account_type, leeftijd
    `,
  },
  {
    key: "tegoed_grootte",
    title: "Tegoed naar grootte",
    description: "Veel kleine tegoeden of een paar uitschieters.",
    columns: [
      col("account_type", "Accounttype"),
      col("klasse", "Klasse"),
      col("accounts", "Accounts", "count"),
      col("tegoed", "Tegoed", "euro"),
    ],
    sql: `
      SELECT
        account_type,
        CASE
          WHEN stallingstegoed <= 5 THEN '1 0 tot 5'
          WHEN stallingstegoed <= 25 THEN '2 5 tot 25'
          WHEN stallingstegoed <= 100 THEN '3 25 tot 100'
          WHEN stallingstegoed <= 500 THEN '4 100 tot 500'
          ELSE '5 > 500'
        END AS klasse,
        COUNT(*) AS accounts,
        ROUND(SUM(stallingstegoed), 2) AS tegoed
      FROM ${TEMP_TABLE}
      WHERE stallingstegoed > 0
      GROUP BY account_type, klasse
      ORDER BY account_type, klasse
    `,
  },
  {
    key: "codes",
    title: "Lopende boekingen van accounts met tekort, per code",
    description:
      "Codes hoofdlettergevoelig: 'Afwaardering in stalling' is een kostencorrectie, 'afwaardering in stalling' een betaalwijze.",
    columns: [
      col("account_type", "Accounttype"),
      col("code", "Code"),
      col("regels", "Regels", "count"),
      col("bedrag", "Bedrag", "euro"),
    ],
    sql: `
      SELECT
        t.account_type,
        MIN(ft.code) AS code,
        COUNT(*) AS regels,
        ROUND(SUM(ft.amount), 2) AS bedrag
      FROM financialtransactions ft
      JOIN ${TEMP_TABLE} t ON t.accountID = ft.accountID
      WHERE ft.status = 'ok'
        AND ft.code <> 'overboeking'
        AND t.stallingstegoed < 0
      GROUP BY t.account_type, BINARY ft.code
      ORDER BY bedrag
    `,
  },
  {
    key: "stallingen",
    title: "Onbetaalde bezoeken per stalling",
    description:
      "Kosten en betalingen per bezoek (transactionID) van accounts met tekort. Veel bezoeken zonder betaling wijst op een FMS dat betalingen niet doorgeeft. De 30 grootste verschillen.",
    columns: [
      col("bikeparkID", "StallingsID"),
      col("titel", "Stalling"),
      col("bezoeken", "Bezoeken", "count"),
      col("zonder_betaling", "Zonder betaling", "count"),
      col("kosten", "Kosten", "euro"),
      col("betaald", "Betaald", "euro"),
      col("verschil", "Verschil", "euro"),
    ],
    sql: `
      SELECT
        v.bikeparkID,
        fs.Title AS titel,
        COUNT(*) AS bezoeken,
        SUM(v.betaald = 0) AS zonder_betaling,
        ROUND(SUM(v.kosten), 2) AS kosten,
        ROUND(SUM(v.betaald), 2) AS betaald,
        ROUND(SUM(v.betaald - v.kosten), 2) AS verschil
      FROM (
        SELECT
          accountID, transactionID, bikeparkID,
          -SUM(CASE WHEN BINARY code IN (${FEE_CODES}) THEN amount ELSE 0 END) AS kosten,
          SUM(CASE WHEN BINARY code IN (${PAYMENT_CODES}) THEN amount ELSE 0 END) AS betaald
        FROM financialtransactions
        WHERE status = 'ok' AND transactionID IS NOT NULL
        GROUP BY accountID, transactionID, bikeparkID
      ) v
      JOIN ${TEMP_TABLE} t ON t.accountID = v.accountID AND t.stallingstegoed < 0
      LEFT JOIN fietsenstallingen fs ON fs.StallingsID = v.bikeparkID
      GROUP BY v.bikeparkID, fs.Title
      ORDER BY verschil
      LIMIT 30
    `,
  },
  {
    key: "trend",
    title: "Kosten en betalingen per maand (24 maanden)",
    description:
      "Alle accounts binnen de selectie. Een gat dat vanaf een bepaalde maand ontstaat wijst op een cutover of een client die geen betaling meer stuurt.",
    columns: [
      col("maand", "Maand"),
      col("kosten", "Kosten", "euro"),
      col("betaald_in_stalling", "Betaald in stalling", "euro"),
      col("overig", "Overig", "euro"),
    ],
    sql: (filter) => `
      SELECT
        DATE_FORMAT(transactionDate, '%Y-%m') AS maand,
        ROUND(-SUM(CASE WHEN BINARY code IN (${FEE_CODES}) THEN amount ELSE 0 END), 2) AS kosten,
        ROUND(SUM(CASE WHEN BINARY code IN (${PAYMENT_CODES}) THEN amount ELSE 0 END), 2) AS betaald_in_stalling,
        ROUND(SUM(CASE WHEN BINARY code NOT IN (${FEE_CODES}, ${PAYMENT_CODES}, 'overboeking') THEN amount ELSE 0 END), 2) AS overig
      FROM financialtransactions
      WHERE status = 'ok'
        AND transactionDate >= NOW() - INTERVAL 24 MONTH
        AND ${filter("accountID")}
      GROUP BY maand
      ORDER BY maand
    `,
  },
];

function appendGrandTotal(
  section: SectionQuery,
  rows: Record<string, SaldoAnalyseValue>[]
): Record<string, SaldoAnalyseValue>[] {
  const spec = section.grandTotal;
  if (!spec || rows.length === 0) return rows;
  const labelKey = section.columns[0]?.key;
  if (!labelKey) return rows;
  const total: Record<string, SaldoAnalyseValue> = { [labelKey]: "Totaal" };
  if (spec.sumKeys.length === 0 && (spec.countKeys?.length ?? 0) === 0) return rows;
  for (const key of spec.sumKeys) {
    const sum = rows.reduce((acc, row) => acc + (Number(row[key]) || 0), 0);
    total[key] = Math.round(sum * 100) / 100;
  }
  for (const key of spec.countKeys ?? []) {
    if (key === "accountID") {
      total[key] = rows.filter((row) => row.accountID != null).length;
    } else {
      total[key] = rows.reduce((acc, row) => acc + (Number(row[key]) || 0), 0);
    }
  }
  return [...rows, total];
}

function toValue(value: unknown): SaldoAnalyseValue {
  if (value == null) return null;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" || typeof value === "string") return value;
  if (value instanceof Date) return serializeDbDateTime(value);
  if (value instanceof Uint8Array) return Buffer.from(value).toString("utf8");
  if (typeof value === "object" && "toNumber" in value) {
    const decimal = value as { toNumber: () => number };
    if (typeof decimal.toNumber === "function") return decimal.toNumber();
  }
  return String(value);
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Query mislukt";
  const line =
    error.message
      .split("\n")
      .map((part) => part.trim())
      .find((part) => part.length > 0 && !part.startsWith("Invalid `")) ?? "Query mislukt";
  return line.slice(0, 300);
}

async function runSection(
  tx: Prisma.TransactionClient,
  section: SectionQuery,
  filter: AccountFilter
): Promise<SaldoAnalyseSection> {
  const { sql, ...meta } = section;
  try {
    const raw = await tx.$queryRawUnsafe<Record<string, unknown>[]>(typeof sql === "string" ? sql : sql(filter));
    let rows = raw.map((row) =>
      Object.fromEntries(section.columns.map((column) => [column.key, toValue(row[column.key])]))
    );
    rows = appendGrandTotal(section, rows);
    return { ...meta, rows };
  } catch (error) {
    console.error(`[saldo-analyse] ${section.key}`, error);
    return { ...meta, error: errorMessage(error) };
  }
}

export async function loadSaldoAnalyse(
  scope: SaldoAnalyseScope = "zonder_gouda",
  testaccounts: SaldoAnalyseTestaccounts = "zonder",
  berekening: SaldoBerekening = "coldfusion"
): Promise<SaldoAnalyseReport> {
  const started = Date.now();
  const filter = accountFilter(scope, testaccounts);
  const dropTables = `DROP TEMPORARY TABLE IF EXISTS ${TEMP_TABLE}, ${GOUDA_TABLE}, ${PAS_TABLE}`;
  const allSections = [...RAPPORT_SECTIONS, ...DETAIL_SECTIONS, ...PAS_SECTIONS];
  const sections = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(dropTables);
      try {
        await tx.$executeRawUnsafe(CREATE_GOUDA_TABLE);
        // Azure MySQL can add an invisible primary key (sql_generate_invisible_primary_key), so a second PK fails.
        await tx.$executeRawUnsafe(`ALTER TABLE ${GOUDA_TABLE} ADD INDEX idx_account (accountID)`);
        await tx.$executeRawUnsafe(createTempTable(filter, berekening));
        await tx.$executeRawUnsafe(`ALTER TABLE ${TEMP_TABLE} ADD INDEX idx_account (accountID)`);
        for (const statement of createPasTable(testaccounts)) {
          await tx.$executeRawUnsafe(statement);
        }
        const results: SaldoAnalyseSection[] = [];
        for (const section of allSections) {
          results.push(await runSection(tx, section, filter));
        }
        return results;
      } finally {
        await tx.$executeRawUnsafe(dropTables);
      }
    },
    { maxWait: 10_000, timeout: 360_000 }
  );
  return { generatedAt: new Date().toISOString(), durationMs: Date.now() - started, scope, testaccounts, berekening, sections };
}
