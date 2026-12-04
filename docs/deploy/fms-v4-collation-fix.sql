-- FMS v4 queue tables: collation utf8mb4_unicode_ci -> utf8mb4_0900_ai_ci.
-- The UNION of wachtrij_sync and new_wachtrij_sync fails on mixed collations (error 1271),
-- so controle-summary returns 500. Converts only tables that exist and still differ.
-- Run with the target schema selected as default schema.
-- CONVERT TO copies the table and blocks writes to it while it runs. These tables are small.

SELECT DATABASE() AS target_schema, VERSION() AS mysql_version;

-- Pre-check: current collation per table.
SELECT TABLE_NAME, TABLE_COLLATION, TABLE_ROWS
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('wachtrij_sync', 'fietsenstallingen', 'new_wachtrij_sync', 'new_wachtrij_pasids',
                     'new_wachtrij_betalingen', 'new_wachtrij_managed_transacties', 'new_bezettingsdata_tmp')
ORDER BY TABLE_NAME;

DROP PROCEDURE IF EXISTS vs_convert_collation;
DELIMITER //
CREATE PROCEDURE vs_convert_collation(IN tbl VARCHAR(64))
BEGIN
  DECLARE current_collation VARCHAR(64);
  SELECT TABLE_COLLATION INTO current_collation
  FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = tbl;
  IF current_collation IS NULL THEN
    SELECT tbl AS table_name, 'missing, skipped' AS info;
  ELSEIF current_collation = 'utf8mb4_0900_ai_ci' THEN
    SELECT tbl AS table_name, 'already utf8mb4_0900_ai_ci' AS info;
  ELSE
    SET @sql := CONCAT('ALTER TABLE `', tbl, '` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');
    PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
    SELECT tbl AS table_name, CONCAT('converted from ', current_collation) AS info;
  END IF;
END //
DELIMITER ;

CALL vs_convert_collation('new_wachtrij_sync');
CALL vs_convert_collation('new_wachtrij_pasids');
CALL vs_convert_collation('new_wachtrij_betalingen');
CALL vs_convert_collation('new_wachtrij_managed_transacties');
CALL vs_convert_collation('new_bezettingsdata_tmp');

DROP PROCEDURE vs_convert_collation;

-- Post-check: no rows. Any row is a text column in these tables with another collation.
SELECT TABLE_NAME, COLUMN_NAME, COLLATION_NAME
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('new_wachtrij_sync', 'new_wachtrij_pasids', 'new_wachtrij_betalingen',
                     'new_wachtrij_managed_transacties', 'new_bezettingsdata_tmp')
  AND COLLATION_NAME IS NOT NULL
  AND COLLATION_NAME <> 'utf8mb4_0900_ai_ci';
