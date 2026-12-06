# Phase 6 — UI review package

## Purpose

Visual review of the Data Management screen in English and Persian, light and dark
themes, LTR and RTL. The screen exposes archival JSON export, analytical CSV export, full
backup, backup history, validation, staged restore, import preview, and version
compatibility.

## Capture environment

- Command: `node scripts/capture-phase-06-ui-review.mjs`
- Preview URL: `http://127.0.0.1:4173`
- Viewport: `1480 × 1200`
- Runtime: Chromium headless through `playwright-core`
- Data source: in-memory preview bridge. It does not write SQLite or `localStorage`.
- Screenshots hide the toast stack and make the top bar and sidebar static for full-page
  capture.

The preview bridge returns simulated zero-byte files, placeholder hashes, and a
three-row import preview. It is a visual review surface only. Real archive hashing,
validation, staging, restore, and import are exercised by
`tests/integration/data-management.test.ts`.

## Screens

### Data Management — English light

![Data Management English light](ui-review/data-management-en-light.png)

### Data Management — English dark

![Data Management English dark](ui-review/data-management-en-dark.png)

### Data Management — Persian RTL light

![Data Management Persian RTL light](ui-review/data-management-fa-rtl-light.png)

### Data Management — Persian RTL dark

![Data Management Persian RTL dark](ui-review/data-management-fa-rtl-dark.png)

### Validation report

![Validation report English light](ui-review/data-management-validation-en-light.png)

The validation panel shows compatibility, backup schema versus app schema, backup format
version, backup app version, backup creation time, evidence count, issues, and the staged
restore action.

### Import preview

![Import preview English light](ui-review/data-management-import-en-light.png)

The preview shows per-table counts for total, new, duplicate, conflict, incomplete, and
invalid rows before anything is written.

## What to verify

- The Data Management entry appears under **System** in the sidebar.
- **Settings & Data** links to the same screen instead of showing disabled data buttons.
- Export and backup cards are visually distinct from restore and import.
- The security banner is visible before any operation.
- Backup history shows created time, file, size, schema, format version, status, and actions.
- A failed or invalid validation is never presented as restorable.
- The destructive restore action is visually distinct and requires a confirmation
  dialog.
- Technical values (paths, hashes, staging IDs, file names) stay LTR in Persian.
- The layout does not overflow horizontally at the reviewed viewport.

## Reproduce in the real Electron app

1. Run `npm run rebuild:native` once, then `npm run dev`.
2. Open **Data Management** from the sidebar.
3. Click **Create full backup**. Confirm the archive appears in **Backup history** with
   a real size and hash.
4. Click **Export archival JSON** and **Export analytical CSV**. Confirm the last export
   paths and sizes update.
5. Click **Choose a JSON export…**, select the archival JSON, and review the preview
   counts. Cancel or apply.
6. Click **Choose and validate a backup…**, select a managed backup, and review the
   validation report.
7. Click **Stage this backup**, then **Apply restore**. Confirm the dialog explains the
   safety backup and restart.
8. Restart the app. Confirm the Data Management screen reports the restore result and
   the journal still opens.

## Reproduce the visual package

```console
npm run build
node scripts/capture-phase-06-ui-review.mjs
```

Output: `docs/phase-06/ui-review/` with 12 PNG files and `manifest.json`.
