# Phase 7 completion report

## 1. Baseline

| Item            | Value                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Repository      | `hamedfallahi00120-cmyk/RiskPilot.SIT`                                                                   |
| Baseline branch | `main`                                                                                                   |
| Baseline HEAD   | `836814173dfd011ba10db4c3748b29e2294d948a`                                                               |
| Baseline commit | `8368141 Merge pull request #14 from hamedfallahi00120-cmyk/feature/es-journal-phase-06-data-management` |
| Phase branch    | `feature/es-journal-phase-07-mt5-readonly-integration`                                                   |
| Pull request    | https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/pull/15                                          |

The baseline was re-fetched from `origin/main` before implementation. No Phase 0–6 source
was replaced or regressed.

## 2. Status

**Journal-side implementation: complete and tested.**
**EA-side emitter: blocked on the owner's current RiskPilot MQL5 source.**

The repository does not contain the RiskPilot `.mq5`/`.mqh` source. The phase therefore
delivers the source/API audit, the journal-side adapter, the versioned contract, the
reconciliation engine, the UI, and the test fixtures. It does not claim live MT5 or live
EA validation.

## 3. Implemented work

### 3.1 Source and contract

- Inspected the repository for MQL5 source. Only the Python `src/riskpilot/` package and
  product media are present; neither is the MT5 EA.
- Documented the MT5 read-only capabilities, limitations, and the blocked EA-side change
  in `SOURCE_CAPABILITY_AUDIT.md`.
- Implemented the `mt5-riskpilot/1.x` JSONL contract in `EVENT_CONTRACT.md` and
  `src/shared/integration-schemas.ts`.
- The contract covers deal execution, corrections, position snapshots, order snapshots,
  and account snapshots. It rejects credential-like keys before storage.

### 3.2 Persistence and reconciliation

- Added additive migration `0005_mt5_readonly_integration`.
- Added `integration_account_maps`, `integration_instrument_maps`,
  `integration_outbox_files`, and `integration_import_runs`.
- Added source health, raw payload provenance, source revision, supersedes, and applied
  entity columns.
- Added `domain/integration/reconcile.ts`:
  - highest-revision deal selection;
  - duplicate-revision conflict detection;
  - chronological recomputation independent of arrival order;
  - partial close and over-close handling;
  - broker profit vs price-derived profit comparison;
  - commission, fee, swap, and net P/L with unknown values preserved;
  - snapshot reconciliation issues.
- Added `data/services/integration-service.ts`:
  - JSONL outbox scanning with byte offsets;
  - explicit historical backfill action over unread JSONL records;
  - duplicate event handling;
  - unmapped account/instrument rejection;
  - futures and non-lot instrument rejection;
  - deal, execution, position, and order upserts;
  - manual retry of rejected events;
  - reconcile pass;
  - source health and structured logs with redacted error text.
- Added `data/services/integration-log.ts` with `0600` log files and redaction.
- Added `domain/integration/redact.ts` with recursive secret redaction, URL credential
  redaction, and credential-like field rejection.

### 3.3 Desktop and renderer

- Added Electron IPC handlers in `electron/integration-handlers.ts`.
- Added a 60-second local polling timer in `electron/main.ts`; polling stops when the
  integration is disabled.
- Added preload bridge methods and shared IPC types.
- Added `IntegrationScreen.tsx` with:
  - source status, last seen, last event, last successful import, consecutive failures, last error, queue depth;
  - scan, backfill, reconcile, retry rejected, open outbox;
  - failed and partial runs do not show a misleading success toast;
  - outbox path and enable/disable;
  - unmapped account and instrument mapping tables;
  - existing mapping removal;
  - recent events and import runs;
  - read-only boundary notice.
- Added Persian and English strings and RTL coverage.
- Added a preview bridge for browser-only development.

### 3.4 Data separation

- MT5 events are stored under source `mt5_riskpilot` and platform `MetaTrader5`.
- An MT5 source cannot be mapped to a `futures` instrument.
- An MT5 source requires a `lot`-measured instrument.
- The event asset class must match the mapped instrument.
- ES Futures and index CFD datasets remain separate.

## 4. Database migration

| Item                 | Value                                                                           |
| -------------------- | ------------------------------------------------------------------------------- |
| Migration ID         | `0005_mt5_readonly_integration`                                                 |
| File                 | `data/migrations/0005_mt5_readonly_integration.up.sql`                          |
| Type                 | Additive only; no existing table, column, index, or row is removed or rewritten |
| Schema version       | 4 → 5                                                                           |
| Backup compatibility | Existing backups with schema 4 remain readable; new backups record schema 5     |

The migration adds columns to the existing `integration_sources`, `ea_events`,
`ea_event_processing`, `positions`, `orders`, `executions`, and `deals` tables and creates
new integration-specific tables. `integration_sources`, `ea_events`, and
`ea_event_processing` already existed from the initial schema; this phase extends them
rather than duplicating them.

## 5. Tests and checks actually run

