-- ES Trading Journal — Phase 3 daily preparation (migration 0003_daily_preparation).
-- Additive only: no existing table, column, index, or row is changed or removed.
-- The approved Phase 0 schema already stores the daily plan on `trading_days`; this
-- migration adds the owner-configurable market-context catalogue that the plan uses.

CREATE TABLE catalog_terms (
  id TEXT PRIMARY KEY NOT NULL,
  catalog_key TEXT NOT NULL
    CHECK (catalog_key IN ('market_condition','daily_structure','vwap_context','news_risk','checklist')),
  code TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 60),
  label_en TEXT NOT NULL,
  label_fa TEXT NOT NULL,
  description_en TEXT,
  description_fa TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at_utc TEXT
) STRICT;

CREATE UNIQUE INDEX ux_catalog_terms_code
  ON catalog_terms(catalog_key, code) WHERE deleted_at_utc IS NULL;
CREATE INDEX ix_catalog_terms_catalog ON catalog_terms(catalog_key, sort_order);
