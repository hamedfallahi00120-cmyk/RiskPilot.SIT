# ES Trading Journal — Screen and Field Inventory v1.0

This inventory covers every page, navigation item, form, and meaningful interaction in
the v0.2 prototype. It converts prototype intent into production behaviour. Static demo
values in the HTML are not requirements. "Unknown" means the field supports a distinct
not-recorded state; it is never silently stored as false, zero, or "No".

## Legend

| Column | Meaning |
|--------|---------|
| Req | `Y` required, `N` optional, `C` conditional |
| Unknown | `Y` supports explicit unknown/not-recorded state |
| Persistence | SQLite table.column or local setting |
| Loc | Localization note; `LTR` means forced left-to-right technical value |

## 1. Global shell and navigation

| Element | Type | Req | Default | Behaviour | Persistence | Loc |
|---------|------|-----|---------|-----------|-------------|-----|
| Brand / profile | Static | - | - | Shows product name and local workspace status | - | Bilingual |
| Navigation | Buttons | Y | Dashboard | Eight modules; active state; keyboard focus | `app_settings.last_screen` | Mirrors in RTL |
| Language selector | Select | Y | OS language, fallback English | Switches all UI text and document direction | `app_settings.language` | `en`, `fa` |
| Theme selector | Select | Y | System | System follows OS changes; explicit choice persists | `app_settings.theme` | Labels localized |
| Local workspace chip | Status | Y | Offline/local | Never implies cloud sync | - | Bilingual |
| Log trade button | Primary button | Y | - | Opens trade form; disabled only when no instrument exists | - | Bilingual |
| Date chip | Display | N | Today | Locale-aware; tooltip shows timezone | `app_settings.timezone` | Locale date |
| Toast / status | Feedback | Y | - | Success, warning, error; announced to screen readers | - | Bilingual |
| Global search | Input | N | Empty | Searches visible entity labels; never searches secrets | - | Bilingual |

## 2. Dashboard

| Element | Type | Req | Valid range / default | Behaviour | Persistence | Loc |
|---------|------|-----|-----------------------|-----------|-------------|-----|
| Date-range filter | Date range | N | All closed trades | Applies to all cards; persists per session | `app_settings.dashboard_filter_json` | Locale date |
| Instrument filter | Select | N | All instruments, grouped by asset class | ES and CFD groups visually separated | same | Bilingual |
| Account filter | Select | N | All accounts | Never merges currencies silently | same | Bilingual |
| Session filter | Select | N | All sessions | Uses session snapshot names | same | Bilingual |
| Source filter | Select | N | All sources | Manual, CSV, MT5/RiskPilot, demo | same | Bilingual |
| Net P/L card | Metric | - | - | Net of commissions/fees/swap; shows N and currency | Derived | LTR, currency |
| Rule Adherence card | Metric | - | - | Compliant/reviewed; shows coverage; `n/a` if none | Derived | LTR percent |
| Average Execution card | Metric | - | - | Mean of scored positions; shows scored N | Derived | LTR score |
| Closed trades card | Metric | - | - | Count of closed positions, not fills | Derived | Locale count |
| Equity curve | Chart | - | Cumulative net P/L | Closed positions ordered by close time; baseline shown; no open P/L | Derived | LTR time axis |
| Curve range tabs | Buttons | N | All | All/Monthly/Weekly; disabled when insufficient data | `dashboard_filter_json` | Bilingual |
| Win/loss donut | Chart | - | - | Winners, losers, breakeven; Profit Factor with `n/a` handling | Derived | LTR numbers |
| Recent trades table | Table | - | Last 5 | Date, direction, setup, context, P/L, execution; row opens detail | Derived | LTR numerics |
| Setup review bars | Chart/list | - | Top setups | Shows N per setup; warns on small samples | Derived | Bilingual |
| Demo banner | Banner | C | Shown if demo records exist | Explains demo data and removal path | Derived | Bilingual |
| Empty state | Panel | C | - | Explains no closed trades; offers Log Trade / Daily Prep | - | Bilingual |

