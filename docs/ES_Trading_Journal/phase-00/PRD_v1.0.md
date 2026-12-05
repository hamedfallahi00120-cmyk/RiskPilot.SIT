# ES Trading Journal — Product Requirements Document v1.0

| Field | Value |
|-------|-------|
| Status | Proposed for owner approval |
| Phase | 00 — Product Specification and Technical Design |
| Baseline HEAD | `8c0ec984651f46f12be7c8ac593e4c83089ac95b` |
| Product reference | `ES_Trading_Journal_Developer_Handoff_FA.md` |
| Visual reference | `references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` |
| Target platform | Windows desktop, local-first, offline-capable |
| Owner / user | Single local owner unless a later decision adds roles |

## 1. Product vision

The journal records the trader's full decision process, not only entry, stop, target,
and profit/loss. It must answer: why this location, what market context and order-flow
evidence supported the decision, whether execution followed the plan, what psychological
state surrounded the trade, and which conditions produce repeatable decision quality.

The product is a private performance-analysis and journaling system. It is **not** an
automated strategy, signal generator, copy trader, order router, or live-trading control
panel. It must never send trading commands to an execution platform.

## 2. Goals and success measures

| Goal | Success measure |
|------|-----------------|
| Capture context before outcome | A trade can be saved pre-entry without a result and completed after exit |
| Separate quality from outcome | Every reviewed trade can be classified by plan adherence independently of P/L |
| Preserve provenance | Every record identifies manual, imported, or future external source |
| Keep markets separate | ES Futures and index CFD records never share one statistical series by default |
| Stay local and recoverable | Core journaling works offline; backup and restore are tested on a clean install |
| Make metrics auditable | Every displayed metric links to a formula, required fields, N, and coverage |

## 3. Scope

### In scope for the delivery roadmap

- Manual journaling of trading days, setups, positions, entries, partial exits, costs,
  reviews, psychology, and chart evidence.
- Local SQLite persistence with versioned migrations and managed evidence files.
- Bilingual English/Persian UI with LTR/RTL switching and Light/Dark/System themes.
- Dashboard, analytics, filtering, export, backup, restore, and demo-data removal.
- A provider-neutral source boundary and a future read-only RiskPilot/MT5 ingestion path.

### Out of scope for all current phases

- NinjaTrader, Rithmic, NT8 APIs, NT8 dependencies, or any NinjaTrader connector.
- Automated execution, signal generation, copy trading, order routing, or EA control.
- Inferring CME order-flow from an MT5 CFD feed.
- Cloud accounts, telemetry, multi-user collaboration, or remote sync.
- Invented entry, stop, sizing, daily-loss, trade-count, or setup rules.

## 4. Users and roles

One local owner uses the application on one Windows machine. There is no login, role
model, or shared workspace in the current roadmap. Windows user-account isolation is the
access boundary. A future optional application lock is recorded in `OPEN_DECISIONS.md`.

## 5. Preserved trading profile

| Fact supplied by the owner | Product implication |
|----------------------------|---------------------|
| ES CME discretionary intraday | Default market context and instrument catalogue; no strategy automation |
| Auction Market Theory / Market Context first | Preparation and setup records prioritise location and context |
| Price and participant behaviour at a meaningful location | Entry location and context quality are first-class fields |
| Order Flow as evidence/confirmation | Evidence fields are tri-state observations, never inferred from CFD data |
| Focus around New York Open | Default session suggestion; other sessions remain configurable |
| Priority on decision, execution, and risk discipline | Quality/adherence is displayed beside, not replaced by, P/L |
| Main execution/analysis platform: NinjaTrader 8 with Rithmic | Recorded as context only; no NinjaTrader/Rithmic connector is built in current phases |
| Tools referenced: Footprint (Range 10), Advanced DOM, MBO DOM, Volume Profile, Smart Tape, Auction Engine / Box Chart, P2/P3, Daily VWAP, Previous Week VWAP, important highs/lows, Auction Levels | The journal stores observations and evidence; it does not reproduce these tools or infer their data |

The handoff does not specify entry rules, invalidation rules, stop-placement rules, daily
loss limits, maximum trade counts, scale-in rules, or exit-management rules. This PRD
does not define them. Fields that capture the owner's plan are optional records and are
never enforced as hidden trading rules.

## 6. Core user workflows

