# Phase 5 UI Review — Screenshots and Reproduction

## How to reproduce

From `apps/es-trading-journal/`:

```console
npm run build
node scripts/capture-phase-05-ui-review.mjs
```

The script:

1. Starts `vite preview` on `http://127.0.0.1:4173`.
2. Launches Chromium through `playwright-core` with `--no-sandbox`.
3. Creates one real closed trade through the journal UI for the dashboard screen.
4. Seeds synthetic demo data through Settings for the analytics screens.
5. Captures four language/theme combinations at 1480×1100, full page.
6. Writes `manifest.json` with the generated file list.

The preview uses the in-memory bridge. It does not use browser `localStorage` and does
not write to SQLite.

If Chromium is not at `/usr/bin/chromium`, set `CHROMIUM_PATH`.

## Screenshots

All files are in `docs/phase-05/ui-review/`.

| File                                     | What it shows                                                                                                                                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dashboard-en-light.png`                 | English light dashboard with filters, one real closed trade, Net P/L `$47.50`, N/coverage, small-sample badge, equity curve, recent trades. Demo records are excluded.                               |
| `dashboard-en-dark.png`                  | Same dashboard in dark mode.                                                                                                                                                                         |
| `dashboard-fa-rtl-light.png`             | Persian RTL dashboard. Filter labels, metrics, and notes are localized; numeric values remain LTR.                                                                                                   |
| `dashboard-fa-rtl-dark.png`              | Persian RTL dashboard in dark mode.                                                                                                                                                                  |
| `analytics-en-light.png`                 | English analytics with demo-only data, all filters, 16 metric cards, outcome classification, equity curve, breakdowns, quality × outcome matrix, psychology, source records, and metric definitions. |
| `analytics-en-dark.png`                  | Same analytics screen in dark mode.                                                                                                                                                                  |
| `analytics-fa-rtl-light.png`             | Persian RTL analytics. Metric cards and data notes are localized.                                                                                                                                    |
| `analytics-fa-rtl-dark.png`              | Persian RTL analytics in dark mode.                                                                                                                                                                  |
| `analytics-definitions-en-light.png`     | Expanded metric definitions table with formula, unit, required fields, counting unit, and missing-data treatment.                                                                                    |
| `analytics-definitions-en-dark.png`      | Definitions table in dark mode.                                                                                                                                                                      |
| `analytics-definitions-fa-rtl-light.png` | Definitions table in Persian RTL layout.                                                                                                                                                             |
| `analytics-definitions-fa-rtl-dark.png`  | Definitions table in Persian RTL dark mode.                                                                                                                                                          |
| `analytics-empty-en-light.png`           | Empty state with demo data excluded by default. Metrics show `n/a`, not zero.                                                                                                                        |

## Visual checks performed

- English and Persian layouts render without horizontal overflow at 1480 px.
- RTL navigation, cards, and tables mirror correctly; numeric values, dates, and IDs stay
  LTR where required.
- Light and dark themes keep text contrast and chart lines legible.
- Metric cards show value, unit, N/eligible, coverage, and a reason or badge when the
  value is unavailable.
- The small-sample badge appears for N below the configured threshold.
- The demo banner appears only when demo data is explicitly included.
- The open/partial banner appears when those positions exist.
- The equity curve starts at the configured starting balance and shows start, end, peak,
  and max drawdown.
- Source records and metric definitions are collapsible and readable.

## Known visual limitations

- Native date inputs in the Persian UI may show `mm/dd/yyyy` as the browser placeholder.
  Displayed dates use the selected calendar.
- Setup breakdown labels use the English setup name. The setup catalogue still holds the
  Persian name for forms and lists.
- Full-page screenshots include the entire analytics page; some tables are below the
  first viewport.
