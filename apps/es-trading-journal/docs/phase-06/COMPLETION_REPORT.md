# Phase 6 — Completion report

## Baseline

- Repository: `hamedfallahi00120-cmyk/RiskPilot.SIT`
- Baseline branch: `main`
- Baseline HEAD: `3c34ccb278dcd556650b662121073c5318ed3e32`
- Phase branch: `feature/es-journal-phase-06-data-management`
- No merge, push, or publication was performed by this work.

The live repository, `ES_TRADING_JOURNAL_START_HERE.md`,
`apps/es-trading-journal/README.md`,
`docs/ES_Trading_Journal/ES_Trading_Journal_Developer_Handoff_FA.md`, and
`docs/ES_Trading_Journal/references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html`
were inspected before implementation.

## Implemented

### Exports

- Archival JSON export of all journal tables with stable IDs, provenance, app/schema/
  export/metric versions, record counts, demo flag, and a SHA-256 content hash.
- Flat analytical CSV export, one row per position, UTF-8 with BOM, exact decimal
  formatting, no import/restore capability.
- Atomic file writes; no partial file is presented as complete.
- Credential-field scan blocks export when a record appears to contain a password,
  token, API key, or secret.

### Full backup

- Gzip/tar archive containing a consistent SQLite snapshot, managed evidence files, and
  a manifest with app, schema, export, metric, and backup format versions, creation time,
  file inventory, byte sizes, and SHA-256 hashes.
- Explicit `missingEvidence` list when a database evidence row has no file at backup time.
- Backup history with validation status, size, schema, and creation time.
- Copy-backup and open-folder actions.

### Restore and recovery

- Validation before any change: archive readability, duplicate/path safety, manifest
  schema, format compatibility, schema compatibility, database path, evidence paths,
  database hash/size, evidence inventory/hashes, SQLite integrity and foreign keys, and
  free disk space.
- Staging under `restore/staging-<id>/`; the live database is not touched during
  validation or staging.
- Safety backup before the swap.
- Explicit confirmation before scheduling the restore.
- Pending-restore marker and startup application before the database is opened.
- Interrupted-swap rollback through `restore-state.json` and a rollback directory. The
  pending marker is cleared only after the restored database opens successfully, so a failed
  migration or startup validation rolls back instead of leaving an unverified restore live.
  If finalization itself fails, startup aborts so the pending restore can be recovered on
  the next launch instead of accepting writes into an unverified state.
- Recovery result persisted and shown in the UI.

### Safe import

- Preview with per-table totals for insertable, duplicate, conflict, incomplete, and
  invalid rows.
- Idempotent duplicate handling; existing rows are never overwritten.
- Conflict reporting and explicit conflict-skipping confirmation.
- Partial/incomplete records are reported and skipped with their dependants.
- Integrity hash verification and credential-field rejection.
- Import sessions are in-memory and expire with the process.

### UI and documentation

- Data Management screen with export, backup, history, restore, import, and version
  compatibility.
- Settings data card now navigates to the screen instead of showing disabled actions.
- English/Persian localization, light/dark themes, and RTL/LTR technical values.
- Backup format specification, recovery guide, UI review package, and phase notes.

## Changed and added files

New domain and shared contracts:

- `domain/data-management/types.ts`
- `domain/data-management/paths.ts`
- `domain/data-management/manifest.ts`
- `domain/data-management/csv.ts`
- `domain/data-management/sensitive.ts`
- `src/shared/data-management-schemas.ts`
- `src/shared/data-management-types.ts`

New data services:

- `data/services/journal-data.ts`
- `data/services/tar-archive.ts`
- `data/services/fs-utils.ts`
- `data/services/data-export-service.ts`
- `data/services/backup-service.ts`
- `data/services/restore-service.ts`
- `data/services/import-service.ts`
- `data/services/data-management-service.ts`

New Electron and renderer surfaces:

- `electron/data-management-handlers.ts`
- `src/features/data-management/DataManagementScreen.tsx`
- `src/features/data-management/data-management-view.ts`
- `src/services/preview-data-management.ts`

Modified:

- `data/db/database.ts`
- `data/services/service-errors.ts`
- `domain/settings/preferences.ts`
- `electron/main.ts`
- `electron/preload.ts`
- `src/app/AppShell.tsx`
- `src/app/routes.tsx`
- `src/features/settings/SettingsScreen.tsx`
- `src/i18n/locales/en.ts`
- `src/i18n/locales/fa.ts`
- `src/services/preview-bridge.ts`
- `src/shared/ipc.ts`
- `src/shared/ipc-channels.ts`
- `src/styles/components.css`
- `tests/integration/app-shell.test.tsx`
- `apps/es-trading-journal/README.md`
- `ES_TRADING_JOURNAL_START_HERE.md`

New tests and docs:

- `tests/integration/data-management.test.ts`
- `tests/integration/data-management-ui.test.tsx`
- `tests/unit/data-management.test.ts`
- `scripts/capture-phase-06-ui-review.mjs`
- `docs/phase-06/README.md`
- `docs/phase-06/BACKUP_FORMAT.md`
- `docs/phase-06/RECOVERY_GUIDE.md`
- `docs/phase-06/UI_REVIEW.md`
- `docs/phase-06/ui-review/*.png` and `manifest.json`

## Database migrations

None. Phase 6 adds no migration and does not change the trading data model. The database
schema remains at version 4 (`0004_review_psychology_evidence`).

## Verification

All commands were run in `apps/es-trading-journal` on the phase branch.

