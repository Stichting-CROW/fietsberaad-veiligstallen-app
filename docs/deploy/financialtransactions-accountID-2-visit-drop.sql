-- Drop the previous unique key accountID_2_visit on financialtransactions.
-- Run only after financialtransactions-accountID-2-source-add.sql and its post-check.
-- Refuses to drop accountID_2_visit when accountID_2_source is missing.
-- Idempotent. Run with the target schema selected as default schema.

SELECT DATABASE() AS target_schema, VERSION() AS mysql_version;

SET @has_new := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND INDEX_NAME = 'accountID_2_source'
);
SET @has_old := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND INDEX_NAME = 'accountID_2_visit'
);

SET @sql := IF(@has_new = 0,
  'SELECT ''accountID_2_source ontbreekt; accountID_2_visit niet verwijderd'' AS error',
  IF(@has_old = 0,
    'SELECT ''accountID_2_visit already absent'' AS info',
    'ALTER TABLE `financialtransactions` DROP INDEX `accountID_2_visit`, ALGORITHM=INPLACE, LOCK=NONE'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Post-check: accountID_2_source present, accountID_2_visit absent.
SELECT INDEX_NAME, COUNT(*) AS parts
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'financialtransactions'
  AND INDEX_NAME IN ('accountID_2_visit', 'accountID_2_source')
GROUP BY INDEX_NAME;
