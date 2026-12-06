# Phase 6 — Backup and export format

This document is the data contract for Phase 6. It describes the archival JSON export,
the flat analytical CSV export, the full backup archive, the manifest, compatibility
rules, and import semantics.

The implementation lives in:

- `domain/data-management/` — pure format, path, CSV, manifest, and credential rules.
- `data/services/data-export-service.ts` — JSON and CSV export.
- `data/services/backup-service.ts` — backup, validation, staging, and safe swap.
- `data/services/restore-service.ts` — startup recovery and restore state.
- `data/services/import-service.ts` — preview and safe import.
- `data/services/tar-archive.ts` — deterministic gzip/tar reader and writer.

No Phase 6 change adds a database migration. The database schema remains at version 4.

## Version matrix

| Value             | Phase 6 value | Meaning                              |
| ----------------- | ------------- | ------------------------------------ |
| Backup format     | `1.0`         | Archive layout and manifest contract |
| Data format       | `1.0`         | Archival JSON envelope               |
| Export version    | `1.0`         | Column and payload contract          |
| Metric definition | `1.0`         | Analytics metric definitions         |
| DB schema         | `4`           | `0004_review_psychology_evidence`    |

A future format change must increment the relevant version. A backup from a newer
database schema is rejected. An older schema is accepted and migrated after the restore.

## Full backup archive

File name: `es-journal-backup-<UTC timestamp>.esjournal-backup.tar.gz`

Container: gzip-compressed POSIX tar (`ustar`). Entry names use `/` separators and are
relative. The archive is written to a temporary file and renamed into place only after it
is complete.

```text
manifest.json
database/journal.db
evidence/<managed-relative-path>
```

- `database/journal.db` is a consistent SQLite snapshot created with `VACUUM INTO`.
  WAL and SHM sidecar files are not archived because the snapshot is self-contained.
- `evidence/...` mirrors the managed evidence relative paths stored in the database.
- `manifest.json` is UTF-8 JSON and is the source of truth for validation.

The writer rejects duplicate entry names, absolute paths, drive-prefixed paths, `..`
segments, backslashes, control characters, and empty segments. The reader applies the
same rules before returning entries.

## Manifest

```json
{
  "format": "es-trading-journal-backup",
  "formatVersion": "1.0",
  "appVersion": "0.1.0",
  "dbSchemaVersion": 4,
  "exportVersion": "1.0",
  "metricDefinitionVersion": "1.0",
  "createdAtUtc": "2026-12-06T04:30:00.000Z",
  "generator": "ES Trading Journal",
  "database": {
    "path": "database/journal.db",
    "bytes": 123456,
    "sha256": "<64 lowercase hex characters>"
  },
  "evidence": [
    {
      "id": "<stable UUID>",
      "positionId": "<stable UUID>",
      "relativePath": "evidence/2026/12/chart-....png",
      "archivePath": "evidence/2026/12/chart-....png",
      "originalFileName": "chart.png",
      "mimeType": "image/png",
      "bytes": 2048,
      "sha256": "<64 lowercase hex characters>"
    }
  ],
  "missingEvidence": [
    {
      "id": "<stable UUID>",
      "relativePath": "evidence/2026/12/missing.png",
      "reason": "file missing at backup time"
    }
  ],
  "tables": ["positions", "executions", "..."],
  "recordCounts": { "positions": 12, "executions": 30 },
  "fileCount": 2,
  "totalBytes": 125504
}
```

`fileCount` counts the database plus evidence files, not the manifest. `missingEvidence` records database evidence rows whose file was already absent. It is
explicit so a backup never silently claims completeness. A restore that needs the missing
file will report the gap instead of manufacturing a placeholder.

## Validation before staging

`BackupService.validateArchive` checks, in order:

1. Archive readability, gzip/tar integrity, duplicate names, and path safety.
2. Manifest presence, UTF-8 JSON, and schema conformance.
3. Backup format version compatibility.
4. Database schema version compatibility with the running app.
5. Manifest database path is exactly `database/journal.db`.
6. Manifest evidence paths are safe and under `evidence/`.
7. Database entry presence, byte size, and SHA-256.
8. Every manifest evidence entry is present with the expected size and SHA-256.
9. Every database evidence row is present in the archive; missing files are reported.
10. Extracted SQLite database integrity, foreign keys, and a read-only query smoke test.
11. Available free disk space is at least `2 × manifest.totalBytes + 64 MB`.

A validation error is returned as a structured report. It never modifies live data.

## Restore staging and swap

Staging directory: `<dataRoot>/restore/staging-<stagingId>/`

```text
journal.db
evidence/...
manifest.json
staging.json
```

`staging.json` records the archive path, archive hash, staging time, and the full
validation report.

The swap runs only after `DataManagementService.scheduleRestore(stagingId)` re-verifies
every staged file and creates a safety backup. It then:

1. Writes `<dataRoot>/restore/pending-restore.json`.
2. Writes `<dataRoot>/restore/restore-state.json` with phase `swapping`.
3. Moves the live database and evidence directory to `restore/rollback-<timestamp>/`.
4. Moves the staged database and evidence into the live locations.
5. Removes the state and pending files and deletes the staging directory.
6. Relaunches the application.

