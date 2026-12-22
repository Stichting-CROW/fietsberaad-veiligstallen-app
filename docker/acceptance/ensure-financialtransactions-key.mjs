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

async function column(connection, name) {
  const [rows] = await connection.query(
    `SELECT EXTRA, GENERATION_EXPRESSION
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'financialtransactions'
       AND COLUMN_NAME = ?`,
    [name],
  );
  return rows[0] ?? null;
}

function isVirtualFor(columnRow, sourceColumn) {
  return (
    columnRow &&
    String(columnRow.EXTRA).toUpperCase().includes("VIRTUAL") &&
    String(columnRow.GENERATION_EXPRESSION).toLowerCase().includes(sourceColumn.toLowerCase())
  );
}

async function hasIndex(connection, name) {
  const [rows] = await connection.query(
    `SELECT 1 AS ok FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'financialtransactions'
       AND INDEX_NAME = ?
     LIMIT 1`,
    [name],
  );
  return rows.length > 0;
}

async function dropIndexIfPresent(connection, name) {
  if (await hasIndex(connection, name)) {
    await connection.query(`ALTER TABLE \`financialtransactions\` DROP INDEX \`${name}\``);
  }
}

/**
 * prisma db push creates transactionKey and betalingKey as plain INT, because the
 * schema cannot declare a VIRTUAL generated column. The unique key accountID_2_source
 * needs IFNULL(transactionID, 0) and IFNULL(betalingID, 0), so this replaces a
 * plain column with the virtual one and makes sure the index exists. Older keys
 * accountID_2 and accountID_2_visit are dropped once the new key is in place.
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

    const transactionKey = await column(connection, "transactionKey");
    if (!isVirtualFor(transactionKey, "transactionid")) {
      await dropIndexIfPresent(connection, "accountID_2_visit");
      await dropIndexIfPresent(connection, "accountID_2_source");
      if (transactionKey) {
        await connection.query("ALTER TABLE `financialtransactions` DROP COLUMN `transactionKey`");
      }
      await connection.query(
        "ALTER TABLE `financialtransactions` ADD COLUMN `transactionKey` INT GENERATED ALWAYS AS (IFNULL(`transactionID`, 0)) VIRTUAL",
      );
    }

    if (!(await column(connection, "betalingID"))) {
      await connection.query("ALTER TABLE `financialtransactions` ADD COLUMN `betalingID` INT NULL");
    }

    const betalingKey = await column(connection, "betalingKey");
    if (!isVirtualFor(betalingKey, "betalingid")) {
      await dropIndexIfPresent(connection, "accountID_2_source");
      if (betalingKey) {
        await connection.query("ALTER TABLE `financialtransactions` DROP COLUMN `betalingKey`");
      }
      await connection.query(
        "ALTER TABLE `financialtransactions` ADD COLUMN `betalingKey` INT GENERATED ALWAYS AS (IFNULL(`betalingID`, 0)) VIRTUAL",
      );
    }

    if (!(await hasIndex(connection, "accountID_2_source"))) {
      await connection.query(
        "ALTER TABLE `financialtransactions` ADD UNIQUE INDEX `accountID_2_source` (`accountID`, `transactionDate`, `amount`, `status`, `code`, `bikeparkID`, `transactionKey`, `betalingKey`)",
      );
    }

    if (await hasIndex(connection, "accountID_2_source")) {
      await dropIndexIfPresent(connection, "accountID_2_visit");
      await dropIndexIfPresent(connection, "accountID_2");
    }
  } finally {
    await connection.end();
  }
}

const isDirectRun = process.argv[1]?.endsWith("ensure-financialtransactions-key.mjs");
if (isDirectRun) {
  ensureFinancialtransactionsKey()
    .then(() => {
      console.log("financialtransactions.transactionKey and betalingKey are VIRTUAL");
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
