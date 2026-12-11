-- ES Trading Journal — P19 signed commission and fee (rebates)
-- (migration 0010_signed_rebate_costs).
-- MT5 reports commission and fee with the broker sign convention. The ingestion boundary
-- negates each value exactly once, so a broker rebate (a positive wire value) becomes a
-- negative internal cost. The initial schema constrained both columns to be non-negative.
-- SQLite cannot drop an unnamed CHECK constraint in place. Replacing the constrained column
-- with an unconstrained copy preserves every existing value, foreign key, index, and STRICT
-- type while removing only the non-negative CHECK. This is a narrow, forward-only change;
-- schema_migrations is maintained by the migration runner, not this file.

-- positions
ALTER TABLE positions RENAME COLUMN commission_micros TO commission_micros_unsigned_tmp;
ALTER TABLE positions ADD COLUMN commission_micros INTEGER;
UPDATE positions SET commission_micros = commission_micros_unsigned_tmp;
ALTER TABLE positions DROP COLUMN commission_micros_unsigned_tmp;
ALTER TABLE positions RENAME COLUMN fee_micros TO fee_micros_unsigned_tmp;
ALTER TABLE positions ADD COLUMN fee_micros INTEGER;
UPDATE positions SET fee_micros = fee_micros_unsigned_tmp;
ALTER TABLE positions DROP COLUMN fee_micros_unsigned_tmp;

-- executions
ALTER TABLE executions RENAME COLUMN commission_micros TO commission_micros_unsigned_tmp;
ALTER TABLE executions ADD COLUMN commission_micros INTEGER;
UPDATE executions SET commission_micros = commission_micros_unsigned_tmp;
ALTER TABLE executions DROP COLUMN commission_micros_unsigned_tmp;
ALTER TABLE executions RENAME COLUMN fee_micros TO fee_micros_unsigned_tmp;
ALTER TABLE executions ADD COLUMN fee_micros INTEGER;
UPDATE executions SET fee_micros = fee_micros_unsigned_tmp;
ALTER TABLE executions DROP COLUMN fee_micros_unsigned_tmp;

-- deals
ALTER TABLE deals RENAME COLUMN commission_micros TO commission_micros_unsigned_tmp;
ALTER TABLE deals ADD COLUMN commission_micros INTEGER;
UPDATE deals SET commission_micros = commission_micros_unsigned_tmp;
ALTER TABLE deals DROP COLUMN commission_micros_unsigned_tmp;
ALTER TABLE deals RENAME COLUMN fee_micros TO fee_micros_unsigned_tmp;
ALTER TABLE deals ADD COLUMN fee_micros INTEGER;
UPDATE deals SET fee_micros = fee_micros_unsigned_tmp;
ALTER TABLE deals DROP COLUMN fee_micros_unsigned_tmp;
