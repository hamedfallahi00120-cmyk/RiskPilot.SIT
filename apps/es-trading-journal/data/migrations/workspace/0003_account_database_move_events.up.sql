-- ES Trading Journal — P10 account database relocation events
-- (workspace migration 0003_account_database_move_events).
-- Append-only journal of single-account database moves and reconnects. Absolute paths are
-- recorded here because the P07 account_storage table models relative storage roots, not
-- user-selected files. Events are never updated or deleted; startup recovery derives an
-- interrupted move from the newest event whose state is still 'in_progress'.
-- schema_migrations is maintained by the workspace migration runner.

CREATE TABLE account_database_move_events (
  id TEXT PRIMARY KEY NOT NULL,
  move_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  event TEXT NOT NULL
    CHECK (event IN (
      'started','destination_verified','registry_unverified','source_checkpointed',
      'staged','verified','safety_copied','renamed','mapping_switched','reopened',
      'committed','failed','recovered','reconnect_verified'
    )),
  state TEXT NOT NULL
    CHECK (state IN ('in_progress','completed','failed','interrupted')),
  source_path TEXT NOT NULL
    CHECK (length(source_path) BETWEEN 1 AND 4096),
  target_path TEXT NOT NULL
    CHECK (length(target_path) BETWEEN 1 AND 4096),
  staging_path TEXT,
  safety_copy_path TEXT,
  details_json TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX ix_account_database_move_events_account
  ON account_database_move_events(account_id, created_at_utc, id);

CREATE INDEX ix_account_database_move_events_move
  ON account_database_move_events(move_id, created_at_utc, id);

CREATE INDEX ix_account_database_move_events_in_progress
  ON account_database_move_events(account_id)
  WHERE state = 'in_progress';

CREATE TRIGGER trg_account_database_move_events_no_update
BEFORE UPDATE ON account_database_move_events
BEGIN
  SELECT RAISE(ABORT, 'account_database_move_events is append-only');
END;

CREATE TRIGGER trg_account_database_move_events_no_delete
BEFORE DELETE ON account_database_move_events
BEGIN
  SELECT RAISE(ABORT, 'account_database_move_events is append-only');
END;
