-- ES Trading Journal — P05 account-scoped external identity
-- (migration 0007_account_scoped_external_identity).
-- External MT5 tickets are unique per source and per resolved journal account, not
-- globally per source plus ticket. Legacy rows keep NULL source_id/account_id when the
-- association cannot be proven and are recorded in integration_identity_quarantine.
-- The old global unique indexes are replaced so two accounts may hold the same ticket.
-- schema_migrations is maintained by the migration runner, not this file.

ALTER TABLE positions ADD COLUMN source_id TEXT
  REFERENCES integration_sources(id) ON DELETE RESTRICT;
ALTER TABLE orders ADD COLUMN source_id TEXT
  REFERENCES integration_sources(id) ON DELETE RESTRICT;
ALTER TABLE orders ADD COLUMN account_id TEXT
  REFERENCES trading_accounts(id) ON DELETE RESTRICT;
ALTER TABLE executions ADD COLUMN source_id TEXT
  REFERENCES integration_sources(id) ON DELETE RESTRICT;
ALTER TABLE executions ADD COLUMN account_id TEXT
  REFERENCES trading_accounts(id) ON DELETE RESTRICT;
ALTER TABLE deals ADD COLUMN source_id TEXT
  REFERENCES integration_sources(id) ON DELETE RESTRICT;
ALTER TABLE deals ADD COLUMN account_id TEXT
  REFERENCES trading_accounts(id) ON DELETE RESTRICT;

-- The resolved journal account is persisted on the event so position snapshots can be
-- looked up without crossing account contexts. Events are backfilled only from an
-- unambiguous fingerprint or alias mapping.
ALTER TABLE ea_events ADD COLUMN account_id TEXT
  REFERENCES trading_accounts(id) ON DELETE RESTRICT;

