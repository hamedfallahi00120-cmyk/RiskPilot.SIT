# MT5 / RiskPilot event contract

Status: **journal-side contract implemented and tested**. The EA-side emitter is not
implemented because the current RiskPilot MQL5 source was not available in this
repository. Treat this as the contract the EA must emit, not as a claim about what the
current EA already emits.

## 1. Transport

- One JSON object per line (JSONL), UTF-8, newline-terminated.
- File location: a local folder selected in the integration screen. The default is
  `<journal data root>/integration/outbox`.
- The journal scans `.jsonl` files in that folder every 60 seconds while enabled, and on
  the manual **Scan now** action.
- The journal never listens on a network port for this integration.
- The EA must not perform blocking network work on a trade-management path. File append
  failures must not stop trading.

## 2. Envelope

| Field                 | Required    | Type           | Notes                                                                                               |
| --------------------- | ----------- | -------------- | --------------------------------------------------------------------------------------------------- |
| `schema_version`      | yes         | string         | `mt5-riskpilot/1.x`. The journal accepts the `1.` major line.                                       |
| `event_id`            | yes         | string         | Stable emission ID. 8–200 chars from `A-Z a-z 0-9 . _ : -`. A retry of the same emission reuses it. |
| `event_type`          | yes         | enum           | See event types below.                                                                              |
| `source`              | yes         | literal        | `MetaTrader5`.                                                                                      |
| `ea_name`             | yes         | string         | For example `RiskPilot`.                                                                            |
| `ea_version`          | yes         | string         | EA version/build identifier.                                                                        |
| `occurred_at`         | yes         | ISO-8601       | Event time in UTC, ending in `Z`.                                                                   |
| `idempotency_key`     | yes         | string         | Stable logical identity. Recommended: `broker / server / account_alias / deal_ticket / revision`.   |
| `revision`            | no          | integer ≥ 0    | Default `0`. Highest revision wins for the same external deal.                                      |
| `supersedes_event_id` | no          | string or null | The event this correction replaces.                                                                 |
| `account`             | yes         | object         | `broker`, `server`, `account_alias`, `currency` (3 letters).                                        |
| `instrument`          | yes         | object         | `symbol`, `asset_class`, `currency` (3 letters).                                                    |
| `deal`                | conditional | object or null | Required for `deal.*` events.                                                                       |
| `position`            | conditional | object or null | Required for `position.*` events. Also allowed on deal events for stop context.                     |
| `order`               | conditional | object or null | Required for `order.*` events.                                                                      |

The journal rejects unknown credential-like keys anywhere in the payload before storing
it. Do not include broker passwords, server passwords, investor passwords, API tokens, or
the account login.

## 3. Event types

| Value                     | Meaning                                                       |
| ------------------------- | ------------------------------------------------------------- |
| `deal.executed`           | A new deal was added to MT5 history.                          |
| `deal.corrected`          | A previously emitted deal is corrected. Increment `revision`. |
| `position.opened`         | A position snapshot after opening.                            |
| `position.modified`       | A position snapshot after SL/TP or other modification.        |
| `position.partial_closed` | A position snapshot after a partial close.                    |
| `position.closed`         | A position snapshot after full close.                         |
| `order.created`           | An order snapshot after creation.                             |
| `order.updated`           | An order snapshot after update.                               |
| `order.cancelled`         | An order snapshot after cancellation.                         |
| `account.snapshot`        | Account-level metadata snapshot; no position change.          |

## 4. Deal object

