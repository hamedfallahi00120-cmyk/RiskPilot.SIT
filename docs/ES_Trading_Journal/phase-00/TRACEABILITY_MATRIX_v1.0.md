# ES Trading Journal — Traceability Matrix v1.0

Each handoff requirement maps to a screen, domain object, delivery phase, and acceptance
test. A row without a mapped test is not considered implemented. Phase 00 produces
specifications only; tests marked Phase 1+ are planned, not executed.

## 1. Handoff sections

| Source | Requirement | Screen | Domain object | Phase | Acceptance test |
|--------|-------------|--------|---------------|-------|-----------------|
| MD §1 | Record the full decision process, not only entry/stop/target/P&L | Trade Journal, Trade Detail | Setup, Position, TradeReview | 1 | AT-05, AT-11 |
| MD §1 | Answer why the location, what context/evidence, plan adherence, psychology, repeatable conditions | Dashboard, Analytics, Psychology | TradeContext, PsychologyReview, Analytics | 1-2 | AT-09, AT-11, AT-14 |
| MD §1 | Journal, not strategy/signal/order router | All | Architecture boundary | 1 | AT-20, AT-21 |
| MD §2 | ES CME discretionary intraday profile | Preparation, Settings | Instrument, TradingDay | 1 | AT-09 |
| MD §2 | Auction location and context first | Preparation, Trade Detail | Setup, TradeContext | 1 | AT-04, AT-08 |
| MD §2 | Order Flow as evidence/confirmation | Trade Detail | TradeContext | 1 | AT-08 |
| MD §2 | Focus around NY Open; other sessions configurable | Preparation, Settings | SessionDefinition, TradingDay | 1-2 | AT-04 |
| MD §2 | Main execution/analysis platform is NinjaTrader 8 with Rithmic | Architecture, Settings | IntegrationSource (context only) | Excluded; future | AT-21 |
| MD §2 | Referenced tools: Footprint, Advanced DOM, MBO DOM, Volume Profile, Smart Tape, Auction Engine/Box Chart, P2/P3, VWAPs, highs/lows, Auction Levels | Trade Detail, Evidence | TradeContext, EvidenceFile | 1-2 | AT-08, AT-10 |
| MD §2 | Do not invent entry/stop/risk/count/size rules | All | Plan fields, Open decisions | 1 | AT-29 |
| MD §3 | Pre-entry mental state, post-trade emotion, scores | Psychology | PsychologyReview | 1 | AT-14 |
| MD §3 | FOMO, hesitation, revenge, early exit, late entry, overtrading, rule violation, size increase | Psychology, Trade Detail | PsychologyReview | 1 | AT-08, AT-14 |
| MD §3 | Do not infer psychology from P/L; show correlations and N | Psychology, Analytics | Analytics | 2 | AT-11, AT-14 |
| MD §3 | Good trade/negative result and bad trade/positive result | Psychology, Analytics | TradeReview | 1-2 | AT-14 |
| MD §4 | Dashboard, Preparation, Journal, Evidence, Psychology, Analytics, Architecture, Settings | All eight screens | - | 1 | AT-01, AT-02 |
| MD §4 | Desktop-first, dark, calm, high-contrast, compact hierarchy | All | Theme tokens | 1 | AT-02, AT-22 |
| MD §4 | Persian RTL with English terms; technical fields LTR | All | i18n, formatters | 1 | AT-03 |
| MD §4 | Fast entry; essential pre-trade data first, result/review later | Trade Detail | Position, Review | 1 | AT-05 |
| MD §4 | Dropdowns, chips, toggles, short notes; avoid mandatory essays | All forms | Validation | 1 | AT-04, AT-22 |
| MD §4 | Keyboard navigation and fast entry | All | Accessibility | 1 | AT-22 |
| MD §4 | Screenshots as first-class objects | Chart Evidence | EvidenceFile | 2 | AT-10 |
| MD §4 | Every metric traceable to definition and source | Dashboard, Analytics | Analytics | 1-2 | AT-11 |
| MD §5 | Do not model each fill as a trade | Trade Journal | Position, Execution, Deal | 1 | AT-05 |
| MD §5 | TradingDay, Setup, Position, Execution/Order, Deal, TradeReview, Evidence hierarchy | All | Data dictionary | 1 | AT-05, AT-06 |
| MD §5 | Internal UUIDs and separate external IDs | All | All entities | 1 | AT-05, AT-24 |
| MD §5 | Multiple deals may aggregate into one execution; partial fills do not create extra trades | Trade Journal | Deal, Execution | 1 | AT-26 |
| MD §5 | Account alias and external IDs are unambiguous | Settings, all | TradingAccount, external IDs | 1 | AT-24 |
| MD §6 | app_meta, accounts, instruments, daily_sessions, setups, positions, executions, context, psychology, evidence, events, audit | Settings, all | Proposed schema | 1-2 | AT-06, AT-15, AT-20 |
| MD §6 | Contract specifications configurable/versioned | Settings | InstrumentSpec | 2 | AT-09 |
| MD §7 | ES Futures and MT5 CFD must not be conflated | Analytics, Settings | Instrument, Source | 1 | AT-09 |
| MD §7 | MT5 EA does not provide CME Footprint/DOM | Architecture, Trade Detail | TradeContext | 1 | AT-09 |
| MD §7 | Manual ES context/evidence until an adapter exists | Trade Detail, Evidence | TradeContext, EvidenceFile | 1-2 | AT-08, AT-10 |
| MD §8 | Read-only ingestion, no commands to EA | Architecture | IntegrationSource, EAEvent | 4 | AT-20 |
| MD §8 | Contract verified against then-current MQL5 source (owner Phase 7) | Architecture | IntegrationSource, EAEvent | 4 | AT-20 |
| MD §8 | Idempotency, duplicates, delayed/out-of-order events, health | Architecture | EAEvent, processing | 4 | AT-20 |
| MD §8 | Loopback only, token/HMAC, validation, rate limit, no credentials | Architecture | IntegrationSource | 4 | AT-19, AT-20 |
| MD §8 | EA continues if journal/bridge is offline | Architecture | Integration boundary | 4 | AT-20 |
| MD §9 | Net P/L, gross profit/loss, profit factor, win rate, averages, expectancy, R, drawdown, adherence, execution, MAE/MFE | Dashboard, Analytics | Analytics | 1-3 | AT-11, AT-12, AT-13 |
| MD §9 | Mistake frequency and psychology correlations, with N and no causal claim | Psychology, Analytics | PsychologyReview | 2 | AT-28 |
| MD §9 | Preserve raw values and versioned calculation definitions | Settings, Analytics | AppMeta | 1 | AT-27 |
| MD §9 | Show N, coverage, missing data, no false infinity, no edge from small N | Dashboard, Analytics | Analytics | 1-2 | AT-11, AT-12 |
| MD §9 | MAE/MFE only with granular price-path data | Analytics | Analytics | 3 | AT-13 |
| MD §9 | Filters by instrument, account, session, date, source | Journal, Analytics | Query filters | 1 | AT-09, AT-11 |
| MD §10 | SQLite + local file store, migrations, atomic writes, backup/restore, JSON/CSV export | Settings | Data layer | 1-2 | AT-16, AT-17 |
| MD §10 | Versioned export/import contract with provenance and no secrets | Settings | ImportBatch, AppMeta | 2 | AT-27 |
| MD §10 | Never use localStorage as production persistence | All | Architecture | 1 | AT-01 |
| MD §11 | Desktop shell, TypeScript UI, domain, persistence, file, integration, analytics layers | Architecture | Technical design | 1 | AT-01 |
| MD §11 | One adapter per source; canonical domain events | Architecture | Adapter boundary | 4 | AT-20, AT-21 |
| MD §12 | MVP-1 manual journal, MVP-2 evidence/analytics, MVP-3 MT5 read-only; MVP-4 NT research and MVP-5 optional controlled interoperability are excluded by the owner contract and deferred to separate authorization | Roadmap | Delivery map | 1-4 (NT/optional interoperability excluded) | AT-01, AT-10, AT-20, AT-21 |
| MD §13 | Launch offline; record/edit/review/filter/export; multi-entry/partial exit; separated markets; evidence; unknown vs false; tested metrics; demo removal; backup/restore; migrations; EA offline safety; duplicates; no credentials | All | All | 1-4 | AT-01 to AT-29 |
| MD §14 | Inspect repository; propose architecture and ambiguities; preserve profile; small vertical phases; domain independent of UI; no localStorage; read-only first; no ES/CFD conflation; auditable; test edge cases; no unverified claims; no destructive migration | All | Governance | 1-5 | AT-01 to AT-29 |
| MD §15 | HTML is a prototype, not production; no SQLite, no reliable screenshots, partial persistence, no integrations, synthetic demo data | All | Screen inventory | 1 | AT-01, AT-10, AT-15 |