| Command                                                        | Result                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------- |
| `npm run typecheck`                                            | Pass                                                      |
| `npm run lint`                                                 | Pass                                                      |
| `npm run format:check`                                         | Pass                                                      |
| `npm test`                                                     | Pass: 26 test files, 217 tests                            |
| `npm run build`                                                | Pass: Vite renderer build and Electron main/preload build |
| `npx vitest run tests/integration/integration-service.test.ts` | Pass: 16 tests                                            |
| `npx vitest run tests/unit/integration-reconcile.test.ts`      | Pass: 9 tests                                             |
| `npx vitest run tests/integration/integration-ui.test.tsx`     | Pass: 2 tests                                             |

The full suite includes the existing Phase 0–6 tests. One existing backup assertion was
updated from schema 4 to schema 5; no behaviour changed.

### 5.1 Covered cases

- entry deal, partial close, final close;
- commission, fee, and swap;
- duplicate event ID;
- repeated file scan with no new lines;
- explicit historical backfill run mode;
- last successful import is recorded after a completed scan;
- exit before entry;
- missing close deal detected from a position snapshot;
- order lifecycle event with raw source state and revision;
- stop-limit order rejection;
- consecutive failure counter and recovery after a successful scan;
- manual journaling while the integration is disabled and the outbox is gone;
- correction with a higher revision;
- unmapped account rejection;
- futures instrument mapping rejection;
- disabled integration with manual account/instrument access;
- credential-like field rejection;
- credential-like text in a free-text field rejection;
- Persian RTL UI;
- full UI flow: enable, scan, map account, map instrument, retry rejected events, backfill;
- status fields for last event, last successful import, and consecutive failures.

### 5.2 Not covered by automated tests

- Live MT5 terminal or live EA payloads.
- Real broker commission/fee/swap reporting patterns.
- MT5 server-time-to-UTC conversion in the EA.
- Large historical backfill performance.
- Netting account reversal (`DEAL_ENTRY_INOUT`).

These are explicitly deferred until the EA source and a target MT5 build are available.

## 6. Reproducible UI steps

1. Run `npm run dev` in `apps/es-trading-journal`.
2. Open **Architecture & EA Integration**.
3. Confirm the source starts as **Disabled** and **Scan now** is disabled.
4. Enable the integration, set a local outbox folder, and save.
5. Choose **Scan now**. With no mappings, an unmapped account and symbol appear.
6. Map the MT5 account to a non-demo journal account.
7. Map `US500.i` (`index_cfd`) to a lot-based journal instrument.
8. Choose **Retry rejected events**. The preview event is reconciled.
9. Choose **Backfill from outbox** and confirm the run table records a `backfill` run and
   the total event count increases.
10. Switch the language to Persian and confirm the screen is RTL and the read-only notice
    is present.

## 7. Known limitations and unresolved risks

1. **EA source missing.** The EA-side emitter cannot be implemented or verified from this
   repository. The contract is journal-side only.
2. **No live platform validation.** Synthetic fixtures prove the journal logic, not the
   live MT5 field values.
3. **Revision assignment is EA-owned.** MT5 has no deal revision field. The EA must
   provide a monotonic revision per deal ticket.
4. **No netting reversal.** `DEAL_ENTRY_INOUT` is rejected; hedging accounts are the
   expected mode.
5. **Backfill is file-based.** The Backfill action re-reads unread historical JSONL
   records from the configured outbox. It does not query MT5 history directly; the EA
   must write historical records to the outbox.
6. **No broker-specific symbol catalog.** The owner must create the CFD/forex/equity
   instrument and its specification.
7. **No CME order-flow inference.** MT5 CFD data is never presented as ES Futures
   Footprint/DOM.
8. **Missing-event detection is snapshot-limited.** A close deal gap is detected when a
   later position snapshot reports more closed volume than the stored deals. A completely
   absent position cannot be detected without an account snapshot.
9. **No live EA restart test.** The architectural argument is that the journal only reads
   files and has no control path; the EA-side non-blocking design still needs review when
   the source is available.
10. **Imported trading date uses the UTC event date.** If the owner's session date differs
    from the UTC calendar date, the imported trading day may need a session-aware rule.
11. **Order SL/TP are raw-payload only.** The Phase 0 order table has no SL/TP columns.
    Order `sl`, `tp`, and `volume_current` remain in the immutable raw payload but are not
    mapped to order columns. The position stop comes from position/deal context.
12. **Stop-limit orders are rejected.** The contract has one `price` field, not separate
    trigger and limit prices. The event is retained and reported; a future contract
    version can add two explicit prices.
13. **Scanning is synchronous in the Electron main process.** A very large backfill or a
    very large unread queue can briefly make the journal UI less responsive. The EA runs
    in a separate process and is not affected.
14. **Mapped network drives cannot be detected reliably.** The outbox path rejects URLs and
    UNC paths, but a mapped drive or symlink can still point to a network share. The
    deployment guide requires a genuinely local path.

## 8. Exclusions confirmed

