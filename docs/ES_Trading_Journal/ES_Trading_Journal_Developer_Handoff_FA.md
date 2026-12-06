# ES Trading Journal — Developer Handoff & Product Foundation

**Document version:** 0.1
**Authoritative UI blueprint:** `references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html`
**Legacy blueprint (not a specification):** `ES_Trading_Journal_Blueprint.html`
**Product intent:** Local-first desktop trading journal and personal trading-performance system **Primary market:** ES Futures (CME)
**Potential integrations:** NinjaTrader 8 / Rithmic and MetaTrader 5 / RiskPilot EA

---

## 1. Product purpose

Build a private, local desktop application that records the trader's full decision process rather than only Entry, Stop Loss, Take Profit and P/L. The system must help answer:

1. Why did the trader enter at this market location?
2. What market-context and Order Flow evidence supported the decision?
3. Was the trade executed according to the plan?
4. What happened psychologically before, during and after the trade?
5. Which market conditions, locations, setups and evidence combinations appear to produce the best repeatable performance?

The application is a **performance-analysis and journaling system**, not an automated trading strategy, signal generator or order-routing terminal.

## 2. Trading profile to preserve

The product must reflect this working profile without converting assumptions into hard rules:

- Main market: E-mini S&P 500 Futures (ES).
- Trading approach: discretionary intraday trading.
- Market framework: Auction Market Theory / Market Context.
- Decision flow: identify location and context first, observe price and participant behaviour at that location, evaluate Order Flow evidence, then execute only when the evidence is adequate.
- Main execution/analysis platform for ES: NinjaTrader 8 with Rithmic data.
- Tools referenced in the trader's workflow: Footprint (Range 10), Advanced DOM, MBO DOM, Volume Profile, Smart Tape, Auction Engine / Box Chart, P2/P3, Daily VWAP, Previous Week VWAP, important highs/lows and Auction Levels.
- Order Flow observations: Absorption, Dam Pressure, Big Trades, DOM confirmation, Footprint confirmation and the subsequent price reaction.
- Main focus window: around New York Open. Other sessions should remain configurable, not hard-coded as prohibited.
- Priority: decision quality, execution quality and risk discipline. Win Rate is informative but must not be the primary performance grade.

**Important:** Exact entry rules, invalidation criteria, stop-placement rules, daily loss limits, maximum trade count, allowed scale-ins and exit-management rules are not fully specified. Do not invent them. Keep them configurable and clearly marked as owner-defined / not yet confirmed.

## 3. Psychology requirements

The application must track observable behaviour without shaming or pathologising the trader.

Track at least:

- Mental state before entry: calm/focused, hesitant, anxious, rushed, frustrated, fatigued, other.
- Confidence and patience scores (1–10).
- Emotional pressure / focus scores (1–10) as optional additions.
- FOMO, hesitation, revenge trading, early exit, late entry, overtrading, rule violation and size increase outside plan.
- Post-trade emotion: neutral, relief, frustration, regret, overconfidence, calm acceptance, other.
- Optional free-text thought before/during trade and a brief post-trade review.

Do not infer psychological state from P/L. Do not automatically diagnose a trader. Reports should show correlations and sample counts, not causal claims.

Core evaluation distinction:

- **Good trade / negative result:** valid location and setup, adequate evidence, controlled risk and plan-compliant execution, but the result is a loss.
- **Bad trade / positive result:** weak or invalid setup, rule violation or poor risk, but the result happens to be positive.

The journal must never grade a trade solely by whether it made money.

## 4. UX / information architecture

`references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` is the authoritative
visual and interaction reference (see §15). The production desktop application should
contain these modules:

1. **Dashboard** — Net P/L, Rule Adherence, Execution Score, trade count, equity curve, win/loss distribution, recent trades, setup review.
2. **Daily Preparation** — date, session, instrument, bias, daily structure, P2/P3, Daily VWAP, Previous Week VWAP, important highs/lows, Auction Levels, market condition, news/event risk, scenarios, invalidation and risk plan.
3. **Trade Journal** — searchable/filterable trade list and complete trade detail.
4. **Chart Evidence** — local image attachments linked to trade/setup IDs.
5. **Psychology** — pre-trade and post-trade state, scores, behaviour flags and notes.
6. **Performance Analytics** — statistics by location, setup, market condition, session, evidence combination, execution quality, risk and psychology.
7. **Architecture / EA Integration** — data source status, bridge health, event ingestion log and integration configuration (later phase).
8. **Settings / Data Management** — accounts, instruments, sessions, setup catalogues, custom fields, backup/restore, import/export and app preferences.

