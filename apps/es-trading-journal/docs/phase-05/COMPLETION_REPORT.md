# Phase 5 Completion Report — Performance Analytics and Metric Validation

## Status

Implemented and locally verified. The work is in the working tree on top of `main` at
`44bcc19` (merge of Phase 4). Nothing was merged, pushed, or published as part of this
report. The owner must review and authorize the branch/PR.

## Summary of implemented work

### Domain analytics

- Added `domain/analytics/` with a versioned metric catalogue, typed filters/results,
  position facts, initial-risk derivation, core metrics, deterministic equity/drawdown,
  scope resolution, breakdowns, psychology frequency, trace rows, and report assembly.
- Calculations use integer micro-units. No UI rounding feeds a later calculation.
- A metric with a zero denominator, missing required value, or mixed-currency money
  dataset returns `null` plus a reason. The UI renders `n/a`, never `0`, `∞`, or a
  fabricated value.
- Win rate, profit factor, averages, expectancy, R, drawdown, rule adherence, and
  execution score follow the approved v1.0 definitions.
- The counting unit is a closed position, not a fill or deal. Open and partially closed
  positions are excluded from realized metrics and reported separately.
- Mixed-currency datasets block money metrics, drawdown, and the equity curve. No
  conversion or pooled currency curve is produced.

### Persistence and integration boundary

- Added a read-only `AnalyticsRepository` and `AnalyticsService` over the existing
  Phase 2–4 schema.
- Added Electron IPC/preload wiring and a browser-preview implementation.
- Added strict Zod validation for analytics queries.
- No new database migration and no schema change. No data is written by analytics.
- ES futures and index CFDs remain separate datasets. The default scope is Futures
  first; `All` renders separate series and never a pooled total.
- Demo records are excluded by default and are included only when the user selects
  `Include demo` or `Demo only`.

### UI

- Dashboard now uses real analytics: approved filters, per-asset-class metric tiles,
  N/coverage, small-sample badges, equity curve, and recent trades.
- Performance Analytics includes all filters, metric cards with definitions/tooltips,
  coverage and reasons, data notes, breakdowns, quality × outcome matrix, psychology
  flags, data issues, source-record trace, and metric definitions.
- Extracted reusable `AnalyticsFilterBar`, `MetricTile`, and `EquityChart` components.
- Added English/Persian and light/dark/RTL coverage.
- Added translatable analytics note codes so Persian notes are not left in English.

### Tests and fixtures

- `tests/fixtures/analytics-fixtures.ts` provides a deterministic 10-position dataset
  and independently calculated expected values.
- `tests/unit/analytics-metrics.test.ts` covers zero trades, only wins, only losses,
  breakeven, mixed trades, fees, missing initial risk, missing net P/L, mixed currencies,
  empty categories, and filtered subsets.
- `tests/integration/analytics-service.test.ts` covers the service/repository path,
  scope separation, demo filtering, mixed currency, open/partial exclusion, and notes.
- `tests/integration/analytics-ui.test.tsx` covers filters, metric cards, empty state,
  dashboard real-trade summary, demo exclusion, and the explicit demo-only filter.

## Changed and added files

Paths are relative to `apps/es-trading-journal/`.

Added:

- `data/repositories/analytics-repository.ts`
- `data/services/analytics-service.ts`
- `domain/analytics/breakdowns.ts`
- `domain/analytics/dataset.ts`
- `domain/analytics/definitions.ts`
- `domain/analytics/equity.ts`
- `domain/analytics/facts.ts`
- `domain/analytics/metrics.ts`
- `domain/analytics/psychology.ts`
- `domain/analytics/report.ts`
- `domain/analytics/risk.ts`
- `domain/analytics/scope.ts`
- `domain/analytics/types.ts`
- `domain/trading/spec-selection.ts`
- `electron/analytics-handlers.ts`
- `src/features/analytics/AnalyticsFilterBar.tsx`
- `src/features/analytics/EquityChart.tsx`
- `src/features/analytics/MetricTile.tsx`
- `src/features/analytics/analytics-view.ts`
- `src/services/preview-analytics.ts`
- `src/shared/analytics-ipc.ts`
- `src/shared/analytics-schemas.ts`
- `tests/fixtures/analytics-fixtures.ts`
- `tests/integration/analytics-service.test.ts`
- `tests/integration/analytics-ui.test.tsx`
- `tests/unit/analytics-metrics.test.ts`
- `scripts/capture-phase-05-ui-review.mjs`
- `docs/phase-05/` (this report, README, catalogue, UI review, screenshots)

Modified:

- `data/db/database.ts` — construct and expose `AnalyticsService`.
- `data/repositories/instrument-repository.ts` — reuse `pickSpecAt`.
- `electron/main.ts` — register analytics IPC.
- `electron/preload.ts` — expose the analytics bridge.
- `src/features/analytics/AnalyticsScreen.tsx` — filters, metric cards, chart, panels.
- `src/features/dashboard/DashboardScreen.tsx` — real analytics summary and filters.
- `src/i18n/locales/en.ts`, `src/i18n/locales/fa.ts` — Phase 5 labels and analytics copy.
- `src/services/preview-bridge.ts`, `preview-review.ts`, `preview-trades.ts` — preview
  bridge support for analytics.
