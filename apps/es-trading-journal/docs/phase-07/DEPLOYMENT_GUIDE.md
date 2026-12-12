# Local deployment and setup guide

## 1. Prerequisites

- Node.js and npm for the journal application.
- A local MetaTrader 5 terminal for the future EA emitter. MT5 is not required to use the
  journal.
- The owner's current RiskPilot `.mq5` source is required before the EA-side emitter can
  be implemented and verified. It is not in this repository.

## 2. Build and run the journal

```bash
cd apps/es-trading-journal
npm install
npm run rebuild:native
npm run dev
```

Production build and local desktop package:

```bash
npm run build
npm run dist
```

The SQLite database, evidence files, logs, and default outbox live under the journal data
root. Integration logs are written as JSONL to `<data root>/logs/integration.log` with
mode `0600`. The active log rotates at 2 MiB and keeps up to five archives
(`integration.log.1` … `integration.log.5`), so log storage stays bounded. Rejected payload
quarantine files are under `<data root>/integration/quarantine/<source id>/`. On Windows
this is typically under `%LOCALAPPDATA%`; the exact path is shown in the app's local
workspace card.

## 3. Choose the outbox folder

1. Open **Architecture & EA Integration** in the left navigation.
2. Set **Outbox folder** to a local folder. The default is
   `<journal data root>/integration/outbox`.
3. Enable the integration and save.

If MT5 and the journal run on the same Windows machine, point the journal at the MT5
Common Files folder that the EA will write to, for example:

```text
%APPDATA%\MetaQuotes\Terminal\Common\Files\RiskPilotJournal
```

Do not use a network share or a LAN path. The journal does not open a port.

## 4. Create the journal account and instrument

The MT5 account and symbol must be mapped explicitly before any event is applied.

1. Create a non-demo account whose broker, server, and currency match the MT5 account.
   Use a stable `accountAlias` that the EA will emit.
2. Create an instrument for the MT5 symbol. For an index CFD:
   - `assetClass`: `index_cfd`
   - `quantityUnit`: `lot`
   - currency: the instrument currency
   - specification: tick size, tick value, contract multiplier, minimum volume, volume
     step
3. Do not map the MT5 source to an ES Futures instrument. The journal rejects that
   mapping so CFD and CME futures datasets stay separate.

## 5. Map the account and symbol

1. Run **Scan now** once. Unmapped accounts and instruments appear in the mapping tables.
2. Select the journal account for the MT5 account alias and choose **Map**.
3. Select the journal instrument for the MT5 symbol and choose **Map**.
4. Run **Retry rejected events** (or **Reconcile**) so the previously rejected event is
   reprocessed against the new mappings. A plain **Scan now** only reads new lines.

Mappings are persisted in `integration_account_maps` and
`integration_instrument_maps`. Removing a mapping does not delete imported positions.

## 6. EA-side outbox requirements (blocked until source is available)

The EA must append one JSON line per event to a file under the chosen folder. A minimal
safe design:

- Use a bounded in-memory queue filled from `OnTradeTransaction` (`DEAL_ADD`).
- Flush from `OnTimer` or another low-frequency path, never from the trade-management
  callback.
- Rotate by size or day, for example `riskpilot-YYYYMMDD.jsonl`.
- Write UTF-8 with a trailing newline.
- Assign `event_id` and a monotonic `revision` per external deal ticket.
- Convert server time to UTC.
- Never write passwords, investor passwords, tokens, or the account login.
- If the append fails, keep trading. Telemetry loss must not block execution or risk
  management.

The exact change must be reviewed against the owner's current EA source before it is
merged. This phase does not modify RiskPilot trading logic.

## 7. Daily operation

- Leave the journal running if automatic polling is wanted. It scans every 60 seconds
  while enabled.
- Use **Scan now** after a known EA flush.
- Use **Backfill from outbox** to read unread historical JSONL records that the EA wrote
  to the same folder.
- Use **Reconcile** to recompute imported positions from the stored deal set and retry
  rejected events.
- Use **Retry rejected** after fixing a mapping.
- Use **Open outbox** to inspect the folder.

## 8. Verification without MT5

The repository includes synthetic fixtures and tests. They are clearly separate from live
platform validation:

```bash
npx vitest run tests/integration/integration-service.test.ts
npx vitest run tests/unit/integration-reconcile.test.ts
npx vitest run tests/integration/integration-ui.test.tsx
```

These tests cover entry, partial close, final close, duplicate event, repeated scan,
late/out-of-order exit, correction, unmapped account, futures mapping rejection, disabled
mode, credential-like field rejection, and the UI flow.

## 9. Failure recovery

| Symptom                                            | Action                                                                                                                 |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Source status is `Offline`                         | Check that the outbox folder exists and is readable. Save the configuration again.                                     |
| Event is `rejected` with `UNMAPPED_ACCOUNT`        | Map the broker/server/alias to a non-demo journal account. Retry rejected.                                             |
| Event is `rejected` with `UNMAPPED_INSTRUMENT`     | Create or map an index CFD/forex/equity instrument measured in lots. Retry rejected.                                   |
| Event is `rejected` with `FUTURES_SOURCE_MISMATCH` | Do not map MT5 to ES. Create a separate CFD instrument.                                                                |
| Event is `failed` with a revision conflict         | The EA emitted the same revision with different values. Fix the EA revision counter; do not edit the raw payload.      |
| Position shows `OVER_CLOSED`                       | The deal set closes more than it opened. Inspect the raw events; the journal does not clamp the value.                 |
| Outbox file is partially written                   | The journal only reads complete newline-terminated lines and keeps the last byte offset. The next scan reads the rest. |
| Journal was offline                                | Start it and scan. The outbox is append-only and the byte offset resumes; duplicate event IDs are ignored.             |
| EA restarted                                       | Start it and let it backfill history. Duplicate event IDs are ignored; corrected deals use a higher revision.          |

## 10. Security checklist

- No broker password, server password, investor password, API token, or account login is
  stored in journal records, raw payloads, exports, or logs.
- The integration has no network listener and no LAN binding.
- The bridge is Electron IPC only; the renderer cannot call MT5 or the EA.
- The integration has no order-send, SL/TP-change, or risk-setting IPC channel.
- Logs are written with mode `0600` and redact credential-like values.