## 3. Daily Preparation

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Date | Date | Y | Today | N | `trading_days.trading_date` | Locale date |
| Date change | Interaction | - | Loads an existing plan for the selected date/session/instrument/account, or offers a blank form | Missing plan is not an error | - | Bilingual |
| Session | Select + free text | Y | New York Open | N | `trading_days.session_name`, `session_definition_id` | Bilingual |
| Instrument | Select | Y | Default instrument | N | `trading_days.instrument_id` | LTR symbol |
| Account | Select | N | Default account | Y | `trading_days.account_id` | Bilingual alias |
| Market bias | Select | N | Not recorded | Y | `market_bias` | Bilingual |
| Market condition | Select | N | Not recorded | Y | `market_condition` | Bilingual |
| Daily structure | Select | N | Not recorded | Y | `daily_structure` | Bilingual |
| P2/P3 location | Text | N | Empty | Y | `p2_p3_context` | Bilingual; numbers LTR |
| Daily VWAP context | Select | N | Not recorded | Y | `daily_vwap_context` | Bilingual |
| Previous Week VWAP | Select | N | Not recorded | Y | `previous_week_vwap_context` | Bilingual |
| Important high/low | Text / structured levels | N | Empty | Y | `important_high_low_json` | Numbers LTR |
| Auction levels | Text / structured levels | N | Empty | Y | `auction_levels_json` | Numbers LTR |
| News / event risk | Select + note | N | Not recorded | Y | `news_risk`, `news_notes` | Bilingual |
| Main scenarios | Textarea | N | Empty | Y | `scenario_notes` | Bilingual |
| Invalidation conditions | Textarea | N | Empty | Y | `invalidation_notes` | Bilingual |
| Trading plan / stand-aside | Textarea | N | Empty | Y | `plan_notes` | Bilingual |
| Daily risk limit | Money | N | Empty, not enforced | Y | `daily_risk_limit_micros` | LTR money |
| Max planned trades | Integer | N | Empty, not enforced | Y | `max_planned_trades` | LTR |
| Risk per trade | Money | N | Empty, not enforced | Y | `risk_per_trade_micros` | LTR money |
| Max contracts | Decimal | N | Empty, not enforced | Y | `max_contracts_micros` | LTR |
| Checklist items | Toggles + notes | N | Unchecked | Y | `checklist_json` | Bilingual |
| Save plan | Button | - | - | Validates date/session/instrument; upserts one record | - | Bilingual |
| Clear form | Button | - | - | Confirms discard of unsaved changes | - | Bilingual |

## 4. Trade Journal list

| Element | Type | Req | Valid range / default | Behaviour | Persistence | Loc |
|---------|------|-----|-----------------------|-----------|-------------|-----|
| Search | Text | N | Empty | Searches ID, setup, location, notes, instrument; debounced | Session state | Bilingual |
| Result filter | Select | N | All | All/win/loss/breakeven/open | Session state | Bilingual |
| Instrument filter | Select | N | All | Keeps ES and CFD groups separate | Session state | Bilingual |
| Account filter | Select | N | All | Filters by account | Session state | Bilingual |
| Source filter | Select | N | All | Manual/CSV/MT5/demo | Session state | Bilingual |
| Date range | Date range | N | All | Filters by entry date or close date, explicitly labelled | Session state | Locale date |
| Summary | Text | - | - | Filtered count and total net P/L, with currency | Derived | LTR numbers |
| Columns | Table | - | - | ID, date/time, instrument, direction, setup, location, qty, risk, net P/L, execution, status, actions | Derived | LTR numerics |
| Demo tag | Badge | C | - | Visible on every demo row | `positions.is_demo` | Bilingual |
| Edit | Button | - | - | Opens trade detail; edits are audited | - | Bilingual |
| Delete | Button | - | - | Soft delete with confirmation; no evidence file deletion | - | Bilingual |
| Empty state | Panel | C | - | Explains no records and offers Log Trade | - | Bilingual |