UX principles:

- Desktop-first, dark, calm, high-contrast interface with compact but readable information hierarchy.
- Persian RTL interface with English trading terminology where useful. Directional price/time/ID fields should render LTR.
- Fast entry: capture only essential pre-trade information before execution; fill result and review fields after trade closure.
- Avoid oversized forms and mandatory essay fields. Use dropdowns, chips, toggles, numeric scores and short notes.
- Support keyboard navigation and fast entry.
- Screenshots and evidence are first-class objects, not pasted into long notes.
- Every dashboard metric must be traceable to its calculation definition and source records.

## 5. Trade and setup domain model

Do not model every fill as a standalone independent trade. A single setup can contain multiple entries, partial exits and broker deals.

Recommended hierarchy:

- `TradingDay` / `DailySession`: a calendar/session record and its pre-market plan.
- `Setup`: the thesis / market opportunity at a specific location.
- `Position`: the logical exposure opened for that setup.
- `Execution` or `Order`: each entry/exit leg or order lifecycle event.
- `Deal`: broker/platform fill record (where available).
- `TradeReview`: execution and psychology review linked to Setup/Position.
- `Evidence`: screenshot/file asset linked to Setup or Position.

IDs to preserve:

- Internal UUIDs for all entities.
- External platform IDs in separate fields: MT5 position ticket, order ticket, deal ticket, NinjaTrader order/execution IDs where available.
- Do not use a broker ticket as the only internal primary key.

## 6. Suggested database schema (initial)

Use SQLite with migrations. The following is a starting domain outline, not a fully final SQL schema.

### `app_meta`

- `key`, `value`, `updated_at`
- Store app version, database schema version, export version, last backup metadata.

### `trading_accounts`

- `id`, `display_name`, `broker`, `server`, `platform`, `environment` (demo/live/prop), `account_alias`, `base_currency`, `created_at`, `is_active`
- Avoid storing account passwords or secrets. Do not display or export raw account login identifiers unless explicitly required and protected.

### `instruments`

- `id`, `symbol`, `display_name`, `asset_class`, `market_venue`, `currency`, `tick_size`, `tick_value`, `point_value`, `contract_multiplier`, `quantity_unit`, `metadata_json`
- Contract specifications must be configurable/versioned. Do not hard-code ES point/tick values globally; contract, broker and CFD specifications can differ.

### `daily_sessions`

- `id`, `session_date`, `session_name`, `account_id` (nullable), `instrument_id`, `market_bias`, `daily_structure`, `market_condition`, `p2_p3_context`, `daily_vwap_context`, `previous_week_vwap_context`, `important_high_low_json`, `auction_levels_json`, `news_risk`, `scenario_notes`, `invalidation_notes`, `risk_plan_json`, `created_at`, `updated_at`

### `setups`

- `id`, `daily_session_id`, `instrument_id`, `setup_type_id`, `direction_thesis`, `entry_location`, `context_quality`, `market_condition`, `thesis_text`, `invalidation_text`, `status`, `created_at`, `updated_at`

### `positions`

- `id`, `setup_id`, `account_id`, `instrument_id`, `external_position_id`, `side`, `opened_at_utc`, `closed_at_utc`, `quantity_opened`, `quantity_closed`, `average_entry_price`, `average_exit_price`, `initial_stop_price`, `final_stop_price`, `initial_risk_amount`, `gross_pnl`, `commission`, `fees`, `swap`, `net_pnl`, `currency`, `status`, `source`, `created_at`, `updated_at`

### `executions`

- `id`, `position_id`, `external_order_id`, `external_deal_id`, `execution_type` (entry/exit/partial/modify/cancel), `side`, `quantity`, `price`, `occurred_at_utc`, `commission`, `fee`, `source_payload_id`

### `trade_context`

- `id`, `setup_id`, `absorption`, `dam_pressure`, `big_trades`, `dom_confirmation`, `footprint_confirmation`, `price_reaction`, `volume_profile_context`, `vwap_context`, `auction_context`, `other_evidence_json`, `notes`
- Keep each evidence field as nullable/unknown as well as true/false. Missing data must not be silently treated as “No”.

### `psychology_reviews`

