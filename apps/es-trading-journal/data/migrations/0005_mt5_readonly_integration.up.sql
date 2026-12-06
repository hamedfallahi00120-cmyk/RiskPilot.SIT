-- ES Trading Journal — Phase 7 read-only MT5 / RiskPilot integration
-- (migration 0005_mt5_readonly_integration).
-- Additive only: no existing table, column, index, or row is removed or rewritten.
-- schema_migrations is maintained by the migration runner, not this file.

-- Source health and local outbox configuration. No credential is stored here.
ALTER TABLE integration_sources ADD COLUMN outbox_path TEXT;
ALTER TABLE integration_sources ADD COLUMN last_event_at_utc TEXT;
ALTER TABLE integration_sources ADD COLUMN last_import_at_utc TEXT;
ALTER TABLE integration_sources ADD COLUMN last_error TEXT;
ALTER TABLE integration_sources ADD COLUMN consecutive_failures INTEGER NOT NULL DEFAULT 0
  CHECK (consecutive_failures >= 0);

-- Raw event provenance. `raw_payload_json` remains the immutable source payload.
ALTER TABLE ea_events ADD COLUMN source_version TEXT;
ALTER TABLE ea_events ADD COLUMN broker TEXT;
ALTER TABLE ea_events ADD COLUMN server TEXT;
ALTER TABLE ea_events ADD COLUMN account_alias TEXT;
ALTER TABLE ea_events ADD COLUMN symbol TEXT;
ALTER TABLE ea_events ADD COLUMN asset_class TEXT;
ALTER TABLE ea_events ADD COLUMN raw_payload_path TEXT;
ALTER TABLE ea_events ADD COLUMN revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0);
ALTER TABLE ea_events ADD COLUMN supersedes_event_id TEXT;

ALTER TABLE ea_event_processing ADD COLUMN result_json TEXT;
ALTER TABLE ea_event_processing ADD COLUMN applied_entity_type TEXT;
ALTER TABLE ea_event_processing ADD COLUMN applied_entity_id TEXT;

-- Source revisions make late corrections deterministic. The highest revision wins.
ALTER TABLE positions ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0
  CHECK (source_revision >= 0);
ALTER TABLE orders ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0
  CHECK (source_revision >= 0);
ALTER TABLE orders ADD COLUMN source_state TEXT;
ALTER TABLE executions ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0
  CHECK (source_revision >= 0);
ALTER TABLE deals ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0
  CHECK (source_revision >= 0);
ALTER TABLE deals ADD COLUMN entry_type TEXT
  CHECK (entry_type IS NULL OR entry_type IN ('in','out','inout','out_by','unknown'));
ALTER TABLE deals ADD COLUMN external_position_id TEXT;

CREATE INDEX ix_positions_external_source ON positions(source, external_position_id);
CREATE INDEX ix_orders_external_source ON orders(source, external_order_id);
CREATE INDEX ix_executions_external_source ON executions(source, external_deal_id);
CREATE INDEX ix_deals_external_position ON deals(source, external_position_id);
CREATE INDEX ix_ea_events_received ON ea_events(received_at_utc);
CREATE INDEX ix_ea_events_symbol ON ea_events(symbol);
CREATE INDEX ix_ea_event_processing_status ON ea_event_processing(status);

-- Explicit account mapping. An MT5 account alias must be mapped before ingestion.
CREATE TABLE integration_account_maps (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  broker TEXT NOT NULL,
  server TEXT NOT NULL,
  account_alias TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES trading_accounts(id) ON DELETE RESTRICT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE UNIQUE INDEX ux_integration_account_map
  ON integration_account_maps(source_id, broker, server, account_alias);

-- Explicit instrument mapping. MT5 symbols are never silently merged into ES Futures.
CREATE TABLE integration_instrument_maps (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  symbol TEXT NOT NULL,
  asset_class TEXT NOT NULL
    CHECK (asset_class IN ('futures','index_cfd','forex','equity','other')),
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE UNIQUE INDEX ux_integration_instrument_map
  ON integration_instrument_maps(source_id, symbol);

-- Byte offsets make JSONL ingestion restartable without re-reading applied records.
CREATE TABLE integration_outbox_files (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  file_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  last_offset INTEGER NOT NULL DEFAULT 0 CHECK (last_offset >= 0),
  first_seen_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_read_at_utc TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processed','error')),
  error TEXT,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE UNIQUE INDEX ux_integration_outbox_file
  ON integration_outbox_files(source_id, file_name);

CREATE TABLE integration_import_runs (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL CHECK (mode IN ('scan','manual_sync','reconcile','backfill')),
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running','completed','partial','failed')),
  started_at_utc TEXT NOT NULL,
  completed_at_utc TEXT,
  files_scanned INTEGER NOT NULL DEFAULT 0 CHECK (files_scanned >= 0),
  events_read INTEGER NOT NULL DEFAULT 0 CHECK (events_read >= 0),
  events_applied INTEGER NOT NULL DEFAULT 0 CHECK (events_applied >= 0),
  events_duplicate INTEGER NOT NULL DEFAULT 0 CHECK (events_duplicate >= 0),
  events_rejected INTEGER NOT NULL DEFAULT 0 CHECK (events_rejected >= 0),
  events_failed INTEGER NOT NULL DEFAULT 0 CHECK (events_failed >= 0),
  events_skipped INTEGER NOT NULL DEFAULT 0 CHECK (events_skipped >= 0),
  error TEXT,
  details_json TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX ix_integration_import_runs_started
  ON integration_import_runs(source_id, started_at_utc);