| ID | Workflow | Steps | Result |
|----|----------|-------|--------|
| WF-01 | Prepare the day | Choose date, session, instrument; record bias, structure, condition, levels, scenarios, invalidation, optional risk plan and checklist | One trading-day record |
| WF-02 | Capture a setup before entry | Record thesis, direction, location, context quality, planned invalidation, optional planned risk | Setup in `planned` state |
| WF-03 | Record entries and partial exits | Add one or more entry legs; add exits as they occur; position remains open or partially closed | One position with many executions, no duplicate trades |
| WF-04 | Complete the trade | Add exit legs, commissions, fees, swap; confirm closure | Closed position with gross and net P/L |
| WF-05 | Review execution and psychology | Record adherence, execution score, exit reason, pre/during/post state, behaviour flags, notes | Trade review and psychology records linked to the position |
| WF-06 | Attach chart evidence | Attach screenshots by evidence type to a setup or position; add metadata | Managed local files linked by relative path and hash |
| WF-07 | Analyse performance | Filter by instrument, account, session, date, setup, condition, evidence, source; inspect N and coverage | Dashboard and analytics views with traceable metrics |
| WF-08 | Protect and move data | Export JSON/CSV; create a full backup; restore after validation; remove demo data only | Recoverable local dataset |

## 7. Functional requirements

Priority: P0 is required for MVP-1; P1 for MVP-2; P2 is later or optional. Phase numbers
refer to the delivery map in section 14. Requirement IDs are stable for traceability.

### 7.1 Shell, preferences, and navigation

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-SHELL-01 | Desktop shell launches without internet or cloud sign-in | P0 | 1 |
| FR-SHELL-02 | Eight primary modules match the v0.2 navigation: Dashboard, Daily Preparation, Trade Journal, Chart Evidence, Psychology, Performance Analytics, Architecture/EA Integration, Settings/Data | P0 | 1 |
| FR-SHELL-03 | Language selection (English/Persian) persists and switches document direction | P0 | 1 |
| FR-SHELL-04 | Theme selection (System/Light/Dark) persists; System follows OS changes live | P0 | 1 |
| FR-SHELL-05 | Prices, IDs, timestamps, quantities, and code render LTR inside Persian UI | P0 | 1 |
| FR-SHELL-06 | Keyboard navigation, visible focus, and labelled controls cover all primary flows | P0 | 1 |
| FR-SHELL-07 | Demo records are visibly labelled and can be removed without touching real records | P0 | 1 |

### 7.2 Dashboard

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-DASH-01 | Show Net P/L, Rule Adherence, Average Execution Score, and closed-trade count with N/coverage | P0 | 1 |
| FR-DASH-02 | Show cumulative P/L equity curve for the active filter, excluding open positions | P0 | 1 |
| FR-DASH-03 | Show win/loss/breakeven distribution and Profit Factor, with undefined states handled | P0 | 1 |
| FR-DASH-04 | Show recent trades and setup review with sample counts | P0 | 1 |
| FR-DASH-05 | Every card links to its metric definition and active filter | P1 | 2 |

### 7.3 Daily Preparation

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-PREP-01 | Create/edit one trading-day record per date, session, instrument, and optional account | P0 | 1 |
| FR-PREP-02 | Capture market bias, daily structure, market condition, P2/P3, VWAP contexts, levels, news risk, scenarios, invalidation | P0 | 1 |
| FR-PREP-03 | Capture an optional risk plan without converting it into enforced limits | P0 | 1 |
| FR-PREP-04 | Capture a pre-trade checklist with per-item state and notes | P1 | 2 |
| FR-PREP-05 | Unknown/not-recorded values remain distinct from negative or "No" values | P0 | 1 |

### 7.4 Trade journal and position lifecycle

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-TRADE-01 | Create a setup and a position with one or more entry legs | P0 | 1 |
| FR-TRADE-02 | Support partial exits and multiple exit legs without creating extra trades | P0 | 1 |
| FR-TRADE-03 | Store commissions, fees, and swap separately and derive net P/L | P0 | 1 |
| FR-TRADE-04 | Support a pre-entry draft that can be completed after exit | P0 | 1 |
| FR-TRADE-05 | Filter and search by date, instrument, account, session, setup, result, source, and text | P0 | 1 |
| FR-TRADE-06 | Edit with an audit trail; deletion is soft and recoverable | P0 | 1 |
| FR-TRADE-07 | Preserve external position/order/deal identifiers separately from internal UUIDs | P0 | 1 |
| FR-TRADE-08 | Show draft, open, partially closed, closed, and cancelled positions distinctly | P0 | 1 |

