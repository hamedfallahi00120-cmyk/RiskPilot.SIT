# ES Trading Journal — Desktop Application

Local-first Windows desktop journal and performance-analysis workspace for an ES CME
discretionary intraday trader.

## Current status

Phases 1–8 are merged on `main`: foundation, manual trade core, daily preparation, trade
review, psychology, chart evidence, performance analytics, data management, read-only
MT5/RiskPilot integration, and Phase 8 release hardening. Phase 8 was delivered through
PR #16, which is merged — not open, draft, or awaiting review. The Phase 8 work adds:

- Electron + React + TypeScript desktop shell with stable navigation.
- English/Persian localization with runtime switching and RTL/LTR layout.
- Light, dark, and system themes with live OS appearance reaction.
- SQLite-backed preferences using versioned, checksummed migrations.
- Manual trade journal: accounts, instruments with versioned contract specifications,
  setup types, sessions, trading days, setups, positions, executions, contexts, and
  reviews.
- Multi-fill entries, partial exits, open and partially closed positions, costs, unknown
  values, archive/restore, search, filters, and sorting.
- Clearly labelled demo data that is hidden by default and removable without deleting
  real records.
- Daily preparation: market context, important highs/lows, auction levels and zones,
  primary scenarios, invalidation conditions, news risk, and an owner-defined risk plan
  stored once per trading day and linked to its setups and positions.
- Configurable session and market-context catalogues, plus a tri-state pre-trade
  checklist where "not recorded" stays distinct from No.
- Post-trade review with thesis evidence, execution quality, plan adherence, what
  happened, and one lesson for next time. Process class is derived from plan adherence,
  never from P/L.
- Self-reported psychology check-ins before, during, and after a trade: mental state,
  post-trade emotion, confidence, patience, optional pressure/focus, tri-state behaviour
  flags, and short notes.
- Managed local chart evidence: file selection, PNG/JPEG/WebP magic-byte validation,
  20 MB limit, SHA-256, managed relative paths, preview, integrity checks, archive,
  restore, and confirmed purge.
- Reusable UI foundation, accessible dialog/focus handling, and toast/error surfaces.
- Phase 5 performance analytics: documented metric catalogue, closed-position
  aggregation, net/gross P/L, win rate, profit factor, average win/loss, expectancy in
  currency and R, realized R, deterministic equity and drawdown, rule-adherence and
  execution measures, N/coverage, data issues, breakdowns, quality matrix, psychology
  frequency, and a source-record trace.
- Dashboard and Performance Analytics filters for date range, account, instrument,
  source, session, setup, entry location, market condition, context quality, rule
  adherence, psychology flag, demo data, and small-sample threshold.
- ES futures and index CFDs stay in separate datasets by default. Money metrics are
  blocked when a dataset mixes currencies.
- Phase 6 data management: versioned archival JSON export, flat analytical CSV export,
  full backup of SQLite plus managed evidence with a hashed manifest, validation before
  restore, staging and rollback safety, restart-applied restore, safe import with preview,
  duplicate detection, conflict reporting, incomplete-record handling, and local backup
  history.
- Phase 7 read-only MT5/RiskPilot integration: JSONL outbox contract, account and
  instrument mapping, duplicate/correction handling, reconciliation, source health,
  redacted logs, and an optional polling timer. It is disabled by default.
- Phase 8 release hardening: trusted-sender IPC, packaged-app dev-server rejection,
  CSP/sandbox/webview/navigation guards, `0700`/`0600` file permissions, `secure_delete`,
  redacted main-process errors, credential detection in JSON/CSV/backup exports, release
  QA matrix tests, and a 2,000-trade performance benchmark. See `docs/phase-08/`.

Merging Phase 8 does not make the application release-ready. Native Windows x64 acceptance
testing is the next outstanding activity: install, first launch, language/theme, trade
workflow, evidence, analytics, backup/restore, offline launch, update, and uninstall data
retention must be verified on a real Windows x64 machine. Linux checks and the Windows
cross-build are not substitutes. See `docs/phase-08/WINDOWS_ACCEPTANCE.md`.

