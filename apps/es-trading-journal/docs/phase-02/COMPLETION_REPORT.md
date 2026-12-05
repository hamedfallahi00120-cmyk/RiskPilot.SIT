# Phase 2 — Completion Report

## Baseline and branch

- Repository: `hamedfallahi00120-cmyk/RiskPilot.SIT`
- Baseline branch: `main`
- Baseline HEAD: `75cb5ccd832833213a1bfbde49d7332fa378603c`
- Phase branch: `feature/es-journal-phase-02-trade-core`
- Phase implementation: see PR #10 head (initial implementation `7fee6aa`)
- Pull request: https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/pull/10
- Merge status: not merged. Awaiting owner review.

## Implemented work

- Added the Phase 2 data layer: account, instrument, setup type, session, trading-day,
  trade, and audit repositories, plus application services and an IPC surface.
- Added migration `0002_manual_trade_core` with an additive demo flag and query indexes.
- Added a tested domain aggregate from executions to position-level results.
- Added manual trade create, view, edit, archive, restore, search, filter, and sort.
- Added multi-fill entry, multi-fill exit, partial-exit, open-position, commission/fee,
  and unknown-cost handling.
- Added external position/order/deal identifier capture without mixing them with internal
  UUIDs.
- Added a settings catalogue for accounts, instruments, versioned contract
  specifications, setup types, and demo seed/removal.
- Added clearly labelled demo data that is hidden by default and removable without
  deleting real records.
- Added English and Persian strings, including RTL layouts, for the new screens.
- Added unit, integration, and UI tests for the trade lifecycle and aggregate rules.

## Design decisions

- One logical `positions` row represents one trade. Its `executions` rows are the fills.
  Aggregation happens once in `domain/trading/aggregate.ts`; UI components never calculate
  P/L independently.
- Weighted-average cost is used for multiple entries. Realized gross P/L covers only the
  closed quantity. Open remainders are not marked to market because Phase 2 has no
  verified price path.
- Missing commission or fees produce `null` net P/L, never an assumed zero. Missing
  contract specifications produce `null` gross P/L with a warning.
- Initial risk and R are calculated only when a stop and a contract specification exist.
  The specification is selected by the earliest execution time, preserving historical
  results across later spec revisions.
- Partial exits change status to `partially_closed`; the position closes only when the
  remaining quantity reaches zero.
- Archive is a position-only soft delete. The setup, executions, context, and review are
  retained and restored with the position; archiving one trade never hides another position
  that might reference the same setup.
- Manual fills are stored as executions. The `deals` table and repository remain the
  read-only reconciliation surface for future imported broker deals; Phase 2 does not
  fabricate Deal rows for manual entries. This avoids double-counting when a future
  import supplies deals for the same fills.
- Demo records carry `is_demo` and source `demo`; they are excluded by default and are
  removed as a set.
- Trading dates are calendar dates and are formatted without a timezone shift.
  Timestamps remain UTC in storage and local in display.

## Changed and added files

### Data and domain

- `data/migrations/0002_manual_trade_core.up.sql` (migration ID `0002`)
- `data/db/database.ts`
- `data/repositories/account-repository.ts`
- `data/repositories/audit-repository.ts`
- `data/repositories/instrument-repository.ts`
- `data/repositories/session-repository.ts`
- `data/repositories/setup-type-repository.ts`
- `data/repositories/trade-repository.ts`
- `data/repositories/trading-day-repository.ts`
- `data/services/account-service.ts`
- `data/services/catalog-bootstrap.ts`
- `data/services/instrument-service.ts`
- `data/services/service-errors.ts`
- `data/services/setup-type-service.ts`
- `data/services/trade-service.ts`
- `domain/trading/aggregate.ts`
- `domain/trading/types.ts`
- `domain/trading/units.ts`
- `domain/trading/uuid.ts`

### Electron and shared contracts

- `electron/main.ts`
- `electron/preload.ts`
- `electron/trade-handlers.ts`
- `src/shared/demo-fixtures.ts`
- `src/shared/ipc-channels.ts`
- `src/shared/ipc.ts`
- `src/shared/trade-ipc.ts`
- `src/shared/trade-schemas.ts`
- `src/shared/trade-types.ts`

### Renderer

- `src/app/AppShell.tsx`
- `src/app/providers/FormattingProvider.tsx`
- `src/app/providers/PreferencesProvider.tsx`
- `src/components/Modal.tsx`
- `src/features/journal/JournalScreen.tsx`
- `src/features/journal/TradeDetailPanel.tsx`
- `src/features/journal/TradeFormDialog.tsx`
- `src/features/journal/trade-form-state.ts`
- `src/features/journal/trade-status.ts`
- `src/features/settings/CatalogManager.tsx`
- `src/features/settings/SettingsScreen.tsx`
- `src/i18n/formatters.ts`
- `src/i18n/locales/en.ts`
- `src/i18n/locales/fa.ts`
- `src/services/preview-bridge.ts`
- `src/services/preview-trades.ts`
- `src/styles/components.css`

### Tests and documentation

- `tests/unit/position-aggregate.test.ts`
- `tests/unit/trade-form-state.test.ts`
- `tests/integration/trade-service.test.ts`
- `tests/integration/journal-ui.test.tsx`
- `tests/integration/database.test.ts`
- `tests/integration/app-shell.test.tsx`
- `tests/unit/formatters.test.ts`
- `scripts/capture-ui-review.mjs`
- `docs/phase-02/README.md`
- `docs/phase-02/COMPLETION_REPORT.md`
- `docs/phase-02/UI_REVIEW.md`
- `docs/phase-02/ui-review/` (36 screenshots and manifest)

## Database and migration impact

