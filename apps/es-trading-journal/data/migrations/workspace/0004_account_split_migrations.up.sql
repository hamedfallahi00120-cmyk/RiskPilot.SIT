-- ES Trading Journal — P12 controlled legacy account split
-- (workspace migration 0004_account_split_migrations).
-- One row per single-account split of the legacy journal.db. The row is written before any
-- target database is created and is updated through the staged, verified, renamed and
-- registered phases. A row left in_progress describes an interrupted split that startup
-- recovery can finish or roll back. The legacy database is never deleted by this migration.
-- schema_migrations is maintained by the workspace migration runner.

CREATE TABLE account_split_migrations (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('in_progress','completed','failed','rolled_back')),
  legacy_database_path TEXT NOT NULL
    CHECK (length(legacy_database_path) BETWEEN 1 AND 4096),
  legacy_sha256 TEXT NOT NULL
    CHECK (length(legacy_sha256) = 64),
  preview_fingerprint TEXT NOT NULL
    CHECK (length(preview_fingerprint) = 64),
  backup_file_name TEXT NOT NULL
    CHECK (length(backup_file_name) BETWEEN 1 AND 512),
  backup_sha256 TEXT,
  target_path TEXT NOT NULL
    CHECK (length(target_path) BETWEEN 1 AND 4096),
  work_path TEXT NOT NULL
    CHECK (length(work_path) BETWEEN 1 AND 4096),
  staging_path TEXT NOT NULL
    CHECK (length(staging_path) BETWEEN 1 AND 4096),
  account_fingerprint TEXT,
  target_db_uuid TEXT,
  manifest_json TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX ix_account_split_migrations_account
  ON account_split_migrations(account_id, created_at_utc, id);

CREATE INDEX ix_account_split_migrations_in_progress
  ON account_split_migrations(account_id)
  WHERE status = 'in_progress';
