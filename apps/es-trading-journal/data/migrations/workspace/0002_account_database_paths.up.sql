-- ES Trading Journal — P09 account database path registry
-- (workspace migration 0002_account_database_paths).
-- The registry records the user-selected absolute path of one account database and the result
-- of the last verification. Paths are kept separate from account_storage.storage_relpath, the
-- evidence root, the backup root and the JSONL outbox path. A missing file is never replaced.
-- schema_migrations is maintained by the workspace migration runner.

CREATE TABLE account_database_paths (
  account_id TEXT PRIMARY KEY NOT NULL,
  database_path TEXT NOT NULL
    CHECK (length(database_path) BETWEEN 1 AND 4096),
  status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (status IN (
      'verified','unverified','unavailable','schema_mismatch','wrong_account','locked'
    )),
  account_db_uuid TEXT,
  account_fingerprint TEXT,
  schema_version INTEGER,
  last_verified_at_utc TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

-- Two accounts can never claim the same physical database file.
CREATE UNIQUE INDEX ux_account_database_paths_path
  ON account_database_paths(database_path);

-- The same account database UUID can never be registered twice.
CREATE UNIQUE INDEX ux_account_database_paths_uuid
  ON account_database_paths(account_db_uuid)
  WHERE account_db_uuid IS NOT NULL;

CREATE INDEX ix_account_database_paths_status
  ON account_database_paths(status);