- No NinjaTrader, Rithmic, NT8 API, or NT8 dependency was added.
- No order routing, copy trading, signal generation, SL/TP modification, risk-setting
  change, cloud relay, or LAN listener was added.
- No RiskPilot trading logic was changed.
- No browser `localStorage` is used for production persistence.
- No broker password, account password, API secret, or raw authentication token is stored
  in journal records, raw payloads, exports, or logs.

## 9. Next-phase handoff

Phase 8 prerequisites:

1. Owner supplies the current RiskPilot `.mq5` source (or the relevant
   `OnTradeTransaction` and history code) and the target MT5 build.
2. The EA emitter is implemented off the trade-management path and reviewed.
3. The owner validates the contract on a demo MT5 account with at least:
   - one entry and one full close;
   - one partial close;
   - one commission/fee/swap-bearing deal;
   - one correction;
   - one journal-offline replay.
4. The owner confirms the account is hedging or accepts the netting limitation.

Contracts Phase 8 must reuse:

- JSONL wire contract: `mt5-riskpilot/1.x`, snake_case, as documented in
  `EVENT_CONTRACT.md`.
- Internal IDs: UUIDv7. External MT5 tickets stay in external columns.
- Timestamps: UTC ISO-8601 in storage; local timezone in the UI.
- Source identity: `mt5_riskpilot` / `MetaTrader5`.
- Dataset separation: index CFD is never merged into ES Futures.
- Migration head: schema version 5, `0005_mt5_readonly_integration`.

## 10. Exact changed/added files

| Status   | Path                                                                           |
| -------- | ------------------------------------------------------------------------------ |
| Modified | `ES_TRADING_JOURNAL_START_HERE.md`                                             |
| Modified | `apps/es-trading-journal/data/db/database.ts`                                  |
| Added    | `apps/es-trading-journal/data/migrations/0005_mt5_readonly_integration.up.sql` |
| Added    | `apps/es-trading-journal/data/repositories/integration-repository.ts`          |
| Added    | `apps/es-trading-journal/data/services/integration-log.ts`                     |
| Added    | `apps/es-trading-journal/data/services/integration-service.ts`                 |
| Modified | `apps/es-trading-journal/data/services/journal-data.ts`                        |
| Modified | `apps/es-trading-journal/data/services/service-errors.ts`                      |
| Modified | `apps/es-trading-journal/README.md`                                            |
| Added    | `apps/es-trading-journal/docs/phase-07/COMPLETION_REPORT.md`                   |
| Added    | `apps/es-trading-journal/docs/phase-07/DEPLOYMENT_GUIDE.md`                    |
| Added    | `apps/es-trading-journal/docs/phase-07/EVENT_CONTRACT.md`                      |
| Added    | `apps/es-trading-journal/docs/phase-07/FAILURE_MODES.md`                       |
| Added    | `apps/es-trading-journal/docs/phase-07/README.md`                              |
| Added    | `apps/es-trading-journal/docs/phase-07/SOURCE_CAPABILITY_AUDIT.md`             |
| Added    | `apps/es-trading-journal/domain/integration/reconcile.ts`                      |
| Added    | `apps/es-trading-journal/domain/integration/redact.ts`                         |
| Added    | `apps/es-trading-journal/domain/integration/types.ts`                          |
| Added    | `apps/es-trading-journal/electron/integration-handlers.ts`                     |
| Modified | `apps/es-trading-journal/electron/main.ts`                                     |
| Modified | `apps/es-trading-journal/electron/preload.ts`                                  |
| Modified | `apps/es-trading-journal/src/features/integration/IntegrationScreen.tsx`       |
| Modified | `apps/es-trading-journal/src/i18n/locales/en.ts`                               |
| Modified | `apps/es-trading-journal/src/i18n/locales/fa.ts`                               |
| Modified | `apps/es-trading-journal/src/services/preview-bridge.ts`                       |
| Added    | `apps/es-trading-journal/src/services/preview-integration.ts`                  |
| Modified | `apps/es-trading-journal/src/services/preview-trades.ts`                       |
| Modified | `apps/es-trading-journal/src/shared/constants.ts`                              |
| Added    | `apps/es-trading-journal/src/shared/integration-schemas.ts`                    |
| Added    | `apps/es-trading-journal/src/shared/integration-types.ts`                      |
| Modified | `apps/es-trading-journal/src/shared/ipc-channels.ts`                           |
| Modified | `apps/es-trading-journal/src/shared/ipc.ts`                                    |
| Added    | `apps/es-trading-journal/tests/fixtures/mt5-events.ts`                         |
| Modified | `apps/es-trading-journal/tests/integration/data-management.test.ts`            |
| Modified | `apps/es-trading-journal/tests/integration/database.test.ts`                   |
| Added    | `apps/es-trading-journal/tests/integration/integration-service.test.ts`        |
| Added    | `apps/es-trading-journal/tests/integration/integration-ui.test.tsx`            |
| Modified | `apps/es-trading-journal/tests/setup.ts`                                       |
| Added    | `apps/es-trading-journal/tests/unit/integration-reconcile.test.ts`             |
