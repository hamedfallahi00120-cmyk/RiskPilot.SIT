-- ES Trading Journal — P18 one Journal outbox source per account fingerprint
-- (migration 0009_account_outbox_sources).
-- Additive only: the existing unassigned MT5 source keeps NULL account columns and remains
-- usable. New rows bind one source to exactly one journal account and one fingerprint.
-- The JSONL outbox path stays on integration_sources; the destination account database,
-- evidence root and backup root are never stored here.
-- schema_migrations is maintained by the migration runner, not this file.

ALTER TABLE integration_sources ADD COLUMN account_id TEXT
  REFERENCES trading_accounts(id) ON DELETE RESTRICT;

ALTER TABLE integration_sources ADD COLUMN account_fingerprint TEXT
  CHECK (
    account_fingerprint IS NULL OR (
      length(account_fingerprint) = 50
      AND substr(account_fingerprint, 1, 7) = 'mt5fp1_'
      AND account_fingerprint NOT GLOB '*[^A-Za-z0-9_-]*'
    )
  );

-- One journal account owns at most one MT5 source. The legacy unassigned source is exempt.
CREATE UNIQUE INDEX ux_integration_sources_account
  ON integration_sources(source_type, account_id)
  WHERE account_id IS NOT NULL AND deleted_at_utc IS NULL;

-- One fingerprint owns at most one MT5 source. This is the stable identity; renaming the
-- account alias never moves the source.
CREATE UNIQUE INDEX ux_integration_sources_fingerprint
  ON integration_sources(source_type, account_fingerprint)
  WHERE account_fingerprint IS NOT NULL AND deleted_at_utc IS NULL;

CREATE INDEX ix_integration_sources_account
  ON integration_sources(account_id);

CREATE INDEX ix_integration_sources_outbox
  ON integration_sources(outbox_path);
