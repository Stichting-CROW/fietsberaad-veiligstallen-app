-- Two top-ups of one account may book the same amount in the same second.
-- betalingKey is IFNULL(betalingID, 0), so rows without a queue payment still
-- collide with each other. ColdFusion does not write betalingID; its rows keep 0.
-- Add the new unique key before dropping accountID_2_visit.

ALTER TABLE `financialtransactions`
  ADD COLUMN `betalingID` INT NULL;

ALTER TABLE `financialtransactions`
  ADD COLUMN `betalingKey` INT
    GENERATED ALWAYS AS (IFNULL(`betalingID`, 0)) VIRTUAL;

ALTER TABLE `financialtransactions`
  ADD UNIQUE INDEX `accountID_2_source` (
    `accountID`,
    `transactionDate`,
    `amount`,
    `status`,
    `code`,
    `bikeparkID`,
    `transactionKey`,
    `betalingKey`
  );

ALTER TABLE `financialtransactions`
  DROP INDEX `accountID_2_visit`;
