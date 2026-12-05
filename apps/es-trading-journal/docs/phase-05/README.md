# Phase 5 — Performance Analytics and Metric Validation

Status: implemented locally on top of `main` at `44bcc19` (Phase 4 merge). No merge,
publish, or production migration was performed.

This phase adds a transparent analytics layer over the validated journal records from
Phases 2–4. It implements the approved Phase 0 metric definitions in a UI-independent
domain layer and exposes them through the Dashboard and Performance Analytics screens.

## What is delivered

- Domain analytics modules under `domain/analytics/`:
  - metric catalogue and types,
  - position facts and risk derivation,
  - core metrics,
  - equity and drawdown,
  - scope resolution,
  - breakdowns and psychology summaries,
  - report assembly.
- A read-only analytics service and repository:
  - `data/services/analytics-service.ts`,
  - `data/repositories/analytics-repository.ts`.
- IPC/preload/main wiring plus a browser-preview implementation.
- Shared analytics filter schema with demo handling and bounded inputs.
- Dashboard overview with the same approved filters as Performance Analytics, metric
  tiles, equity curve, and recent trades.
- Performance Analytics screen with all filters, metric cards, N/coverage, metric
  definitions and tooltips, breakdowns, quality matrix, psychology, data issues, and a
  source-record trace.
- English/Persian and light/dark/RTL UI coverage.
- Deterministic fixture dataset, golden metric tests, edge-case tests, service tests,
  and UI integration tests.
- A reproducible Playwright screenshot script and review images.

## Explicitly not delivered

- No NinjaTrader, Rithmic, NT8 API, or any connector.
- No predictive analytics, machine learning, automated setup scoring, market-regime
  detection, or live market data.
- No MAE/MFE estimation. The schema does not contain a price path, so these remain
  unavailable rather than approximated.
- No cross-currency conversion. Multi-currency datasets block money metrics and show a
  reason instead of summing currencies.
- No database migration. Phase 5 is a read-only query layer over the existing schema.

## Counting and data rules

- The counting unit is a **closed position**, not an individual fill or deal.
- A position is included only when `status = closed`, the opened quantity is positive,
  the closed quantity equals the opened quantity, and `closed_at_utc` exists.
- Open and partially closed positions are excluded from realized metrics and counted
  separately in the report.
- Demo records are excluded by default. They are included only when the user explicitly
  selects “Include demo” or “Demo only”.
- ES Futures and index CFDs are resolved separately. The default scope is Futures first;
  “All” renders one dataset per asset class, never a pooled total.
- Unknown values remain `n/a` with a reason. They are never converted to zero or false.
- Calculations use integer micro-units in the domain layer. Formatting and rounding
  happen only in the UI.

## Verification

See `COMPLETION_REPORT.md` for exact commands and results. See `ANALYTICS_CATALOGUE.md`
for the implemented formula catalogue and `UI_REVIEW.md` for screenshot steps.
