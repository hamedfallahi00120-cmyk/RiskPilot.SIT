# ES Trading Journal — user guide

This guide covers the local-first desktop journal. It does not describe trading rules. The
owner defines entries, stops, targets, daily limits, and setup criteria.

## 1. Install and first launch

1. Install the Windows package produced by `npm run dist` (see `PACKAGING.md`).
2. Start **ES Trading Journal**. No account, network connection, or MT5 terminal is needed.
3. On first launch the app creates its local data root and SQLite database. The path is
   shown in **Settings & Data → Local workspace**.
4. The app is usable offline. Fonts, translations, and assets are bundled.

The app stores data under the current Windows user profile. Do not move or edit
`journal.db` while the app is running.

## 2. Language, direction, and theme

Open **Settings & Data → Preferences**.

- **Language**: English (LTR) or Persian (RTL). The whole interface, including dialogs and
  charts, switches direction.
- **Theme**: System, Light, or Dark. System follows the operating-system theme and reacts
  when the OS theme changes while the app is open.
- **Timezone**: display timezone. Timestamps are stored in UTC and shown in the selected
  timezone.
- **Base currency**, **default instrument**, and **default session** set the starting values
  for new trades.

Numeric fields, prices, timestamps, IDs, and technical values stay left-to-right in the
Persian interface so they remain readable.

Use **Reset preferences** to return language, theme, timezone, currency, and defaults to
their initial values. This does not delete trades.

## 3. Accounts, instruments, and setup types

Open **Settings & Data → Catalog** (the catalog manager under Preferences).

1. Create an **account**. Use an alias, broker, server, and account currency. Do not enter a
   broker password, investor password, or API token. The journal never asks for them.
2. Create an **instrument**. Keep ES Futures and index CFDs as separate instruments:
   - ES Futures: `futures`, quantity unit `contract`, CME venue, tick size/value.
   - Index CFD: `index_cfd`, quantity unit `lot`, CFD broker venue.
3. Create **setup types** for your own playbook. The journal does not prescribe setups.
4. Version an instrument specification when tick size, tick value, or contract multiplier
   changes. Historical trades keep the specification version they used.

Archiving an account or instrument hides it from new trades but preserves history.

## 4. Daily preparation

Open **Daily Preparation**.

1. Record the session, market context, auction state, levels, and your plan.
2. Mark data you do not know as unknown. Do not enter a false zero or a guessed value.
3. Save the preparation before the session. It is linked to the trading date, not to a
   specific trade.

The preparation is your own narrative. It is not a signal generator and does not place
orders.

## 5. Journal a trade

Open **Trade Journal → New trade**.

1. Select account, instrument, session, and setup type.
2. Enter direction, planned entry, stop, target, and size. These are your decisions; the app
   does not calculate or enforce a trading rule.
3. Enter the actual entry and exit executions. A trade can have multiple entry and exit
   legs. Partial fills and partial exits are supported.
4. Add commission, fees, and swap when known. Leave them blank when unknown; blank is not
   the same as zero.
5. Write the thesis: market context, the meaningful location, participant behaviour, and
   the order-flow evidence you used.
6. Mark whether the trade followed your plan. Process adherence is separate from profit.
7. Save. The trade appears in the journal list and in analytics after it is closed.

Use **Edit**, **Archive**, and **Restore** from the trade row. Archiving is reversible and
does not delete executions or reviews.

### Demo data

The journal can seed clearly labelled demo records for evaluation. Demo records are marked
in the UI and in exports. Remove them before recording real trades. Never mix demo and real
records silently.

## 6. Review and psychology

Open **Trade Journal → Review** for a closed trade, or **Psychology** for aggregate patterns.

- Record what you saw, what you did, and what you would repeat.
- Score execution quality separately from the financial result.
- Record emotional state and distractions.
- The psychology screen counts only records that actually contain the field. Missing data
  is reported as missing, not as “No”.

