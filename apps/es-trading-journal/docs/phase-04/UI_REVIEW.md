# Phase 4 — UI Review Package

## How to reproduce

```bash
cd apps/es-trading-journal
npm install
npm run build
node scripts/capture-phase-04-ui-review.mjs
```

The script starts `vite preview`, opens Chromium at 1480×1100, logs one closed ES trade
through the UI, records a post-trade review, records a before-entry psychology check-in,
attaches one preview evidence image, and captures each screen.

All values are entered through the UI in the in-memory preview bridge. The preview bridge
uses a synthetic SVG for evidence attachment because a browser cannot open the Electron
file picker. No demo records, `localStorage`, or SQLite writes are used in these
screenshots.

## Combinations

| Combination    | Language | Direction | Theme |
| -------------- | -------- | --------- | ----- |
| `en-light`     | English  | LTR       | Light |
| `en-dark`      | English  | LTR       | Dark  |
| `fa-rtl-light` | Persian  | RTL       | Light |
| `fa-rtl-dark`  | Persian  | RTL       | Dark  |

## Files

The manifest with the exact generated file list is
`docs/phase-04/ui-review/manifest.json`. For each combination:

- `trade-review-<combo>.png` — trade detail after saving the review.
- `review-dialog-<combo>.png` — review dialog with process class and financial outcome.
- `psychology-<combo>.png` — before-entry check-in and behaviour summary.
- `evidence-<combo>.png` — managed evidence card with metadata and integrity state.
- `evidence-preview-<combo>.png` — evidence preview modal.

## What to look for

1. Review process class is derived from plan adherence. A separate “Financial outcome”
   value is shown next to it, and the dialog states that P/L never grades the process.
2. A good-process loss and a poor-process win each get an explicit explanatory note.
3. Review context shows the saved thesis and invalidation read-only. Fields are compact:
   scores, short evidence, what happened, and one lesson. Extra legacy notes are collapsed
   under "Additional notes".
4. Psychology phases are separate tabs. A recorded phase is badged, and switching phases
   loads that phase's own values.
5. Behaviour flags show four visual states: unknown, yes, no, and the selected radio.
   Unknown remains the default for untouched flags.
6. The behaviour summary states that counts are owner-entered observations and do not
   diagnose the trader or prove cause.
7. Evidence cards show type, integrity badge, original filename, size, capture time,
   notes, relative managed path, and SHA-256 prefix. Browser screenshots use synthetic
   preview images and mark them with a "Preview sample" badge; production accepts only
   PNG, JPEG, and WebP.
8. Missing or moved evidence is surfaced as an integrity state, not a crash.
9. Persian layouts are RTL while prices, scores, file paths, hashes, and timestamps stay
   LTR. Light and dark themes use the shared design tokens.
