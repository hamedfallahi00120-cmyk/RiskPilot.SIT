-- ES Trading Journal — Phase 2 manual trade core (migration 0002_manual_trade_core).
-- Backward-compatible additions only: no existing column, table, or row is removed.
-- schema_migrations is maintained by the migration runner, not this file.

-- Demo accounts must be distinguishable so demo data can be removed without touching
-- real accounts. Demo trades are already flagged on trading_days, setups, and positions.
ALTER TABLE trading_accounts
  ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1));

-- Query paths used by the manual journal list, filters, and demo lifecycle.
CREATE INDEX ix_positions_trading_date ON positions(trading_date);
CREATE INDEX ix_positions_deleted ON positions(deleted_at_utc);
CREATE INDEX ix_setups_deleted ON setups(deleted_at_utc);
CREATE INDEX ix_trading_days_date ON trading_days(trading_date);
CREATE INDEX ix_positions_demo ON positions(is_demo);
CREATE INDEX ix_setups_demo ON setups(is_demo);
CREATE INDEX ix_trading_days_demo ON trading_days(is_demo);
CREATE INDEX ix_accounts_demo ON trading_accounts(is_demo);
CREATE INDEX ix_executions_live ON executions(position_id, occurred_at_utc)
  WHERE deleted_at_utc IS NULL;
CREATE INDEX ix_deals_live ON deals(position_id)
  WHERE deleted_at_utc IS NULL;