EA ingestion, cloud backup, remote sync, and account login are **not** implemented.
MAE/MFE remain unavailable because no price-path data exists. No NinjaTrader, Rithmic,
NT8 API, or trading-control feature exists.

## Stack

| Concern         | Choice                             |
| --------------- | ---------------------------------- |
| Desktop runtime | Electron 45                        |
| UI              | React 19 + TypeScript 5.9 + Vite 8 |
| Local database  | SQLite via `better-sqlite3`        |
| Validation      | Zod                                |
| Localization    | i18next + react-i18next            |
| Tests           | Vitest + Testing Library + jsdom   |
| Packaging       | electron-builder (Windows NSIS)    |

Analytics uses integer micro-unit arithmetic in a tested domain layer. Raw SQL remains
confined to the data layer. Kysely, `decimal.js`, property-based tests, and Playwright
Electron E2E remain approved for later phases where their cost is justified.

## Run locally

```console
npm install
npm run rebuild:native
npm run dev
```

`npm run dev` starts Vite and Electron together. The renderer can also be previewed in
a browser with `npm run preview`; the browser preview uses an in-memory bridge and does
not persist anything.

Production build and desktop launch:

```console
npm run build
npm run start
```

The packaged Linux unpacked build was launched headlessly in this container and
inspected through the Chrome DevTools Protocol. That is Linux evidence only. Native Windows
x64 desktop launch and installation remain an owner acceptance step.

Windows installer:

```console
npm run rebuild:native
npm run dist
```

The NSIS target is configured. An unpacked Linux package was produced with
`npx electron-builder --dir --linux`. A Windows x64 NSIS installer was cross-built from the
`better-sqlite3` Node-API prebuild; it has not been launched on Windows, so native Windows x64
acceptance remains outstanding. See `docs/phase-08/PACKAGING.md` for the verified command and
SHA-256, `docs/phase-08/WINDOWS_ACCEPTANCE.md` for the acceptance baseline and owner
checklist, and `docs/phase-08/RELEASE_GATE.md` for the release decision and its post-merge
status.

## Verification commands

```console
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:perf
npm run test:ui-release
npm run build
npm run screenshots
```

`npm run test:perf` writes `docs/phase-08/performance-results.json`.
`npm run test:ui-release` writes `docs/phase-08/narrow-window-results.json` and fails on a
layout-direction or horizontal-overflow regression. `npm run screenshots`
builds the app, starts `vite preview`, and captures the Phase 2 UI review package in
`docs/phase-02/ui-review/`. Phase-specific review packages are captured by their scripts,
for example `node scripts/capture-phase-06-ui-review.mjs` for Phase 6. Those screenshots use
the in-memory preview bridge for visual review only; the production SQLite path is verified
by the integration tests.

Release QA, security, performance, user, packaging, and deferred-work documents are in
`docs/phase-08/`.

## Responsive rules

- Desktop-first layout; minimum supported window is `1024x700`.
- Above `1100 px`: persistent sidebar (`260 px`, reduced to `226 px` at `1180 px` and
  below).
- At `1100 px` and below: the sidebar becomes a compact top navigation with four
  columns and two rows; the local-storage card and profile card are hidden.
- At `820 px` and below: top bar stacks, the date chip is hidden, metrics use two
  columns, and dashboard/settings/integration grids become single-column.
- At `720 px` and below: forms become single-column.
- At `520 px` and below: metrics become single-column. At `512 CSS px` (1024 px window
  at 200% scaling), the shell has no horizontal overflow.

## Project layout