| Command                                       | Result                                                       |
| --------------------------------------------- | ------------------------------------------------------------ |
| `npm run typecheck`                           | Passed. Renderer and Electron `tsc --noEmit`.                |
| `npm run lint`                                | Passed. No ESLint errors or warnings.                        |
| `npm run format:check`                        | Passed. All matched files use Prettier style.                |
| `npm test`                                    | Passed. 23 test files, 190 tests.                            |
| `npm run build`                               | Passed. Vite renderer build and Electron main/preload build. |
| `node scripts/capture-phase-06-ui-review.mjs` | Passed. 12 screenshots plus `manifest.json`.                 |

Phase 6 tests added 41 tests:

- 26 integration tests for real backup/restore/import behavior.
- 5 UI integration tests for the Data Management screen.
- 10 unit tests for path, manifest, CSV, credential, and byte rules.

One existing app-shell test was updated from asserting disabled data buttons to asserting
navigation into Data Management.

The real-data tests use a temporary SQLite database and real files. They do not mock the
data layer. They cover round-trip restore with evidence, corrupt archives, missing
evidence, hash mismatch, newer schema, path traversal, unsafe archive names, staged-file
tampering, interrupted swap, startup-validation rollback, duplicate import, conflict import, incomplete import, missing evidence on import, unsupported import format, preview/apply hash binding, interrupted backup, schema-less database, unsafe recovery-state paths, and an
edited integrity hash.

## Acceptance criteria

| Criterion                                                            | Status          | Evidence                                                                                                                                                  |
| -------------------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full backup restores database and evidence with relationships intact | Verified        | `round-trips database and evidence with relationships intact`; restored DB passes `foreign_key_check`                                                     |
| Restore validation happens before live data is replaced              | Verified        | Validation/staging tests; live data unchanged on corrupt archive                                                                                          |
| Invalid imports/backups do not corrupt existing records              | Verified        | Corrupt archive, hash mismatch, schema mismatch, conflict tests                                                                                           |
| Duplicate imports do not silently duplicate records                  | Verified        | Re-import test asserts unchanged positions, executions, deals, and evidence counts                                                                        |
| Backup and restore work offline                                      | Verified        | No network dependency in services; local filesystem only                                                                                                  |
| No credential appears in backup/export files or logs                 | Verified        | Credential guard test; export/CSV scans; audit-log scan; no credential fields in schema                                                                   |
| User can identify backup version and compatibility                   | Verified        | History format column; validation report shows format, app version, creation time, and schema compatibility                                               |
| Staging and rollback safety                                          | Verified        | Staged tamper test, interrupted-swap rollback test, and startup-validation rollback test                                                                  |
| Partial/incomplete records handled explicitly                        | Verified        | Incomplete import test                                                                                                                                    |
| Path traversal attempts rejected                                     | Verified        | Manifest, archive entry, export destination, and recovery-state path tests                                                                                |
| Scheduled/manual backup preference                                   | Not implemented | Manual backup is implemented. Scheduled backup is intentionally deferred because no reliable scheduler is available without a new dependency. Documented. |
| Cloud backup, remote sync, login, sharing, encryption claims         | Not added       | Explicit exclusions; UI makes no encryption claim                                                                                                         |

## Reproducible UI steps

1. `npm run rebuild:native` once, then `npm run dev`.
2. Open **Data Management**.
3. Create a backup and confirm it appears in history with a real size and hash.
4. Export JSON and CSV and confirm the last-export summaries.
5. Validate a backup, stage it, and confirm the restore dialog.
6. Restart and confirm the restore result banner.
7. Import the archival JSON and confirm duplicate counts with no inserted rows.

Browser-only visual review:

```console
npm run build
node scripts/capture-phase-06-ui-review.mjs
```

See `docs/phase-06/UI_REVIEW.md` and `docs/phase-06/ui-review/`.

## Known limitations and deferred decisions

- No scheduled/automatic backup. Manual backup and backup history are implemented.
- No off-device copy or cloud sync. The owner must copy archives to separate media.
- No encryption at rest. The app does not claim encryption.
- Restore requires an application restart.
- CSV is not importable by design.
- The preview bridge used for screenshots returns simulated zero-byte files; real hashing
  and file I/O are covered by integration tests.
- Windows installer and real Windows launch remain owner acceptance steps in this Linux
  container.
- Import conflict handling is intentionally conservative: existing rows are never
  overwritten, even with confirmation. Confirmation only allows skipping conflicts.
- Disk-space validation uses the uncompressed manifest total and requires roughly twice
  that size plus 64 MB.

## Excluded functionality confirmation

No NinjaTrader, Rithmic, NT8 API, NT8 dependency, NinjaTrader connector, order routing,
signal generation, copy trading, live-trading control, cloud backup, remote sync, account
login, external file sharing, or speculative encryption claim was added. No MT5 ingestion
was added. The provider-neutral source boundary and stable external identifier fields
remain unchanged for a future read-only integration.

## Next phase handoff

- Reuse `DataManagementService` and the existing backup format. Do not add a second
  export/backup implementation.
- Keep all SQLite and filesystem access in `data/` and Electron main.
- Preserve stable UUIDs, `source`, `is_demo`, UTC timestamps, and separate external
  identifiers.
- Keep ES futures and index CFDs separate. Do not infer CME Order Flow from a CFD feed.
- If the next phase adds a schema migration, update the manifest compatibility tests and
  run the full backup/restore suite before merge.
- The next phase must not claim cloud backup, encryption, or remote sync unless those
  capabilities are actually implemented and reviewed.
