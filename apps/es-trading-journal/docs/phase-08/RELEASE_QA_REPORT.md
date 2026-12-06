# Phase 8 release QA report

## 1. Baseline

| Item                | Value                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Repository          | `hamedfallahi00120-cmyk/RiskPilot.SIT`                                                         |
| Baseline branch     | `main`                                                                                         |
| Baseline HEAD       | `5046d063aaba23f68f07c629fce24406fe71753b`                                                     |
| Baseline tree       | `b138b78e63e4f26ebaa72dcef027179f4f7de278`                                                     |
| Baseline commit     | `5046d06 Merge pull request #15 from .../feature/es-journal-phase-07-mt5-readonly-integration` |
| Phase branch        | `feature/es-journal-phase-08-release-hardening`                                                |
| Application version | `0.1.0`                                                                                        |
| Database schema     | `5`                                                                                            |
| Backup format       | `1.0`                                                                                          |

The baseline was re-fetched from `origin/main` before implementation. Phase 1–7 source was
not replaced or regressed.

## 2. Commands actually run

| Command                                            | Result                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| `npm ci`                                           | Pass (baseline dependency install)                                  |
| `npm run typecheck`                                | Pass (`tsc` renderer + Electron)                                    |
| `npm run lint`                                     | Pass (`eslint .`)                                                   |
| `npm run format:check`                             | Pass (`prettier --check`)                                           |
| `npm test`                                         | Pass: 28 files, 236 tests, ~18 s                                    |
| `npm run test:perf`                                | Pass: 1 file, 1 test, 9.04 s; results in `performance-results.json` |
| `npm run build`                                    | Pass: Vite renderer, Electron main/preload                          |
| `npx electron-builder --linux dir --publish never` | Pass: `release/linux-unpacked`                                      |
| Packaged Linux app under `xvfb-run`                | Pass: window process stayed alive 25 s, DB and folders created      |
| `npx electron-builder --win nsis --publish never`  | Blocked: native module cross-compile error; see §6                  |

The full suite includes all Phase 0–7 tests plus the new Phase 8 tests. No test was skipped
to make the suite pass.

## 3. Release test matrix

Legend: **Pass** = exercised automatically and observed; **Pass (manual smoke)** = exercised
by launching the packaged app; **Partial** = code path covered but not fault-injected;
**Not verified** = environment or hardware unavailable.

| Area                       | Scenario                                                               | Result              | Evidence                                                                  |
| -------------------------- | ---------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------- |
| First launch               | Clean data root, migrations, DB, preferences                           | Pass (manual smoke) | Packaged app created `journal.db`; new DB test                            |
| Dev server                 | Vite + Electron launch without CSP violations                          | Pass (manual smoke) | `vite` + `electron . --no-sandbox` under Xvfb; no refused scripts         |
| Language / direction       | English LTR and Persian RTL on all 9 screens                           | Pass                | `tests/integration/release-qa.test.tsx` (6 matrix tests)                  |
| Theme                      | Light, Dark, System, and OS change reaction                            | Pass                | Matrix tests plus existing `app-shell` OS-change test                     |
| Navigation                 | Every screen renders with a non-empty H1 and no error surface          | Pass                | Matrix test, 54 navigations                                               |
| Empty states               | Journal, analytics, and evidence show explicit empty messages          | Pass                | `release-qa.test.tsx` empty-state test                                    |
| Narrow window              | 1024×700, 9 screens, en/fa, light/dark, no horizontal overflow         | Pass                | `npm run test:ui-release`, 36/36 checks; `narrow-window-results.json`     |
| Account / instrument setup | Create, update, archive, version spec                                  | Pass                | Existing Phase 2 integration tests                                        |
| Daily preparation          | Sessions, catalog terms, preparation save/load                         | Pass                | Existing Phase 3 tests                                                    |
| Manual trade lifecycle     | Create, edit, archive, restore, open/closed/partial                    | Pass                | Existing Phase 2 tests                                                    |
| Partial fills / exits      | Quantity opened/closed, remaining, over-close handling                 | Pass                | Existing trade and analytics tests                                        |
| Review / psychology        | Review save, scores, psychology frequencies                            | Pass                | Existing Phase 4 tests                                                    |
| Evidence                   | Add, hash, open, missing/orphan handling, path traversal rejection     | Pass                | Existing Phase 4/6 tests                                                  |
| Analytics                  | Golden fixtures, filters, sample counts, currency, missing data        | Pass                | Existing Phase 5 tests                                                    |
| ES / CFD separation        | Futures and index CFDs stay separate                                   | Pass                | Existing analytics and integration tests                                  |
| Backup / restore           | Round trip, hash validation, incompatible format, interrupted restore  | Pass                | Existing Phase 6 tests                                                    |
| MT5 read-only, disabled    | Manual journaling works without source or outbox                       | Pass                | Existing Phase 7 tests                                                    |
| MT5 read-only, enabled     | Mapping, duplicate events, corrections, partial close                  | Pass                | Existing Phase 7 tests with synthetic fixtures                            |
| Live MT5                   | Real terminal, real EA payload, server-time conversion                 | Not verified        | EA source and terminal unavailable                                        |
| Migration, clean           | Schema 1→5 on a new data root                                          | Pass                | Existing migration test                                                   |
| Migration, real records    | Schema 4→5 with account, instrument, position, executions, review      | Pass                | New `database.test.ts` migration test                                     |
| Referential integrity      | `foreign_key_check` empty, `integrity_check` `ok` after migration      | Pass                | New migration test                                                        |
| Rollback / recovery        | Pending restore recovery and interrupted swap                          | Pass                | Existing Phase 6 restore tests                                            |
| File permissions           | Data root `0700`, DB/WAL `0600`                                        | Pass                | New permission test; packaged smoke `stat` output                         |
| Credential export          | Credential field and free-text secret blocked in JSON/CSV/backup       | Pass                | New unit and integration tests                                            |
| IPC trust                  | Non-app URL and subframe rejected; all handlers use wrapper            | Pass                | `tests/unit/security.test.ts`                                             |
| CSP / sandbox              | CSP, `sandbox`, `contextIsolation`, no webview, no external navigation | Pass                | Static security test; packaged smoke                                      |
| Network listeners          | No `createServer`, `.listen`, `child_process`, `eval`, `openExternal`  | Pass                | Static security test                                                      |
| Keyboard focus             | Dialog initial focus, Tab trap, Escape, focus restore                  | Pass                | `release-qa.test.tsx` modal test                                          |
| Performance                | 2,000 trades: list, analytics, CSV, backup                             | Pass                | `PERFORMANCE_REPORT.md`                                                   |
| Disk full                  | Write failure during import/backup                                     | Not verified        | No reliable fault injection in this workspace                             |
| Abrupt power loss          | Crash during SQLite write                                              | Partial             | SQLite `synchronous=FULL`, WAL, atomic file helpers; not power-cut tested |
| Windows installer          | NSIS `.exe` on Windows x64                                             | Not verified        | Cross-compile blocked; see §6                                             |
| Offline mode               | No network required for manual use                                     | Pass (manual smoke) | Packaged app runs from local files; no network code found                 |

