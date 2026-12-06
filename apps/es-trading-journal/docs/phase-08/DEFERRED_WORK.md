# Deferred work and explicit exclusions

Phase 8 does not implement new product features or future integrations. The following items
are outside this release and require separate owner authorization.

## 1. Explicitly excluded from this release

| Item                                                      | Status      | Reason                                                       |
| --------------------------------------------------------- | ----------- | ------------------------------------------------------------ |
| NinjaTrader / NT8 / Rithmic integration                   | Not started | Owner has not authorized a NinjaTrader phase.                |
| NinjaTrader API research or speculative adapter           | Not started | Do not build an empty or speculative connector.              |
| Order routing, copy trading, signal generation            | Excluded    | The journal is not a trading bot or control panel.           |
| Live trading control, SL/TP changes, risk-setting IPC     | Excluded    | The MT5 integration is read-only.                            |
| CME order-flow inference from MT5 CFD data                | Excluded    | Data provenance would be false.                              |
| Browser `localStorage` as production persistence          | Excluded    | SQLite and managed files are the production store.           |
| Storing broker/account passwords, API secrets, raw tokens | Excluded    | Never stored in records, exports, or logs.                   |
| New entry, stop, daily-loss, trade-count, or sizing rules | Excluded    | Owner-defined trading rules are not invented by engineering. |
| Metric definition changes                                 | Excluded    | Phase 5 definitions are frozen for this release.             |
| Database semantic changes or a new migration              | Excluded    | Phase 8 is hardening only; schema remains 5.                 |

## 2. Deferred until owner input or target environment

| Item                                                         | Prerequisite                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| EA-side MT5 emitter                                          | Owner's current RiskPilot `.mq5`/`.mqh` source and a target MT5 build |
| Live MT5 terminal validation                                 | MT5 terminal, broker demo account, and real outbox payloads           |
| MT5 server-time-to-UTC validation in the EA                  | EA source and broker server timezone evidence                         |
| Netting-account reversal (`DEAL_ENTRY_INOUT`)                | Real broker payloads and a defined reconciliation rule                |
| Windows NSIS installer build and install/update/uninstall QA | Windows x64 build host or Windows CI runner                           |
| Windows ACL verification                                     | Target Windows image                                                  |
| Code signing and SmartScreen reputation                      | Owner's code-signing certificate                                      |
| Disk-full and abrupt-power-loss fault injection              | Fault-injection harness or VM with controlled storage                 |
| Evidence-heavy performance and multi-hour soak test          | Large evidence corpus and a Windows test machine                      |
| Optional encryption at rest                                  | Product decision and key-management design                            |
| Auto-update channel                                          | Distribution and signing decision                                     |
| Cloud sync or multi-device access                            | Product decision; would change the local-first boundary               |
| Additional analytics, dashboards, or predictive models       | Separate phase with approved metric definitions                       |

## 3. Next-phase prerequisite

Before any future integration phase:

1. Start from the merged Phase 8 branch on `main`.
2. Keep schema `5` and backup format `1.0` unless a new additive migration is approved.
3. Reuse the source-agnostic integration boundary; do not couple the domain to a vendor API.
4. Keep ES Futures and CFD datasets separate and preserve provenance.
5. Run the Phase 8 Windows release checklist before adding new scope.
6. For NinjaTrader/Rithmic, wait for an explicit owner-authorized phase prompt.

## 4. Release position

The release is useful in full offline/manual-only mode. MT5 remains optional and
read-only. No claim is made that live MT5, NinjaTrader, or Rithmic integration is complete
or validated.
