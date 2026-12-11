-- ES Trading Journal — P07 workspace registry
-- (workspace migration 0001_workspace_registry).
-- The workspace database owns global settings and the account storage registry.
-- It never contains trade data and does not replace journal.db.
-- Integration account fingerprint mappings and the shared catalogue still live in
-- journal.db in P07; moving them needs the consumers rewired in a later prompt.
-- schema_migrations is created and maintained by the workspace migration runner.
-- Conventions match journal.db: STRICT tables, ISO-8601 UTC text timestamps.
-- The workspace migration runner enables PRAGMA foreign_keys.

CREATE TABLE workspace_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE workspace_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

-- The account registry maps a journal account ID to the database that stores its data.
-- 'legacy_shared' means the account still lives in the single journal.db. A 'dedicated'
-- path is reserved for a future split and is unique so two accounts can never claim the
-- same database file.
CREATE TABLE account_storage (
  account_id TEXT PRIMARY KEY NOT NULL,
  storage_mode TEXT NOT NULL DEFAULT 'legacy_shared'
    CHECK (storage_mode IN ('legacy_shared','dedicated')),
  storage_relpath TEXT NOT NULL DEFAULT 'journal.db'
    CHECK (
      length(storage_relpath) BETWEEN 1 AND 240
      AND substr(storage_relpath, 1, 1) <> '/'
      AND substr(storage_relpath, 1, 1) <> char(92)
      AND instr(storage_relpath, char(92)) = 0
      AND instr(storage_relpath, ':') = 0
      AND instr(storage_relpath, '..') = 0
      AND storage_relpath LIKE '%.db'
    ),
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (storage_mode <> 'dedicated' OR storage_relpath <> 'journal.db')
) STRICT;

CREATE UNIQUE INDEX ux_account_storage_dedicated_relpath
  ON account_storage(storage_relpath)
  WHERE storage_mode = 'dedicated';

CREATE INDEX ix_account_storage_mode
  ON account_storage(storage_mode);

-- Append-only audit of registry changes. previous_* is NULL for the initial registration.
CREATE TABLE account_storage_history (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES account_storage(account_id) ON DELETE RESTRICT,
  action TEXT NOT NULL
    CHECK (action IN ('registered','storage_assigned','storage_changed')),
  previous_storage_mode TEXT
    CHECK (previous_storage_mode IS NULL OR previous_storage_mode IN ('legacy_shared','dedicated')),
  previous_storage_relpath TEXT,
  new_storage_mode TEXT NOT NULL
    CHECK (new_storage_mode IN ('legacy_shared','dedicated')),
  new_storage_relpath TEXT NOT NULL,
  details_json TEXT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE INDEX ix_account_storage_history_account
  ON account_storage_history(account_id, created_at_utc);

CREATE TRIGGER trg_account_storage_history_no_update
BEFORE UPDATE ON account_storage_history
BEGIN
  SELECT RAISE(ABORT, 'account_storage_history is append-only');
END;

CREATE TRIGGER trg_account_storage_history_no_delete
BEFORE DELETE ON account_storage_history
BEGIN
  SELECT RAISE(ABORT, 'account_storage_history is append-only');
END;
