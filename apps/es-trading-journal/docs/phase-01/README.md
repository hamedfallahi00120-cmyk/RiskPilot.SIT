# Phase 1 — Application Foundation, Bilingual UI, and System Theming

## Status

Implemented on branch `feature/es-journal-phase-01-foundation`. Renderer, localization,
theme, formatting, SQLite preference layers, and a packaged Linux headless launch are
verified. Windows desktop launch and Windows installer acceptance remain owner steps.

The application is a local-first Electron desktop shell. It does not implement any
Phase 2+ feature, trading rule, order control, or NinjaTrader/Rithmic integration.

## What this phase delivers

| Deliverable                                                                                | Status               | Evidence                                                                                                   |
| ------------------------------------------------------------------------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------- |
| Runnable desktop shell with stable navigation                                              | Implemented          | `src/app/AppShell.tsx`, `src/app/routes.tsx`, `electron/main.ts`                                           |
| Localization service with EN/FA catalogs                                                   | Implemented          | `src/i18n/`, `src/app/providers/LocalizationProvider.tsx`                                                  |
| Runtime language switch and RTL/LTR                                                        | Implemented + tested | `tests/integration/app-shell.test.tsx`                                                                     |
| Theme service: system/light/dark + OS changes                                              | Implemented + tested | `src/services/theme-service.ts`, `src/app/providers/ThemeProvider.tsx`, `tests/unit/theme-service.test.ts` |
| Preference persistence in SQLite                                                           | Implemented + tested | `data/`, `tests/integration/database.test.ts`                                                              |
| Settings screen for language, theme, timezone, calendar, base currency, default selections | Implemented          | `src/features/settings/SettingsScreen.tsx`                                                                 |
| Reusable UI foundation                                                                     | Implemented          | `src/components/`, `src/styles/`                                                                           |
| Accessibility: labels, skip link, focus, dialog trap                                       | Implemented          | `src/components/ConfirmDialog.tsx`, `src/styles/base.css`                                                  |
| UI review screenshots                                                                      | Implemented          | `docs/phase-01/ui-review/`                                                                                 |
| Automated tests                                                                            | Implemented          | 37 tests, 7 files                                                                                          |

## Architecture

```text
Renderer (React)
  screens -> providers -> bridge interface
                             |
                             v
Preload bridge (typed, allow-listed IPC)
                             |
                             v
Electron main process
  application services -> repositories -> SQLite
  migration runner + meta repository
```

- Renderer code does not import Electron, Node `fs`, or `better-sqlite3`.
- Domain code has no React, Electron, filesystem, or clock dependencies.
- The browser preview uses `src/services/preview-bridge.ts`. It is explicitly in-memory
  and never writes to `localStorage`.
- The production bridge is exposed by `electron/preload.ts` and consumed through
  `src/services/bridge.ts`.

## Persistence

- Database: `journal.db` under `%LOCALAPPDATA%/ES-Trading-Journal/`.
- Migration: `0001_initial` (checksummed by `MigrationRunner`).
- Tables created include `app_meta`, `app_settings`, and the approved Phase 0 domain
  tables. Only `app_settings` is written by Phase 1.
- Preferences are stored as JSON values:
  - `language`
  - `theme`
  - `timezone`
  - `calendar`
  - `base_currency`
  - `default_instrument_id`
  - `default_session`
  - `last_screen`
- Invalid values are reported through `invalidKeys` and normalized to documented
  defaults in memory. They are not silently guessed or overwritten until preferences
  are saved.
- No destructive migration exists in this phase.

## Localization

- Catalogs: `src/i18n/locales/en.ts`, `src/i18n/locales/fa.ts`.
- Key contract: `src/i18n/locales/translation-shape.ts`.
- Runtime: `src/i18n/index.ts`, `src/app/providers/LocalizationProvider.tsx`.
- Formatting: `src/i18n/formatters.ts`.
- Rules: [`I18N_KEY_CONVENTIONS.md`](I18N_KEY_CONVENTIONS.md).
- Display dates use the selected calendar and may use Persian digits. Timestamps are
  technical values: they keep the selected calendar/timezone but force Latin digits.

## Theme

- Tokens: `src/styles/tokens.css`.
- Base/layout/components: `src/styles/base.css`, `layout.css`, `components.css`.
- RTL corrections: `src/styles/rtl.css`.
- Theme resolution: `src/services/theme-service.ts`.
- Provider: `src/app/providers/ThemeProvider.tsx`.
- The resolved theme is applied to `<html data-theme="light|dark">` and
  `color-scheme`.