- `id`, `setup_id`, `position_id`, `phase` (pre_trade/during_trade/post_trade), `mental_state`, `confidence_score`, `patience_score`, `pressure_score`, `focus_score`, `fomo`, `revenge_trading`, `hesitation`, `early_exit`, `late_entry`, `overtrading`, `rule_violation`, `size_increase`, `post_trade_emotion`, `thought_notes`, `review_notes`, `created_at`

### `evidence_files`

- `id`, `setup_id`, `position_id`, `evidence_type`, `original_filename`, `relative_path`, `mime_type`, `file_size`, `captured_at_utc`, `sha256` (optional), `notes`, `created_at`, `deleted_at`
- Store image binaries in a managed local file directory; store metadata and relative paths in SQLite.

### `ea_events` and `integration_sources`

- `integration_sources`: source type, display name, platform, account mapping, status, last_seen_at, configuration metadata.
- `ea_events`: unique `event_id`, `source`, `event_type`, `schema_version`, `external_id`, `occurred_at_utc`, `received_at_utc`, raw payload JSON, processing status, error details.
- Raw external events should be immutable/auditable. Corrected or normalized records should reference the original event.

### `audit_log`

- Record import/export, edits to important financial fields, deletion/restore, migration and integration actions.

## 7. Data source separation — critical

This product may eventually connect to two different trading platforms. Their data must not be conflated.

### NinjaTrader 8 + Rithmic

Expected role:

- Main source for ES Futures trade execution details if an adapter is implemented.
- Potential source for platform-native execution/order data.
- Main source or visual evidence for ES market context and Order Flow: Footprint, DOM, MBO, Smart Tape, Volume Profile and chart state.
- Integration must be separately designed and tested. Do not assume an API or export interface without verifying the actual supported interface and user's platform setup.

### MetaTrader 5 + RiskPilot EA

Expected role:

- Source for MT5 account/position/order/deal events, symbol, volume, entry/exit, SL/TP, commissions, swap and realized P/L where available.
- The EA alone does **not** provide CME ES Futures Footprint, DOM/MBO or exchange-level order-flow data.
- If MT5 is trading a broker CFD such as an S&P 500 index CFD, label and store it as a separate instrument/asset class/dataset.

### Manual journal input

Until an integration exists, the trader manually records Auction location, Market Context, Absorption, Dam Pressure, Big Trades and confirmations observed in NinjaTrader. Future adapters may prefill selected fields, but must preserve source provenance and allow human correction.

**Never infer ES futures order-flow features from a CFD execution feed. Never combine ES Futures and SP500 CFD statistics as if they were identical instruments.**

## 8. Future RiskPilot / MT5 integration

### Recommended rollout

**Phase EA-0 — No integration:** manual journal operation and stable database contract.

**Phase EA-1 — Read-only event ingestion:** receive selected MT5 events from RiskPilot / MT5 and create or update journal records. Do not send commands to the EA.

**Phase EA-2 — Reconciliation:** reconcile imported deals, partial closes, corrections, commissions and account history against MT5 history. Build duplicate detection and missing-event recovery.

**Phase EA-3 — Optional controlled interaction:** only after separate owner approval, threat model and acceptance tests. The journal must not silently change live orders, SL/TP, risk controls or EA settings.

### Transport options

Evaluate two options before implementation:

1. **File outbox (preferred initial candidate):** the EA writes compact, versioned JSONL event records into a dedicated MT5 Common Files outbox. A local bridge watches/reads the outbox, validates records, writes them into the journal and archives/acknowledges them. This can buffer events when the desktop journal is closed.
2. **HTTP to localhost:** EA sends queued events to a local bridge endpoint. MQL5 WebRequest may require the local URL to be allowlisted in terminal settings. HTTP calls must not execute in a latency-sensitive trade-management path. Use a queue and controlled dispatch (for example via timer), short bounded timeouts and retry logic.

Do not let journal connectivity block or alter RiskPilot's trading/risk-management logic. If the journal or bridge is offline, the EA must continue to function as it did before integration.

### Event envelope example

```json
{ "schema_version": "1.0",
  "event_id": "uuid-generated-at-source", "event_type": "position.closed",
  "source": "MetaTrader5", "ea_name": "RiskPilot",
  "ea_version": "2.x", "account": {
    "broker": "BrokerName", "server": "DemoServer",
    "account_alias": "My-MT5-Demo" },
  "instrument": { "symbol": "US500.i",
    "asset_class": "index_cfd", "currency": "USD"
  }, "position": {
    "position_id": "external-position-id", "deal_id": "external-deal-id",
    "side": "BUY", "volume": 0.10,
    "entry_price": 6000.0, "exit_price": 6008.0,
    "sl": 5995.0, "tp": 6010.0,
    "realized_pnl": 8.00, "commission": 0.0,
    "swap": 0.0
  },
  "occurred_at": "2026-12-05T08:30:00Z",
  "idempotency_key": "broker-server-account-deal-id"
}
```

