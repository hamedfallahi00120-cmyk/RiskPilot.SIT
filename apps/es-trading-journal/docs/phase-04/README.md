# Phase 4 — Trade Review, Psychology and Chart Evidence

Status: implemented on `feature/es-journal-phase-04-review-psychology-evidence` in
[PR #12](https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/pull/12), awaiting owner
review. The branch is based on `main` at
`be4dd73a7a9b04534353b27b742f524a43f9ad0a` (Phase 3 merge, PR #11). No merge has been
performed.

## Delivered scope

- Post-trade review linked to the selected position and its setup. The review action is
  available only after the position is closed.
- Review context shows the trade thesis and invalidation read-only, plus fields for
  decisive evidence, execution score, plan adherence, setup-quality and context-accuracy
  scores, exit reason, what happened, and one lesson for next time. Legacy review notes,
  what-went-well, and what-to-improve fields sit under a collapsed "Additional notes"
  section to keep the primary flow short.
- Process class derived from plan adherence only. P/L is displayed next to it and never
  used to grade the trade.
- Psychology check-ins for `pre_trade`, `during_trade`, and `post_trade`, each stored
  separately for the same position.
- Self-reported mental state, post-trade emotion, confidence (1–10), patience (1–10),
  optional pressure and focus (1–10), short thoughts, and optional observation notes.
- Tri-state behaviour flags: FOMO, hesitation, revenge trading, early exit, late entry,
  overtrading, rule violation, and size increase outside plan. Each flag is `unknown`,
  `yes`, or `no`; `unknown` is never treated as No.
- A local behaviour summary that counts observations and reports correlations without
  diagnosis or causal claims.
- Managed local chart evidence with file selection, PNG/JPEG/WebP magic-byte validation,
  20 MB limit, SHA-256, managed relative paths, preview, integrity checks, archive,
  restore, and confirmed permanent purge.
- Evidence metadata and review/psychology records survive app restart because they are
  stored in SQLite and managed files under the local data directory.
- English/Persian localization, RTL/LTR, and light/dark themes.

## Persistence

### Migration

Migration `0004_review_psychology_evidence` is additive only:

- `trade_reviews` gains `decisive_evidence`, `what_happened`, and `lesson_learned`.
- `evidence_files` gains `archived_at_utc` and `purged_at_utc`.
- Adds `ix_evidence_live`, `ix_evidence_hash`, and `ix_psychology_position_phase`.
- No table, column, index, or row is removed or rewritten.

Phase 0 already defined `trade_reviews`, `psychology_reviews`, and `evidence_files`; Phase
4 fills the approved lifecycle and narrative fields rather than duplicating them.

### Review

A review is one row per position/setup in `trade_reviews`. Saving a review:

- validates the payload with the shared Zod schema;
- refuses archived positions;
- preserves the review identifier and `created_at_utc` on update;
- marks a closed position's setup as `reviewed`;
- writes an audit row.

Blank text is stored as `NULL`. Scores outside 1–10, missing required fields, and invalid
adherence values are rejected. Unknown quality scores remain `NULL` and render as
`not available`; they are not filled with a default.

### Psychology

`psychology_reviews` stores at most one active row per `(position_id, phase)`. Saving the
same phase updates the existing row. Removing a phase soft-deletes it, so the audit trail
survives. Flags are stored as explicit `unknown`/`yes`/`no` values.

The summary counts only non-demo, non-archived positions with at least one check-in. It
reports counts and average self-reported scores. It does not score, diagnose, or infer a
mental state from P/L.

### Evidence

Evidence files are copied into managed storage under:

```text
<data root>/evidence/<year>/<trading-date>_<position-prefix>/<uuid>-<slug>.<ext>
```

SQLite stores the relative path, MIME type, byte size, SHA-256, capture time, notes,
evidence type, and links to setup/position/review. Browser object URLs and temporary
paths are never persisted.

Lifecycle:

- **Attach** validates size and image magic bytes, rejects duplicates unless explicitly
  allowed, copies atomically through a temporary file, and rolls back the file if the
  metadata insert fails.
- **Archive/unlink** hides the record from the active list but keeps the file on disk.
- **Restore** returns an archived record to the active list.
- **Purge** requires an explicit confirmed action, removes the file, and marks the
  metadata row as purged. If the file cannot be removed, the record is kept and the
  operation fails.
- **Missing file** is reported as `integrity: missing` in lists and blocks preview. It
  does not crash the screen or delete trade data.
- **Hash mismatch / size mismatch** are reported by the integrity check.
- **Trade deletion policy**: archiving a trade does not delete evidence files. Removing
  demo data deletes only demo evidence files and their metadata.

## Domain rules

- `domain/review/types.ts` owns phases, mental states, post-trade emotions, behaviour
  flags, and summary types.
- `domain/review/summary.ts` counts flag states and averages recorded scores. It keeps
  unknown separate from yes/no and never receives P/L.
- `domain/evidence/files.ts` owns the 20 MB limit, MIME detection by magic bytes,
  extension mapping, safe relative-path checks, and filename slugging.
- Financial values and timestamps remain in the existing tested domain layer. UI
  components do not calculate trade quality.

## UI and navigation

- `TradeDetailPanel` shows an execution-and-review section, linked psychology check-ins,
  and linked evidence.
- `TradeReviewDialog` keeps process class and financial outcome visually separate. It
  calls out a good-process loss and a poor-process win explicitly.
- `PsychologyScreen` selects a trade, switches between before/during/after phases, shows
  a tri-state flag table, and renders a behaviour summary with an explicit
  “observations, not diagnosis” note.
- `EvidenceScreen` selects a trade, attaches files, shows per-type counts, previews
  images, and exposes archive, restore, and confirmed purge actions.
- All new screens are reachable from the main navigation and are keyboard-operable. The
  review dialog supports `Ctrl+Enter`/`Cmd+Enter` to save.

## Verification

- `npm test` — 17 files, 122 tests.
- `npx tsc --noEmit -p tsconfig.json` — passes.
- `npx tsc --noEmit -p tsconfig.electron.json` — passes.
- `npm run lint` — passes.
- `npm run build` — Vite renderer and Electron main/preload builds pass.
- `node scripts/capture-phase-04-ui-review.mjs` — captures 20 screenshots across EN/FA,
  RTL/LTR, light/dark.

## Explicit exclusions

No automated sentiment or psychological inference, cloud image storage, OCR, chart-feed
capture, market-data ingestion, NinjaTrader/Rithmic/NT8 integration, broker passwords,
API secrets, or browser `localStorage` persistence were added. ES Futures and index CFDs
remain separate instrument datasets.

## Next-phase prerequisites

- Phase 4 must be reviewed and merged before Phase 5 begins.
- Phase 5 analytics must read review and psychology data through `ReviewService` and
  `PsychologyService` and must keep unknown values distinct from No/zero.
- Any performance report that correlates psychology with outcomes must describe
  correlation only. It must not diagnose, shame, or infer causation.
- Evidence paths must continue to be resolved through the managed storage root. Future
  backup/restore must include both SQLite metadata and the `evidence/` directory.