- The provider always subscribes to `matchMedia('(prefers-color-scheme: dark)')`; only
  the `system` preference consumes the OS value, so switching back to `system` is
  immediate and explicit themes remain stable.
- Light and dark are separate token sets; light is not a simple inversion.
- Preload reads the persisted language/theme and applies them to `<html>` before React
  paints; the main process synchronizes `nativeTheme.themeSource` before window creation.
- Version metadata in `app_meta` is synchronized on each launch so schema and app
  versions do not go stale.

## Responsive layout

- Minimum supported window: `1024x700`.
- Persistent sidebar above `1100 px`; at `1100 px` and below it becomes a four-column,
  two-row top navigation. Profile and local-storage cards are hidden.
- At `820 px` and below the top bar stacks, the date chip is hidden, metrics use two
  columns, and the dashboard/settings/integration grids become single-column.
- Forms become single-column at `720 px` and below; metrics become single-column at
  `520 px` and below.
- A Playwright viewport check at `1480`, `1101`, `1100`, `1024`, `820`, `721`, `720`, and
  `512 px` found no horizontal overflow. `512 px` represents a 1024 px window at 200%
  scaling.

## Screens

Real navigation and layout:

1. Dashboard
2. Daily Preparation
3. Trade Journal
4. Chart Evidence
5. Psychology
6. Performance Analytics
7. Architecture & EA Integration
8. Settings & Data Management

Phase 1 owns the shell and Settings. The other screens are explicit placeholders that
state what Phase 2+ will add. No fake trade, metric, evidence, or integration record is
shown.

The Journal screen's filters and actions are disabled until Phase 2 records exist. The
Settings data-management actions are disabled and labelled "Not available in Phase 1".
The Settings default instrument and session selects are disabled until Phase 2 creates
those records; their stored values remain blank, not fabricated.

## Verification

Commands and actual results are recorded in
[`COMPLETION_REPORT.md`](COMPLETION_REPORT.md).

## Known limitations

- The packaged Linux unpacked build was launched headlessly in this container and
  inspected through the Chrome DevTools Protocol. The app window, language switch,
  theme switch, system-theme reaction (CDP media emulation), and preference persistence
  across relaunch were verified. Windows GUI launch remains an owner acceptance step
  because this container has no Windows desktop.
- The system-theme OS change was exercised with CDP media emulation, not a physical OS
  appearance change. The `matchMedia` listener is covered by automated tests.
- There is no automated WCAG/axe scan. Contrast token pairs were checked manually in
  both themes; automated accessibility auditing is deferred.
- A fatal database/bootstrap failure currently logs to the main-process console and
  exits; there is no localized native startup-failure dialog yet. Renderer runtime
  errors are covered by the localized error boundary.
- The Windows NSIS installer has not been produced or tested in this container. An
  unpacked Linux package was produced with `electron-builder --dir --linux`.
- Kysely, `decimal.js`, fast-check, and Playwright Electron E2E are deferred to the
  phases that introduce typed financial queries, metric calculations, and full desktop
  E2E flows.
- The base currency is a display default and is not used in any calculation yet. Phase 2
  account records will own the authoritative base currency.
- Default instrument and session preferences are stored but remain blank until Phase 2
  creates instrument and session records.
- The Dashboard "Closed trades" card shows `0` because Phase 1 has no trade records. It
  is a structural empty count, not a computed performance metric.
- Jalali is display-only; storage and exports remain ISO Gregorian.
- No backup/restore exists yet, so the Phase 1 database is the only copy.
- The SQLite database is not encrypted at rest; it relies on the Windows user account
  and filesystem permissions. No broker credentials are stored.

## Next phase prerequisites

Phase 2 must use:

- The `EsJournalBridge` contract in `src/shared/ipc.ts`; extend it rather than importing
  Electron in the renderer.
- The SQLite migration runner and checksummed migration convention.
- The `TranslationShape` key contract and the `Ltr` / formatter rules.
- The `PreferencesProvider` and `ThemeProvider` rather than re-reading preferences.
- The existing `app_settings` keys and stable enum values without renaming them:
  `language`, `theme`, `timezone`, `calendar`, `base_currency`,
  `default_instrument_id`, `default_session`, `last_screen`.
- The preload appearance bootstrap and `nativeTheme` synchronization; do not add a
  second startup theme/language path.
- The Phase 0 data dictionary and approved schema for trade CRUD, evidence metadata,
  and analytics.
- A backup step before any migration that changes existing user data.