## 2. PRD functional requirements

| Requirement group | Screen | Domain object | Phase | Acceptance test |
|-------------------|--------|---------------|-------|-----------------|
| FR-SHELL-01..07 | Shell, all | AppSettings, AuditLog | 1 | AT-01, AT-02, AT-03, AT-15, AT-22 |
| FR-DASH-01..05 | Dashboard | Analytics | 1-2 | AT-11, AT-12 |
| FR-PREP-01..05 | Daily Preparation | TradingDay | 1-2 | AT-04, AT-08 |
| FR-TRADE-01..08 | Trade Journal, Trade Detail | Setup, Position, Execution, Deal | 1 | AT-05, AT-06, AT-07, AT-24 |
| FR-EVID-01..05 | Chart Evidence | EvidenceFile | 2 | AT-10 |
| FR-PSY-01..05, FR-REV-01..02 | Psychology, Trade Detail | PsychologyReview, TradeReview | 1-2 | AT-08, AT-14, AT-28 |
| FR-AN-01..09 | Analytics | Analytics | 1-3 | AT-09, AT-11, AT-12, AT-13, AT-27 |
| FR-SET-01..06 | Settings | Catalog, AppMeta | 1-2 | AT-16, AT-17, AT-18, AT-27 |
| FR-INT-01..03 | Architecture | IntegrationSource, EAEvent | 4 | AT-19, AT-20 |