| Field             | Required | Type                  | Notes                                                           |
| ----------------- | -------- | --------------------- | --------------------------------------------------------------- |
| `ticket`          | yes      | string                | MT5 `DEAL_TICKET`. Stored as the external deal ID.              |
| `order_ticket`    | no       | string/number/null    | MT5 `DEAL_ORDER`.                                               |
| `position_ticket` | yes      | string                | MT5 `DEAL_POSITION_ID`. Stored as the external position ID.     |
| `symbol`          | yes      | string                | Must equal `instrument.symbol`.                                 |
| `type`            | yes      | `buy`/`sell`          | MT5 `DEAL_TYPE`.                                                |
| `entry`           | yes      | enum                  | `in`, `out`, `inout`, `out_by`, `unknown`. `inout` is rejected. |
| `volume`          | yes      | decimal string/number | Lots. Converted to micros: `0.10` → `100000`.                   |
| `price`           | yes      | decimal string/number | Converted to micros: `6000.0` → `6000000000`.                   |
| `commission`      | no       | decimal or null       | MT5 `DEAL_COMMISSION`. Signed raw value; see 4.1.               |
| `fee`             | no       | decimal or null       | MT5 `DEAL_FEE`. Signed raw value; see 4.1.                      |
| `swap`            | no       | decimal or null       | MT5 `DEAL_SWAP`. Signed; passed through unchanged.              |
| `profit`          | no       | decimal or null       | Broker realized profit for this closing deal. Signed.           |
| `occurred_at`     | no       | ISO-8601              | Defaults to the envelope `occurred_at`.                         |
| `comment`         | no       | string/null           | Stored in provenance only.                                      |

Every decimal field accepts at most 6 significant decimal places because the journal stores
micros. Trailing zeros do not add precision. A value that needs more precision is rejected with
`UNSUPPORTED_DECIMAL_SCALE`; it is never rounded or truncated.

### 4.1 Cost sign convention

MT5 reports `commission` and `fee` with the broker's sign convention:

- A **negative** raw value is a **charge**. The broker deducts it from the account.
- A **positive** raw value is a **rebate or credit**.

The journal's internal cost convention, which the manual journal also uses, is the opposite:

- A **positive** internal commission or fee is an **expense**.
- A **negative** internal commission or fee is a **rebate or credit**.

The journal negates `commission` and `fee` exactly once when it parses the wire payload.
`-2.0` on the wire becomes `+2.0` internally (an expense) and `+0.5` on the wire becomes
`-0.5` internally (a rebate). It never uses `Math.abs()`, because that would silently turn a
rebate into an expense. `swap` is already signed the same way on the wire and internally, so
it passes through unchanged. `profit` is broker realized P/L and is also signed on both
sides.

Net P/L is `gross P/L − commission − fee + swap` using the normalized internal values. A
positive expense is subtracted; a negative rebate is added. Normalization happens only at the
wire boundary, so the value is never negated or subtracted twice.

The current journal schema stores commission and fee as non-negative expenses. A raw MT5
rebate therefore normalizes to a negative internal cost that this schema cannot persist. Such
an event is rejected with `UNSUPPORTED_REBATE_COST` rather than being silently converted to an
expense. Supporting persisted rebates requires a separate schema decision.

## 5. Position snapshot object

| Field                  | Required | Type                                    | Notes                                                     |
| ---------------------- | -------- | --------------------------------------- | --------------------------------------------------------- |
| `external_position_id` | yes      | string                                  | MT5 `POSITION_IDENTIFIER` / `DEAL_POSITION_ID`.           |
| `side`                 | no       | `long`/`short`/null                     | Used when no deal can infer the side.                     |
| `status`               | no       | `open`/`partially_closed`/`closed`/null | A snapshot status only; deal-derived status is preferred. |
| `volume_initial`       | no       | decimal                                 | Initial volume in lots.                                   |
| `volume_current`       | no       | decimal                                 | Current open volume in lots.                              |
| `volume_closed`        | no       | decimal                                 | Closed volume in lots.                                    |
| `entry_price`          | no       | decimal                                 | Average entry price.                                      |
| `exit_price`           | no       | decimal                                 | Average exit price.                                       |
| `sl`                   | no       | decimal                                 | Stop loss.                                                |
| `tp`                   | no       | decimal                                 | Take profit.                                              |
| `realized_pnl`         | no       | decimal                                 | Broker realized P/L. Signed.                              |
| `commission`           | no       | decimal                                 | Position-level commission. Signed raw value; see 4.1.     |
| `fee`                  | no       | decimal                                 | Position-level fee. Signed raw value; see 4.1.            |
| `swap`                 | no       | decimal                                 | Position-level swap. Signed; passed through unchanged.    |
| `occurred_at`          | no       | ISO-8601                                | Defaults to the envelope `occurred_at`.                   |

## 6. Order snapshot object