## 4. New Phase 8 automated coverage

- `tests/unit/security.test.ts`
  - packaged entry file and dev origin trust rules;
  - rejection of remote, sibling-file, credentialed, `javascript:`, `data:`, and malformed URLs;
  - every Electron handler uses `secureHandle` (no direct `ipcMain.handle`);
  - no network listener, external app launch, dynamic code, or `child_process`;
  - CSP and sandbox invariants.
- `tests/integration/release-qa.test.tsx`
  - English/Persian × Light/Dark/System × all 9 screens;
  - explicit empty states for journal, analytics, and evidence;
  - dialog focus, Tab trap, Escape, and focus restore.
- `tests/integration/database.test.ts`
  - schema 4→5 upgrade with real account, instrument, trade, legs, and review;
  - `foreign_key_check` and `integrity_check`;
  - POSIX `0700`/`0600` permissions.
- `tests/unit/data-management.test.ts`
  - free-text credential detection and ordinary-prose non-detection.
- `tests/integration/data-management.test.ts`
  - export and backup blocked when free text contains a credential-like value.
- `tests/perf/release-perf.test.ts`
  - documented 2,000-trade dataset with startup, list, analytics, CSV, and backup timings.
- `scripts/check-release-ui.mjs` (`npm run test:ui-release`)
  - 1024×700 viewport, 9 screens, en/fa, light/dark;
  - checks `lang`, `dir`, and horizontal overflow on every screen.

## 5. UI verification

The renderer matrix test is the reproducible UI check:

```bash
cd apps/es-trading-journal
npx vitest run tests/integration/release-qa.test.tsx
```

It renders the real `AppShell` and all screens through the preview bridge for:

- `en` + `light`, `en` + `dark`, `en` + `system`;
- `fa` + `light`, `fa` + `dark`, `fa` + `system`.

For each combination it asserts `document.documentElement.lang`, `dir` (`ltr`/`rtl`),
the resolved `data-theme` for explicit themes, a non-empty level-1 heading after each
navigation, and the absence of the error boundary surface.

The packaged Linux app was also launched under Xvfb with a clean `HOME`. It created:

```text
$HOME/.config/es-trading-journal/ES-Trading-Journal/journal.db
```

with `0700` on the data directory and `0600` on `journal.db` and `journal.db-wal`.

Narrow-window verification:

```bash
npm run test:ui-release
```

This starts `vite preview`, opens `1024×700` in en/fa and light/dark, visits all 9 screens,
and asserts `lang`, `dir`, and `scrollWidth <= innerWidth + 1`. Result: 36 checks, 0
failures. Raw output is in `narrow-window-results.json`.

## 6. Windows installer blocker

Command:

```bash
npx electron-builder --win nsis --publish never
```

Result: exit 1.

```text
⨯ node-gyp does not support cross-compiling native modules from source.
```

Cause: `better-sqlite3` is a native module and the workspace runs on Linux x64. Electron
Builder correctly refuses to produce a Windows package with a Linux native binary. This is
a build-host limitation, not an application defect. Produce the release installer on a
Windows x64 host or a Windows CI runner:

```powershell
cd apps\es-trading-journal
npm ci
npm run dist
```

Do not publish an installer produced with `npmRebuild=false`; it would contain the wrong
native binary.

## 7. Unverified or partially verified acceptance items

- Windows NSIS installer and install/update/uninstall on Windows.
- Real MT5 terminal and EA payloads (Phase 7 remains synthetic-fixture tested only).
- Disk-full and abrupt-power-loss fault injection.
- OS-level file ACL behavior on Windows; POSIX modes are verified on Linux.
- Code signing and SmartScreen reputation.
- Long-duration soak testing beyond the 2,000-trade benchmark.

These items are release gates for the owner's Windows environment and are not claimed as
verified here.
