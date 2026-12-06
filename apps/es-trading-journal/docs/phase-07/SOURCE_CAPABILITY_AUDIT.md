# Source and API capability audit

## 1. Repository inspection result

The repository does not contain the RiskPilot MQL5 EA source. A search for `.mq5`, `.mqh`,
and RiskPilot source files found only the Python package under `src/riskpilot/`, the
product videos, and the journal application. The Python package is not an MT5 Expert
Advisor and cannot be used as evidence of EA event behaviour.

This means the following are **not verified** against the owner's current EA:

- the exact `OnTradeTransaction` handlers and the fields the EA currently reads;
- whether the EA already writes any file, log, or telemetry record;
- the EA's current version string, symbol naming, and account aliases;
- whether the EA runs on a netting or hedging account;
- the broker's commission, fee, and swap reporting pattern.

The journal-side adapter and contract are implemented and tested with synthetic payloads.
The EA-side emitter is **blocked** until the owner supplies the current `.mq5` source (or
the relevant `OnTradeTransaction` / history code) and confirms the target MT5 build.

## 2. Documented MT5 capabilities used by the contract (not live-verified)

MT5's documented MQL5 API provides the following read-only data. The adapter does not
require any undocumented API.

| Capability            | MQL5 source                                                                                                                                                                                                           | Read-only? | Journal use                                                             | Limitation                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Deal execution        | `OnTradeTransaction` with `TRADE_TRANSACTION_DEAL_ADD`, or `HistorySelect` + `HistoryDealGetTicket`                                                                                                                   | Yes        | Entry, partial close, final close, commission, fee, swap, broker profit | The EA must assign a monotonic `revision`; MT5 has no deal revision field. A reconnect can replay history. |
| Deal identity         | `DEAL_TICKET`, `DEAL_ORDER`, `DEAL_POSITION_ID`                                                                                                                                                                       | Yes        | External deal/order/position identifiers                                | Tickets are server-scoped; the journal stores them separately from internal UUIDs.                         |
| Deal side and entry   | `DEAL_TYPE`, `DEAL_ENTRY`                                                                                                                                                                                             | Yes        | `buy`/`sell`, `in`/`out`/`out_by`/`inout`/`unknown`                     | `DEAL_ENTRY_INOUT` is a netting reversal and is rejected by this phase.                                    |
| Deal volume and price | `DEAL_VOLUME`, `DEAL_PRICE`                                                                                                                                                                                           | Yes        | Position aggregation                                                    | Partial fills create separate deals; the contract accepts each deal.                                       |
| Deal costs            | `DEAL_COMMISSION`, `DEAL_FEE`, `DEAL_SWAP`, `DEAL_PROFIT`                                                                                                                                                             | Yes        | Net P/L and provenance                                                  | Some brokers post commission or swap separately; a missing value stays `null`, not zero.                   |
| Deal time             | `DEAL_TIME_MSC`                                                                                                                                                                                                       | Yes        | UTC event time and ordering                                             | MT5 server time must be converted to UTC by the EA; the journal stores UTC.                                |
| Open positions        | `PositionsTotal`, `PositionGetTicket`, `PositionSelectByTicket`                                                                                                                                                       | Yes        | Snapshot fallback and stop context                                      | A snapshot alone cannot prove partial-close history; deal events are preferred.                            |
| Position fields       | `POSITION_IDENTIFIER`, `POSITION_VOLUME`, `POSITION_PRICE_OPEN`, `POSITION_SL`, `POSITION_TP`, `POSITION_PROFIT`                                                                                                      | Yes        | Snapshot reconciliation                                                 | Netting and hedging modes expose different position semantics.                                             |
| Orders                | `OrdersTotal`, `OrderGetTicket`, `ORDER_TICKET`, `ORDER_POSITION_ID`, `ORDER_TYPE`, `ORDER_STATE`, `ORDER_VOLUME_INITIAL`, `ORDER_VOLUME_CURRENT`, `ORDER_PRICE_OPEN`, `ORDER_SL`, `ORDER_TP`, `ORDER_TIME_SETUP_MSC` | Yes        | Order context                                                           | Order state names are broker/build dependent; the contract keeps the raw `source_state` string.            |
| Account               | `AccountInfoString(ACCOUNT_CURRENCY)`, `AccountInfoString(ACCOUNT_SERVER)`, `AccountInfoInteger(ACCOUNT_LOGIN)`                                                                                                       | Yes        | Account identity and currency guard                                     | The journal stores broker/server/alias, not the login or any password.                                     |
| Symbol specification  | `SymbolInfoDouble(SYMBOL_TRADE_TICK_SIZE)`, `SYMBOL_TRADE_TICK_VALUE`, `SYMBOL_TRADE_CONTRACT_SIZE`, `SYMBOL_VOLUME_MIN`, `SYMBOL_VOLUME_STEP`                                                                        | Yes        | P/L and R calculation                                                   | The journal keeps its own instrument specification and requires an explicit symbol mapping.                |

## 3. Transport decision

| Option                        | Result       | Reason                                                                                                                                                                                        |
| ----------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MT5 Common Files JSONL outbox | **Selected** | No listener, no port, no LAN exposure, no token to protect. The EA appends a line; the journal polls a local folder. A blocked or restarted journal cannot block the EA.                      |
| Loopback HTTP / `WebRequest`  | Not selected | Requires a listener and an authentication mechanism, adds network work to the EA path, and is harder to keep non-blocking. It remains a future option only with a separately approved design. |
| Named pipe / shared memory    | Not selected | Platform-specific and not needed for the initial read-only path.                                                                                                                              |

The journal never opens a network listener for this integration. The default outbox is
under the journal data root; the owner may point it at the MT5 Common Files folder.

## 4. Required EA-side change (blocked, not implemented here)

A minimal, backward-compatible EA change would:

1. In `OnTradeTransaction`, when `trans.type == TRADE_TRANSACTION_DEAL_ADD`, copy the deal
   fields into a fixed-size local struct. Do not perform network or file I/O on the
   trade-management path.
2. Append one JSON line to a rotated file under `TERMINAL_COMMONDATA_PATH` / `Common\Files`
   from a low-frequency timer or a small queue flushed outside the trade callback.
3. Assign `event_id` (stable UUID or monotonic server-scoped ID) and a monotonic
   `revision` per external deal ticket.
4. Convert MT5 server time to UTC and emit ISO-8601 with `Z`.
5. Never write account passwords, server passwords, investor passwords, API tokens, or
   the account login.
6. Keep all existing trading and risk logic unchanged. If the file append fails, the EA
   must continue trading; telemetry loss is preferable to execution delay.

This change is not included because the EA source was not available in this repository.
The journal side is ready to consume the contract once the EA emitter is implemented and
verified on the owner's MT5 build.

## 5. Claims that are not made

- MT5 CFD data is not CME ES Futures data.
- An MT5 index CFD feed is not a source of CME Footprint, DOM, or order-flow data.
- A position snapshot is not treated as proof of every partial close.
- A missing commission, fee, or swap is not converted to zero.
- The adapter is not an order router, signal generator, copy trader, or live control
  panel.
