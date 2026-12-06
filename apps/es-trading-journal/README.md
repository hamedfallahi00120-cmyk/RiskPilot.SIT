# ES Trading Journal — Desktop Application

Local-first Windows desktop journal and performance-analysis workspace for an ES CME
discretionary intraday trader.

## Current status

Phase 1 foundation, Phase 2 manual trade core, Phase 3 daily preparation, and Phase 4
trade review, psychology, and chart evidence are merged on `main`. Phase 5 performance
analytics is implemented on `feature/es-journal-phase-05-performance-analytics`:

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

Backup/restore, import/export, and EA ingestion are **not** implemented. MAE/MFE remain
unavailable because no price-path data exists. No NinjaTrader, Rithmic, NT8 API, or
trading-control feature exists.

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
inspected through the Chrome DevTools Protocol. Windows desktop launch remains an
owner acceptance step.

Windows installer:

```console
npm run rebuild:native
npm run dist
```

The NSIS target is configured. An unpacked Linux package was produced with
`npx electron-builder --dir --linux`; the Windows installer has not been produced or
tested in this Linux development container.

## Verification commands

```console
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run screenshots
```

`npm run screenshots` builds the app, starts `vite preview`, and captures the Phase 2 UI
review package in `docs/phase-02/ui-review/`. Phase-specific review packages are captured
by their scripts, for example `node scripts/capture-phase-04-ui-review.mjs` for Phase 4.
Those screenshots use the in-memory preview bridge for visual review only; the production
SQLite path is verified by the integration tests.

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

## Exclusions

The current implementation does not include:

- Advanced analytics, equity curves, or performance dashboards from trade data.
- Evidence file storage or hashing.
- Backup, restore, import, or export.
- Psychology or daily preparation workflows.
- MetaTrader 5 / RiskPilot ingestion.
- NinjaTrader, Rithmic, NT8 APIs, or any NinjaTrader connector.
- Order routing, signal generation, copy trading, or live-trading control.
