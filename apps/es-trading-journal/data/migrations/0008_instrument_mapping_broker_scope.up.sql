-- ES Trading Journal — P06 broker/server-scoped instrument mappings
-- (migration 0008_instrument_mapping_broker_scope).
-- Instrument mappings are keyed by (source_id, broker, server, raw_symbol) so two
-- brokers may use identical symbol text with incompatible journal instruments.
-- The raw MT5 symbol is copied verbatim; it is never normalized or aliased.
-- Legacy rows keep broker/server when they can be resolved unambiguously from received
-- events or account mappings. Otherwise they are retained as unscoped (''/'').
-- Account scope is not part of the key: instrument identity is broker + server + symbol,
-- so two accounts on the same broker/server share one mapping.
-- schema_migrations is maintained by the migration runner, not this file.

CREATE TABLE integration_instrument_maps_v8 (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  broker TEXT NOT NULL,
  server TEXT NOT NULL,
  raw_symbol TEXT NOT NULL,
  asset_class TEXT NOT NULL
    CHECK (asset_class IN ('futures','index_cfd','forex','equity','other')),
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE RESTRICT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

INSERT INTO integration_instrument_maps_v8
  (id, source_id, broker, server, raw_symbol, asset_class, instrument_id,
   created_at_utc, updated_at_utc)
SELECT
  m.id,
  m.source_id,
  COALESCE(
    (
      SELECT MIN(e.broker) FROM ea_events e
      WHERE e.source_id = m.source_id AND e.symbol = m.symbol
        AND e.broker IS NOT NULL AND e.server IS NOT NULL
      HAVING COUNT(DISTINCT e.broker || char(31) || e.server) = 1
    ),
    (
      SELECT MIN(a.broker) FROM integration_account_maps a
      WHERE a.source_id = m.source_id
      HAVING COUNT(DISTINCT a.broker || char(31) || a.server) = 1
    ),
    ''
  ),
  COALESCE(
    (
      SELECT MIN(e.server) FROM ea_events e
      WHERE e.source_id = m.source_id AND e.symbol = m.symbol
        AND e.broker IS NOT NULL AND e.server IS NOT NULL
      HAVING COUNT(DISTINCT e.broker || char(31) || e.server) = 1
    ),
    (
      SELECT MIN(a.server) FROM integration_account_maps a
      WHERE a.source_id = m.source_id
      HAVING COUNT(DISTINCT a.broker || char(31) || a.server) = 1
    ),
    ''
  ),
  m.symbol,
  m.asset_class,
  m.instrument_id,
  m.created_at_utc,
  m.updated_at_utc
FROM integration_instrument_maps m;

DROP TABLE integration_instrument_maps;
ALTER TABLE integration_instrument_maps_v8 RENAME TO integration_instrument_maps;

CREATE UNIQUE INDEX ux_integration_instrument_map
  ON integration_instrument_maps(source_id, broker, server, raw_symbol);

CREATE INDEX ix_integration_instrument_map_source
  ON integration_instrument_maps(source_id, broker, server);
