-- ES Trading Journal — initial schema (migration 0001_initial).
-- Derived from the approved Phase 0 schema.
-- schema_migrations is created and maintained by the migration runner, not this file.
-- Conventions: UUIDv7 text IDs; ISO-8601 UTC text timestamps; money/price/quantity micros.
-- All tables are STRICT. The migration runner enables PRAGMA foreign_keys.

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

CREATE TABLE trading_days (
  id TEXT PRIMARY KEY NOT NULL,
  trading_date TEXT NOT NULL CHECK (date(trading_date) = trading_date),
  session_name TEXT NOT NULL,
  session_definition_id TEXT REFERENCES session_definitions(id) ON DELETE SET NULL,
  account_id TEXT REFERENCES trading_accounts(id) ON DELETE RESTRICT,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  market_bias TEXT NOT NULL DEFAULT 'not_recorded'
    CHECK (market_bias IN ('bullish','bearish','neutral','two_sided','not_recorded')),
  daily_structure TEXT,
  market_condition TEXT,
  p2_p3_context TEXT,
  daily_vwap_context TEXT,
  previous_week_vwap_context TEXT,
  important_high_low_json TEXT,
  auction_levels_json TEXT,
  news_risk TEXT,
  news_notes TEXT,
  scenario_notes TEXT,
  invalidation_notes TEXT,
  plan_notes TEXT,
  daily_risk_limit_micros INTEGER CHECK (daily_risk_limit_micros IS NULL OR daily_risk_limit_micros >= 0),
  max_planned_trades INTEGER CHECK (max_planned_trades IS NULL OR max_planned_trades >= 0),
  risk_per_trade_micros INTEGER CHECK (risk_per_trade_micros IS NULL OR risk_per_trade_micros >= 0),
  max_contracts_micros INTEGER CHECK (max_contracts_micros IS NULL OR max_contracts_micros >= 0),
  checklist_json TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','ready','active','closed','archived')),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE setups (
  id TEXT PRIMARY KEY NOT NULL,
  trading_day_id TEXT NOT NULL REFERENCES trading_days(id) ON DELETE RESTRICT,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  account_id TEXT REFERENCES trading_accounts(id) ON DELETE RESTRICT,
  setup_type_id TEXT REFERENCES setup_types(id) ON DELETE SET NULL,
  direction_thesis TEXT NOT NULL DEFAULT 'unclear'
    CHECK (direction_thesis IN ('long','short','neutral','unclear')),
  entry_location TEXT,
  context_quality TEXT NOT NULL DEFAULT 'not_recorded'
    CHECK (context_quality IN ('high','medium','low','not_recorded')),
  market_condition TEXT,
  thesis_text TEXT,
  invalidation_text TEXT,
  planned_entry_price_micros INTEGER CHECK (planned_entry_price_micros IS NULL OR planned_entry_price_micros > 0),
  planned_stop_price_micros INTEGER CHECK (planned_stop_price_micros IS NULL OR planned_stop_price_micros > 0),
  planned_risk_micros INTEGER CHECK (planned_risk_micros IS NULL OR planned_risk_micros > 0),
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned','active','reviewed','archived','cancelled')),
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual','csv_import','mt5_riskpilot','system','demo')),
  source_event_id TEXT REFERENCES ea_events(id) ON DELETE SET NULL,
  import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE positions (
  id TEXT PRIMARY KEY NOT NULL,
  setup_id TEXT NOT NULL REFERENCES setups(id) ON DELETE RESTRICT,
  account_id TEXT REFERENCES trading_accounts(id) ON DELETE RESTRICT,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  external_position_id TEXT,
  side TEXT NOT NULL CHECK (side IN ('long','short')),
  trading_date TEXT NOT NULL CHECK (date(trading_date) = trading_date),
  opened_at_utc TEXT,
  closed_at_utc TEXT,
  quantity_opened_micros INTEGER NOT NULL DEFAULT 0 CHECK (quantity_opened_micros >= 0),
  quantity_closed_micros INTEGER NOT NULL DEFAULT 0 CHECK (quantity_closed_micros >= 0),
  average_entry_price_micros INTEGER CHECK (average_entry_price_micros IS NULL OR average_entry_price_micros > 0),
  average_exit_price_micros INTEGER CHECK (average_exit_price_micros IS NULL OR average_exit_price_micros > 0),
  initial_stop_price_micros INTEGER CHECK (initial_stop_price_micros IS NULL OR initial_stop_price_micros > 0),
  final_stop_price_micros INTEGER CHECK (final_stop_price_micros IS NULL OR final_stop_price_micros > 0),
  initial_risk_micros INTEGER CHECK (initial_risk_micros IS NULL OR initial_risk_micros > 0),
  gross_pnl_micros INTEGER,
  commission_micros INTEGER CHECK (commission_micros IS NULL OR commission_micros >= 0),
  fee_micros INTEGER CHECK (fee_micros IS NULL OR fee_micros >= 0),
  swap_micros INTEGER,
  net_pnl_micros INTEGER,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','open','partially_closed','closed','cancelled')),
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual','csv_import','mt5_riskpilot','system','demo')),
  source_event_id TEXT REFERENCES ea_events(id) ON DELETE SET NULL,
  import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT,
  CHECK (quantity_closed_micros <= quantity_opened_micros),
  CHECK (opened_at_utc IS NULL OR closed_at_utc IS NULL OR closed_at_utc >= opened_at_utc),
  CHECK (status NOT IN ('open','partially_closed','closed') OR (quantity_opened_micros > 0 AND opened_at_utc IS NOT NULL)),
  CHECK (status <> 'draft' OR quantity_opened_micros = 0),
  CHECK (status <> 'cancelled' OR quantity_opened_micros = 0),
  CHECK (status <> 'open' OR quantity_closed_micros = 0),
  CHECK (status <> 'partially_closed' OR (quantity_closed_micros > 0 AND quantity_closed_micros < quantity_opened_micros)),
  CHECK (status <> 'closed' OR (quantity_closed_micros = quantity_opened_micros AND closed_at_utc IS NOT NULL))
) STRICT;

CREATE TABLE orders (
  id TEXT PRIMARY KEY NOT NULL,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE RESTRICT,
  external_order_id TEXT,
  side TEXT NOT NULL CHECK (side IN ('buy','sell')),
  order_type TEXT NOT NULL CHECK (order_type IN ('market','limit','stop','stop_limit','other')),
  quantity_micros INTEGER NOT NULL CHECK (quantity_micros > 0),
  limit_price_micros INTEGER CHECK (limit_price_micros IS NULL OR limit_price_micros > 0),
  stop_price_micros INTEGER CHECK (stop_price_micros IS NULL OR stop_price_micros > 0),
  status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (status IN ('pending','submitted','partially_filled','filled','cancelled','rejected','unknown')),
  submitted_at_utc TEXT,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual','csv_import','mt5_riskpilot','system','demo')),
  source_event_id TEXT REFERENCES ea_events(id) ON DELETE SET NULL,
  import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE executions (
  id TEXT PRIMARY KEY NOT NULL,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE RESTRICT,
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  external_order_id TEXT,
  external_deal_id TEXT,
  execution_type TEXT NOT NULL
    CHECK (execution_type IN ('entry','exit','partial_exit','correction')),
  side TEXT NOT NULL CHECK (side IN ('buy','sell')),
  quantity_micros INTEGER NOT NULL CHECK (quantity_micros > 0),
  price_micros INTEGER NOT NULL CHECK (price_micros > 0),
  occurred_at_utc TEXT NOT NULL,
  commission_micros INTEGER CHECK (commission_micros IS NULL OR commission_micros >= 0),
  fee_micros INTEGER CHECK (fee_micros IS NULL OR fee_micros >= 0),
  swap_micros INTEGER,
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual','csv_import','mt5_riskpilot','system','demo')),
  source_event_id TEXT REFERENCES ea_events(id) ON DELETE SET NULL,
  import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  is_canonical INTEGER NOT NULL DEFAULT 1 CHECK (is_canonical IN (0,1)),
  notes TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE deals (
  id TEXT PRIMARY KEY NOT NULL,
  position_id TEXT REFERENCES positions(id) ON DELETE RESTRICT,
  execution_id TEXT REFERENCES executions(id) ON DELETE SET NULL,
  external_deal_id TEXT NOT NULL,
  external_order_id TEXT,
  side TEXT NOT NULL CHECK (side IN ('buy','sell')),
  quantity_micros INTEGER NOT NULL CHECK (quantity_micros > 0),
  price_micros INTEGER NOT NULL CHECK (price_micros > 0),
  commission_micros INTEGER CHECK (commission_micros IS NULL OR commission_micros >= 0),
  fee_micros INTEGER CHECK (fee_micros IS NULL OR fee_micros >= 0),
  swap_micros INTEGER,
  realized_pnl_micros INTEGER,
  occurred_at_utc TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual','csv_import','mt5_riskpilot','system','demo')),
  source_event_id TEXT REFERENCES ea_events(id) ON DELETE SET NULL,
  import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
  reconciliation_status TEXT NOT NULL DEFAULT 'unmatched'
    CHECK (reconciliation_status IN ('unmatched','matched','ignored','error')),
  raw_payload_json TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE trade_contexts (
  id TEXT PRIMARY KEY NOT NULL,
  setup_id TEXT NOT NULL REFERENCES setups(id) ON DELETE RESTRICT,
  position_id TEXT REFERENCES positions(id) ON DELETE RESTRICT,
  absorption INTEGER CHECK (absorption IS NULL OR absorption IN (0,1)),
  dam_pressure INTEGER CHECK (dam_pressure IS NULL OR dam_pressure IN (0,1)),
  big_trades INTEGER CHECK (big_trades IS NULL OR big_trades IN (0,1)),
  dom_confirmation INTEGER CHECK (dom_confirmation IS NULL OR dom_confirmation IN (0,1)),
  footprint_confirmation INTEGER CHECK (footprint_confirmation IS NULL OR footprint_confirmation IN (0,1)),
  price_reaction INTEGER CHECK (price_reaction IS NULL OR price_reaction IN (0,1)),
  volume_profile_context TEXT,
  vwap_context TEXT,
  auction_context TEXT,
  other_evidence_json TEXT,
  notes TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE trade_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  setup_id TEXT NOT NULL REFERENCES setups(id) ON DELETE RESTRICT,
  position_id TEXT REFERENCES positions(id) ON DELETE RESTRICT,
  reviewed_at_utc TEXT,
  execution_score INTEGER CHECK (execution_score IS NULL OR execution_score BETWEEN 1 AND 10),
  rule_adherence TEXT NOT NULL DEFAULT 'unknown'
    CHECK (rule_adherence IN ('unknown','followed','partial','violated')),
  setup_quality_score INTEGER CHECK (setup_quality_score IS NULL OR setup_quality_score BETWEEN 1 AND 10),
  context_accuracy_score INTEGER CHECK (context_accuracy_score IS NULL OR context_accuracy_score BETWEEN 1 AND 10),
  exit_reason TEXT,
  quality_class TEXT NOT NULL DEFAULT 'unclassified'
    CHECK (quality_class IN ('unclassified','good','bad')),
  review_notes TEXT,
  what_went_well TEXT,
  what_to_improve TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE psychology_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  setup_id TEXT NOT NULL REFERENCES setups(id) ON DELETE RESTRICT,
  position_id TEXT REFERENCES positions(id) ON DELETE RESTRICT,
  phase TEXT NOT NULL CHECK (phase IN ('pre_trade','during_trade','post_trade')),
  mental_state TEXT,
  post_trade_emotion TEXT,
  confidence_score INTEGER CHECK (confidence_score IS NULL OR confidence_score BETWEEN 1 AND 10),
  patience_score INTEGER CHECK (patience_score IS NULL OR patience_score BETWEEN 1 AND 10),
  pressure_score INTEGER CHECK (pressure_score IS NULL OR pressure_score BETWEEN 1 AND 10),
  focus_score INTEGER CHECK (focus_score IS NULL OR focus_score BETWEEN 1 AND 10),
  fomo INTEGER CHECK (fomo IS NULL OR fomo IN (0,1)),
  revenge_trading INTEGER CHECK (revenge_trading IS NULL OR revenge_trading IN (0,1)),
  hesitation INTEGER CHECK (hesitation IS NULL OR hesitation IN (0,1)),
  early_exit INTEGER CHECK (early_exit IS NULL OR early_exit IN (0,1)),
  late_entry INTEGER CHECK (late_entry IS NULL OR late_entry IN (0,1)),
  overtrading INTEGER CHECK (overtrading IS NULL OR overtrading IN (0,1)),
  rule_violation INTEGER CHECK (rule_violation IS NULL OR rule_violation IN (0,1)),
  size_increase INTEGER CHECK (size_increase IS NULL OR size_increase IN (0,1)),
  thought_notes TEXT,
  review_notes TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE evidence_files (
  id TEXT PRIMARY KEY NOT NULL,
  setup_id TEXT REFERENCES setups(id) ON DELETE RESTRICT,
  position_id TEXT REFERENCES positions(id) ON DELETE RESTRICT,
  trade_review_id TEXT REFERENCES trade_reviews(id) ON DELETE RESTRICT,
  evidence_type TEXT NOT NULL
    CHECK (evidence_type IN ('chart_context','footprint_before','footprint_entry','dom_snapshot','mbo_snapshot','smart_tape','big_trades','trade_management','post_trade_chart','other')),
  original_filename TEXT NOT NULL,
  relative_path TEXT NOT NULL
    CHECK (relative_path NOT LIKE '/%' AND relative_path NOT LIKE '%..%' AND relative_path NOT LIKE '%:%'),
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  sha256 TEXT CHECK (sha256 IS NULL OR length(sha256) = 64),
  captured_at_utc TEXT,
  notes TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT,
  CHECK (setup_id IS NOT NULL OR position_id IS NOT NULL OR trade_review_id IS NOT NULL)
) STRICT;

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY NOT NULL,
  occurred_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor TEXT NOT NULL DEFAULT 'local_owner',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT,
  details_json TEXT,
  app_version TEXT
) STRICT;

CREATE TABLE custom_field_definitions (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('setup','position','review','psychology')),
  field_key TEXT NOT NULL,
  label_en TEXT NOT NULL,
  label_fa TEXT NOT NULL,
  field_type TEXT NOT NULL
    CHECK (field_type IN ('text','number','date','select','multiselect','boolean')),
  options_json TEXT,
  is_required INTEGER NOT NULL DEFAULT 0 CHECK (is_required IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE TABLE custom_field_values (
  id TEXT PRIMARY KEY NOT NULL,
  definition_id TEXT NOT NULL REFERENCES custom_field_definitions(id) ON DELETE RESTRICT,
  entity_id TEXT NOT NULL,
  value_text TEXT,
  value_number_micros INTEGER,
  value_date TEXT,
  value_json TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

-- Uniqueness and lookup indexes. External IDs stay unique across soft deletes.
CREATE UNIQUE INDEX ux_accounts_alias ON trading_accounts(account_alias) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_instruments_identity ON instruments(symbol, market_venue, asset_class) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_instrument_specs_window ON instrument_specs(instrument_id, valid_from_utc);
CREATE UNIQUE INDEX ux_session_definitions_name ON session_definitions(name) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_setup_types_name ON setup_types(name_en) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_trading_days_no_account ON trading_days(trading_date, session_name, instrument_id) WHERE account_id IS NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_trading_days_account ON trading_days(trading_date, session_name, instrument_id, account_id) WHERE account_id IS NOT NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_positions_external ON positions(source, external_position_id) WHERE external_position_id IS NOT NULL;
CREATE UNIQUE INDEX ux_orders_external ON orders(source, external_order_id) WHERE external_order_id IS NOT NULL;
CREATE UNIQUE INDEX ux_executions_external_deal ON executions(source, external_deal_id) WHERE external_deal_id IS NOT NULL;
CREATE UNIQUE INDEX ux_deals_external ON deals(source, external_deal_id);
CREATE INDEX ix_deals_execution ON deals(execution_id);
CREATE UNIQUE INDEX ux_trade_contexts_position ON trade_contexts(position_id) WHERE position_id IS NOT NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_trade_contexts_setup ON trade_contexts(setup_id) WHERE position_id IS NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_trade_reviews_position ON trade_reviews(position_id) WHERE position_id IS NOT NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_trade_reviews_setup ON trade_reviews(setup_id) WHERE position_id IS NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_psychology_position_phase ON psychology_reviews(position_id, phase) WHERE position_id IS NOT NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_psychology_setup_phase ON psychology_reviews(setup_id, phase) WHERE position_id IS NULL AND deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_evidence_path ON evidence_files(relative_path) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_integration_sources_name ON integration_sources(display_name) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_custom_fields_key ON custom_field_definitions(entity_type, field_key) WHERE deleted_at_utc IS NULL;
CREATE UNIQUE INDEX ux_custom_values_entity ON custom_field_values(definition_id, entity_id);

-- Query indexes.
CREATE INDEX ix_trading_days_instrument_date ON trading_days(instrument_id, trading_date);
CREATE INDEX ix_setups_day ON setups(trading_day_id);
CREATE INDEX ix_setups_status ON setups(status);
CREATE INDEX ix_positions_setup ON positions(setup_id);
CREATE INDEX ix_positions_instrument_status ON positions(instrument_id, status);
CREATE INDEX ix_positions_closed_at ON positions(closed_at_utc);
CREATE INDEX ix_orders_position ON orders(position_id);
CREATE INDEX ix_executions_position_time ON executions(position_id, occurred_at_utc);
CREATE INDEX ix_deals_position_status ON deals(position_id, reconciliation_status);
CREATE INDEX ix_trade_contexts_setup ON trade_contexts(setup_id);
CREATE INDEX ix_trade_reviews_setup ON trade_reviews(setup_id);
CREATE INDEX ix_psychology_setup ON psychology_reviews(setup_id);
CREATE INDEX ix_evidence_position ON evidence_files(position_id);
CREATE INDEX ix_evidence_setup ON evidence_files(setup_id);
CREATE INDEX ix_ea_events_source_type ON ea_events(source_id, event_type);
CREATE INDEX ix_ea_events_occurred ON ea_events(occurred_at_utc);
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX ix_audit_occurred ON audit_log(occurred_at_utc);
CREATE INDEX ix_custom_values_entity ON custom_field_values(entity_id);
