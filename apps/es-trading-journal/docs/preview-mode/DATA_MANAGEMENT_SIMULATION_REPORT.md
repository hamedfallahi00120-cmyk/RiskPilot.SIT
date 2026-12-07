# Browser Preview data management simulation fix — implementation report

Date: 2026-12-07

## Scope

Correct the Browser Preview Data Management bridge so simulated backup, export, restore, and import results cannot be mistaken for real data operations. The change is limited to Preview mode. Production backup validation, the backup archive format, and the production SQLite schema are unchanged.

## Source issues corrected

- Preview backups reported a zero-byte size and could be shown as `Valid`.
- Preview backup and export results used a fabricated `0000…` SHA-256 value.
- Preview backup schema versions were hardcoded to `4` while the application schema is `5`.
- Preview restore and import operations returned successful-looking results.

## Implementation

### Shared schema version

- Added `DB_SCHEMA_VERSION = 5` to `src/shared/constants.ts`.
- Replaced the hardcoded preview schema version with `DB_SCHEMA_VERSION` in `src/services/preview-bridge.ts` and `src/services/preview-data-management.ts`.

### Preview data management bridge

`src/services/preview-data-management.ts` now:

- Marks every simulated result with `simulated: true`.
- Reports simulated backup history entries with `status: 'simulated'` instead of `'ok'`.
- Uses the visible sentinel `preview-simulation-no-integrity-hash` instead of a fabricated 64-character SHA-256 digest.
- Returns `canRestore: false` and a `MANIFEST_INVALID` issue for every simulated validation report.
- Returns `archiveSha256: null` and does not compute a database size or hash.
- Returns `canApply: false` and `inserted: 0` for simulated imports.
- Appends `(simulation)` to simulated file paths and file names.
- Reports `DB_SCHEMA_VERSION` for the manifest, validation report, history entries, and import preview.

### Data Management UI

`src/features/data-management/DataManagementScreen.tsx` now:

- Shows a Preview-only notice at the top of Data Management when `appInfo.runtime === 'preview'`.
- Labels simulated exports and backups as `Preview simulation` and `No file created (simulated)`.
- Replaces simulated history sizes with `Not created (simulated)`.
- Shows `Simulated` in the history status column instead of `Valid`.
- Replaces the simulated archive hash with `Not computed (simulated)`.
- Disables Restore and Copy in Preview history rows.
- Disables stage/apply restore controls in Preview and explains why.
- Labels the validation report as simulated and shows `Cannot restore`.
- Labels import previews as simulated and disables Apply import.
- Uses Preview-specific info toasts for simulated exports and backups.

English and Persian translation keys were added for all new labels.

## Automated tests

New tests:

- `tests/unit/preview-data-management.test.ts` verifies simulated flags, non-hash sentinels, `simulated` history status, current shared schema version, non-restorable validation reports, and non-applying imports.
- `tests/integration/data-management-ui.test.tsx` verifies Preview history is marked `Simulated` and never `Valid`, simulated sizes and hashes are labelled, schema `5` is shown, restore/import controls are disabled, and an Electron-runtime bridge keeps production restore and import controls enabled.

Commands and results:

```console
npm run typecheck
# passed

npm run lint
# passed

npm test
# 36 test files passed, 297 tests passed
```

The production data-management integration suite (`tests/integration/data-management.test.ts`) passed unchanged. It exercises the real `BackupService` validation and restore path, including schema compatibility, archive integrity, staging, scheduling, and rollback.

## Browser Preview verification

The Vite development server was opened in the Browser Preview and the Data Management screen was checked manually:

- The `Preview-only data management` notice is visible.
- Creating a backup adds a history row with status `Simulated`, size `Not created (simulated)`, schema `5`, and no `Valid` badge.
- The last-backup card shows `No file created (simulated)` and `Archive SHA-256: Not computed (simulated)`.
- Validating the simulated backup shows `Cannot restore`, schema `5 / 5`, a simulation notice, and a disabled stage control.
- Opening an import shows a simulated preview with `0 rows in the file` and a disabled Apply import control.
- The version card reports database schema `5`.

## Constraints check

- `BackupService` validation logic was not modified.
- The backup archive format was not changed.
- No production database migration or schema change was made.
- Production backup compatibility rules are untouched.
- Preview-only behavior is gated by `appInfo.runtime === 'preview'`; the Electron runtime keeps the existing controls.
- No changes were merged.
