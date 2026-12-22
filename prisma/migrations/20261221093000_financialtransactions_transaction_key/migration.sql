-- Two visits of one account may book the same amount in the same second.
-- transactionKey is IFNULL(transactionID, 0), so rows without a visit still collide with each other.
-- Add the new unique key before dropping accountID_2. Existing databases: run the docs/deploy scripts
-- if this migration is applied by hand. ALGORITHM is omitted: MySQL rejects INPLACE when a generated
-- column and an index would be created together, and COPY would rebuild the table.

ALTER TABLE `financialtransactions`
  ADD COLUMN `transactionKey` INT
    GENERATED ALWAYS AS (IFNULL(`transactionID`, 0)) VIRTUAL;

ALTER TABLE `financialtransactions`
  ADD UNIQUE INDEX `accountID_2_visit` (
    `accountID`,
    `transactionDate`,
    `amount`,
    `status`,
    `code`,
    `bikeparkID`,
    `transactionKey`
  );

ALTER TABLE `financialtransactions`
  DROP INDEX `accountID_2`;
