# Phase 6 — Data management implementation notes

## Scope delivered

- Versioned archival JSON export of every journal table, with stable IDs, provenance,
  schema/app/export/metric versions, record counts, and a content hash.
- Flat analytical CSV export, one row per position, UTF-8 with BOM, exact decimal values.
- Full backup of a consistent SQLite snapshot plus managed evidence files and a manifest
  with versions, sizes, and SHA-256 hashes.
- Validation before restore: archive integrity, manifest schema, format compatibility,
  database schema compatibility, path safety, database hash, evidence inventory and
  hashes, database integrity, foreign keys, and free disk space.
- Staging under `restore/staging-<id>/`. The live database is never replaced before
  validation and explicit confirmation.
- Safety backup before the swap, pending-restore marker, startup recovery, and rollback
  of an interrupted swap.
- Import preview, duplicate detection, conflict reporting, incomplete/invalid handling,
  idempotency, and a rule that existing rows are never overwritten.
- Local backup history with validation status.
- Data Management screen, settings link, English/Persian localization, light/dark themes,
  and RTL/LTR handling.
- Credential-field detection that blocks export or backup of a payload that appears to
  contain a password, token, API key, or secret.

## Explicit non-goals

- No cloud backup, remote sync, account login, external sharing, or encryption claims.
- No scheduled/automatic backup. The desktop runtime does not provide a dependable
  scheduler without adding a new dependency; manual backup is reliable.
- No change to the trading data model and no database migration.
- No NinjaTrader, Rithmic, NT8 API, order routing, signal generation, or live-trading
  control.
- No MT5 ingestion. The provider-neutral source boundary remains available for the future
  read-only integration.

## Architecture

```text
electron/data-management-handlers.ts
  -> DataManagementService
     -> DataExportService
     -> BackupService
     -> ImportService
     -> RestoreService helpers
        -> journal-data.ts (table allow-list and flat query)
        -> tar-archive.ts (deterministic gzip/tar)
        -> fs-utils.ts (atomic write, hashes, disk space)
        -> domain/data-management/* (pure rules)
```

The renderer only sees the typed preload bridge. File paths and `fs` access stay in the
Electron main process. The preview bridge returns in-memory results for browser review.

### Source and identity rules

- Internal IDs stay stable UUIDs.
- External platform identifiers remain separate columns.
- Timestamps remain UTC ISO strings; the UI formats them in the selected timezone.
- `is_demo` and `source` are preserved through export, backup, restore, and import.
- ES futures and index CFDs remain separate datasets.

### Restore lifecycle

1. Validate an archive and produce a report.
2. Extract into `restore/staging-<id>/`.
3. Re-validate the staged database and evidence hashes.
4. Create a safety backup.
5. Write `pending-restore.json`.
6. On restart, before opening the database, move the live database/evidence to a rollback
   directory and move staged files into place.
7. Remove state, staging, and pending marker.
8. Record the result in `last-restore-result.json` and show it in the UI.

A crash during the swap leaves enough state for `recoverInterruptedRestore` to restore the
rollback copy.

### Import rules

- Duplicate: same table and stable ID with identical fields. Skipped.
- Conflict: same table and stable ID with different fields. Skipped; explicit confirmation
  is required to run a conflict-skipping import.
- Incomplete: missing parent or required field. The row and dependants are skipped.
- Invalid: schema or relationship failure. Skipped.
- Insertable: inserted in a transaction. Existing rows are never updated or deleted.

## Files

New:

- `domain/data-management/{types,paths,manifest,csv,sensitive}.ts`
- `src/shared/data-management-{schemas,types}.ts`
- `data/services/{journal-data,tar-archive,fs-utils,data-export-service,backup-service,restore-service,import-service,data-management-service}.ts`
- `electron/data-management-handlers.ts`
- `src/features/data-management/DataManagementScreen.tsx`
- `src/features/data-management/data-management-view.ts`
- `src/services/preview-data-management.ts`
- `tests/integration/data-management.test.ts`
- `tests/integration/data-management-ui.test.tsx`
- `tests/unit/data-management.test.ts`
- `scripts/capture-phase-06-ui-review.mjs`
- `docs/phase-06/*`

Modified:

- `data/db/database.ts` — expose `DataManagementService` and `AuditRepository`.
- `data/services/service-errors.ts` — data-management error codes.
- `domain/settings/preferences.ts` — add `data` screen ID.
- `electron/main.ts` — startup recovery, audit, IPC registration.
- `electron/preload.ts` — typed data-management bridge.
- `src/app/{AppShell,routes}.tsx` — route and screen registration.
- `src/features/settings/SettingsScreen.tsx` — replace disabled buttons with navigation.
- `src/i18n/locales/{en,fa}.ts` — screen, settings, and data-management strings.
- `src/services/preview-bridge.ts` — preview data-management bridge.
- `src/shared/{ipc,ipc-channels}.ts` — channels and bridge contract.
- `src/styles/components.css` — validation/issue/table-action styles and danger hover.
- `tests/integration/app-shell.test.tsx` — navigation assertion replaces disabled-action
  assertion.
- `apps/es-trading-journal/README.md` and `ES_TRADING_JOURNAL_START_HERE.md` — status.

No migration file was added or changed.

## Tests

- `tests/integration/data-management.test.ts` — 26 tests: export, credential guard, CSV
  exactness, round-trip backup/restore with evidence, corrupt archive, missing evidence,
  database hash mismatch, newer schema, manifest path traversal, unsafe archive names,
  staged-file tamper, interrupted-swap rollback, duplicate import, conflict import,
  incomplete import, edited integrity hash.
- `tests/unit/data-management.test.ts` — path safety, schema compatibility, CSV escaping,
  credential detection, byte formatting.
- `tests/integration/data-management-ui.test.tsx` — backup history, exports, import
  preview/apply, validate/stage/confirm restore, Persian RTL controls.
- `tests/integration/app-shell.test.tsx` — settings link to Data Management.

## Known gaps

- No scheduled backup or off-device copy. This is documented in the recovery guide.
- No encryption at rest. The app does not claim otherwise.
- No CSV import. Only the archival JSON is importable. Archival JSON carries evidence
  metadata but not evidence bytes; missing evidence files are reported as incomplete.
- Restore requires a restart by design.
- The preview bridge does not exercise real hashing or file I/O; the integration tests do.
- Windows installer and real Windows launch remain an owner acceptance step in this
  Linux container.

## Next phase handoff

- Reuse `DataManagementService` rather than adding another export/backup path.
- Keep `data/` as the only layer that touches SQLite or `fs`.
- Any future integration must use stable internal UUIDs and store external identifiers
  separately. It must preserve `source` and `is_demo`.
- Do not change the backup format without incrementing `DATA_FORMAT_VERSION` and
  documenting the migration path.
- A future read-only RiskPilot/MT5 integration must keep CME futures and CFD data
  separate. It must not infer Order Flow from a CFD feed.
- If a schema migration is introduced, run the backup/restore tests and update the
  manifest compatibility expectations.
