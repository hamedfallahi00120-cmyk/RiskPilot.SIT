-- ES Trading Journal — P04 stable MT5 account fingerprint mapping
-- (migration 0006_account_fingerprint_mapping).
-- Additive only: existing rows keep NULL fingerprints and remain legacy alias mappings.
-- schema_migrations is maintained by the migration runner, not this file.

-- The account fingerprint is the primary external identity. Broker, server and alias stay
-- descriptive metadata. The format is the canonical P01 mt5fp1_ value: a 7-character prefix
-- plus 43 unpadded base64url characters.
ALTER TABLE integration_account_maps ADD COLUMN account_fingerprint TEXT
  CHECK (
    account_fingerprint IS NULL OR (
      length(account_fingerprint) = 50
      AND substr(account_fingerprint, 1, 7) = 'mt5fp1_'
      AND account_fingerprint NOT GLOB '*[^A-Za-z0-9_-]*'
    )
  );

-- One fingerprint resolves to exactly one journal account per source. Legacy rows with a
-- NULL fingerprint are exempt so an existing alias mapping can still be adopted explicitly.
CREATE UNIQUE INDEX ux_integration_account_map_fingerprint
  ON integration_account_maps(source_id, account_fingerprint)
  WHERE account_fingerprint IS NOT NULL;

-- Keep the received fingerprint as provenance so unmapped-account diagnostics can group by
-- the stable identity instead of the alias. Raw login is never stored.
ALTER TABLE ea_events ADD COLUMN account_fingerprint TEXT
  CHECK (
    account_fingerprint IS NULL OR (
      length(account_fingerprint) = 50
      AND substr(account_fingerprint, 1, 7) = 'mt5fp1_'
      AND account_fingerprint NOT GLOB '*[^A-Za-z0-9_-]*'
    )
  );
