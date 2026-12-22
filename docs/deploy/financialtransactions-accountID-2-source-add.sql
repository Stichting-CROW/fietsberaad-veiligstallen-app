-- Add unique key accountID_2_source on financialtransactions.
-- Same columns as accountID_2_visit, plus betalingKey = IFNULL(betalingID, 0),
-- so two top-ups of one account can book the same amount in the same second.
-- Rows without a queue payment (betalingID NULL) still collide with each other.
-- ColdFusion does not write betalingID; its ledger rows keep betalingKey 0.
--
-- A generated column plus an index in one ALTER is rejected (INPLACE / COPY).
-- These steps stay INPLACE: column, virtual key, then the unique index.
--
-- Idempotent. Run with the target schema selected as default schema.
-- Does not drop accountID_2_visit. Run financialtransactions-accountID-2-visit-drop.sql after the post-check.
-- LOCK=NONE: reads and writes continue. A long transaction on this table can delay the start.

SELECT DATABASE() AS target_schema, VERSION() AS mysql_version;

SET @has_id := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND COLUMN_NAME = 'betalingID'
);
SET @sql := IF(@has_id = 0,
  'ALTER TABLE `financialtransactions`
     ADD COLUMN `betalingID` INT NULL,
     ALGORITHM=INPLACE,
     LOCK=NONE',
  'SELECT ''betalingID already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND COLUMN_NAME = 'betalingKey'
);
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `financialtransactions`
     ADD COLUMN `betalingKey` INT
       GENERATED ALWAYS AS (IFNULL(`betalingID`, 0)) VIRTUAL,
     ALGORITHM=INPLACE,
     LOCK=NONE',
  'SELECT ''betalingKey already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_new := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND INDEX_NAME = 'accountID_2_source'
);
SET @sql := IF(@has_new = 0,
  'ALTER TABLE `financialtransactions`
    ADD UNIQUE INDEX `accountID_2_source` (
      `accountID`,
      `transactionDate`,
      `amount`,
      `status`,
      `code`,
      `bikeparkID`,
      `transactionKey`,
      `betalingKey`
    ),
    ALGORITHM=INPLACE,
    LOCK=NONE',
  'SELECT ''accountID_2_source already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Post-check: virtual column, then eight index parts ending in betalingKey.
SELECT COLUMN_NAME, COLUMN_TYPE, EXTRA, GENERATION_EXPRESSION
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'financialtransactions'
  AND COLUMN_NAME IN ('betalingID', 'betalingKey')
ORDER BY COLUMN_NAME;

SELECT SEQ_IN_INDEX, COLUMN_NAME, NON_UNIQUE
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'financialtransactions'
  AND INDEX_NAME = 'accountID_2_source'
ORDER BY SEQ_IN_INDEX;