## 5. Trade detail and create/edit form

### 5.1 Basic information and outcome

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Trade date | Date | Y | Today | N | `positions.opened_at_utc` derived, `trading_date` snapshot | Locale date |
| Entry time | Time | C | Now | N | `positions.opened_at_utc` | LTR time |
| Session | Select | Y | Default session | N | `trading_days.session_name` via setup | Bilingual |
| Instrument | Select | Y | Default instrument | N | `positions.instrument_id` | LTR symbol |
| Account | Select | N | Default account | Y | `positions.account_id` | Bilingual |
| Direction | Select | Y | Long | N | `positions.side` | Bilingual |
| Setup type | Select | N | Unclassified | Y | `setups.setup_type_id` | Bilingual |
| Entry price | Decimal price | C | Tick-aligned, positive | Y | `executions.price_micros` | LTR |
| Stop loss | Decimal price | N | Positive, not equal to entry when risk used | Y | `positions.initial_stop_price_micros` | LTR |
| Exit price | Decimal price | C | Tick-aligned, positive | Y | `executions.price_micros` | LTR |
| Quantity / contracts | Decimal | Y | > 0, multiple of quantity step | N | `executions.quantity_micros` | LTR |
| Initial risk | Money | N | > 0 if R required | Y | `positions.initial_risk_micros` | LTR money |
| Realized P/L | Money | C | Auto-derived; manual override only for corrections | Y | `positions.net_pnl_micros` | LTR money |
| Commission | Money | N | >= 0 | Y | `executions.commission_micros` or `deals` | LTR money |
| Fees | Money | N | >= 0 | Y | `executions.fee_micros` or `deals` | LTR money |
| Swap | Money | N | Any | Y | `deals.swap_micros` | LTR money |
| Position status | Select | Y | draft/open/partially_closed/closed/cancelled | N | `positions.status` | Bilingual |

### 5.2 Market context and order flow

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Market condition | Select | N | Not recorded | Y | `setups.market_condition` | Bilingual |
| Entry location | Select | N | Not recorded | Y | `setups.entry_location` | Bilingual |
| Context quality | Select | N | Not recorded | Y | `setups.context_quality` | Bilingual |
| Absorption | Tri-state | N | Unknown | Y | `trade_contexts.absorption` | Bilingual |
| Dam pressure | Tri-state | N | Unknown | Y | `trade_contexts.dam_pressure` | Bilingual |
| Big trades | Tri-state | N | Unknown | Y | `trade_contexts.big_trades` | Bilingual |
| DOM confirmation | Tri-state | N | Unknown | Y | `trade_contexts.dom_confirmation` | Bilingual |
| Footprint confirmation | Tri-state | N | Unknown | Y | `trade_contexts.footprint_confirmation` | Bilingual |
| Price reaction | Tri-state | N | Unknown | Y | `trade_contexts.price_reaction` | Bilingual |
| Volume profile context | Text | N | Empty | Y | `trade_contexts.volume_profile_context` | Bilingual |
| VWAP / auction context | Text | N | Empty | Y | `trade_contexts.vwap_context`, `auction_context` | Bilingual |
| Other evidence | JSON/text | N | Empty | Y | `trade_contexts.other_evidence_json` | Mixed |