### 7.5 Chart evidence

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-EVID-01 | Attach image evidence to a setup, position, or review with an evidence type | P1 | 2 |
| FR-EVID-02 | Store binaries under a managed local root; store relative path and metadata in SQLite | P1 | 2 |
| FR-EVID-03 | Validate MIME type, size, path containment, and optional SHA-256 | P1 | 2 |
| FR-EVID-04 | Soft-delete evidence; deleting a trade never silently deletes files | P1 | 2 |
| FR-EVID-05 | Provide an evidence checklist and missing-evidence indicator per trade | P1 | 2 |

### 7.6 Psychology and review

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-PSY-01 | Record mental state before entry, post-trade emotion, confidence, patience, pressure, focus | P0 | 1 |
| FR-PSY-02 | Record behaviour flags as tri-state: observed, not observed, unknown | P0 | 1 |
| FR-PSY-03 | Record free-text thought and non-judgemental post-trade review | P0 | 1 |
| FR-PSY-04 | Show behaviour frequencies from recorded flags, not inferred scores | P1 | 2 |
| FR-PSY-05 | Never infer psychology from P/L or present correlation as causation | P0 | 1 |
| FR-REV-01 | Record execution score, rule adherence, setup quality, context accuracy, exit reason | P0 | 1 |
| FR-REV-02 | Classify quality and outcome separately and expose the 2x2 review matrix | P1 | 2 |

### 7.7 Analytics

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-AN-01 | Compute Net/Gross P/L, win rate, Profit Factor, average win/loss, expectancy in currency and R | P0 | 1 |
| FR-AN-02 | Compute initial risk and realized R only where defined; show undefined otherwise | P0 | 1 |
| FR-AN-03 | Compute drawdown from a defined equity series and state the starting balance assumption | P1 | 2 |
| FR-AN-04 | Show MAE/MFE only when suitable price-path data exists | P2 | 3 |
| FR-AN-05 | Always show N and missing-data coverage; warn on small samples | P0 | 1 |
| FR-AN-06 | Group by instrument, account, session, setup, condition, location, evidence, adherence, psychology | P1 | 2 |
| FR-AN-07 | Never merge ES Futures and CFD datasets in one statistical series by default | P0 | 1 |
| FR-AN-08 | Show mistake frequency and psychology-flag overlap with denominator, N, and coverage | P1 | 2 |
| FR-AN-09 | Version metric definitions; store and export `metric_definition_version` | P0 | 1 |

### 7.8 Settings, data management, and future integration

| ID | Requirement | Priority | Phase |
|----|-------------|----------|-------|
| FR-SET-01 | Manage accounts, instruments, instrument specifications, sessions, setup types, and custom fields | P1 | 2 |
| FR-SET-02 | Store language, theme, timezone, base currency, default instrument, default session | P0 | 1 |
| FR-SET-03 | Export structured JSON and flat trade CSV with schema, metric-definition version, and provenance | P0 | 1 |
| FR-SET-04 | Create a full backup of database and evidence; validate before restore | P0 | 1 |
| FR-SET-05 | Import a validated export without overwriting existing data on failure | P1 | 2 |
| FR-SET-06 | Show app version, DB schema version, export version, EA adapter version separately | P0 | 1 |
| FR-INT-01 | Show source status, last event time, queue/error state, and raw event log for future integration | P2 | 4 |
| FR-INT-02 | Accept read-only MT5/RiskPilot events idempotently; never send commands | P2 | 4 |
| FR-INT-03 | Keep the integration disabled or offline without affecting the EA | P2 | 4 |

## 8. Screen inventory

| Screen | Purpose | Prototype reference |
|--------|---------|---------------------|
| Dashboard | Performance overview, recent trades, setup review | `page-dashboard` |
| Daily Preparation | Pre-session context, levels, scenarios, optional risk plan | `page-preparation` |
| Trade Journal | Searchable list, filters, trade detail, create/edit | `page-trades`, `tradeModal` |
| Chart Evidence | Evidence checklist, image slots, storage rules | `page-evidence` |
| Psychology | Pre/post state, scores, flags, quality/outcome review | `page-psychology` |
| Performance Analytics | Metric cards, breakdowns, small-sample warnings | `page-analytics` |
| Architecture / EA Integration | Component/status/event-contract explanation | `page-architecture` |
| Settings / Data Management | Accounts, instruments, exports, backup, preferences, versions | `page-settings` |
| Trade Detail (panel) | Full record, legs, costs, reviews, evidence | Implied by edit/delete actions |