On the next startup, before the database is opened, `applyPendingRestoreIfAny` applies a
pending restore. `recoverInterruptedRestore` rolls back a `swapping` state if the live
database is missing or partial. Recovery results are stored in
`<dataRoot>/restore/last-restore-result.json` and shown on the Data Management screen.

## Archival JSON export

File name: `es-journal-export-<UTC timestamp>.json`

```json
{
  "format": "es-trading-journal-export",
  "formatVersion": "1.0",
  "appVersion": "0.1.0",
  "dbSchemaVersion": 4,
  "exportVersion": "1.0",
  "metricDefinitionVersion": "1.0",
  "createdAtUtc": "2026-12-06T04:30:00.000Z",
  "contentSha256": "<64 lowercase hex characters>",
  "demoDataIncluded": false,
  "recordCounts": { "positions": 12, "executions": 30 },
  "tables": {
    "trading_accounts": [],
    "instruments": [],
    "instrument_specs": [],
    "setup_types": [],
    "setups": [],
    "trading_days": [],
    "positions": [],
    "executions": [],
    "deals": [],
    "trade_contexts": [],
    "trade_reviews": [],
    "psychology_reviews": [],
    "evidence_files": [],
    "evidence_checks": [],
    "market_context_catalog": [],
    "session_catalog": [],
    "integration_sources": [],
    "app_settings": []
  }
}
```

- `contentSha256` covers `tables` and `recordCounts` and is recomputed on import.
- Every row keeps its stable internal UUID and any external platform identifier in a
  separate column.
- Timestamps remain UTC ISO strings.
- `is_demo` and `source` are preserved.
- The payload is scanned for credential-like keys before writing. A match aborts the
  export.

This is the only export accepted by the import flow. The CSV is not importable.

## Analytical CSV export

File name: `es-journal-trades-<UTC timestamp>.csv`

Encoding: UTF-8 with BOM. Line ending: CRLF. One row per position.

Columns:

```text
position_id, trading_date, session_name, account_display_name, instrument_symbol,
asset_class, market_venue, currency, side, status, quantity_opened, quantity_closed,
average_entry_price, average_exit_price, initial_stop_price, initial_risk, gross_pnl,
commission, fee, swap, net_pnl, setup_type, entry_location, context_quality,
market_condition, rule_adherence, execution_score, quality_class, source,
external_position_id, is_demo, opened_at_utc, closed_at_utc
```

Micro-unit values are rendered as exact decimal strings. Unknown values remain empty;
they are never replaced with `0` or `No`. The CSV is an analytical convenience and does
not contain enough structure to restore relationships.

## Import semantics

The import flow accepts only the archival JSON envelope above. `app_settings` is exported
for archival completeness but is not imported, so the local preferences of the destination
installation are kept. Archival JSON carries evidence metadata, not evidence bytes; an
`evidence_files` row is marked `incomplete` when the referenced managed file is absent or
does not match its recorded size or hash. Use a full backup to move evidence files.

1. Parse the envelope, verify the format version major is supported, and reject a newer
   database schema.
2. Recompute `contentSha256` and reject a mismatch.
3. Scan each row for credential-like fields and mark that row `invalid`.
4. Classify each row as `insertable`, `duplicate`, `conflict`, `incomplete`, or
   `invalid`:
   - `duplicate`: same table and same stable ID with identical stored fields.
   - `conflict`: same table and same stable ID with different stored fields.
   - `incomplete`: a referenced parent is missing, or an `evidence_files` row has no
     matching managed file in this installation.
   - `incomplete`: required parent row or required field is missing.
   - `invalid`: schema, type, or relationship failure.
5. Show the preview. Nothing is written.
6. Apply only after confirmation:
   - Insert insertable rows.
   - Skip duplicates.
   - Skip conflicts; if conflicts exist, the user must explicitly confirm a
     conflict-skipping import.
   - Skip incomplete and invalid rows.
7. Record an audit entry with counts, not row contents.

Existing rows are never updated or deleted by import. A second import of the same file
inserts nothing.

## Security rules

- No passwords, access tokens, API keys, broker secrets, or raw authentication tokens
  are stored in journal records, exports, backups, audit details, or logs.
- Export and backup creation refuse a payload that contains a credential-like key.
- Archive paths are validated on write and read.
- Restore validation never extracts directly into the live data directory.
- A live database is never overwritten before validation succeeds and the user confirms.
- Backups are local files. Phase 6 does not add cloud storage, remote sync, external file
  sharing, account login, or encryption claims. The SQLite file and backups rely on
  operating-system filesystem permissions.

## Known limitations

- No scheduled/automatic backup in Phase 6. Manual backup is reliable; scheduling was not
  added because the approved runtime does not provide a dependable cross-platform
  background scheduler without adding a dependency.
- No cloud or off-device copy. The owner must copy the backup archive to separate media.
- No encryption at rest. Do not claim otherwise in the UI or documentation.
- The CSV is a flat analytical view and is not a backup.
- A restore requires an application restart.
