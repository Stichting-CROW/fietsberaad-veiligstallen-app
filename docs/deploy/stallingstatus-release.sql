-- Database changes for the stallingstatus dashboard (feature/stallingstatus-dashboard).
-- Run by hand in MySQL Workbench on the target database (acceptance first, then production).
-- Same indexes as the Prisma migration 20261214120000_stallingstatus_indexes.
-- Safe to run more than once: every change checks information_schema first.
-- Instructions: docs/deploy/stallingstatus-release.md
--
-- Workbench:
--   * Select the target schema first (double-click it), the script uses DATABASE().
--   * Keep "Stop Script Execution on Errors" on.
--   * financialtransactions has close to a million rows: the index is built online but takes a while.
--     Set Edit > Preferences > SQL Editor > MySQL Session > "DBMS connection read time out" to 3600,
--     then Query > Reconnect to Server.

SELECT DATABASE() AS target_database, VERSION() AS mysql_version, CURRENT_USER() AS run_as;

-- Stops here (error "Table ... __wrong_database__stop_here doesn't exist") when no veiligstallen schema is selected.
SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME IN ('new_wachtrij_managed_transacties', 'new_wachtrij_betalingen', 'new_wachtrij_pasids', 'financialtransactions')) = 4,
  'SELECT ''ok: veiligstallen schema with the v4 queue tables'' AS precheck',
  'SELECT * FROM `__wrong_database__stop_here`'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Indexes (online: ALGORITHM=INPLACE, LOCK=NONE)

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'new_wachtrij_managed_transacties'
      AND INDEX_NAME = 'new_wmt_bikeparkID_dateCreated') = 0,
  'ALTER TABLE `new_wachtrij_managed_transacties` ADD INDEX `new_wmt_bikeparkID_dateCreated` (`bikeparkID`, `dateCreated`), ALGORITHM=INPLACE, LOCK=NONE',
  'SELECT ''skip: new_wmt_bikeparkID_dateCreated exists'' AS info'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'new_wachtrij_betalingen'
      AND INDEX_NAME = 'new_wb_bikeparkID_dateCreated') = 0,
  'ALTER TABLE `new_wachtrij_betalingen` ADD INDEX `new_wb_bikeparkID_dateCreated` (`bikeparkID`, `dateCreated`), ALGORITHM=INPLACE, LOCK=NONE',
  'SELECT ''skip: new_wb_bikeparkID_dateCreated exists'' AS info'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'new_wachtrij_pasids'
      AND INDEX_NAME = 'new_wp_bikeparkID_dateCreated') = 0,
  'ALTER TABLE `new_wachtrij_pasids` ADD INDEX `new_wp_bikeparkID_dateCreated` (`bikeparkID`, `DateCreated`), ALGORITHM=INPLACE, LOCK=NONE',
  'SELECT ''skip: new_wp_bikeparkID_dateCreated exists'' AS info'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'financialtransactions'
      AND INDEX_NAME = 'idx_bikeparkID_transactionDate') = 0,
  'ALTER TABLE `financialtransactions` ADD INDEX `idx_bikeparkID_transactionDate` (`bikeparkID`, `transactionDate`), ALGORITHM=INPLACE, LOCK=NONE',
  'SELECT ''skip: idx_bikeparkID_transactionDate exists'' AS info'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Post-check: 4 rows, every row must say ok.
SELECT want.table_name, want.index_name,
  IF(COUNT(s.INDEX_NAME) > 0, 'ok', 'MISSING') AS state
FROM (
  SELECT 'new_wachtrij_managed_transacties' AS table_name, 'new_wmt_bikeparkID_dateCreated' AS index_name
  UNION ALL SELECT 'new_wachtrij_betalingen', 'new_wb_bikeparkID_dateCreated'
  UNION ALL SELECT 'new_wachtrij_pasids', 'new_wp_bikeparkID_dateCreated'
  UNION ALL SELECT 'financialtransactions', 'idx_bikeparkID_transactionDate'
) want
LEFT JOIN information_schema.STATISTICS s
  ON s.TABLE_SCHEMA = DATABASE() AND s.TABLE_NAME = want.table_name AND s.INDEX_NAME = want.index_name
GROUP BY want.table_name, want.index_name;
