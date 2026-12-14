/**
 * Stallingstegoed as ColdFusion computes it (FinancialGateway.getStallingstegoedForAccount on
 * vw_stallingstegoeden): the account's financialtransactions with status 'ok' and code <> 'overboeking',
 * plus all its historischesaldos. An account without such a financialtransactions row has no view row
 * and its stallingstegoed is 0, also when historischesaldos still holds an amount.
 *
 * accounts.saldo is the stored copy. ColdFusion rewrites it with this value after every saved booking
 * (saveFinancialTransaction) and on every request of a logged-in user (Application.cfc).
 * See docs/stallingstegoed-berekening.md.
 */

import { updateRowsById } from "../queue/batch-sql";

type SqlDb = {
  $queryRawUnsafe: (query: string, ...values: unknown[]) => Promise<unknown>;
  $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<unknown>;
};

/**
 * One row per account that has a view row: accountID, lopend, historisch, stallingstegoed, laatste, heeft_lopend.
 * heeft_lopend is 1 when the account has an open booking, i.e. when ColdFusion would give it a view row.
 * With `idCount` the query takes that many `?` parameters for an accountID IN list.
 *
 * `altijdHistorisch` is a reporting variant that deviates from ColdFusion: accounts with only historischesaldos
 * get a row too, so their archived amount counts. Bookings and accounts.saldo always use the ColdFusion rule.
 */
export function stallingstegoedSql(idCount?: number, options: { altijdHistorisch?: boolean } = {}): string {
  const inList = idCount == null ? null : Array.from({ length: idCount }, () => "?").join(", ");
  const ftFilter = inList ? `AND ft.accountID IN (${inList})` : "";
  const histFilter = inList ? `WHERE accountID IN (${inList})` : "";
  if (options.altijdHistorisch) {
    return `
    SELECT
      u.accountID AS accountID,
      SUM(u.lopend) AS lopend,
      SUM(u.historisch) AS historisch,
      SUM(u.lopend) + SUM(u.historisch) AS stallingstegoed,
      MAX(u.laatste) AS laatste,
      MAX(u.heeft_lopend) AS heeft_lopend
    FROM (
      SELECT ft.accountID, SUM(ft.amount) AS lopend, 0 AS historisch, MAX(ft.transactionDate) AS laatste,
        1 AS heeft_lopend
      FROM financialtransactions ft
      WHERE ft.status = 'ok'
        AND ft.code <> 'overboeking'
        AND ft.accountID IS NOT NULL
        ${ftFilter}
      GROUP BY ft.accountID
      UNION ALL
      SELECT accountID, 0, SUM(saldo), NULL, 0
      FROM historischesaldos
      WHERE accountID IS NOT NULL ${inList ? `AND accountID IN (${inList})` : ""}
      GROUP BY accountID
    ) u
    GROUP BY u.accountID
  `;
  }
  return `
    SELECT
      ft.accountID AS accountID,
      SUM(ft.amount) AS lopend,
      COALESCE(h.saldo, 0) AS historisch,
      SUM(ft.amount) + COALESCE(h.saldo, 0) AS stallingstegoed,
      MAX(ft.transactionDate) AS laatste,
      1 AS heeft_lopend
    FROM financialtransactions ft
    LEFT JOIN (
      SELECT accountID, SUM(saldo) AS saldo
      FROM historischesaldos
      ${histFilter}
      GROUP BY accountID
    ) h ON h.accountID = ft.accountID
    WHERE ft.status = 'ok'
      AND ft.code <> 'overboeking'
      AND ft.accountID IS NOT NULL
      ${ftFilter}
    GROUP BY ft.accountID, h.saldo
  `;
}

function toNumber(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "object" && "toNumber" in value) {
    const decimal = value as { toNumber: () => number };
    if (typeof decimal.toNumber === "function") return decimal.toNumber();
  }
  return Number(value);
}

/** Stallingstegoed per account. Accounts without a view row get 0. */
export async function loadStallingstegoeden(db: SqlDb, accountIDs: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(accountIDs.filter((id) => id))];
  const result = new Map<string, number>(ids.map((id) => [id, 0]));
  if (ids.length === 0) return result;
  const rows = (await db.$queryRawUnsafe(stallingstegoedSql(ids.length), ...ids, ...ids)) as {
    accountID: string;
    stallingstegoed: unknown;
  }[];
  for (const row of rows) {
    const value = Math.round(toNumber(row.stallingstegoed) * 100) / 100;
    result.set(row.accountID, Number.isFinite(value) ? value : 0);
  }
  return result;
}

/** BikeparkAccount.recalculateAccountBalance + setDateLastSaldoUpdate(now()) for each account. */
export async function refreshAccountSaldos(db: SqlDb, accountIDs: string[]): Promise<Map<string, number>> {
  const saldos = await loadStallingstegoeden(db, accountIDs);
  await updateRowsById(
    db,
    "accounts",
    "ID",
    [...saldos.entries()].map(([id, saldo]) => ({ id, set: { saldo } })),
    { dateLastSaldoUpdate: new Date() }
  );
  return saldos;
}
