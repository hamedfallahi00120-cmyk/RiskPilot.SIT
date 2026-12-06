# Phase 6 — Backup and recovery guide

This guide is for the owner of the ES Trading Journal desktop application. It explains
what happens automatically, what to do when a backup or restore fails, and how to recover
without losing real trading records.

All operations are local and offline. The application never sends journal data to a cloud
service.

## Where the data lives

Windows data root: `%LOCALAPPDATA%\ES-Trading-Journal\`

```text
journal.db                       live SQLite database
journal.db-wal / journal.db-shm  live SQLite sidecars (not backups)
evidence\                        managed chart images
backups\                         full backup archives
restore\                         staging, rollback, pending and recovery state
```

Backups are `.esjournal-backup.tar.gz` archives. Each archive contains a database
snapshot, managed evidence files, and a `manifest.json` with versions, sizes, and
SHA-256 hashes.

## Automatic safety behavior

- A backup is written to a temporary file and renamed into place only after it is complete.
- An export is written to a temporary file and renamed into place only after it is complete.
- A restore is validated and copied into `restore\staging-<id>\` first.
- The live database is not touched until the owner confirms **Apply restore**.
- Before the swap, the app creates a safety backup of the current data.
- If the app stops during the swap, the next launch runs recovery before opening the
  database.
- Import never updates or deletes existing rows. A failed import leaves existing data
  unchanged.

## If the app reports a pending restore

The message **A restore is waiting** means a confirmed restore was scheduled but the app
did not restart cleanly. Restart the application. The restore is applied before the
database is opened. The Data Management screen shows the result after the restart.

If the app does not start after the restore, use the manual rollback below.

## If a backup is interrupted

Backups are written to a temporary file and renamed into place only after the archive is
complete. An interrupted backup never appears in backup history and never replaces a prior
backup. The previous backups remain valid.

1. Open **Data Management** and refresh backup history. If the interrupted backup is not
   listed, it was not committed.
2. Create a new backup.
3. A leftover `*.tmp` file in `backups\` is an incomplete write and can be deleted when the
   app is closed. Do not rename it to `.tar.gz`.

## If a restore is interrupted

The app writes `restore\restore-state.json` while swapping. On the next launch:

- If the live database is missing or partial and a rollback copy exists, the app restores
  the rollback copy automatically.
- A restore stays pending until the database opens successfully after the swap. If schema
  migration or startup fails, the next launch rolls the swap back and reports `rolled_back`.
- If the live database is intact, the app keeps it and removes the incomplete staging.
- The result is stored in `restore\last-restore-result.json` and shown in the app.
- If finalization fails, the app closes without accepting new writes. Restart it; the
  pending restore is rolled back or finalized before the database opens.

Manual rollback:

1. Close the application completely.
2. Open `%LOCALAPPDATA%\ES-Trading-Journal\restore\`.
3. Find the newest `rollback-<timestamp>` folder.
4. Copy `journal.db` from that folder to
   `%LOCALAPPDATA%\ES-Trading-Journal\journal.db`, replacing the current file.
5. If the rollback folder contains `evidence\`, copy it over
   `%LOCALAPPDATA%\ES-Trading-Journal\evidence\`.
6. Delete `restore-state.json` and `pending-restore.json` if they still exist.
7. Start the application.

Do not delete the rollback folder until the app starts and the journal opens correctly.

## If a backup is corrupt or unreadable

The Data Management screen shows **Unreadable** in backup history. Validation returns
`ARCHIVE_UNREADABLE` or `MANIFEST_INVALID`.

1. Do not attempt to restore that archive.
2. Choose another backup from the history.
3. If every backup is unreadable, keep the files for diagnosis and create a fresh backup
   after the app opens normally.

A corrupt archive is never applied to live data.

## If evidence files are missing

Validation reports `EVIDENCE_MISSING_IN_ARCHIVE` when the manifest expects an evidence
file that is not in the archive. The restore is blocked.

Options:

- Use a backup created before the evidence file was deleted.
- Restore a backup whose manifest reports the missing file under `missingEvidence`; the
  restore will succeed and the evidence record will remain marked as missing rather than
  being fabricated.
- Re-attach the image manually after the restore, then create a new backup.

A missing image never becomes a fake image or a silent empty record.

## If the backup schema is newer than the app

Validation reports `SCHEMA_TOO_NEW` and blocks the restore. This happens when the backup
was created by a newer application version.

1. Update the application to the same or a newer version.
2. Validate the backup again.
3. Restore only when the report says **Can restore**.

Do not edit `dbSchemaVersion` in the manifest to bypass the check.

## If the database or a migration is corrupt

Symptoms: the app fails to open the workspace, or the migration runner reports a
checksum/version error.

1. Close the application.
2. Copy `%LOCALAPPDATA%\ES-Trading-Journal\journal.db` to a safe place for diagnosis.
3. Open the newest good backup from `backups\` and restore it through the app.
4. If the app cannot open at all, use the manual rollback steps above with the safety
   backup created before the last restore.
5. If no backup exists, do not delete the database. Keep the file and report the exact
   migration error.

Phase 6 does not modify the schema, so a failed migration is not caused by a Phase 6
migration. The app still refuses to run a migration that would overwrite user data
without a backup.

## If the restore is rejected for path safety

Validation reports `ARCHIVE_ENTRY_UNSAFE` when an archive or manifest contains `..`,
absolute paths, drive prefixes, backslashes, control characters, or duplicate entries.
The archive is not extracted.

1. Do not rename or unpack the archive into the data directory.
2. Treat the archive as untrusted.
3. Use a backup created by this application from the managed backup folder.

## If there is not enough disk space

Staging needs roughly twice the uncompressed backup size plus 64 MB. The app reports
`RESTORE_NO_SPACE` before copying.

1. Free space on the drive that contains `%LOCALAPPDATA%`.
2. Validate the backup again.
3. Stage and apply the restore.

## If an import reports conflicts or incomplete records

The preview lists counts per table and the first conflicts/incomplete rows.

- **Duplicate**: the same stable ID and the same fields already exist. The row is skipped.
- **Conflict**: the same stable ID exists with different fields. Existing data is kept.
  The row is skipped. A conflict-skipping import requires the explicit checkbox.
- **Incomplete**: a required parent or field is missing. The row and its dependent rows are
  skipped.
- **Invalid**: the row fails schema or relationship validation. It is skipped.

Nothing is overwritten. If the preview is not what you expect, cancel the import and
inspect the JSON export.

## Copying backups off the device

The app does not upload backups. To keep an off-device copy:

1. Open the backup folder from the Data Management screen.
2. Copy the `.esjournal-backup.tar.gz` file to encrypted removable media or a location
   you control.
3. Keep more than one generation. A single backup is not a recovery plan.
4. Do not store account passwords, broker credentials, or API keys next to the backup.

## What not to do

- Do not edit a backup archive or manifest by hand.
- Do not restore an archive that failed validation.
- Do not delete `journal.db` or the `evidence` folder to "reset" the app.
- Do not use browser localStorage or sessionStorage as a backup.
- Do not assume the SQLite file or backup archives are encrypted. They are protected by
  the operating-system user account and filesystem permissions only.
- Do not import a CSV. Only the archival JSON export is importable.

## Verification after recovery

1. Open the dashboard and confirm the expected position count.
2. Open a position and confirm executions, context, review, psychology, and evidence.
3. Open Chart Evidence and run an integrity check on at least one image.
4. Create a new full backup and validate it.
5. Confirm the Data Management screen shows the expected app, schema, export, and backup
   format versions.
