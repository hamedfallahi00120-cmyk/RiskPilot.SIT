-- ES Trading Journal — proposed initial schema, part 1 of 2 (Phase 00, not applied).
-- Conventions: UUIDv7 text IDs; ISO-8601 UTC text timestamps; money/price/quantity micros.
-- Apply with PRAGMA foreign_keys=ON, then part 2. All tables are STRICT.

CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  app_version TEXT NOT NULL,
  notes TEXT
) STRICT;

CREATE TABLE app_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE trading_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL,
  broker TEXT,
  server TEXT,
  platform TEXT NOT NULL DEFAULT 'manual',
  environment TEXT NOT NULL DEFAULT 'unknown'
    CHECK (environment IN ('demo','live','prop','backtest','unknown')),
  account_alias TEXT NOT NULL,
  base_currency TEXT NOT NULL CHECK (length(base_currency) = 3),
  starting_balance_micros INTEGER NOT NULL DEFAULT 0 CHECK (starting_balance_micros >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE instruments (
  id TEXT PRIMARY KEY NOT NULL,
  symbol TEXT NOT NULL,
  display_name TEXT NOT NULL,
  asset_class TEXT NOT NULL
    CHECK (asset_class IN ('futures','index_cfd','forex','equity','other')),
  market_venue TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  quantity_unit TEXT NOT NULL DEFAULT 'contract'
    CHECK (quantity_unit IN ('contract','lot','share','unit')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE instrument_specs (
  id TEXT PRIMARY KEY NOT NULL,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  tick_size_micros INTEGER NOT NULL CHECK (tick_size_micros > 0),
  tick_value_micros INTEGER NOT NULL CHECK (tick_value_micros > 0),
  point_value_micros INTEGER NOT NULL CHECK (point_value_micros > 0),
  contract_multiplier_micros INTEGER NOT NULL CHECK (contract_multiplier_micros > 0),
  min_quantity_micros INTEGER NOT NULL CHECK (min_quantity_micros > 0),
  quantity_step_micros INTEGER NOT NULL CHECK (quantity_step_micros > 0),
  max_quantity_micros INTEGER CHECK (max_quantity_micros IS NULL OR max_quantity_micros > 0),
  valid_from_utc TEXT NOT NULL,
  valid_to_utc TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (valid_to_utc IS NULL OR valid_to_utc > valid_from_utc)
) STRICT;

CREATE TABLE session_definitions (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL,
  start_local_time TEXT,
  end_local_time TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE setup_types (
  id TEXT PRIMARY KEY NOT NULL,
  name_en TEXT NOT NULL,
  name_fa TEXT NOT NULL,
  description_en TEXT,
  description_fa TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE integration_sources (
  id TEXT PRIMARY KEY NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('manual','csv','mt5_riskpilot','other')),
  display_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'disabled'
    CHECK (status IN ('disabled','offline','connected','error')),
  is_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_enabled IN (0,1)),
  last_seen_at_utc TEXT,
  configuration_json TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE ea_events (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  external_id TEXT,
  occurred_at_utc TEXT NOT NULL,
  received_at_utc TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  raw_payload_json TEXT NOT NULL,
  payload_sha256 TEXT CHECK (payload_sha256 IS NULL OR length(payload_sha256) = 64),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE ea_event_processing (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES ea_events(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','validated','applied','reconciled','rejected','duplicate','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  processed_at_utc TEXT,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE import_batches (
  id TEXT PRIMARY KEY NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('csv','json','mt5_riskpilot','other')),
  file_name TEXT,
  file_sha256 TEXT CHECK (file_sha256 IS NULL OR length(file_sha256) = 64),
  imported_at_utc TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','completed','failed','partial')),
  error_details TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