Field-level behaviour is in `SCREEN_INVENTORY_v1.0.md`. The prototype's static sample
values are not requirements. The prototype's missing persistence for preparation,
psychology, and evidence is a known prototype limitation, not approved behaviour.

## 9. State models

### 9.1 Position lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft: setup saved before entry
  draft --> open: first entry leg recorded
  open --> partially_closed: exit quantity < opened quantity
  partially_closed --> partially_closed: further partial exit
  partially_closed --> closed: closed quantity = opened quantity
  open --> closed: full exit
  draft --> cancelled: abandoned before entry
  closed --> [*]
  cancelled --> [*]
```

Rules: `draft` has no executions. `open` has entries and zero exits. `partially_closed`
has entries and some exits. `closed` requires `quantity_closed == quantity_opened` and a
closure timestamp. `cancelled` is reachable only from `draft`, before any execution; an
open position is closed, not cancelled. A position is never created for each fill; fills
attach to one position. Corrections are edits with audit history, not new trades.

### 9.2 Setup lifecycle

`planned -> active -> reviewed -> archived`; `cancelled` is available before any position.
A setup can be archived without a position. A setup with multiple positions keeps one
thesis; analytics count positions as trades and show setup-level aggregates separately.

### 9.3 Import event lifecycle (future read-only integration)

```mermaid
stateDiagram-v2
  [*] --> received: raw event appended
  received --> duplicate: idempotency key already applied
  received --> validated: schema and mapping valid
  received --> rejected: schema invalid or source unknown
  validated --> applied: canonical records committed
  validated --> failed: transaction or mapping error
  applied --> reconciled: deals matched to positions
  failed --> validated: bounded retry
  duplicate --> [*]
  rejected --> [*]
  reconciled --> [*]
