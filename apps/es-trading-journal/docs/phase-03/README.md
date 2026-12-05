# Phase 3 — Daily Preparation and Market Context

Status: implemented on `feature/es-journal-phase-03-daily-preparation`, awaiting owner
review. The branch is based on `main` at
`bdb281a1e13bd8c79f28191ff25375372f103d8e` (Phase 2 merge, PR #10). No merge has been
performed.

## Delivered scope

- Daily Preparation screen with create, edit, reopen, and recent-plan workflows.
- Plan identity: trading date, session, instrument, and optional account.
- Market context: bias, daily structure, market condition/regime, P2/P3 context, daily
  VWAP, previous-week VWAP, news/event risk, and free-text news notes.
- Important highs/lows and auction levels/zones as ordered, editable records with label,
  price, optional upper price (zones), and note.
- Primary scenarios, invalidation conditions, and the owner's trading/stand-aside plan.
- Owner-defined risk fields (daily risk limit, maximum planned trades, risk per trade,
  maximum contracts) stored as recorded values only. The application never enforces them.
- Editable tri-state pre-trade checklist: `unknown`, `yes`, `no`, `not_applicable`, plus a
  per-item note.
- Configurable session catalogue and market-context terminology catalogue in Settings.
- Linked setups/positions for the trading day, with a jump to the trade journal filtered
  to that date and a per-position link that opens the journal on that trade.
- English and Persian UI with RTL/LTR, and light/dark/system themes.

## Persistence

### Daily plan

The approved Phase 0 schema already stores the plan on `trading_days`. Phase 3 uses these
existing columns and adds no duplicate table:

| Column                                                                                                 | Purpose                                                       |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `trading_date`, `session_name`, `session_definition_id`, `instrument_id`, `account_id`                 | Plan identity. One plan per date/session/instrument/account.  |
| `market_bias`                                                                                          | `bullish`, `bearish`, `neutral`, `two_sided`, `not_recorded`. |
| `daily_structure`, `market_condition`, `daily_vwap_context`, `previous_week_vwap_context`, `news_risk` | Catalogue codes. Empty means not recorded.                    |
| `p2_p3_context`, `news_notes`, `scenario_notes`, `invalidation_notes`, `plan_notes`                    | Free text. Empty is stored as `NULL`.                         |
| `important_high_low_json`, `auction_levels_json`                                                       | Ordered JSON arrays of levels/zones.                          |
| `checklist_json`                                                                                       | Ordered JSON array of checklist entries.                      |
| `daily_risk_limit_micros`, `max_planned_trades`, `risk_per_trade_micros`, `max_contracts_micros`       | Owner-defined risk plan values. `NULL` means not recorded.    |
| `status`                                                                                               | `draft`, `ready`, `active`, `closed`, `archived`.             |
| `created_at_utc`, `updated_at_utc`                                                                     | UTC timestamps. Updates preserve `created_at_utc`.            |

Identity uniqueness is enforced by the existing partial indexes
`ux_trading_days_no_account` and `ux_trading_days_account`. The service rejects a duplicate
create and rejects changing the identity of an existing plan.

### Catalogue migration

Migration `0003_daily_preparation` is additive only. It creates `catalog_terms`:

- `id` (UUIDv7), `catalog_key`, `code`, `label_en`, `label_fa`,
  `description_en`, `description_fa`, `is_system`, `is_active`, `sort_order`,
  `created_at_utc`, `updated_at_utc`, `deleted_at_utc`.
- `catalog_key` is restricted to `market_condition`, `daily_structure`, `vwap_context`,
  `news_risk`, and `checklist`.
- Unique `(catalog_key, code)` where not deleted, and an index on
  `(catalog_key, sort_order)`.
- Seeded through `meta` flags. Seeding checks each `(catalog_key, code)` independently,
  so a later reference term (for example `vwap_context.not_relevant`) is added without
  touching owner-created or archived terms.
- Archive sets `is_active = 0`. Archived terms remain resolvable for historical plans and
  remain visible in Settings. Historical plans display the archived label, not a blank
  select. Nothing is hard-deleted.

No table, column, index, or row is removed. No destructive migration is performed.

## Domain rules

- `domain/preparation/plan.ts` owns checklist/level JSON parsing, validation, and
  serialization. UI components do not calculate or coerce these values.
- Levels require a label; price and upper price are optional individually. If both are
  present, the upper price cannot be below the lower price.
- Money is parsed into integer micros by the existing tested unit helpers.
- `unknown`/blank values remain `NULL` or `unknown`. They are never converted to `false`,
  `No`, or `0`.
- An unchecked checklist item is only persisted when it has a note. It is never treated
  as a negative market condition.
- Updates write an `audit_log` row with `before_json` and `after_json` snapshots. Create
  writes an `audit_log` row with the created snapshot.

## UI and navigation

- `PreparationScreen` loads the plan matching the current identity. If none exists, it
  opens a blank plan for the selected date/session/instrument/account.
- Changing identity detaches the form from the loaded plan; saving then creates a
  separate plan. The service rejects an identity change on an existing plan.
- A dirty form prompts before New plan, Load plan, or opening a recent plan.
- The linked-trades card lists setups/positions for the trading day, opens the trade
  journal filtered to that date, and offers a per-position link that searches the journal
  for that position. Demo and archived positions remain visible when linked.
- A loaded demo plan is marked with a demo badge and a warning banner. Demo records are
  excluded from the recent-plan list and are never silently presented as real plans.
- Archived accounts/instruments still display their saved label on historical plans even
  though they are no longer offered for new plan identities.
- Settings gains a Session catalogue and a Market context catalogue. Terms and sessions
  can be added and archived without affecting historical plan text.
- The preview build uses an in-memory bridge; it does not use `localStorage` and does not
  write SQLite.

## Verification

- `npm test` — 15 files, 96 tests.
- `npm run typecheck` — passes both renderer and Electron configs.
- `npm run lint` — passes.
- `npm run build` — Vite renderer build and Electron main/preload build pass.
- `node scripts/capture-phase-03-ui-review.mjs` — captures 24 screenshots across EN/FA,
  RTL/LTR, light/dark/system.

## Explicit exclusions

No trade analytics, automated news feeds, economic-calendar integration, external market
data, automated signals/scoring, NinjaTrader/Rithmic/NT8 connector, broker passwords, API
secrets, or browser `localStorage` persistence were added. ES Futures and index CFDs
remain separate instrument datasets.

## Next-phase prerequisites

- Phase 3 must be reviewed and merged before Phase 4 begins.
- Phase 4 analytics must read plan context through `DailyPlanService`/`DailyPlanRepository`
  and must treat `NULL` as not recorded. It must not reinterpret blank fields as zero.
- Any future read-only RiskPilot/MT5 import must preserve `source`/provenance and must not
  infer CME Order Flow from CFD data.