```text
apps/es-trading-journal/
  electron/              Electron main and preload bridge
  data/
    db/                  SQLite connection, database bootstrap, migration runner
    migrations/          Versioned SQL migrations (0001_initial through 0004_review_psychology_evidence)
    repositories/        SQLite repositories
    services/            Application services
  domain/                Pure domain types and invariants
  src/
    app/                 App shell, routes, providers
    components/          Reusable presentation components
    features/            Screen-level features
    i18n/                Catalogs, i18next setup, formatters
    services/            Renderer bridge and theme service
    shared/              IPC contracts, Zod schemas, constants
    styles/              Design tokens and global styles
  public/                Static assets (local favicon)
  tests/                 Unit and integration tests
  docs/phase-01/         Phase 1 documentation and UI review
  docs/phase-02/         Phase 2 documentation and UI review
  docs/phase-03/         Phase 3 documentation and UI review
  docs/phase-04/         Phase 4 documentation and UI review
  docs/phase-05/         Phase 5 documentation and UI review
  docs/phase-06/         Phase 6 data management, backup format, recovery guide, UI review
  docs/phase-07/         Phase 7 read-only MT5/RiskPilot integration
  docs/phase-08/         Phase 8 release QA, security, packaging, and acceptance documents
```

Boundaries:

- Renderer code never imports `better-sqlite3`, Node `fs`, or Electron.
- Domain code imports neither Electron nor React.
- SQLite access stays in the Electron main process and the data layer.
- The preload bridge is a typed, allow-listed IPC surface.

## Persistence

- Database: `%LOCALAPPDATA%/ES-Trading-Journal/journal.db` on Windows.
- Migration: `0001_initial` creates the approved Phase 0 schema, including
  `app_settings` for preferences. `0002_manual_trade_core` adds the demo account flag and
  journal query indexes without removing existing data.
- Preferences are stored as JSON values under stable keys (`language`, `theme`,
  `timezone`, `calendar`, `base_currency`, `default_instrument_id`,
  `default_session`, `last_screen`).
- `base_currency` is a display default; account records own the authoritative base
  currency. Default instrument and session are chosen from the Phase 2 catalogue and may
  remain blank.
- Invalid stored values are reported through `invalidKeys` and normalized to
  documented defaults in memory; they are not silently guessed or overwritten until the
  user saves preferences.
- Browser `localStorage` and `sessionStorage` are not used in production code.
- The SQLite file is not encrypted at rest; it relies on the Windows user account and
  filesystem permissions. No broker credentials are stored.
- Managed backups live in `%LOCALAPPDATA%/ES-Trading-Journal/backups/` as
  `.esjournal-backup.tar.gz` archives. Restore staging and recovery state live under
  `%LOCALAPPDATA%/ES-Trading-Journal/restore/` and are removed after success.
- Backup and export files never contain account passwords, broker secrets, API keys, or
  raw authentication tokens. Export and backup creation refuse a payload that contains a
  credential-like field.
- Demo records are marked with `is_demo` and source `demo`; they are excluded from the
  default journal list and can be removed as a set without deleting real records.
- Archive is a soft delete on the position and setup; executions and reviews are retained
  and restored with the position.

## Localization

- English and Persian catalogs live in `src/i18n/locales/`.
- The key contract is `TranslationShape`, derived from the English catalog; the
  Persian catalog must match it.
- Runtime language switching updates `document.lang`, `document.dir`, and all
  presentation labels without a restart.
- Technical values (UUIDs, timestamps, prices, quantities, platform IDs, enum codes)
  stay LTR through the `Ltr` component and locale-independent formatters. Display
  dates may use Persian digits; timestamp fields keep Latin digits even in Persian.
- Key naming and translation rules are documented in
  [`docs/phase-01/I18N_KEY_CONVENTIONS.md`](docs/phase-01/I18N_KEY_CONVENTIONS.md).

## Theme

- Preferences: `system`, `light`, `dark`.
- Default: `system`.
- `ThemeProvider` always subscribes to `prefers-color-scheme`; the resolved theme uses
  the OS value only when the preference is `system`, so switching back to `system` is
  immediate and explicit themes remain stable.
- The resolved theme is written to `<html data-theme="...">` and
  `color-scheme`.
- The preload script applies the persisted language and theme to `<html>` before the
  React tree paints. The main process sets `nativeTheme.themeSource` before window
  creation. Neither path uses `localStorage`.
- Light theme is designed separately, not generated by inverting dark colors.

## Documentation

