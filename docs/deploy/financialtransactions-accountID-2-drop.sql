-- Drop the old unique key accountID_2 on financialtransactions.
-- Run only after financialtransactions-accountID-2-visit-add.sql and its post-check.
-- Refuses to drop accountID_2 when accountID_2_visit is missing.
-- Idempotent. Run with the target schema selected as default schema.

SELECT DATABASE() AS target_schema, VERSION() AS mysql_version;

SET @has_new := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND INDEX_NAME = 'accountID_2_visit'
);
SET @has_old := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'financialtransactions'
    AND INDEX_NAME = 'accountID_2'
);

SET @sql := IF(@has_new = 0,
  'SELECT ''accountID_2_visit ontbreekt; accountID_2 niet verwijderd'' AS error',
  IF(@has_old = 0,
    'SELECT ''accountID_2 already absent'' AS info',
    'ALTER TABLE `financialtransactions` DROP INDEX `accountID_2`, ALGORITHM=INPLACE, LOCK=NONE'));
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Post-check: accountID_2_visit present, accountID_2 absent.
SELECT INDEX_NAME, COUNT(*) AS parts
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'financialtransactions'
  AND INDEX_NAME IN ('accountID_2', 'accountID_2_visit')
GROUP BY INDEX_NAME;