- `src/shared/ipc-channels.ts`, `src/shared/ipc.ts` — analytics IPC contracts.
- `src/styles/components.css` — analytics layout and equity-stack styles.
- `README.md` (app) and `ES_TRADING_JOURNAL_START_HERE.md` (repository root) — status.
- `vite.preview-verify.config.ts` — preview verification configuration.

## Database migration impact

- Migration IDs added: none.
- Existing migrations: `0001` through `0004` unchanged.
- Analytics is read-only and does not create, update, delete, or archive records.
- No backup was required because no destructive migration was run.

## Verification commands and actual results

All commands were run from `apps/es-trading-journal/`.

| Check                  | Command                                       | Result                                                             |
| ---------------------- | --------------------------------------------- | ------------------------------------------------------------------ |
| Formatting             | `npm run format:check`                        | Passed: “All matched files use Prettier code style!”               |
| Lint                   | `npm run lint`                                | Passed: ESLint completed with no errors                            |
| Typecheck              | `npm run typecheck`                           | Passed: renderer and Electron TypeScript projects                  |
| Unit/integration tests | `npm test`                                    | Passed: 20 files, 149 tests                                        |
| Production build       | `npm run build`                               | Passed: renderer, Electron main, and preload bundles produced      |
| Screenshot capture     | `node scripts/capture-phase-05-ui-review.mjs` | Passed: 13 PNGs plus `manifest.json` in `docs/phase-05/ui-review/` |

Notes:

- The screenshot script uses `playwright-core` with `/usr/bin/chromium`, the in-memory
  preview bridge, and port 4173. It does not use `localStorage` and does not write to
  SQLite.
- The script seeds demo data through Settings for analytics screens and creates one real
  closed trade through the journal UI for the dashboard screen. The dashboard then
  demonstrates that demo records are excluded by default.

## Acceptance criteria status

| Criterion                                                      | Status   | Evidence                                                             |
| -------------------------------------------------------------- | -------- | -------------------------------------------------------------------- |
| Displayed values match independently calculated fixtures       | Verified | Golden fixture tests in `tests/unit/analytics-metrics.test.ts`       |
| Win rate, PF, expectancy, R, drawdown use approved definitions | Verified | `domain/analytics/metrics.ts`, `equity.ts`, catalogue                |
| Undefined/missing fields do not become zero or false           | Verified | `null` + reason; `n/a` UI tests; missing-data tests                  |
| Sample counts and coverage visible                             | Verified | Metric tiles show `N / eligible · coverage`; dashboard and analytics |
| ES futures and CFDs separated by default                       | Verified | Scope tests and separate-dataset report                              |
| Every metric traceable to formula and source records           | Verified | Definitions panel and Source records table                           |
| No causal/edge claims from small samples                       | Verified | Small-sample banner and badge; no edge claim                         |
| Dashboard and analytics filters                                | Verified | Shared `AnalyticsFilterBar` on both screens                          |
| No NinjaTrader/Rithmic or excluded features                    | Verified | No such code or dependency added                                     |

## Known limitations and deferred decisions

- MAE/MFE are not implemented because the schema has no price path. They are not
  estimated from entry and exit.
- Date inputs in the Persian UI use the browser’s native date control, so the placeholder
  can remain `mm/dd/yyyy` even though displayed dates use the selected calendar. The
  underlying values remain ISO dates.
- Setup breakdown labels use the English setup name because the breakdown group carries
  one label. Persian setup names are available in the setup catalogue and can be added to
  the breakdown payload in a later localization pass.
- The starting balance for drawdown is the selected account’s configured value, or zero
  when no single account is selected. Deposits and withdrawals are not in the approved
  schema.
- Cross-currency conversion is not implemented. Mixed-currency datasets block money
  metrics and show the reason.
- The desktop build was produced in this Linux container. Windows installation remains
  an owner acceptance step.

## Exclusions confirmed

- No NinjaTrader, Rithmic, NT8 API, NT8 dependency, or NinjaTrader connector.
- No predictive analytics, machine learning, automated setup scoring, market-regime
  detection, live external feeds, or order routing.
- No use of browser `localStorage` for production persistence.
- No broker passwords, account passwords, API secrets, or raw authentication tokens in
  journal records or exports.

## Handoff to the next phase

The next phase must consume, not duplicate, the following contracts:

- `AnalyticsFilter` and `AnalyticsReport` in `domain/analytics/types.ts`.
- `METRIC_DEFINITION_VERSION = '1.0'` in `src/shared/constants.ts`.
- `analyticsQuerySchema` / `DEFAULT_ANALYTICS_FILTER` in
  `src/shared/analytics-schemas.ts`.
- `AnalyticsBridge.report()` in `src/shared/analytics-ipc.ts`.

Prerequisites:

1. Owner review of Phase 5 and approval of the metric definitions.
2. Any new metric must increment `METRIC_DEFINITION_VERSION`, add a definition, add a
   golden fixture, and document the migration/recalculation impact.
3. Do not add a schema field for MAE/MFE until a price-path source is approved.
4. Keep ES futures and index CFDs separate unless the user explicitly selects `All`.
5. Do not merge or publish this work without owner authorization.