```

`received -> validated -> applied -> reconciled` with terminal `rejected`, `duplicate`,
or `failed`. Raw events are immutable. Retries never overwrite a raw payload, and a failed
event stays visible with its error. A duplicate is recorded, not silently discarded. A
corrected record references the original event and the reconciliation outcome.

## 10. Validation, error, empty, and loading states

| State | Requirement |
|-------|-------------|
| Required-field error | Inline message next to the field, summary at form top, focus moves to first invalid field |
| Numeric range error | Reject non-numeric, non-finite, wrong tick alignment, negative quantity, or stop equal to entry where risk is required |
| Unknown vs false | Every observation uses three states; "not recorded" is not saved as `0` or "No" |
| Empty list | Explain what is missing and offer the primary action; never show fabricated zero metrics as if data existed |
| Insufficient sample | Show N and a small-sample warning; Profit Factor and R show "n/a" when undefined |
| Loading | Skeleton or progress state for DB/file operations; no blocking spinner that hides an error |
| Save failure | Preserve form input, show a recoverable error, and log a non-sensitive diagnostic |
| Import failure | Validate completely before writing; invalid input leaves existing data unchanged |
| Restore failure | Validate manifest, schema version, and hashes before replacing; keep a pre-restore backup |
| Offline | All core flows work; integration panels show "not configured" or "offline" without blocking |

## 11. Localization, theme, accessibility, and responsive requirements

- Languages: English and Persian. Direction switches at the document root; components use
  logical CSS properties rather than hard-coded left/right.
- Persian UI may localize labels, dates, and counts; prices, quantities, IDs, timestamps,
  code, and technical values remain LTR with Latin digits and tabular numerals.
- Dates and numbers use locale-aware formatting. Stored timestamps are UTC; display uses
  the selected timezone. Calendar display (Gregorian/Jalali) is an open decision.
- Themes: System, Light, Dark. System reacts to OS changes while selected. No flash of the
  wrong theme on startup.
- Accessibility: WCAG 2.2 AA target, keyboard operability, visible focus, labels,
  non-colour-only status cues, reduced-motion support, and 200% scaling tolerance.
- Responsive: desktop-first; sidebar collapses below 1100 px; single-column forms below
  720 px; minimum supported window 1024x700. Charts remain LTR time series with localized
  labels.

## 12. Analytics requirements

Every metric must define formula, unit/currency, required fields, inclusion rules,
missing-data handling, and N/coverage. Full definitions and worked examples are in
`ANALYTICS_SPEC_v1.0.md`. Quality and outcome are always shown separately. Win Rate is
informative, never the primary grade. No category is called an edge without N, coverage,
and an explicit caution.

## 13. Data integrity and provenance principles

- Stable internal UUIDs; external platform identifiers stored separately.
- UTC storage; local display; explicit timezone setting.
- ES Futures and index CFDs are separate instruments and datasets.
- Missing/unknown is distinct from false/No.
- Demo records are labelled and removable; never silently mixed with real records.
- Financial calculations live in a tested domain layer, not UI components.
- Raw imported events are immutable; normalized records reference their source.
- No broker password, account password, API secret, or raw authentication token is stored
  in journal records or exports.

## 14. Delivery map and phase gates

| Phase | Scope | Gate |
|-------|-------|------|
| 00 | PRD, technical design, data dictionary, open decisions | Owner approves this package |
| 1 | MVP-1: shell, SQLite, migrations, manual daily/setup/position/review, dashboard, export, backup | Core journal works offline; tests pass |
| 2 | MVP-2: evidence files, full analytics, filters, custom fields, quality/outcome matrix | Evidence and analytics validated |
| 3 | MAE/MFE only if price-path data exists; deeper review workflows | Owner confirms data source |
| 4 | MVP-3: read-only MT5/RiskPilot ingestion and reconciliation | Event contract verified against current MQL5 source |
| 5 | Release packaging, installer, upgrade/uninstall, backup/restore validation | Tested Windows build |
| Future | NinjaTrader/Rithmic adapter, optional controlled interoperability | Separate owner authorization |

The owner phase prompt refers to the MT5/RiskPilot event-contract verification as
"Phase 7". In this condensed delivery map it is Phase 4 (MVP-3); the contract is not
implemented before that gate.

## 15. Acceptance criteria

1. The app launches locally without a cloud account or internet dependency for core use.
2. A position can contain multiple entries and partial exits without double counting;
   a setup may contain multiple positions.
3. ES Futures and CFD records remain separate in all analytics by default.
4. Missing order-flow observations remain distinct from negative observations.
5. Every screenshot is stored locally and linked to the correct setup/position.
6. P/L, risk, R, drawdown, and adherence have tested definitions with N/coverage.
7. Demo data is unmistakably labelled and removable without deleting real records.
8. A full backup restores on a clean installation; migrations preserve existing data.
9. Language and theme choices persist; System theme follows OS changes.
10. No trading rule, risk limit, or strategy criterion is invented by the product.
11. No NinjaTrader/Rithmic dependency or adapter exists in current phases.
12. Exports and logs contain no credentials or unnecessary account identifiers.

## 16. Assumptions, risks, and dependencies

| Item | Type | Note |
|------|------|------|
| Single local owner | Assumption | No multi-user concurrency or permissions in current scope |
| Windows 10/11 x64 | Assumption | Packaging and WebView/runtime choice depend on it |
| One base currency per account | Assumption | No FX conversion in MVP; cross-currency aggregation blocked |
| Evidence is image-first | Assumption | PNG/JPEG/WebP in MVP; other file types deferred |
| Tick-aligned manual prices | Assumption | Non-aligned prices require an explicit override decision |
| Owner rules are incomplete | Risk | Product stores plans but must not enforce invented rules |
| Future MT5 contract unknown | Risk | Verify against current MQL5 source at the integration gate (Phase 4 here; owner Phase 7), not from examples |
| Data loss during migration | Risk | Backup, transactional migrations, restore tests |
| Scope creep toward trading control | Risk | Read-only boundary and explicit exclusions enforced by review |

## 17. Open decisions

The blocking and non-blocking owner decisions are listed in `OPEN_DECISIONS.md`. The
package does not silently choose trading rules. Technical defaults are documented there
with impact and recommendation.

## 18. Traceability

`TRACEABILITY_MATRIX_v1.0.md` maps each handoff section to screens, domain objects,
delivery phase, and acceptance tests. A requirement without a mapped test is not
considered implemented.