-- Source identity comes from the event that produced the row when it is available.
UPDATE positions
SET source_id = (
  SELECT e.source_id FROM ea_events e WHERE e.id = positions.source_event_id
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot' AND source_event_id IS NOT NULL;

UPDATE orders
SET source_id = (
  SELECT e.source_id FROM ea_events e WHERE e.id = orders.source_event_id
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot' AND source_event_id IS NOT NULL;

UPDATE executions
SET source_id = (
  SELECT e.source_id FROM ea_events e WHERE e.id = executions.source_event_id
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot' AND source_event_id IS NOT NULL;

UPDATE deals
SET source_id = (
  SELECT e.source_id FROM ea_events e WHERE e.id = deals.source_event_id
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot' AND source_event_id IS NOT NULL;

-- Only a single configured MT5 source is authoritative. Multiple sources stay unresolved.
UPDATE positions
SET source_id = (
  SELECT s.id FROM integration_sources s
  WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot'
  AND (
    SELECT COUNT(*) FROM integration_sources s
    WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
  ) = 1;

UPDATE orders
SET source_id = (
  SELECT s.id FROM integration_sources s
  WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot'
  AND (
    SELECT COUNT(*) FROM integration_sources s
    WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
  ) = 1;

UPDATE executions
SET source_id = (
  SELECT s.id FROM integration_sources s
  WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot'
  AND (
    SELECT COUNT(*) FROM integration_sources s
    WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
  ) = 1;

UPDATE deals
SET source_id = (
  SELECT s.id FROM integration_sources s
  WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
)
WHERE source_id IS NULL AND source = 'mt5_riskpilot'
  AND (
    SELECT COUNT(*) FROM integration_sources s
    WHERE s.source_type = 'mt5_riskpilot' AND s.deleted_at_utc IS NULL
  ) = 1;

-- Account identity is backfilled only from the authoritative parent position.
UPDATE orders
SET account_id = (
  SELECT p.account_id FROM positions p WHERE p.id = orders.position_id
)
WHERE account_id IS NULL AND source = 'mt5_riskpilot';

UPDATE executions
SET account_id = (
  SELECT p.account_id FROM positions p WHERE p.id = executions.position_id
)
WHERE account_id IS NULL AND source = 'mt5_riskpilot';

UPDATE deals
SET account_id = (
  SELECT p.account_id FROM positions p WHERE p.id = deals.position_id
)
WHERE account_id IS NULL AND source = 'mt5_riskpilot';

-- A fingerprint resolves to exactly one account per source.
UPDATE ea_events
SET account_id = (
  SELECT m.account_id FROM integration_account_maps m
  WHERE m.source_id = ea_events.source_id
    AND m.account_fingerprint = ea_events.account_fingerprint
)
WHERE account_id IS NULL AND account_fingerprint IS NOT NULL;

-- A legacy alias is used only when it resolves to one distinct account.
UPDATE ea_events
SET account_id = (
  SELECT MIN(m.account_id) FROM integration_account_maps m
  WHERE m.source_id = ea_events.source_id AND m.account_alias = ea_events.account_alias
  HAVING COUNT(DISTINCT m.account_id) = 1
)
WHERE account_id IS NULL AND account_fingerprint IS NULL AND account_alias IS NOT NULL;

-- Replace the global MT5 uniqueness with account-scoped uniqueness. Non-MT5 sources keep
-- their previous source-wide uniqueness.
DROP INDEX ux_positions_external;
DROP INDEX ux_orders_external;
DROP INDEX ux_executions_external_deal;
DROP INDEX ux_deals_external;

CREATE UNIQUE INDEX ux_positions_external_other
  ON positions(source, external_position_id)
  WHERE source <> 'mt5_riskpilot' AND external_position_id IS NOT NULL;

CREATE UNIQUE INDEX ux_orders_external_other
  ON orders(source, external_order_id)
  WHERE source <> 'mt5_riskpilot' AND external_order_id IS NOT NULL;

CREATE UNIQUE INDEX ux_executions_external_other
  ON executions(source, external_deal_id)
  WHERE source <> 'mt5_riskpilot' AND external_deal_id IS NOT NULL;

CREATE UNIQUE INDEX ux_deals_external_other
  ON deals(source, external_deal_id)
  WHERE source <> 'mt5_riskpilot';

CREATE UNIQUE INDEX ux_positions_external_account
  ON positions(source_id, account_id, external_position_id)
  WHERE source_id IS NOT NULL AND account_id IS NOT NULL
    AND external_position_id IS NOT NULL;

CREATE UNIQUE INDEX ux_orders_external_account
  ON orders(source_id, account_id, external_order_id)
  WHERE source_id IS NOT NULL AND account_id IS NOT NULL
    AND external_order_id IS NOT NULL;

CREATE UNIQUE INDEX ux_executions_external_account
  ON executions(source_id, account_id, external_deal_id)
  WHERE source_id IS NOT NULL AND account_id IS NOT NULL
    AND external_deal_id IS NOT NULL;

CREATE UNIQUE INDEX ux_deals_external_account
  ON deals(source_id, account_id, external_deal_id)
  WHERE source_id IS NOT NULL AND account_id IS NOT NULL;

CREATE INDEX ix_deals_source_account_external_position
  ON deals(source_id, account_id, external_position_id);

CREATE INDEX ix_ea_events_account_external
  ON ea_events(source_id, account_id, external_id);

-- Ambiguous legacy identities are reported here. They are never assigned to an account
-- by this migration.
CREATE TABLE integration_identity_quarantine (
  id TEXT PRIMARY KEY NOT NULL,
  entity_table TEXT NOT NULL
    CHECK (entity_table IN ('positions','orders','executions','deals')),
  entity_id TEXT NOT NULL,
  source_id TEXT,
  external_id TEXT,
  reason TEXT NOT NULL
    CHECK (reason IN ('SOURCE_UNRESOLVED','ACCOUNT_UNRESOLVED')),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE UNIQUE INDEX ux_integration_identity_quarantine_entity
  ON integration_identity_quarantine(entity_table, entity_id);

INSERT INTO integration_identity_quarantine
  (id, entity_table, entity_id, source_id, external_id, reason)
SELECT 'q-' || lower(hex(randomblob(16))), 'positions', id, source_id, external_position_id,
  CASE WHEN source_id IS NULL THEN 'SOURCE_UNRESOLVED' ELSE 'ACCOUNT_UNRESOLVED' END
FROM positions
WHERE source = 'mt5_riskpilot' AND external_position_id IS NOT NULL
  AND (source_id IS NULL OR account_id IS NULL);

INSERT INTO integration_identity_quarantine
  (id, entity_table, entity_id, source_id, external_id, reason)
SELECT 'q-' || lower(hex(randomblob(16))), 'orders', id, source_id, external_order_id,
  CASE WHEN source_id IS NULL THEN 'SOURCE_UNRESOLVED' ELSE 'ACCOUNT_UNRESOLVED' END
FROM orders
WHERE source = 'mt5_riskpilot' AND external_order_id IS NOT NULL
  AND (source_id IS NULL OR account_id IS NULL);

INSERT INTO integration_identity_quarantine
  (id, entity_table, entity_id, source_id, external_id, reason)
SELECT 'q-' || lower(hex(randomblob(16))), 'executions', id, source_id, external_deal_id,
  CASE WHEN source_id IS NULL THEN 'SOURCE_UNRESOLVED' ELSE 'ACCOUNT_UNRESOLVED' END
FROM executions
WHERE source = 'mt5_riskpilot' AND external_deal_id IS NOT NULL
  AND (source_id IS NULL OR account_id IS NULL);

INSERT INTO integration_identity_quarantine
  (id, entity_table, entity_id, source_id, external_id, reason)
SELECT 'q-' || lower(hex(randomblob(16))), 'deals', id, source_id, external_deal_id,
  CASE WHEN source_id IS NULL THEN 'SOURCE_UNRESOLVED' ELSE 'ACCOUNT_UNRESOLVED' END
FROM deals
WHERE source = 'mt5_riskpilot'
  AND (source_id IS NULL OR account_id IS NULL);
