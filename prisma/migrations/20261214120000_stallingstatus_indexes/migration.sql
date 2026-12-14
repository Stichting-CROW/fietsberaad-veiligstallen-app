-- Stallingstatus dashboard: per-stalling counts over a time window.
-- The queue tables are never emptied; financialtransactions had no bikeparkID index.

ALTER TABLE `new_wachtrij_managed_transacties`
  ADD INDEX `new_wmt_bikeparkID_dateCreated` (`bikeparkID`, `dateCreated`);

ALTER TABLE `new_wachtrij_betalingen`
  ADD INDEX `new_wb_bikeparkID_dateCreated` (`bikeparkID`, `dateCreated`);

ALTER TABLE `new_wachtrij_pasids`
  ADD INDEX `new_wp_bikeparkID_dateCreated` (`bikeparkID`, `DateCreated`);

ALTER TABLE `financialtransactions`
  ADD INDEX `idx_bikeparkID_transactionDate` (`bikeparkID`, `transactionDate`);
