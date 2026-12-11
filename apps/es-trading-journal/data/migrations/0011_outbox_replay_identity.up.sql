-- ES Trading Journal — P20 replay-safe outbox identity and producer sequencing
-- (migration 0011_outbox_replay_identity).
-- Additive only: existing queue rows keep NULL identity columns and are re-read from offset 0
-- on the next scan, because a NULL identity can never match a computed one. Existing events
-- keep NULL producer columns and are never re-interpreted as sequenced. schema_migrations is
-- maintained by the migration runner, not this file.

-- A file identity makes a byte offset meaningful only for the file it was read from. The
-- identity is a digest of the first complete line plus the producer and first event metadata.
ALTER TABLE integration_outbox_files ADD COLUMN file_identity TEXT
  CHECK (
    file_identity IS NULL OR (
      length(file_identity) = 64
      AND file_identity NOT GLOB '*[^a-f0-9]*'
    )
  );

-- Digest of the consumed prefix. A replacement or rewrite that keeps the first line but
-- changes earlier bytes is detected before the stale offset is reused.
ALTER TABLE integration_outbox_files ADD COLUMN processed_sha256 TEXT
  CHECK (
    processed_sha256 IS NULL OR (
      length(processed_sha256) = 64
      AND processed_sha256 NOT GLOB '*[^a-f0-9]*'
    )
  );

-- Producer identity of the first complete line, used to reject a mixed-producer file.
ALTER TABLE integration_outbox_files ADD COLUMN producer_id TEXT;

-- Producer provenance is stored per event for gap diagnostics. It is not an ordering key and
-- never participates in deal identity.
ALTER TABLE ea_events ADD COLUMN producer_id TEXT;
ALTER TABLE ea_events ADD COLUMN producer_sequence INTEGER
  CHECK (producer_sequence IS NULL OR producer_sequence >= 0);

CREATE INDEX ix_ea_events_producer_sequence
  ON ea_events(source_id, producer_id, producer_sequence);

-- Per-producer high-water mark. A reinstall starts a new producer_id and therefore a new row.
CREATE TABLE integration_producer_state (
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  producer_id TEXT NOT NULL,
  last_sequence INTEGER NOT NULL CHECK (last_sequence >= 0),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (source_id, producer_id)
) STRICT;

-- Missing-event and re-export diagnostics. A gap is recorded but the line is still processed;
-- producer_sequence never rejects a deal.
CREATE TABLE integration_sequence_diagnostics (
  id TEXT PRIMARY KEY NOT NULL,
  source_id TEXT NOT NULL REFERENCES integration_sources(id) ON DELETE RESTRICT,
  producer_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('gap','regression','duplicate')),
  expected_sequence INTEGER CHECK (expected_sequence IS NULL OR expected_sequence >= 0),
  actual_sequence INTEGER NOT NULL CHECK (actual_sequence >= 0),
  missing_count INTEGER NOT NULL DEFAULT 0 CHECK (missing_count >= 0),
  event_row_id TEXT REFERENCES ea_events(id) ON DELETE SET NULL,
  detected_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX ix_integration_sequence_diagnostics_source
  ON integration_sequence_diagnostics(source_id, detected_at_utc);
