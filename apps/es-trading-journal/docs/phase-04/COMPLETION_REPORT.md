# Phase 4 — Completion Report

## Baseline and branch

- Repository: `hamedfallahi00120-cmyk/RiskPilot.SIT`
- Baseline branch: `main`
- Baseline HEAD: `be4dd73a7a9b04534353b27b742f524a43f9ad0a` (merge of Phase 3, PR #11)
- Phase branch: `feature/es-journal-phase-04-review-psychology-evidence`
- Pull request: [#12](https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/pull/12)
- Merge status: not merged. Awaiting owner review.

## Implemented work

- Post-trade review linked to the selected position and setup, available only after the
  position is closed. The dialog shows the saved thesis and invalidation read-only, and
  stores decisive evidence, execution score, plan adherence, setup-quality and
  context-accuracy scores, exit reason, what happened, and one lesson for next time.
  Legacy review notes, what-went-well, and what-to-improve fields are collapsed under
  "Additional notes".
- Process class is derived from plan adherence only. P/L is shown separately and never
  grades the trader. The dialog explicitly explains a good-process loss and a
  poor-process win.
- Psychology check-ins for before, during, and after the trade, stored as separate rows
  per position and phase.
- Self-reported mental state, post-trade emotion, confidence (1–10), patience (1–10),
  optional pressure/focus (1–10), short thoughts, and optional notes.
- Tri-state behaviour flags: FOMO, hesitation, revenge trading, early exit, late entry,
  overtrading, rule violation, and size increase outside plan. Each flag is `unknown`,
  `yes`, or `no`; untouched flags remain `unknown`.
- Behaviour summary counts flag states and averages recorded scores. It reports
  observations and correlations only, not diagnosis or causation.
- Managed local chart evidence: file selection, PNG/JPEG/WebP magic-byte validation,
  20 MB limit, SHA-256, managed relative paths, preview, integrity checks, archive,
  restore, and confirmed purge.
- Missing, moved, size-mismatched, and hash-mismatched evidence is reported clearly.
  Preview is blocked for missing files, and trade data is not corrupted.
- Archiving a trade never deletes its evidence files. Demo removal deletes only demo
  evidence files and metadata.
- New navigation entries and screens for Psychology and Chart Evidence, plus review
  wiring in the journal detail panel.
- English/Persian localization, RTL/LTR, and light/dark theme coverage.

## Audit follow-up

The phase was re-checked against the initial prompt and the two authoritative references.
The following gaps were found and corrected:

- The review service and UI now reject open positions; only closed trades can be reviewed.
- The review dialog shows the saved thesis and invalidation read-only, so the trader can
  judge the original decision without editing the setup.
- An evidence integrity check no longer gets overwritten by the list reload.
- Switching trades clears stale psychology and evidence state, and psychology save is
  disabled until the selected trade's bundle has loaded.
- Archived and demo trades cannot open the linked psychology or evidence managers, which
  would otherwise show a mismatched trade selector. Archived psychology removal is also
  rejected by the service.
- Optional legacy notes are collapsed, synthetic browser preview evidence is badged
  "Preview sample", and modal focus prefers the first form field for keyboard entry.

## Database migrations

- `0004_review_psychology_evidence` (additive only):
  - `trade_reviews.decisive_evidence`, `trade_reviews.what_happened`,
    `trade_reviews.lesson_learned`.
  - `evidence_files.archived_at_utc`, `evidence_files.purged_at_utc`.
  - `ix_evidence_live`, `ix_evidence_hash`, `ix_psychology_position_phase`.
- No existing table, column, index, or row is removed or rewritten.
- Existing Phase 1/2/3 databases upgrade in place. The migration test covers
  Phase 1 → Phase 2 → Phase 3 → Phase 4 and verifies preference data and the Phase 3
  tables survive.
- Phase 0 already provided `trade_reviews`, `psychology_reviews`, and `evidence_files`.
  Phase 4 fills their approved lifecycle and narrative fields instead of creating
  duplicate tables.

## Changed and added files

Modified:

- `ES_TRADING_JOURNAL_START_HERE.md`
- `apps/es-trading-journal/README.md`
- `apps/es-trading-journal/data/db/database.ts`
- `apps/es-trading-journal/data/repositories/trade-repository.ts`
- `apps/es-trading-journal/data/services/service-errors.ts`
- `apps/es-trading-journal/data/services/trade-service.ts`
- `apps/es-trading-journal/electron/main.ts`
- `apps/es-trading-journal/electron/preload.ts`
- `apps/es-trading-journal/src/app/AppShell.tsx`
- `apps/es-trading-journal/src/components/Modal.tsx`
- `apps/es-trading-journal/src/features/evidence/EvidenceScreen.tsx`
- `apps/es-trading-journal/src/features/journal/JournalScreen.tsx`
- `apps/es-trading-journal/src/features/journal/TradeDetailPanel.tsx`
- `apps/es-trading-journal/src/features/journal/TradeFormDialog.tsx`
- `apps/es-trading-journal/src/features/journal/trade-form-state.ts`
- `apps/es-trading-journal/src/features/psychology/PsychologyScreen.tsx`
- `apps/es-trading-journal/src/i18n/locales/en.ts`
- `apps/es-trading-journal/src/i18n/locales/fa.ts`
- `apps/es-trading-journal/src/services/preview-bridge.ts`
- `apps/es-trading-journal/src/services/preview-trades.ts`
- `apps/es-trading-journal/src/shared/demo-fixtures.ts`
- `apps/es-trading-journal/src/shared/ipc-channels.ts`
- `apps/es-trading-journal/src/shared/ipc.ts`
- `apps/es-trading-journal/src/shared/trade-schemas.ts`
- `apps/es-trading-journal/src/shared/trade-types.ts`
- `apps/es-trading-journal/src/styles/components.css`
- `apps/es-trading-journal/tests/integration/database.test.ts`
- `apps/es-trading-journal/tests/integration/journal-ui.test.tsx`

Added:

- `apps/es-trading-journal/data/migrations/0004_review_psychology_evidence.up.sql`
- `apps/es-trading-journal/data/repositories/evidence-repository.ts`
- `apps/es-trading-journal/data/repositories/psychology-repository.ts`
- `apps/es-trading-journal/data/services/evidence-service.ts`
- `apps/es-trading-journal/data/services/psychology-service.ts`
- `apps/es-trading-journal/data/services/review-service.ts`
- `apps/es-trading-journal/domain/evidence/files.ts`
- `apps/es-trading-journal/domain/review/summary.ts`
- `apps/es-trading-journal/domain/review/types.ts`
- `apps/es-trading-journal/electron/review-handlers.ts`
- `apps/es-trading-journal/scripts/capture-phase-04-ui-review.mjs`
- `apps/es-trading-journal/src/features/journal/TradeReviewDialog.tsx`
- `apps/es-trading-journal/src/services/preview-review.ts`
- `apps/es-trading-journal/src/shared/review-ipc.ts`
- `apps/es-trading-journal/src/shared/review-mapping.ts`
- `apps/es-trading-journal/src/shared/review-schemas.ts`
- `apps/es-trading-journal/src/shared/review-types.ts`
- `apps/es-trading-journal/tests/integration/evidence-service.test.ts`
- `apps/es-trading-journal/tests/integration/review-service.test.ts`
- `apps/es-trading-journal/docs/phase-04/README.md`
- `apps/es-trading-journal/docs/phase-04/COMPLETION_REPORT.md`
- `apps/es-trading-journal/docs/phase-04/UI_REVIEW.md`
- `apps/es-trading-journal/docs/phase-04/ui-review/` (20 PNGs + `manifest.json`)

## Design decisions

- The review remains one record per position/setup, reusing the Phase 0
  `trade_reviews` table. Saving an existing review updates it in place and preserves
  `created_at_utc`.
- Psychology is keyed by `(position_id, phase)`. A trader can record before, during, and
  after observations independently, and each phase can be removed without affecting the
  others.
- Behaviour flags use an explicit tri-state domain type. The UI does not default an
  untouched flag to No, and the summary reports unknown separately.
- Process class is computed from plan adherence in the existing domain layer. Financial
  outcome is passed to the dialog only for display. No quality score uses P/L.
- Evidence is copied, not linked. The database stores a relative path under the managed
  data root, never an absolute temporary path. SHA-256 is computed on attach.
- Archive is the safe unlink action; purge is a separate confirmed action. A failed file
  removal keeps the metadata row and reports the failure.
- The preview bridge generates a synthetic SVG for evidence so the UI can be reviewed in
  a browser. The UI marks it as a preview sample. The production path uses the Electron
  file picker, accepts only PNG/JPEG/WebP, and copies real files.
- Demo evidence is purged together with demo records. Real evidence is never touched by
  demo removal.

## Tests and checks run

Commands and actual results:

```console
cd apps/es-trading-journal
npm test
# 17 test files passed, 122 tests passed

npx tsc --noEmit -p tsconfig.json
# exit 0

npx tsc --noEmit -p tsconfig.electron.json
# exit 0

npm run lint
# exit 0

npm run build
# Vite renderer build passed; Electron main/preload build passed

node scripts/capture-phase-04-ui-review.mjs
# Captured 20 Phase 4 screenshots in docs/phase-04/ui-review
```

Test coverage added or extended:

- `tests/integration/review-service.test.ts` — review save/update linkage, process class
  independent of P/L, unknown scores, archived-trade rejection (review save and
  psychology removal), open-trade rejection, phase-specific psychology records, tri-state
  flags, summary counts, and removal.
- `tests/integration/evidence-service.test.ts` — managed copy, relative path, SHA-256,
  preview, unsupported/empty/oversized/duplicate files, missing-file integrity, archive,
  restore, purge, trade-archive file retention, demo purge, path traversal rejection,
  hash/size mismatch detection, archived-trade rejection, and restart persistence of
  review, psychology, and evidence.
- `tests/integration/journal-ui.test.tsx` — review dialog thesis context and save,
  psychology check-in and summary, and the full evidence attach, preview, integrity-check,
  archive, and restore flow.
- `tests/integration/database.test.ts` — schema version 4, four migrations, Phase 4
  columns and indexes, and Phase 1 → Phase 4 data preservation.

## UI review

The screenshot package is in `docs/phase-04/ui-review/`. It covers English and Persian,
LTR and RTL, light and dark. Each combination captures the trade review detail, review
dialog, psychology screen, evidence list, and evidence preview.

## Known limitations and deferred decisions

- The browser preview uses a synthetic SVG for evidence attachment. Real file selection,
  copy, and preview are covered by the Electron-backed service and integration tests, but
  the native file picker itself is an owner acceptance step on Windows.
- There is no multi-position psychology dashboard or trend chart. The phase delivers a
  local summary only, as scoped.
- Evidence preview supports the stored image types only. There is no zoom/pan annotation
  tool, OCR, or chart-feed capture.
- Evidence purge is permanent by design and requires explicit confirmation. There is no
  recycle bin or retention timer.
- Backup/restore is not implemented in this phase. A future backup must include both the
  SQLite database and the `evidence/` directory.
- Demo evidence is synthetic and clearly labelled. It is removed with demo data.

## Explicit exclusions confirmed

No NinjaTrader, Rithmic, NT8 API, NT8 dependency, NinjaTrader connector, automated
psychological inference, cloud image storage, OCR, chart-feed capture, market-data
integration, order routing, or browser `localStorage` persistence was added. ES Futures
and index CFDs remain separate instrument datasets.

## Next-phase handoff

Phase 5 must build on these contracts:

- `ReviewService.bundle(positionId)` returns the trade detail, psychology records,
  psychology summary, and evidence list for one position.
- `PsychologyService.summary()` returns aggregate flag counts and average scores. It does
  not expose P/L and must not be joined to P/L in a way that implies causation.
- `EvidenceService.list({ positionId, includeArchived })` returns integrity states.
  Preview, archive, restore, and purge are explicit operations.
- `evidence_files.relative_path` is relative to the managed data root. Never resolve it
  against the current working directory or a temporary path.
- `trade_reviews.quality_class` is derived from plan adherence. Do not overwrite it with a
  P/L-derived grade.
- Unknown scores, unknown flags, and missing evidence must remain visibly unknown. Do not
  coerce them to zero, No, or a neutral value.

Phase 4 must be reviewed and merged before Phase 5 starts.
