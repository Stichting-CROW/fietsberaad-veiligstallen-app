import mysql from "mysql2/promise";

const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "mysql", "::1"]);

function assertTarget(databaseUrl) {
  if (process.env.TEST_ENV_BOOTSTRAP !== "1") {
    throw new Error("Testomgeving-bootstrap staat uit (TEST_ENV_BOOTSTRAP=1)");
  }
  if (process.env.NEXT_PUBLIC_APP_ENV === "production") {
    throw new Error("Bootstrap mag niet aanstaan als NEXT_PUBLIC_APP_ENV=production");
  }
  const url = new URL(databaseUrl);
  const host = url.hostname.toLowerCase();
  if (host.endsWith(".database.azure.com") || !ALLOWED_HOSTS.has(host)) {
    throw new Error(`DATABASE_URL host '${url.hostname}' is niet toegestaan voor transactionKey-bootstrap`);
  }
}

/**
 * prisma db push creates transactionKey as a plain INT, because the schema
 * cannot declare a VIRTUAL generated column. The unique key accountID_2_visit
 * needs IFNULL(transactionID, 0), so this replaces a plain column with the
 * virtual one and makes sure the index exists. accountID_2 is left alone:
 * dropping it is a separate step on an existing database.
 */
export async function ensureFinancialtransactionsKey() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error("DATABASE_URL ontbreekt");
  assertTarget(databaseUrl);

  const url = new URL(databaseUrl);
  const connection = await mysql.createConnection({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
  });

  try {
    const [tables] = await connection.query(
      `SELECT 1 AS ok FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name = 'financialtransactions' LIMIT 1`,
    );
    if (tables.length === 0) return;

    const [columns] = await connection.query(
      `SELECT EXTRA, GENERATION_EXPRESSION
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'financialtransactions'
         AND COLUMN_NAME = 'transactionKey'`,
    );
    const column = columns[0];
    const isVirtual =
      column &&
      String(column.EXTRA).toUpperCase().includes("VIRTUAL") &&
      String(column.GENERATION_EXPRESSION).toLowerCase().includes("transactionid");

    if (!isVirtual) {
      const [indexes] = await connection.query(
        `SELECT 1 AS ok FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'financialtransactions'
           AND INDEX_NAME = 'accountID_2_visit'
         LIMIT 1`,
      );
      if (indexes.length > 0) {
        await connection.query("ALTER TABLE `financialtransactions` DROP INDEX `accountID_2_visit`");
      }
      if (column) {
        await connection.query("ALTER TABLE `financialtransactions` DROP COLUMN `transactionKey`");
      }
      await connection.query(
        "ALTER TABLE `financialtransactions` ADD COLUMN `transactionKey` INT GENERATED ALWAYS AS (IFNULL(`transactionID`, 0)) VIRTUAL",
      );
    }

    const [visitIndex] = await connection.query(
      `SELECT 1 AS ok FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'financialtransactions'
         AND INDEX_NAME = 'accountID_2_visit'
       LIMIT 1`,
    );
    if (visitIndex.length === 0) {
      await connection.query(
        "ALTER TABLE `financialtransactions` ADD UNIQUE INDEX `accountID_2_visit` (`accountID`, `transactionDate`, `amount`, `status`, `code`, `bikeparkID`, `transactionKey`)",
      );
    }
  } finally {
    await connection.end();
  }
}

const isDirectRun = process.argv[1]?.endsWith("ensure-financialtransactions-key.mjs");
if (isDirectRun) {
  ensureFinancialtransactionsKey()
    .then(() => {
      console.log("financialtransactions.transactionKey is VIRTUAL IFNULL(transactionID, 0)");
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