## 7. Chart evidence

Open **Chart Evidence**.

1. Attach chart images to a trade or a daily preparation.
2. The journal computes a SHA-256 hash and stores the file under managed local storage.
3. Use **Open** to view the image. Missing files are reported; they are not silently ignored.
4. Deleting evidence is explicit. Backups include evidence files and hashes.

Do not attach screenshots that contain broker credentials, account numbers, or personal
data you do not want in a backup.

## 8. Performance analytics

Open **Performance Analytics**.

- Filter by date range, account, instrument, session, setup, direction, and demo/real data.
- Review net/gross P/L, win rate, profit factor, averages, expectancy, realized R, equity
  curve, drawdown, rule adherence, execution score, sample counts, and data issues.
- Read the sample size and coverage notes. A metric with too few observations is shown as
  insufficient, not as a confident result.
- ES Futures and index CFDs are separate datasets. Do not compare a CFD result with a CME
  futures result as if they were the same market.
- Order Flow is evidence you record. The journal does not infer CME order flow from an MT5
  CFD feed.

## 9. Backup and restore

Open **Data Management**.

### Create a backup

1. Choose **Create backup**.
2. The app writes a versioned archive with a manifest, the SQLite database, and evidence
   files.
3. The archive is written atomically with user-only permissions.
4. Store the archive on encrypted media or another protected location.

### Restore a backup

1. Choose **Restore** and select an archive.
2. The app validates the archive format, schema version, hashes, and evidence paths before
   changing anything.
3. A newer schema than the installed app is rejected. Update the app first.
4. An older supported schema is restored and then migrated on the next start.
5. If the app is interrupted during restore, the next start recovers the pending restore
   instead of opening a half-written database.

Back up before installing an update. Uninstalling keeps user data by default; see
`PACKAGING.md`.

### Export

- **JSON archival export** contains the database tables and a content hash.
- **CSV export** contains flat trade rows for spreadsheet use.
- Both exports are blocked if a record contains a credential-like field or free-text value.
- Exports do not include broker passwords or API tokens.

## 10. Optional read-only MT5 / RiskPilot integration

The integration is optional and read-only. The journal does not send orders, change stops,
or control MT5. It is disabled by default.

1. Open **Architecture & EA Integration**.
2. Set the **Outbox folder** to the local folder where the EA writes JSONL. Do not use a
   network share.
3. Enable the integration and save.
4. Create a journal account and an index CFD instrument measured in lots. Never map MT5 to
   an ES Futures instrument.
5. Run **Scan now**. Map the MT5 account alias and symbol in the mapping tables.
6. Run **Retry rejected events** or **Reconcile** after changing a mapping.
7. Use **Backfill from outbox** to read historical JSONL records.

The integration has no network listener. If MT5 or the EA is unavailable, manual journaling
continues to work. See `docs/phase-07/DEPLOYMENT_GUIDE.md` and `docs/phase-07/FAILURE_MODES.md`.

### What is not implemented

- The EA-side emitter is blocked until the owner provides the current RiskPilot MQL5 source.
- Live MT5 payloads and server-time conversion are not verified.
- NinjaTrader and Rithmic are not implemented.

## 11. Keyboard and accessibility

- `Tab` / `Shift+Tab` move focus.
- Dialogs trap focus, close on `Escape`, and return focus to the trigger.
- All screens have a single level-1 heading.
- Form fields have labels; icon-only controls have accessible names.
- The layout supports narrow windows down to the documented minimum size.

## 12. Data locations and privacy

- Data root: shown in **Settings & Data**. On Windows it is under `%LOCALAPPDATA%`.
- Database: `journal.db` in the data root.
- Evidence: managed files under the data root.
- Backups: `backups/` under the data root.
- Integration logs: `logs/integration.log` with user-only permissions and redaction.

The journal does not create an account, send telemetry, or call a remote service. Your
trading records stay on the machine unless you export or back them up.