This is a proposed contract example, not a claim that the current RiskPilot EA already emits these fields. Confirm exact semantics against the current EA source and MT5 history model before coding.

### Event types to consider

- `order.created`, `order.updated`, `order.cancelled`
- `deal.executed`
- `position.opened`, `position.modified`, `position.partial_closed`, `position.closed`
- `account.snapshot` (optional, rate-limited)
- `risk.state.changed` (only if the EA exposes a well-defined, non-sensitive event)

Every event requires unique ID, schema version, event time, source, account alias and idempotency key. Preserve the raw payload.

### Security and operational constraints

- Bind bridge only to loopback (`127.0.0.1` / `::1`), never all interfaces by default.
- Use a random local token and support token rotation. Consider HMAC signing where appropriate.
- Validate schema, event size, timestamps, numeric ranges and symbol/account mapping.
- Deduplicate by event ID and external deal/order identifiers.
- Protect against replay and malformed payloads.
- Keep credentials, account passwords and secret keys out of logs and exports.
- Include health state, last event time, pending queue count, error log and retry status.
- The bridge must be optional and independently restartable.

## 9. Metrics and calculation definitions

Every metric must have a written formula, units, data source, inclusion rules and handling of missing data.

Minimum metrics:

- Net P/L = gross realized P/L minus commissions, fees and other configured costs.
- Gross Profit / Gross Loss.
- Profit Factor = gross profit / absolute gross loss (undefined if gross loss is zero; do not show misleading infinity).
- Win Rate = winning closed positions / all closed positions (display but do not use as sole grade).
- Average Win / Average Loss.
- Expectancy in currency and in R, with explicit R definition.
- Initial Risk and realized R per position.
- Maximum drawdown from a defined equity/balance series.
- Rule Adherence = compliant reviewed trades / reviewed trades; exclude unreviewed from denominator or show separate coverage.
- Average Execution Score and score coverage.
- MAE / MFE where sufficiently granular price-path data exists. Do not fabricate them from entry and exit prices alone.
- Session, setup, market-condition and evidence-combination breakdowns.
- Mistake frequency and psychology correlations.

Statistical safeguards:

- Always show sample count `N`.
- Show missing-data coverage.
- Do not call a category an edge based on a handful of trades.
- Keep gross/net P/L and currency conversions explicit.
- Support filters for instrument, account, session, date range and source.
- Preserve raw values and versioned calculation definitions.

## 10. Local-first storage and backup

Production app should use:

- SQLite for structured records.
- Local filesystem directory for evidence images and attachments.
- DB migrations and schema versioning.
- Atomic writes / transactions.
- Explicit backup and restore, with validation before overwrite.
- Export to portable JSON for structured data and CSV for flat trade tables.
- A manifest for image files in backups; ideally support full backup containing database + evidence folder.
- A recovery process if a backup is incomplete or a file is missing.

Never rely on browser `localStorage` as production persistence. The HTML prototype uses it only for demonstration.

## 11. Recommended technical architecture

Keep the design modular and avoid coupling UI components directly to SQL or external platform payloads.

Suggested layers:

- Desktop shell: Tauri or Electron (make the decision after a small feasibility spike).
- Frontend: TypeScript UI; React is an acceptable option but not mandatory.
- Domain layer: instrument, session, setup, position, execution, evidence, psychology and performance services.
- Persistence layer: SQLite repository interfaces and migrations.
- File storage service: safe relative paths, thumbnail generation, metadata and deletion policy.
- Integration layer: one adapter per external source (MT5/RiskPilot, NinjaTrader/Rithmic).
- Analytics layer: tested metric functions independent from UI.

The same domain model should work when the source is manual, imported CSV, MT5 or NinjaTrader. Use adapters to translate source-specific payloads into canonical domain events.

## 12. Delivery phases

### MVP-1 — Local manual journal

- Desktop shell, navigation, local SQLite, backup/restore.
- Account/instrument catalogues with market separation.
- Daily Preparation, Setup, Trade/Position, Psychology and Evidence forms.
- Manual trade entry and trade review.
- Basic dashboard and P/L / R / adherence reporting.

