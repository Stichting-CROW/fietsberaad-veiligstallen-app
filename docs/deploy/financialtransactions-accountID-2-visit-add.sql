-- Add unique key accountID_2_visit on financialtransactions.
-- Same columns as accountID_2, plus transactionKey = IFNULL(transactionID, 0),
-- so two visits of one account can book the same amount in the same second.
-- Rows without a visit (transactionID NULL) still collide with each other.
--
-- A functional index adds a hidden virtual column and the index in one ALTER.
-- MySQL rejects that combination with ALGORITHM=INPLACE (error 1846) and
-- ALGORITHM=COPY would rebuild the table. These two steps stay INPLACE:
-- first the virtual column, then the unique index.
--
-- Idempotent. Run with the target schema selected as default schema.
-- Does not drop accountID_2. Run financialtransactions-accountID-2-drop.sql after the post-check.
-- LOCK=NONE: reads and writes continue. A long transaction on this table can delay the start.

SELECT DATABASE() AS target_schema, VERSION() AS mysql_version;

SET @has_col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND COLUMN_NAME = 'transactionKey'
);
SET @sql := IF(@has_col = 0,
  'ALTER TABLE `financialtransactions`
     ADD COLUMN `transactionKey` INT
       GENERATED ALWAYS AS (IFNULL(`transactionID`, 0)) VIRTUAL,
     ALGORITHM=INPLACE,
     LOCK=NONE',
  'SELECT ''transactionKey already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_new := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND INDEX_NAME = 'accountID_2_visit'
);
SET @sql := IF(@has_new = 0,
  'ALTER TABLE `financialtransactions`
     ADD UNIQUE INDEX `accountID_2_visit` (
       `accountID`,
       `transactionDate`,
       `amount`,
       `status`,
       `code`,
       `bikeparkID`,
       `transactionKey`
     ),
     ALGORITHM=INPLACE,
     LOCK=NONE',
  'SELECT ''accountID_2_visit already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Post-check: virtual column, then seven index parts ending in transactionKey.
SELECT COLUMN_NAME, COLUMN_TYPE, EXTRA, GENERATION_EXPRESSION
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'financialtransactions'
  AND COLUMN_NAME = 'transactionKey';

SELECT SEQ_IN_INDEX, COLUMN_NAME, NON_UNIQUE
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'financialtransactions'
  AND INDEX_NAME = 'accountID_2_visit'
ORDER BY SEQ_IN_INDEX;