- [Phase 1 implementation notes](docs/phase-01/README.md)
- [Phase 1 completion report](docs/phase-01/COMPLETION_REPORT.md)
- [Phase 1 UI review package](docs/phase-01/UI_REVIEW.md)
- [Localization conventions](docs/phase-01/I18N_KEY_CONVENTIONS.md)
- [Phase 2 implementation notes](docs/phase-02/README.md)
- [Phase 2 completion report](docs/phase-02/COMPLETION_REPORT.md)
- [Phase 2 UI review package](docs/phase-02/UI_REVIEW.md)
- [Phase 3 implementation notes](docs/phase-03/README.md)
- [Phase 3 completion report](docs/phase-03/COMPLETION_REPORT.md)
- [Phase 3 UI review package](docs/phase-03/UI_REVIEW.md)
- [Phase 0 package](../../docs/ES_Trading_Journal/phase-00/README.md)
- [Phase 4 implementation notes](docs/phase-04/README.md)
- [Phase 4 completion report](docs/phase-04/COMPLETION_REPORT.md)
- [Phase 5 implementation notes](docs/phase-05/README.md)
- [Phase 5 completion report](docs/phase-05/COMPLETION_REPORT.md)
- [Phase 6 implementation notes](docs/phase-06/README.md)
- [Phase 6 backup format](docs/phase-06/BACKUP_FORMAT.md)
- [Phase 6 recovery guide](docs/phase-06/RECOVERY_GUIDE.md)
- [Phase 6 UI review package](docs/phase-06/UI_REVIEW.md)
- [Phase 7 read-only MT5/RiskPilot integration](docs/phase-07/README.md)
- [Phase 8 release documents](docs/phase-08/README.md)

## Data management

Open **Data Management** from the sidebar or from **Settings & Data**. The screen keeps
archival JSON, analytical CSV, full backup, restore, and import operations in one place.
Every operation is local and offline.

- The archival JSON is the only import/restore-capable export. The CSV is a flat
  analytical view and cannot be restored.
- A full backup contains `database/journal.db`, `evidence/...`, and `manifest.json` in a
  gzipped tar archive. The manifest records app, schema, export, metric, and format
  versions plus file sizes and SHA-256 hashes.
- Restore validates the archive, manifest, hashes, schema compatibility, paths, database
  integrity, and free disk space before staging. The live database is replaced only after
  explicit confirmation and an app restart. A safety backup is created first.
- Import never overwrites existing rows. Duplicates are skipped, conflicts require
  explicit confirmation and are skipped, and incomplete or invalid records are reported
  and skipped.

See [`BACKUP_FORMAT.md`](docs/phase-06/BACKUP_FORMAT.md) and
[`RECOVERY_GUIDE.md`](docs/phase-06/RECOVERY_GUIDE.md) for the exact contract and
recovery procedures.

## Read-only MT5 / RiskPilot integration

The journal ingests versioned JSONL events from a local folder that the RiskPilot EA
writes into the MT5 Common Files tree. A local Electron IPC bridge validates and stores the
events; there is no network listener and no command path back to MT5. The integration is
disabled by default and never blocks manual journaling.

- Account and instrument mappings are explicit. Demo accounts and futures instruments
  cannot be mapped to an MT5 CFD source.
- Duplicate events are idempotent. Higher revisions win. Rejected events are retried only
  after the missing mapping or data is corrected.
- Raw payloads, source versions, event time, receive time, processing status, and SHA-256
  hashes are preserved. Credential-like fields and text are rejected before storage.
- See [`docs/phase-07/README.md`](docs/phase-07/README.md) for the event contract,
  deployment guide, source capability audit, failure modes, and completion report.

The EA-side emitter is not part of this repository. The contract in `docs/phase-07` is a
journal-side implementation of the candidate contract and still needs validation against
the owner's current RiskPilot source and target MT5 build.

## Exclusions

The current implementation does not include:

- NinjaTrader, Rithmic, NT8 APIs, or any NinjaTrader connector.
- Cloud backup, remote sync, account login, external file sharing, or encryption claims.
- Order routing, signal generation, copy trading, or live-trading control.
- CME futures order-flow inference from an MT5 CFD feed.
- MAE/MFE estimates without price-path data.
