-- FMS v4 payments release: transacties.AmountPaid and PaymentTypeID.
-- Same change as prisma/migrations/20261201103000_transacties_amount_paid.
-- Idempotent. Run with the target schema selected as default schema.
-- Additive with defaults: the code that runs now (Next.js and ColdFusion) keeps working.

SELECT DATABASE() AS target_schema, VERSION() AS mysql_version;

SET @has_amount_paid := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'transacties' AND COLUMN_NAME = 'AmountPaid'
);
SET @sql := IF(@has_amount_paid = 0,
  'ALTER TABLE `transacties` ADD COLUMN `AmountPaid` DECIMAL(8, 2) NOT NULL DEFAULT 0.00 AFTER `Stallingskosten`',
  'SELECT ''AmountPaid already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_payment_type := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'transacties' AND COLUMN_NAME = 'PaymentTypeID'
);
SET @sql := IF(@has_payment_type = 0,
  'ALTER TABLE `transacties` ADD COLUMN `PaymentTypeID` INT NULL DEFAULT NULL AFTER `AmountPaid`',
  'SELECT ''PaymentTypeID already present'' AS info');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Post-check: two rows, both ok.
SELECT COLUMN_NAME,
  IF(COLUMN_TYPE IN ('decimal(8,2)', 'int'), 'ok', CONCAT('check type ', COLUMN_TYPE)) AS result
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'transacties'
  AND COLUMN_NAME IN ('AmountPaid', 'PaymentTypeID');