### 5.3 Psychology and execution review

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Mental state | Select | N | Not recorded | Y | `psychology_reviews.mental_state` | Bilingual |
| Post-trade emotion | Select | N | Not recorded | Y | `psychology_reviews.post_trade_emotion` | Bilingual |
| Confidence | Score 1-10 | N | 1-10 | Y | `confidence_score` | LTR |
| Patience | Score 1-10 | N | 1-10 | Y | `patience_score` | LTR |
| Emotional pressure | Score 1-10 | N | 1-10 | Y | `pressure_score` | LTR |
| Focus | Score 1-10 | N | 1-10 | Y | `focus_score` | LTR |
| Behaviour flags | Tri-state chips | N | Unknown | Y | `psychology_reviews.*` | Bilingual |
| Thought notes | Textarea | N | Empty | Y | `thought_notes` | Bilingual |
| Post-trade review | Textarea | N | Empty | Y | `review_notes` | Bilingual |
| Execution score | Score 1-10 | N | 1-10 | Y | `trade_reviews.execution_score` | LTR |
| Rule adherence | Select | N | unknown/followed/partial/violated | Y | `trade_reviews.rule_adherence` | Bilingual |
| Setup quality | Score 1-10 | N | 1-10 | Y | `trade_reviews.setup_quality_score` | LTR |
| Context accuracy | Score 1-10 | N | 1-10 | Y | `trade_reviews.context_accuracy_score` | LTR |
| Exit reason | Select | N | Not recorded | Y | `trade_reviews.exit_reason` | Bilingual |
| Review notes | Textarea | N | Empty | Y | `trade_reviews.review_notes` | Bilingual |
| Quality class | Select | N | unclassified/good/bad; default unclassified | Y | `trade_reviews.quality_class` | Bilingual |

### 5.4 Entry and exit legs

| Element | Type | Req | Behaviour | Persistence | Loc |
|---------|------|-----|-----------|-------------|-----|
| Add entry leg | Button | C | Adds price, quantity, time, commission, fee, external deal ID | `executions` | Bilingual |
| Add exit leg | Button | C | Adds price, quantity, time, commission, fee, external deal ID | `executions` | Bilingual |
| Leg direction | Derived | - | Entries follow position side; exits oppose it | `executions.side` | Bilingual |
| Remaining quantity | Derived | - | Opened minus closed; cannot go negative | Derived | LTR |
| Leg list | Table | - | Edit/remove before save; audit after save | `executions` | LTR numerics |
| Reconcile deal | Action | C | Links an imported deal to one canonical execution | `deals.execution_id` | Bilingual |

## 6. Chart Evidence

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Trade/setup selector | Search select | Y | One existing setup or position | No selection blocks save | - | Bilingual |
| Evidence checklist | Toggles | N | Chart context, footprint, DOM/MBO, tape, management, post-trade; missing state derived from attached files | Unchecked is not "no evidence" | Derived from `evidence_files` by type | Bilingual |
| Evidence type | Select | Y | chart_context, footprint_before, footprint_entry, dom_snapshot, mbo_snapshot, smart_tape, big_trades, trade_management, post_trade_chart, other | Not recorded not allowed on attach | `evidence_files.evidence_type` | Bilingual |
| File picker | File | Y | PNG/JPEG/WebP; max size per OD-11; magic-byte validation; no symlinks | Attach fails with reason | `evidence_files` | Bilingual |
| Captured at | Datetime | N | Defaults to now; stored UTC | Blank means unknown, not upload time | `captured_at_utc` | LTR |
| Notes | Text | N | Max 4,000 characters; default empty | Empty is valid | `notes` | Bilingual |
| Thumbnail | Image | - | Loaded from managed relative path; broken file shows warning | Missing file shows badge | Derived | - |
| Delete | Button | - | Soft delete metadata; file purge is a separate confirmed action | - | `deleted_at_utc` | Bilingual |
| Missing evidence | Badge | C | Shows which checklist items lack files | Missing is not "no" | Derived | Bilingual |

