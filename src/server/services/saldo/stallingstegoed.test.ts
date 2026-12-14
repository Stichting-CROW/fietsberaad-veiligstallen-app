import assert from "node:assert/strict";
import test from "node:test";
import { loadStallingstegoeden, refreshAccountSaldos, stallingstegoedSql } from "./stallingstegoed";

function fakeDb(rows: { accountID: string; stallingstegoed: unknown }[]) {
  const calls: { sql: string; values: unknown[] }[] = [];
  return {
    calls,
    db: {
      $queryRawUnsafe: async (sql: string, ...values: unknown[]) => {
        calls.push({ sql, values });
        return rows;
      },
      $executeRawUnsafe: async (sql: string, ...values: unknown[]) => {
        calls.push({ sql, values });
        return 0;
      },
    },
  };
}

test("only open ok bookings without overboeking start a row", () => {
  const sql = stallingstegoedSql();
  assert.match(sql, /FROM financialtransactions ft/);
  assert.match(sql, /ft\.status = 'ok'/);
  assert.match(sql, /ft\.code <> 'overboeking'/);
  assert.match(sql, /LEFT JOIN \(\s*SELECT accountID, SUM\(saldo\) AS saldo\s*FROM historischesaldos/);
});

test("an id filter binds the ids for historischesaldos and financialtransactions", () => {
  const sql = stallingstegoedSql(2);
  assert.equal(sql.split("?").length - 1, 4);
});

test("an account without a view row is 0, also with historischesaldos", async () => {
  const { db, calls } = fakeDb([{ accountID: "a", stallingstegoed: "-12.50" }]);
  const saldos = await loadStallingstegoeden(db, ["a", "b", "a"]);
  assert.deepEqual([...saldos.entries()], [["a", -12.5], ["b", 0]]);
  assert.deepEqual(calls[0]?.values, ["a", "b", "a", "b"]);
});

test("refresh writes every account and the update time", async () => {
  const { db, calls } = fakeDb([{ accountID: "a", stallingstegoed: 5 }]);
  await refreshAccountSaldos(db, ["a", "b"]);
  const update = calls[1];
  assert.match(update?.sql ?? "", /^UPDATE `accounts` SET `saldo` = CASE `ID`/);
  assert.match(update?.sql ?? "", /`dateLastSaldoUpdate` = \?/);
  assert.deepEqual(update?.values.slice(0, 4), ["a", 5, "b", 0]);
});
