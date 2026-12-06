# Failure-mode and safety report

## 1. Offline and restart behaviour

| Situation                          | Behaviour                                                                                                                              | Evidence                                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Journal is closed                  | No process reads the outbox. The EA continues trading.                                                                                 | The journal has no control channel to MT5; the EA-side design is append-only and non-blocking.                        |
| Journal restarts                   | The outbox byte offset is stored in `integration_outbox_files`. Only new complete lines are read.                                      | `runScan` resumes at `last_offset`; the integration-service test covers repeated scans.                               |
| Historical records are added later | The Backfill action scans unread JSONL records from the same outbox and records a `backfill` run.                                      | `backfill()` delegates to `runScan('backfill')`; the integration-service test asserts the run mode and applied event. |
| Outbox folder is missing           | The source becomes `offline` and scan raises `INTEGRATION_OUTBOX_UNAVAILABLE`. Manual journaling still works.                          | `runScan` path; integration UI shows the error.                                                                       |
| EA is stopped                      | No new lines arrive. The journal keeps its last imported data.                                                                         | File polling only.                                                                                                    |
| EA restarts and replays history    | Duplicate `event_id` values are recorded once and counted as duplicates.                                                               | `insertEvent` duplicate check; test writes the same line twice.                                                       |
| Partial line at the end of a file  | Only complete newline-terminated lines are processed; the offset stays before the partial line.                                        | `lastNewline` logic in `runScan`.                                                                                     |
| File shrinks or is replaced        | If the stored offset is greater than the file size, the offset resets to 0 and the file is re-read; event IDs prevent double counting. | `if (offset > stats.size) offset = 0`.                                                                                |

## 2. Duplicate, late, and out-of-order events

| Case                                                           | Behaviour                                                                                                                                                       |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same `event_id` emitted twice                                  | The second insert is a duplicate; it is not applied twice.                                                                                                      |
| Same deal ticket with a lower `revision`                       | Marked stale and not applied.                                                                                                                                   |
| Same deal ticket with the same `revision` and different values | Marked conflict; not applied. The raw event remains for diagnosis.                                                                                              |
| Exit arrives before entry                                      | The exit is stored, the position stays `draft`, and the position is recomputed when the entry arrives. The final result is the same as chronological order.     |
| Late correction                                                | The higher revision replaces the old deal and the position is recomputed from the complete deal set.                                                            |
| Partial close                                                  | Each `out` deal is a separate execution. The position becomes `partially_closed` until closed volume equals opened volume.                                      |
| Over-close                                                     | Reported as `OVER_CLOSED`; the journal does not clamp or invent a quantity.                                                                                     |
| Close deal missing                                             | If a later position snapshot reports more closed volume than the stored deals, reconcile reports a missing close deal instead of silently closing the position. |
| Missing commission, fee, or swap                               | The value stays `null`; net P/L becomes `null` rather than a guessed zero.                                                                                      |
| Missing broker profit                                          | The price-derived profit is used only when the instrument specification is present; otherwise the issue is reported.                                            |
| Broker profit differs from price-derived profit                | The broker profit is kept and a `PROFIT_PRICE_MISMATCH` issue is recorded.                                                                                      |

## 3. Instrument and dataset separation

- The adapter is registered as `mt5_riskpilot` and the source platform is `MetaTrader5`.
- An MT5 symbol must be mapped explicitly to a journal instrument.
- Mapping to `futures` is rejected with `INTEGRATION_UNSUPPORTED_INSTRUMENT`.
- Mapping to an instrument whose quantity unit is not `lot` is rejected.
- The event's `asset_class` must equal the mapped instrument's asset class.
- The journal never labels an MT5 CFD event as CME ES Futures or order-flow data.

## 4. Read-only boundary

There is no journal-to-EA or journal-to-MT5 command path:

- No order-send, SL/TP-change, risk-setting, or trade-control IPC channel exists.
- The integration bridge exposes status, configuration, mappings, scan, reconcile, retry,
  event listing, and open-folder only.
- The EA-side design is append-only. The journal only reads files.
- The integration does not open a network listener. No `0.0.0.0`, LAN, or cloud relay is
  used.
- The journal does not change RiskPilot trading logic.

## 5. Credentials and logging

- The event contract has no credential fields.
- A payload with a credential-like key (`password`, `passwd`, `secret`, `token`,
  `api_key`, `private_key`, `credential`, `authorization`, `bearer`, `login`,
  `account_number`, `server_password`) is rejected before storage.
- Structured integration logs are redacted with `redactSecrets`; string values and
  credential-like URLs are redacted with `redactText`.
- The log file is written with mode `0600`.
- Account passwords, server passwords, investor passwords, API secrets, and raw
  authentication tokens are never stored in journal records, raw payloads, exports, or
  logs.

## 6. Manual-only journal workflows

The integration is disabled by default. The journal's manual trade, preparation, review,
analytics, evidence, and data-management paths do not depend on MT5, the EA, or the
outbox. The integration test `stays disabled and keeps manual account access when the
integration is off` verifies that the source is disabled, scan is rejected, and account
and instrument access still works.

## 7. Known limitations

1. **EA-side emitter is not implemented.** The RiskPilot MQL5 source is absent from this
   repository. The contract is implemented and tested on the journal side only.
2. **No live MT5 validation.** All tests use synthetic payloads. The owner must validate
   the EA fields, time conversion, revision counter, and broker cost reporting on the
   target MT5 build.
3. **Backfill is file-based.** The UI exposes a Backfill action, but it reads historical
   JSONL records from the outbox; it does not query MT5 history directly. The EA must
   write the historical records.
4. **No automatic file rotation policy in the journal.** The EA owns rotation. The journal
   handles multiple `.jsonl` files and byte offsets.
5. **No netting reversal support.** `DEAL_ENTRY_INOUT` is rejected. Hedging accounts are
   the expected mode for this phase.
6. **No futures order-flow inference.** MT5 CFD data cannot supply CME Footprint/DOM.
7. **No automatic correction detection.** The EA must increment `revision` and emit
   `deal.corrected` when it changes a previously emitted deal.
8. **Missing-event detection is snapshot-limited.** A missing close deal is detected when a
   later position snapshot reports more closed volume than the stored deals. A completely
   absent position cannot be detected without an account snapshot.
9. **Imported trading date is derived from the UTC event date.** A session-aware trading
   date rule is deferred until the owner confirms the session boundary.
