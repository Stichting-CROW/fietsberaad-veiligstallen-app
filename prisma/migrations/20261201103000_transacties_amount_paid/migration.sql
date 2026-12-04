-- Totals for the pin/cash payment booked next to stallingskosten.
-- Existing visits stay at 0, so the next post of the same totals books nothing.

ALTER TABLE `transacties`
  ADD COLUMN `AmountPaid` DECIMAL(8, 2) NOT NULL DEFAULT 0.00 AFTER `Stallingskosten`,
  ADD COLUMN `PaymentTypeID` INT NULL DEFAULT NULL AFTER `AmountPaid`;