## 3. Acceptance tests

| ID | Test | Phase | Evidence |
|----|------|-------|----------|
| AT-01 | Launch on a clean Windows profile with no network; core screens open; no cloud sign-in | 1 | E2E log |
| AT-02 | Change language and theme; restart; choices persist; System follows OS change | 1 | E2E log |
| AT-03 | Persian UI renders RTL; prices, IDs, timestamps, and code remain LTR | 1 | Screenshot + DOM assertions |
| AT-04 | Save and reload a daily plan with unknown fields preserved | 1 | Integration test |
| AT-05 | Create one position with two entries and two exits; one trade row; quantity and P/L correct | 1 | Unit + E2E |
| AT-06 | Commission/fee/swap subtracted once; net P/L matches worked example | 1 | Unit test |
| AT-07 | Open and partially closed positions excluded from realized metrics | 1 | Unit test |
| AT-08 | Unknown evidence/psychology flags remain null through save, export, import | 1 | Round-trip test |
| AT-09 | ES futures and index CFD rows never share a default statistical series | 1 | Integration test |
| AT-10 | Evidence file stored under managed root; relative path and hash recorded; traversal rejected | 2 | Integration test |
| AT-11 | Every metric matches its formula, N, and coverage on fixture data | 1-2 | Unit + snapshot |
| AT-12 | Profit Factor and R show `n/a` when undefined; no infinity or fabricated zero | 1 | Unit test |
| AT-13 | Drawdown matches defined equity series; MAE/MFE null without price path | 2-3 | Unit test |
| AT-14 | Quality/outcome matrix uses recorded adherence, not P/L alone | 2 | Unit test |
| AT-15 | Demo records labelled, excluded from real stats, removable without touching real rows | 1 | Integration test |
| AT-16 | Full backup restores on clean install; missing file/hash mismatch blocks restore | 1 | Restore drill |
| AT-17 | Migration from prior fixture preserves rows; failed migration rolls back | 1 | Migration test |
| AT-18 | Invalid import leaves existing data unchanged | 2 | Integration test |
| AT-19 | Logs and exports contain no passwords, tokens, or unnecessary account identifiers | 1 | Security test |
| AT-20 | Future ingestion is read-only, idempotent, duplicate-safe, and offline-tolerant | 4 | Contract + integration |
| AT-21 | No NinjaTrader/Rithmic dependency, adapter, or placeholder exists | 1 | Dependency scan |
| AT-22 | Keyboard-only primary flows pass; axe reports no critical violations | 1-2 | Accessibility test |
| AT-23 | Dashboard and journal meet agreed performance budget at 10k positions | 2 | Benchmark |
| AT-24 | Edits to financial fields and soft deletes produce audit entries | 1 | Integration test |
| AT-25 | Custom fields are typed, bilingual, exported with definitions, and never override core fields | 2 | Integration test |
| AT-26 | Multiple deals linked to one execution reconcile to one position without double counting | 1 | Unit + integration |
| AT-27 | Export/import round-trip preserves schema/metric versions, tri-state, external IDs, and demo labels | 2 | Round-trip test |
| AT-28 | Mistake frequency and psychology-flag overlap use the reviewed denominator and show coverage | 2 | Unit test |
| AT-29 | No entry, stop, risk, size, or trade-count rule is hard-coded or required; plan fields remain optional and configurable | 1 | Code/requirements review |

## 4. Coverage notes

- Phase 00 acceptance is document consistency and owner review, not runtime tests.
- AT-20 is intentionally future-dated; it must not be claimed as passing before Phase 4 (owner Phase 7).
- AT-21 and AT-29 are static checks that can run in Phase 1 and every later phase.
- AT-13 is split: drawdown in Phase 2, MAE/MFE only in Phase 3 after OD-14.
- Any new requirement added during implementation must add a row here and a test ID.
