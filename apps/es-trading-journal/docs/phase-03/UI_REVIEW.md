# Phase 3 — UI Review Package

## How to reproduce

```bash
cd apps/es-trading-journal
npm install
npm run build
node scripts/capture-phase-03-ui-review.mjs
```

The script starts `vite preview`, opens Chromium at 1480×1100, and captures:

- `preparation-empty-<combo>.png` — blank plan for today with default identity.
- `preparation-filled-<combo>.png` — market condition, daily structure, P2/P3 context,
  one important high, one checklist item marked Yes with a note, saved.
- `preparation-reopened-<combo>.png` — the same plan after navigating away and back,
  proving the saved values reload by identity.
- `settings-catalogue-<combo>.png` — Session catalogue and Market context catalogue.

All values are entered through the UI in the in-memory preview bridge. No demo records,
`localStorage`, or SQLite writes are used in these screenshots.

## Combinations

| Combination    | Language | Direction | Theme             |
| -------------- | -------- | --------- | ----------------- |
| `en-light`     | English  | LTR       | Light             |
| `en-dark`      | English  | LTR       | Dark              |
| `fa-rtl-light` | Persian  | RTL       | Light             |
| `fa-rtl-dark`  | Persian  | RTL       | Dark              |
| `system-light` | English  | LTR       | System (light OS) |
| `system-dark`  | English  | LTR       | System (dark OS)  |

## Files

The manifest with the exact generated file list is
`docs/phase-03/ui-review/manifest.json`. For each combination:

- `preparation-empty-<combo>.png`
- `preparation-filled-<combo>.png`
- `preparation-reopened-<combo>.png`
- `settings-catalogue-<combo>.png`

## What to look for

1. Plan identity shows date, session (with datalist suggestions), instrument, account, and
   status. The localized date hint under the native date input follows the selected
   calendar.
2. Market context fields expose “Not recorded” rather than forcing a value.
3. Important highs/lows and auction levels/zones are separate editable lists. The zone
   upper price is optional.
4. The checklist shows four explicit states. Untouched items read “Not recorded”, never
   “No”.
5. The risk card is visually marked as recorded-only, not enforced.
6. Linked setups/trades show an empty state until a trade exists for the day.
7. Recent plans show a localized “Updated” timestamp using the selected calendar and
   timezone.
8. Persian layouts are RTL, while prices, codes, and numeric inputs stay LTR.
9. Light and dark themes use the shared design tokens; no plan data changes when the
   language or theme changes.
