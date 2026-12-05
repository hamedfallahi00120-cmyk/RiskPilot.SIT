# Phase 2 — Manual Trade Core

Status: implemented on `feature/es-journal-phase-02-trade-core`, awaiting owner review.
The branch is based on `main` at `75cb5ccd832833213a1bfbde49d7332fa378603c`.
No merge has been performed.

## Delivered scope

- Accounts, instruments with versioned contract specifications, setup types, session
  definitions, trading days, setups, positions, executions, deals (read model), trade
  contexts, and trade reviews.
- Manual trade create, view, edit, archive, restore, search, sort, and filter.
- Fast entry with one required entry fill; exits, context, review, and advanced
  identifiers can be completed later.
- Multiple entry legs, multiple exits/partial exits, position-level commission and fees,
  open and partially closed positions.
- Clearly labelled demo seed data and a removal path that never deletes real records.
- English and Persian UI, including RTL layout, using the Phase 1 shell and shared
  components.

## Domain model and lifecycle

A **position** is one logical trade. Its **executions** are the fills. The journal never
treats each fill as a separate trade, and it never double-counts a set of fills.

```
TradingDay ──< Setup ──1 Position ──< Execution
                         │            └──< Deal (read-only reconciliation surface)
                         ├──1 TradeContext
                         └──1 TradeReview
```

Position status is derived from opened and closed quantity:

| Condition                     | Status             |
| ----------------------------- | ------------------ |
| No opening quantity           | `draft`            |
| Opened, nothing closed        | `open`             |
| Some quantity closed          | `partially_closed` |
| Closed quantity equals opened | `closed`           |

A partial exit never closes the logical position. The position closes only when the
remaining quantity reaches zero. Over-closing is rejected.

### Aggregate calculation path

`domain/trading/aggregate.ts` is the single tested calculation path. It receives the
position side, canonical executions, optional position costs, optional initial stop, and
the instrument contract specification.

- Average entry price = Σ(price × quantity) ÷ Σ(entry quantity).
- Average exit price = Σ(price × quantity) ÷ Σ(exit quantity).
- Realized entry cost is pro-rated to the closed quantity when a position is only
  partially closed.
- Gross P/L = direction sign × (exit proceeds − realized entry cost).
- The contract specification is selected by the earliest execution time, so a later
  specification revision does not rewrite historical results.
- Gross P/L is `null` when the contract specification is missing. It is never guessed.
- Net P/L = gross P/L − commission − fees + swap, but only when both commission and fees
  are recorded. A missing value produces `null`, not zero.
- Initial risk = |first entry price − initial stop| × tick value × quantity ÷ tick size.
- Realized R = net P/L ÷ initial risk, when both are known and risk is positive.
- An open remainder is not marked to market. Phase 2 has no verified price path.

Validation rejects invalid quantities/prices/timestamps, wrong leg sides, exits before
the first entry, over-closing, prices off the instrument tick grid, and quantities that
violate the instrument minimum or step. `correction` legs are accepted and classified by
their side; the manual edit form normalizes them to entry/exit legs on save.

## Persistence and migration

Migration `0002_manual_trade_core.up.sql` is additive and backward compatible:

- Adds `trading_accounts.is_demo` so synthetic accounts can be removed without touching
  real accounts.
- Adds indexes used by journal filtering and demo lifecycle queries.

No column, table, or row is removed. The Phase 0 schema already contains the core
entities; Phase 2 implements their repositories and services.

Persistence rules:

- Internal IDs are UUID v7 values generated in the data/domain layer.
- External position, order, and deal identifiers are optional separate text fields.
- Timestamps are stored as UTC ISO strings and displayed in the user's selected or
  system timezone. Trading dates are calendar dates and are formatted without a timezone
  shift.
- Archive is a position-only soft delete. Executions, context, review, and setup are
  retained and can be restored.
- Demo records are marked with `is_demo` on accounts, trading days, setups, and
  positions, and with source `demo` on positions/executions. Demo records are hidden by
  default and can be removed as a set.
- Browser `localStorage` and `sessionStorage` are not used for production persistence.

## Service and IPC contracts

Application services own all writes and wrap multi-row changes in SQLite transactions:

- `TradeService`: `options`, `list`, `get`, `create`, `update`, `archive`, `restore`,
  `seedDemo`, `removeDemo`, `demoStatus`.
- `AccountService`: `list`, `create`, `update`, `archive`.
- `InstrumentService`: `list`, `create`, `update`, `versionSpec`, `archive`.
- `SetupTypeService`: `list`, `create`.

The preload bridge exposes `trades`, `accounts`, `instruments`, and `setupTypes`. Every
handler returns a `BridgeResult<T>` envelope; the renderer unwraps it and throws a
`TradeBridgeError` with a stable code and field errors. Domain/service errors use
`ServiceError` codes such as `VALIDATION_FAILED`, `NOT_FOUND`, `POSITION_ARCHIVED`,
`IMMUTABLE_FIELD`, and `DUPLICATE_EXTERNAL_ID`.

## UI

- `JournalScreen` — filters, sort, search, list, demo banner, archive/restore, detail.
- `TradeFormDialog` — fast entry, multiple entry/exit fills, optional advanced
  identifiers, context evidence, and review fields.
- `TradeDetailPanel` — aggregate result, executions, deals (if present), context, review.
- `CatalogManager` in Settings — accounts, instruments, contract specification versions,
  setup types, and demo seed/removal.

## Deals

Manual fills are stored as executions. The `deals` table and repository are the
reconciliation surface for future imported broker deals; Phase 2 does not fabricate Deal
rows for manual entries. `TradeDetail` already exposes `deals`, and external order/deal
IDs are preserved on executions. This keeps one canonical fill set and avoids
double-counting when a future MT5/RiskPilot import supplies deals.

## Verification

```console
npm run typecheck
npm run lint
npm test -- --run
npm run build
npm run screenshots
```

The screenshot package is in `docs/phase-02/ui-review/`.

## Known limitations and deferred decisions

- No advanced analytics, equity curves, or performance dashboards from trade data.
- No screenshot/evidence storage, psychology workflow, or daily preparation workflow.
- No CSV/JSON import/export, backup, restore, or hard delete.
- No MT5/RiskPilot ingestion and no NinjaTrader/Rithmic/NT8 connector.
- Setup type update/archive is not exposed in the UI; creation is.
- The live form preview uses the current contract specification; saved trades use the
  specification effective at the earliest execution.
- Per-leg commission/fee entry is not exposed; the form records position-level costs.
  Imported per-leg costs remain readable in the detail model.
- The form does not expose an explicit `correction` leg type; the service/domain accept
  corrections, and editing normalizes them to entry/exit legs.
- The list is capped at 500 rows per query.
- Native date/time inputs follow the operating-system/browser locale; formatted display
  uses the selected calendar.
- Manual entry records executions, not broker `deals`/`orders`; those remain read-model
  reconciliation surfaces for a future import phase.
- The Windows installer and a native Windows launch remain owner acceptance steps.

## Next-phase prerequisites

- Build on `TradeService`, `TradeRepository`, and `computePositionAggregate`; do not
  duplicate P/L logic in UI components.
- Treat schema version 2 and migrations `0001`/`0002` as immutable. Add new migrations
  for further schema changes.
- Read trade results from `positions` and executions; do not recompute from preview data.
- Keep ES futures and index CFDs separate by instrument `asset_class` and market venue.
- Keep external identifiers separate and preserve `source` provenance.
- Future imports must reconcile external deals into `deals` and executions, not create
  duplicate positions for the same set of fills.