## 7. Psychology

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Trade selector | Search select | Y | One existing position | No selection blocks review | - | Bilingual |
| Review phase | Select | Y | pre_trade, during_trade, post_trade | Not recorded not allowed on save | `psychology_reviews.phase` | Bilingual |
| Mental state | Select | N | calm_focused, hesitant, anxious, rushed, frustrated, fatigued, other | `not_recorded` / NULL | `psychology_reviews.mental_state` | Bilingual |
| Post-trade emotion | Select | N | neutral, relief, frustration, regret, overconfidence, calm_acceptance, other | `not_recorded` / NULL | `psychology_reviews.post_trade_emotion` | Bilingual |
| Confidence | Score 1-10 | N | 1-10; blank | NULL | `confidence_score` | LTR |
| Patience | Score 1-10 | N | 1-10; blank | NULL | `patience_score` | LTR |
| Emotional pressure | Score 1-10 | N | 1-10; blank | NULL | `pressure_score` | LTR |
| Focus | Score 1-10 | N | 1-10; blank | NULL | `focus_score` | LTR |
| Behaviour flags | Tri-state chips | N | FOMO, revenge, hesitation, early exit, late entry, overtrading, rule violation, size increase | NULL per flag | `psychology_reviews.*` | Bilingual |
| Thought notes | Textarea | N | Max 4,000 characters; empty | Empty is valid | `thought_notes` | Bilingual |
| Post-trade review | Textarea | N | Max 4,000 characters; empty | Empty is valid | `review_notes` | Bilingual |
| Execution score | Score 1-10 | N | 1-10; blank | NULL | `trade_reviews.execution_score` | LTR |
| Rule adherence | Select | N | unknown, followed, partial, violated | unknown | `trade_reviews.rule_adherence` | Bilingual |
| Setup quality | Score 1-10 | N | 1-10; blank | NULL | `trade_reviews.setup_quality_score` | LTR |
| Context accuracy | Score 1-10 | N | 1-10; blank | NULL | `trade_reviews.context_accuracy_score` | LTR |
| Exit reason | Select | N | planned_target, structure_changed, order_flow_reversal, stop_loss, manual_early, time_based, other | `not_recorded` / NULL | `trade_reviews.exit_reason` | Bilingual |
| Review notes | Textarea | N | Max 4,000 characters; empty | Empty is valid | `trade_reviews.review_notes` | Bilingual |
| Quality class | Select | N | unclassified, good, bad | unclassified | `trade_reviews.quality_class` | Bilingual |
| Behaviour monitor | Chart | N | Frequency of observed flags with N and coverage; not inferred from P/L | Missing reviews reduce coverage | Derived | Bilingual |
| Quality/outcome matrix | 2x2 | N | Good/bad process crossed with positive/negative result | Unclassified excluded | Derived | Bilingual |
| Self-review prompt | Static | - | Non-judgemental prompt; no score or diagnosis | - | - | Bilingual |

## 8. Performance Analytics

| Element | Type | Req | Behaviour | Persistence | Loc |
|---------|------|-----|-----------|-------------|-----|
| Session filter | Select | N | All sessions or one | Session state | Bilingual |
| Instrument filter | Select | N | All or one; ES/CFD separated | Session state | Bilingual |
| Account/source/date filters | Controls | N | Same semantics as journal | Session state | Bilingual |
| Metric cards | Metrics | - | Profit Factor, Avg Win/Loss, Max Drawdown, Expectancy; N and coverage | Derived | LTR |
| Mistake frequency | Table | N | Flag frequency over reviewed denominator; N and coverage | Derived | Bilingual |
| Psychology overlap | Matrix | N | Flag overlap with reviewed denominator; no causal claim | Derived | Bilingual |
| Breakdown list | Chart/list | - | By condition, location, setup, session, evidence, execution, psychology | Derived | Bilingual |
| N and warning | Badge | Y | Every breakdown shows N and small-sample warning | Derived | Bilingual |
| Definition link | Link | Y | Opens the metric definition and required fields | - | Bilingual |
| Export report | Button | N | CSV/JSON with filter, schema, and metric-definition version | - | Bilingual |

## 9. Architecture / EA Integration

| Element | Type | Req | Behaviour | Persistence | Loc |
|---------|------|-----|-----------|-------------|-----|
| Status summary | Status | N | Integration disabled/offline/healthy; never blocks journal | `integration_sources` | Bilingual |
| Component diagram | Static | - | Documents local-first layers; not a live topology | - | Bilingual |
| Event contract | Code block | - | Illustrative; marked as unverified until Phase 4 (owner Phase 7) | - | LTR code |
| Source separation notice | Callout | Y | ES Futures evidence and MT5 CFD events are distinct | - | Bilingual |
| Raw event log | Table | N | Read-only event ID, type, time, status, error | `ea_events`, `ea_event_processing` | LTR IDs |
| Security checklist | Static | - | Loopback, token, validation, replay, no credentials | - | Bilingual |