### MVP-2 — Evidence and analytics

- Local screenshot/file management.
- MAE/MFE if source data is available.
- Filters and analytics by session, location, regime, setup and evidence.
- Sample counts and data-quality warnings.

### MVP-3 — MT5 / RiskPilot read-only adapter

- Event outbox or localhost bridge.
- Idempotent event ingestion and reconciliation.
- Health panel and raw event/audit history.
- No outbound trade-control commands.

### MVP-4 — NinjaTrader adapter research and optional implementation

- Verify supported data/export/integration options in the user's installed NT8/Rithmic environment.
- Import execution and/or market-context evidence only where supported and authorized.
- Preserve source provenance and do not assume MT5 can provide CME order-flow data.

### MVP-5 — Optional controlled interoperability

- Only if there is a specific validated use case.
- Separate permissions, confirmation, audit and fail-safe design.
- Never bypass RiskPilot's existing risk controls or create an execution path accidentally.

## 13. Definition of done / acceptance criteria

- App launches locally without a cloud account or internet dependency for core journaling.
- New trade can be recorded, edited, reviewed, filtered and exported.
- A setup can contain multiple entries and partial exits without double-counting.
- ES Futures and CFD records remain separated in all analytics.
- Every screenshot is stored locally and linked to the correct setup/position.
- Missing Order Flow observations are distinct from negative observations.
- P/L, risk, R, drawdown and adherence metrics have tested definitions.
- Demo/seed data is unmistakably labeled and can be removed without deleting real records.
- Full backup can be restored on a clean installation.
- Database migrations preserve existing data.
- EA adapter can be disabled or offline without affecting EA trade execution or risk management.
- Duplicate, delayed and out-of-order EA events do not corrupt position state or duplicate P/L.
- Logs do not expose credentials or unnecessary account identifiers.

## 14. Instructions for an AI development agent

Use this document and `references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html`
as product references. Do not use the legacy `ES_Trading_Journal_Blueprint.html` as a
specification.

1. First inspect the repository and current application state. Do not assume any existing implementation, framework or database.
2. Produce an architecture proposal and a list of ambiguities before changing the core data model.
3. Preserve the trader profile and distinctions in this document. Do not silently invent trading rules or risk limits.
4. Implement in small vertical phases. Each phase should include tests and a clear change summary.
5. Keep the domain model and metric calculations independent from the UI.
6. Do not use browser localStorage as production database.
7. Do not implement EA trade-control commands in the first integration phase. Read-only import first.
8. Do not conflate ES Futures data from NinjaTrader/Rithmic with index CFD data from MT5.
9. Keep source payloads, imports and calculation versions auditable.
10. Before declaring integration complete, test duplicate events, partial closes, restarts, bridge downtime, missing events and account/symbol mapping.
11. Never claim a feature is complete merely because the UI is present. Distinguish UI prototype, working local persistence, tested analytics and verified platform integration.
12. Do not delete, overwrite or migrate user data without backup, explicit migration and recovery tests.

---

## 15. Relationship to the HTML blueprints

Two owner-provided HTML files exist. They have different roles.

| File                                                              | Role                                                                  |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| `references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` | Authoritative visual and interaction reference for current phases.    |
| `ES_Trading_Journal_Blueprint.html`                               | Legacy prototype. Not a specification for any current or future phase. |

The v0.2 file is the reference to use. It adds bilingual English/Persian copy and
light/dark/system theming over the legacy prototype. It is a self-contained, interactive
**UI/product prototype** that demonstrates navigation, the trade form, browser-local
`localStorage` persistence, a sample dashboard, filtering, CSV/JSON export/import, and an
architecture handoff page.

Neither HTML file is a production desktop app. In particular, neither:

- uses SQLite;
- reliably persists screenshots as managed local assets;
- fully persists Daily Preparation and Psychology prototype fields as domain records;
- has any MT5, RiskPilot, NinjaTrader or Rithmic connection;
- has a validated broker contract-specification engine or full reconciliation logic.

Demo data in both files is synthetic and clearly marked; do not interpret it as the trader's
historical performance.

Do not delete either file. The legacy file is retained as owner-provided historical
material. Refer new work to v0.2 and to the approved Phase 00 package.

The next implementation step should be to turn the domain model and acceptance criteria in this document into a versioned PRD and technical design, then build MVP-1 before starting any EA integration.