- Migration `0002_manual_trade_core` adds `trading_accounts.is_demo` and indexes only.
- No table, column, or row is removed. Existing Phase 1 preferences are preserved.
- Clean-database and Phase 1 → Phase 2 upgrade tests pass.
- Archive is soft delete via `deleted_at_utc`; no hard-delete action exists in the UI.
- Demo removal deletes only rows marked `is_demo` and their dependent review/context
  rows. Real records are not touched.

## Tests and checks run

Commands were run from `apps/es-trading-journal`.

| Command                | Result                                                            |
| ---------------------- | ----------------------------------------------------------------- |
| `npm run lint`         | Passed (exit 0).                                                  |
| `npm run typecheck`    | Passed (exit 0) for renderer and Electron configs.                |
| `npm run format:check` | Passed; all matched files use Prettier style.                     |
| `npm test -- --run`    | Passed: 11 test files, 76 tests.                                  |
| `npm run build`        | Passed; Vite renderer and Electron main/preload bundles produced. |
| `npm run screenshots`  | Passed; 36 screenshots captured in `docs/phase-02/ui-review/`.    |

Test coverage includes:

- Long and short closed trades.
- Multiple entries and multiple partial exits.
- Commission/fees present, absent, and explicit zero.
- Open and partially closed positions.
- Corrections as scale-ins.
- Over-closing and exit-before-entry rejection.
- Off-tick prices and missing contract specifications.
- Historical contract-specification selection after a spec revision.
- Duplicate external position and external deal identifiers.
- Archive/restore and archived-only filtering.
- Demo seed, visibility, and removal without deleting real records.
- Phase 1 database upgrade to schema version 2.
- UI create, edit, archive/restore, unknown-fee display, invalid starting-balance
  rejection, and demo lifecycle.

## Screenshots and reproducible UI steps

Screenshots: `docs/phase-02/ui-review/`.

To reproduce with the in-memory preview bridge:

```console
npm run screenshots
```

Or interactively:

```console
npm run build
npm run preview
```

1. Open the app and select **Trade Journal**.
2. Select **Log trade**, enter an instrument, one entry fill, an optional exit, initial
   stop, commission, and fees. Save.
3. Open the row with **View** to see the aggregate, executions, context, and review.
4. Use **Edit** to change costs and confirm net P/L updates.
5. Use **Archive** and switch the **Archived** filter to **Archived only** to confirm
   restore is available.
6. In **Settings & Data**, select **Add demo data**, return to the journal, and use
   **Show demo records** to see labelled demo rows. Use **Remove demo data** to remove
   only those rows.

The preview bridge is in memory and is for visual review only. Production persistence is
the SQLite path exercised by the integration tests.

## Implemented, tested, partially tested, and not implemented

### Implemented and tested

- Manual trade lifecycle, aggregate calculations, partial fills, costs, unknown values,
  archive/restore, search/filter/sort, demo lifecycle, and migrations.
- English/Persian journal, form, detail, and settings catalogue UI.

### Implemented, partially tested

- Account, instrument, and setup-type catalogue CRUD. Creation, spec versioning, and
  archive are covered by typechecks and UI wiring; dedicated catalogue integration tests
  were not added in this phase.
- Corrections are accepted and tested in the domain/service layer, but the form exposes
  entries and exits rather than an explicit correction type. Editing normalizes
  corrections to entry/exit legs.
- Deal records are read/exposed but not generated for manual fills (see design decision).

### Not implemented (explicitly out of scope)

- Advanced analytics, equity curves, and performance dashboards.
- Evidence/screenshot storage, psychology workflows, and daily preparation workflows.
- CSV/JSON import/export, backup, restore, and hard delete.
- MT5/RiskPilot ingestion.
- NinjaTrader, Rithmic, NT8 APIs, NT8 dependencies, or any NinjaTrader connector.
- Order routing, signal generation, copy trading, or live-trading control.

## Known limitations and risks

- The Windows installer and native Windows launch remain owner acceptance steps.
- The list query is capped at 500 rows.
- Native `date`/`datetime-local` inputs follow the operating-system/browser locale. The
  read-only display uses the selected calendar (Gregorian or Persian), so a Persian
  calendar user may see a Gregorian native picker while the saved trade displays in the
  Persian calendar.
- Manual entry writes executions, not broker `deals`/`orders`; those remain read-model
  reconciliation surfaces for a future import phase. Multiple executions already support
  multiple fills and external order/deal identifiers.
- The live form preview uses the instrument's current contract specification. Saved
  trades use the specification effective at the earliest execution, so after a spec
  revision the preview can differ from the saved result until save.
- The form records position-level commission/fees; per-leg costs from imported records are
  readable but not editable in the form.
- Setup type update/archive is not exposed in the UI.
- `removeDemo` relies on the dedicated demo account; a real record manually assigned to
  the demo account would prevent account deletion through foreign-key protection rather
  than being silently removed. The UI does not offer the demo account for new real
  trades.
- The browser preview uses an in-memory store; it is not production persistence.

## Excluded functionality confirmation

No NinjaTrader, Rithmic, NT8 API, NT8 dependency, or NinjaTrader connector was added. No
automatic order placement, strategy logic, signal generation, copy trading, or live
trading control was added. No MT5/RiskPilot ingestion was added in this phase.

## Next-phase handoff

- Use `TradeService` and `TradeRepository` for trade reads/writes and
  `computePositionAggregate` for calculations.
- Treat schema version 2 and migrations `0001`/`0002` as immutable; add new migrations.
- Read results from `positions` and `executions`; do not recalculate in UI components.
- Preserve UUIDs, UTC timestamps, source provenance, and the separation of ES futures and
  index CFDs.
- Future imports must reconcile external deals into `deals`/`executions` without
  creating duplicate positions for the same fills.