## 10. Settings / Data Management

| Field | Type | Req | Valid range / default | Unknown | Persistence | Loc |
|-------|------|-----|-----------------------|---------|-------------|-----|
| Base currency | Select | Y | ISO-4217; default account currency | Not allowed blank for active account | `trading_accounts.base_currency` | LTR code |
| Language | Select | Y | English or Persian; default OS language, fallback English | Not allowed blank | `app_settings.language` | Bilingual |
| Theme | Select | Y | System, Light, or Dark; default System; System follows OS changes | Not allowed blank | `app_settings.theme` | Bilingual |
| Timezone display | Select | Y | System local, UTC, or IANA zone; default system | Not allowed blank | `app_settings.timezone` | Bilingual |
| Calendar display | Select | N | Gregorian or Jalali; default Gregorian | Not recorded means Gregorian | `app_settings.calendar` | Bilingual |
| Default instrument | Select | N | One active instrument; blank | Blank | `app_settings.default_instrument_id` | LTR symbol |
| Default session | Select | N | One active session; blank | Blank | `app_settings.default_session` | Bilingual |
| Accounts | CRUD | Y | Display name, broker, server, platform, environment, alias, currency; alias unique among active; no passwords | Optional fields blank | `trading_accounts` | Bilingual |
| Instruments | CRUD | Y | Symbol, asset class, venue, currency, specs; versioned; identity unique among active | Optional fields blank | `instruments`, `instrument_specs` | LTR symbol |
| Sessions | CRUD | N | Name, timezone, optional local start/end `HH:MM`; name unique among active | Blank times | `session_definitions` | Bilingual |
| Setup types | CRUD | N | Bilingual labels, active flag; name unique among active | Blank label rejected | `setup_types` | Bilingual |
| Custom fields | CRUD | N | Entity, key, labels, type, options, required, order; key unique per entity among active | Optional fields blank | `custom_field_definitions` | Bilingual |
| Export JSON | Button | Y | Full structured export with schema, metric, and export versions | - | - | Bilingual |
| Export CSV | Button | Y | Flat position/trade table; UTF-8 BOM; decimal strings | - | - | Bilingual |
| Import JSON | File | N | Validate fully; never overwrite on invalid input; transactional | Invalid file leaves data unchanged | `import_batches` | Bilingual |
| Backup | Button | Y | DB + evidence manifest + files; validate and report path | Missing file blocks backup | - | Bilingual |
| Restore | File | Y | Validate manifest/schema/hash; pre-restore backup | Mismatch blocks restore | - | Bilingual |
| Remove demo data | Button | Y | Deletes only `is_demo = 1` records and their children | No demo rows is a no-op | - | Bilingual |
| Delete all data | Button | N | Separate destructive flow; export and typed confirmation required | - | - | Bilingual |
| Versions | Display | Y | App, DB schema, export, EA adapter, metric definition versions separately | - | `app_meta` | LTR |

## 11. Validation and state coverage

| Screen | Empty | Loading | Error | Partial/unknown |
|--------|-------|---------|-------|-----------------|
| Dashboard | No closed trades; offer actions | Skeleton cards | Metric error with retry | `n/a` for undefined PF/R; coverage shown |
| Daily Prep | New day form | Save progress | Field and save errors | Unknown selects; no forced defaults |
| Trade Journal | No records; offer Log Trade | Table skeleton | Load/save/delete errors | Open/partial status; unknown P/L |
| Trade Detail | New draft | Save progress | Leg validation; tick/quantity errors | Draft without result; missing stop/risk |
| Evidence | No files; checklist | Thumbnail loading | Invalid file, missing file, hash mismatch | Missing evidence badge |
| Psychology | No review | Save progress | Score/flag errors | Unknown state and flags |
| Analytics | Insufficient N | Chart skeleton | Calculation error with definition link | `n/a` and coverage warnings |
| Architecture | Not configured | Status refresh | Source error; journal still usable | Disabled/offline states |
| Settings | Defaults | Save/backup progress | Validation, backup, restore errors | Optional fields and not-set states |