| Field             | Required | Type                                         | Notes                                                  |
| ----------------- | -------- | -------------------------------------------- | ------------------------------------------------------ |
| `ticket`          | yes      | string                                       | MT5 `ORDER_TICKET`.                                    |
| `position_ticket` | no       | string/number/null                           | MT5 `ORDER_POSITION_ID`.                               |
| `symbol`          | yes      | string                                       | Must equal `instrument.symbol`.                        |
| `type`            | yes      | `market`/`limit`/`stop`/`stop_limit`/`other` | Normalized order type.                                 |
| `source_state`    | yes      | string                                       | Raw MT5 order state, for example `ORDER_STATE_FILLED`. |
| `side`            | yes      | `buy`/`sell`                                 | Order side.                                            |
| `volume_initial`  | yes      | decimal                                      | Initial volume.                                        |
| `volume_current`  | no       | decimal                                      | Current volume.                                        |
| `price`           | no       | decimal                                      | Requested/open price.                                  |
| `sl`              | no       | decimal                                      | Stop loss.                                             |
| `tp`              | no       | decimal                                      | Take profit.                                           |
| `submitted_at`    | no       | ISO-8601                                     | Order setup time.                                      |

Order `sl`, `tp`, and `volume_current` are preserved in the immutable raw payload but are
not written to the Phase 0 order row, which has no SL/TP or current-volume columns. The
position stop is taken from position/deal context, not from an order row. `price` is
stored as the limit or stop price according to `type`; a market order price is retained
only in the raw payload. `stop_limit` orders are rejected because the current contract
carries one price, not separate trigger and limit prices.

## 7. Identity and revision rules

1. **Internal vs external identity.** The journal assigns an internal UUID to every event
   row, position, order, deal, and execution. MT5 tickets are stored in external columns.
   The journal never uses an MT5 ticket as a primary key.
2. **Event identity.** `event_id` is unique per emission. A transport retry reuses the
   same `event_id`; the journal records it once and counts the retry as a duplicate.
3. **Deal revision.** `revision` is scoped to the external deal ticket. The highest
   revision wins. A lower revision is stale and is not applied. The same revision with
   different values is a conflict and is not applied.
4. **Ordering.** Arrival order is not trusted. Positions are recomputed from the complete
   deal set sorted by `occurred_at`, then `revision`, then deal ticket. A late or
   out-of-order event therefore converges to the same result.
5. **Partial closes.** Each `out` deal is a separate deal. The position closes only when
   closed volume equals opened volume. Over-closing is reported as an issue, not silently
   clamped.
6. **Corrections.** Emit `deal.corrected` with the same `deal.ticket`, a higher `revision`,
   and the corrected values. Do not emit a second deal with a new ticket for the same
   execution.
7. **Provenance.** The raw JSON line is stored in `ea_events.raw_payload_json` and the
   event processing row keeps the applied entity type and ID. The source version, broker,
   server, account alias, symbol, asset class, event time, and receive time are stored
   separately.

## 8. Examples

### 8.1 Entry deal

```json
{
  "schema_version": "mt5-riskpilot/1.0",
  "event_id": "9f4c2c6e-7a10-4a2e-9b2a-2f7f0b7c1d22",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "ea_name": "RiskPilot",
  "ea_version": "2.0.0",
  "occurred_at": "2026-12-05T08:30:00.000Z",
  "idempotency_key": "BrokerName|BrokerServer|RiskPilot-Account|1001|0",
  "revision": 0,
  "account": {
    "broker": "BrokerName",
    "server": "BrokerServer",
    "account_alias": "RiskPilot-Account",
    "currency": "USD"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "1001",
    "order_ticket": "9001",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "buy",
    "entry": "in",
    "volume": "1.0",
    "price": "6000.0",
    "commission": "-2.0",
    "fee": "-1.0",
    "swap": "0.0",
    "profit": "0.0",
    "occurred_at": "2026-12-05T08:30:00.000Z"
  },
  "position": {
    "external_position_id": "7001",
    "side": "long",
    "status": "open",
    "volume_initial": "1.0",
    "volume_current": "1.0",
    "volume_closed": "0.0",
    "entry_price": "6000.0",
    "sl": "5990.0"
  }
}
```

### 8.2 Partial close

