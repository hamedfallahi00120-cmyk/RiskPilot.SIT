# Browser Preview persistence warning — test report

Date: 2026-12-07

## Scope

Make the Browser Preview in-memory persistence limitation explicit before users create or save records, without changing SQLite persistence.

## Changes

- Added a bilingual `previewMode` translation section in `src/i18n/locales/en.ts` and `src/i18n/locales/fa.ts`.
- Added `src/components/PreviewModeNotice.tsx`, shown only when `appInfo.runtime === 'preview'`.
- Rendered the full notice at the top of the main workspace in `AppShell`, and a compact notice inside `TradeFormDialog` before the form fields and Save action.
- Added logical-property styles in `src/styles/components.css` so the notice mirrors correctly in RTL.
- Added `tests/integration/preview-mode-notice.test.tsx`.

No production database, migration, localStorage, or sessionStorage changes were made.

## Automated tests

New regression file:

```console
npx vitest run tests/integration/preview-mode-notice.test.tsx
```

Result: 5 tests passed.

Coverage:

1. English LTR Browser Preview shows the temporary-data warning, including the distinction from the Electron desktop app and the production SQLite database.
2. An Electron runtime snapshot (`appInfo.runtime === 'electron'`) does not render the workspace warning.
3. The Trade Journal notice is visible before the Save action, and the workspace notice precedes the Log trade button in document order.
4. An Electron runtime snapshot does not render the trade-form notice.
5. Persian RTL renders the localized warning with `dir="rtl"` and `lang="fa"`.

Full suite:

```console
npm test
```

Result: 35 test files passed, 293 tests passed.

Static checks:

```console
npm run typecheck
npm run lint
```

Result: both passed.

Formatting:

```console
npx prettier --check <changed files>
```

Result: all changed files pass.

The repository-wide `npm run format:check` still reports pre-existing formatting issues in `tests/integration/setup-type-sync.test.tsx` and `tests/unit/trade-form-state.test.ts`; those files are not part of this change.

## Browser Preview verification

The Vite development server was opened in the Browser Preview.

- English LTR: the warning appears at the top of the workspace with the "Browser Preview" badge, the temporary-data explanation, and the Electron/SQLite guidance. The compact warning appears at the top of the Log a manual trade dialog before Save trade.
- Persian RTL: the same warning appears mirrored on the right, with Persian copy, and remains readable. The compact warning in the trade dialog also mirrors correctly.

## Electron verification

The Electron exclusion is covered by the integration tests above using an `appInfo.runtime === 'electron'` bridge. A native Electron/Windows launch was not performed in this Linux container; native Windows acceptance remains an owner step and is unchanged by this UI-only change.

## Constraints check

- No browser-based permanent storage was added.
- No localStorage or sessionStorage was introduced.
- Production SQLite persistence and migrations were not changed.
- The UI change is limited to one notice component plus its two mount points and styles.