## 12. Localization and LTR notes

- All labels, help text, validation messages, and empty states exist in both languages.
- Prices, quantities, IDs, timestamps, hashes, code, tick sizes, and contract symbols use
  `dir="ltr"` and tabular Latin digits even when the UI is Persian.
- Persian dates and counts may use Persian digits; exported data always uses canonical
  ISO/Gregorian/Latin representations.
- Tables mirror column order in RTL but keep numeric cells LTR and consistently aligned.
- Charts keep a left-to-right time axis; axis labels and tooltips are localized.
- Icons with directional meaning (back, next, sidebar) mirror; media and chart content do
  not.

## 13. Controlled vocabularies

Canonical codes are stored; localized labels are rendered in the UI. A code not listed
here requires an owner-approved catalogue change, not a silent free-text value.

| Field | Canonical codes | Notes |
|-------|-----------------|-------|
| Instrument defaults | `ES`, `MES`, `SP500_CFD` | Separate records; CFD is `index_cfd`, not `futures` |
| Session defaults | `new_york_open`, `london`, `early_new_york`, `other` | Editable catalogue; NY Open is only a default |
| Setup types | Owner-defined catalogue; no mandatory default. Illustrative labels only, not criteria: `absorption_reversal`, `initiative_breakout`, `failed_auction`, `responsive_rejection`, `continuation`, `other`, `unclassified` | Editable catalogue with bilingual labels; owner confirms the real list |
| Market bias | `bullish`, `bearish`, `neutral`, `two_sided`, `not_recorded` | Pre-session view, not a trade rule |
| Market condition | `trend`, `range`, `transition`, `unclear`, `not_recorded` | Trade-time condition |
| Daily structure | `developing`, `balanced`, `directional`, `opening_drive`, `not_classified` | Pre-session structure |
| VWAP context | `above`, `below`, `testing`, `chopping_around`, `not_recorded` | Applies to Daily VWAP and Previous Week VWAP separately |
| News risk | `none_noted`, `high_impact`, `fed_macro`, `uncertain_reduce_activity`, `not_recorded` | Record only; no automatic trading halt |
| Context quality | `high`, `medium`, `low`, `not_recorded` | Subjective owner rating |
| Entry location | `p2`, `p3`, `daily_vwap`, `previous_week_vwap`, `auction_level`, `high_low`, `mid_range`, `other`, `not_recorded` | Free text goes in notes |
| Mental state | `calm_focused`, `hesitant`, `anxious`, `rushed`, `frustrated`, `fatigued`, `other`, `not_recorded` | Pre-entry |
| Post-trade emotion | `neutral`, `relief`, `frustration`, `regret`, `overconfidence`, `calm_acceptance`, `other`, `not_recorded` | After exit |
| Behaviour flags | `fomo`, `revenge`, `hesitation`, `early_exit`, `late_entry`, `overtrading`, `rule_violation`, `size_increase` | Tri-state; `NULL` is unknown, not `0` |
| Exit reason | `planned_target`, `structure_changed`, `order_flow_reversal`, `stop_loss`, `manual_early`, `time_based`, `other`, `not_recorded` | Owner-defined plan is not enforced |
| Rule adherence | `followed`, `partial`, `violated`, `unknown` | `unknown` is not a violation |
| Quality class | `good`, `bad`, `unclassified` | Derived from adherence by default (OD-24) |
| Evidence types | `chart_context`, `footprint_before`, `footprint_entry`, `dom_snapshot`, `mbo_snapshot`, `smart_tape`, `big_trades`, `trade_management`, `post_trade_chart`, `other` | Binary files live outside SQLite |