```json
{
  "schema_version": "mt5-riskpilot/1.0",
  "event_id": "a3f7b0d1-6b7e-4f1a-9c1a-0e8a1d2c3b44",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "ea_name": "RiskPilot",
  "ea_version": "2.0.0",
  "occurred_at": "2026-12-05T09:00:00.000Z",
  "idempotency_key": "BrokerName|BrokerServer|RiskPilot-Account|1002|0",
  "revision": 0,
  "account": {
    "broker": "BrokerName",
    "server": "BrokerServer",
    "account_alias": "RiskPilot-Account",
    "currency": "USD"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "1002",
    "order_ticket": "9002",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "0.4",
    "price": "6010.0",
    "commission": "-1.0",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "400.0",
    "occurred_at": "2026-12-05T09:00:00.000Z"
  },
  "position": {
    "external_position_id": "7001",
    "side": "long",
    "status": "partially_closed",
    "volume_initial": "1.0",
    "volume_current": "0.6",
    "volume_closed": "0.4",
    "entry_price": "6000.0",
    "exit_price": "6010.0",
    "sl": "5990.0"
  }
}
```

### 8.3 Correction

The same `ticket` with a higher revision. The old revision is never applied again.

```json
{
  "schema_version": "mt5-riskpilot/1.0",
  "event_id": "c6d8e9f0-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
  "event_type": "deal.corrected",
  "source": "MetaTrader5",
  "ea_name": "RiskPilot",
  "ea_version": "2.0.0",
  "occurred_at": "2026-12-05T09:05:00.000Z",
  "idempotency_key": "BrokerName|BrokerServer|RiskPilot-Account|1002|1",
  "revision": 1,
  "supersedes_event_id": "a3f7b0d1-6b7e-4f1a-9c1a-0e8a1d2c3b44",
  "account": {
    "broker": "BrokerName",
    "server": "BrokerServer",
    "account_alias": "RiskPilot-Account",
    "currency": "USD"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "1002",
    "order_ticket": "9002",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "0.4",
    "price": "6021.0",
    "commission": "-1.0",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "840.0",
    "occurred_at": "2026-12-05T09:00:00.000Z"
  }
}
```

## 9. Rejection codes

| Code                                                     | Meaning                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `UNSUPPORTED_SCHEMA_VERSION`                             | Not the `mt5-riskpilot/1.` line.                                                                                                |
| `UNMAPPED_ACCOUNT`                                       | The broker/server/account alias has no explicit mapping.                                                                        |
| `ACCOUNT_NOT_FOUND` / `DEMO_ACCOUNT`                     | The mapped account is missing or is a demo account.                                                                             |
| `ACCOUNT_CURRENCY_MISMATCH`                              | Account currency differs from the event account currency.                                                                       |
| `UNMAPPED_INSTRUMENT`                                    | The MT5 symbol has no explicit mapping.                                                                                         |
| `INSTRUMENT_NOT_FOUND` / `ASSET_CLASS_MISMATCH`          | The mapped instrument is missing or has a different asset class.                                                                |
| `FUTURES_SOURCE_MISMATCH`                                | An MT5 event was mapped to a futures instrument.                                                                                |
| `UNSUPPORTED_QUANTITY_UNIT`                              | The mapped instrument is not measured in lots.                                                                                  |
| `INSTRUMENT_CURRENCY_MISMATCH`                           | Instrument currency differs from the event instrument currency.                                                                 |
| `UNSUPPORTED_REVERSAL`                                   | `DEAL_ENTRY_INOUT` netting reversal.                                                                                            |
| `UNSUPPORTED_DEAL_ENTRY`                                 | `unknown` entry type.                                                                                                           |
| `INVALID_DEAL`                                           | Non-positive volume or price.                                                                                                   |
| `UNSUPPORTED_REBATE_COST`                                | A raw positive commission/fee (a rebate) normalizes to a negative internal cost that the non-negative cost schema cannot store. |
| `POSITION_SIDE_UNKNOWN`                                  | Side could not be inferred.                                                                                                     |
| `EVENT_IDENTITY_CONFLICT`                                | The same event ID was reused with a different payload.                                                                          |
| `DEAL_REVISION_CONFLICT` / `EXECUTION_REVISION_CONFLICT` | The same revision arrived with different values.                                                                                |
| `UNSUPPORTED_EVENT_TYPE`                                 | Event type not handled.                                                                                                         |
| Credential-like field                                    | The raw payload contains a key such as `password`, `token`, `secret`, or `authorization`; it is rejected before storage.        |
