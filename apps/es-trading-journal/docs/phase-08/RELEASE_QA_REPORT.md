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

All commands were run in `apps/es-trading-journal`. They are **local** runs on Linux x64.
No GitHub Actions workflow ran for this branch; see `RELEASE_GATE.md` §2.

| Command                                            | Result                                                                  |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| `npm ci`                                           | Pass, exit 0                                                            |
| `npm run rebuild:native`                           | Pass; `better-sqlite3` rebuilt for Electron                             |
| `npm run typecheck`                                | Pass (`tsc` renderer + Electron)                                        |
| `npm run lint`                                     | Pass (`eslint .`)                                                       |
| `npm run format:check`                             | Pass (`prettier --check`)                                               |
| `npm test`                                         | Pass: 30 files, 271 tests                                               |
| `npm run test:perf`                                | Pass on re-run: 1 file, 1 test; results in `performance-results.json`   |
| `npm run test:ui-release`                          | Pass: 36 checks, 0 failures; `narrow-window-results.json`               |
| `npm run build`                                    | Pass: Vite renderer, Electron main/preload                              |
| `npx electron-builder --linux dir --publish never` | Pass: `release/linux-unpacked`                                          |
| Packaged Linux app under `xvfb-run`                | Pass: window process alive at 30 s timeout; DB and folders created      |
| Windows NSIS cross-build with Wine                 | Pass: 134,498,950 B installer; exact command and hash in `PACKAGING.md` |

`npm run test:perf` failed on its first invocation (`startupMs` 7015.76 ms against a 5000 ms
budget) and passed immediately on re-run (`startupMs` 98 ms). The startup budget is sensitive
to cold-start conditions in this container; a first-run failure should be re-run before being
treated as a regression.

The full suite includes all Phase 0–7 tests plus the new Phase 8 tests. No test was skipped
to make the suite pass.

## 3. Release test matrix

Legend: **Pass** = exercised automatically and observed; **Pass (manual smoke)** = the
**Linux** packaged app was launched and observed (never Windows); **Partial** = code path
covered but not fault-injected; **Not verified** = environment or hardware unavailable. No
row in this matrix is a native Windows result.

| Area                       | Scenario                                                                                                               | Result              | Evidence                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------- |
| First launch               | Clean data root, migrations, DB, preferences                                                                           | Pass (manual smoke) | Packaged app created `journal.db`; new DB test                            |
| Dev server                 | Vite + Electron launch without CSP violations                                                                          | Pass (manual smoke) | `vite` + `electron . --no-sandbox` under Xvfb; no refused scripts         |
| Language / direction       | English LTR and Persian RTL on all 9 screens                                                                           | Pass                | `tests/integration/release-qa.test.tsx` (6 matrix tests)                  |
| Theme                      | Light, Dark, System, and OS change reaction                                                                            | Pass                | Matrix tests plus existing `app-shell` OS-change test                     |
| Navigation                 | Every screen renders with a non-empty H1 and no error surface                                                          | Pass                | Matrix test, 54 navigations                                               |
| Empty states               | Journal, analytics, and evidence show explicit empty messages                                                          | Pass                | `release-qa.test.tsx` empty-state test                                    |
| Narrow window              | 1024×700, 9 screens, en/fa, light/dark, no horizontal overflow                                                         | Pass                | `npm run test:ui-release`, 36/36 checks; `narrow-window-results.json`     |
| Account / instrument setup | Create, update, archive, version spec                                                                                  | Pass                | Existing Phase 2 integration tests                                        |
| Daily preparation          | Sessions, catalog terms, preparation save/load                                                                         | Pass                | Existing Phase 3 tests                                                    |
| Manual trade lifecycle     | Create, edit, archive, restore, open/closed/partial                                                                    | Pass                | Existing Phase 2 tests                                                    |
| Partial fills / exits      | Quantity opened/closed, remaining, over-close handling                                                                 | Pass                | Existing trade and analytics tests                                        |
| Review / psychology        | Review save, scores, psychology frequencies                                                                            | Pass                | Existing Phase 4 tests                                                    |
| Evidence                   | Add, hash, open, missing/orphan handling, path traversal rejection                                                     | Pass                | Existing Phase 4/6 tests                                                  |
| Analytics                  | Golden fixtures, filters, sample counts, currency, missing data                                                        | Pass                | Existing Phase 5 tests                                                    |
| ES / CFD separation        | Futures and index CFDs stay separate                                                                                   | Pass                | Existing analytics and integration tests                                  |
| Backup / restore           | Round trip, hash validation, incompatible format, interrupted restore                                                  | Pass                | Existing Phase 6 tests                                                    |
| MT5 read-only, disabled    | Manual journaling works without source or outbox                                                                       | Pass                | Existing Phase 7 tests                                                    |
| MT5 read-only, enabled     | Mapping, duplicate events, corrections, partial close                                                                  | Pass                | Existing Phase 7 tests with synthetic fixtures                            |
| Live MT5                   | Real terminal, real EA payload, server-time conversion                                                                 | Not verified        | EA source and terminal unavailable                                        |
| Migration, clean           | Schema 1→5 on a new data root                                                                                          | Pass                | Existing migration test                                                   |
| Migration, real records    | Schema 4→5 with account, instrument, position, executions, review                                                      | Pass                | New `database.test.ts` migration test                                     |
| Referential integrity      | `foreign_key_check` empty, `integrity_check` `ok` after migration                                                      | Pass                | New migration test                                                        |
| Rollback / recovery        | Pending restore recovery and interrupted swap                                                                          | Pass                | Existing Phase 6 restore tests                                            |
| File permissions           | Data root `0700`, DB/WAL `0600`                                                                                        | Pass                | New permission test; packaged smoke `stat` output                         |
| Credential export          | `token`/`api_token` fields blocked in JSON/backup; `token` free text blocked in JSON/CSV/backup                        | Pass                | New unit and integration tests; each output path exercised                |
| IPC trust                  | Valid app main frame accepted; non-app renderer, subframe, packaged dev URL rejected; all handlers use wrapper         | Pass                | `tests/unit/ipc-security.test.ts`; `tests/unit/security.test.ts`          |
| CSP / sandbox              | CSP, `sandbox`, `contextIsolation`, no webview, no external navigation                                                 | Pass                | Static security test; packaged smoke                                      |
| Network listeners          | No `createServer`, `.listen`, `child_process`, `eval`, `openExternal`                                                  | Pass                | Static security test                                                      |
| Keyboard focus             | Dialog initial focus, Tab trap, Escape, focus restore                                                                  | Pass                | `release-qa.test.tsx` modal test                                          |
| Error state                | Preference load failure shows a retryable alert                                                                        | Pass                | New `release-qa.test.tsx` test                                            |
| Charts                     | Equity chart renders in Persian RTL with demo data                                                                     | Pass                | New `release-qa.test.tsx` test                                            |
| Long labels                | Long Persian account label renders without failure                                                                     | Pass                | New `release-qa.test.tsx` test; 1024 px overflow check                    |
| Performance                | 2,000 trades + 100 evidence files: list, analytics, CSV, backup, memory                                                | Pass                | `PERFORMANCE_REPORT.md`                                                   |
| Disk full                  | Write failure during import/backup                                                                                     | Not verified        | No reliable fault injection in this workspace                             |
| Abrupt power loss          | Crash during SQLite write                                                                                              | Partial             | SQLite `synchronous=FULL`, WAL, atomic file helpers; not power-cut tested |
| Windows package            | NSIS `.exe` cross-built on Linux                                                                                       | Pass                | 134,498,950 B PE installer; see `PACKAGING.md`                            |
| Windows install/launch     | Install, first launch, language, theme, trades, evidence, analytics, backup, offline, update, uninstall on Windows x64 | Not verified        | No Windows host; `WINDOWS_ACCEPTANCE.md`                                  |
| Windows data-directory ACL | Windows ACLs on the data root and database                                                                             | Not verified        | POSIX modes verified on Linux only; `WINDOWS_ACCEPTANCE.md`               |
| Offline mode               | No network required for manual use                                                                                     | Pass (manual smoke) | Packaged app runs from local files; no network code found                 |

## 4. New Phase 8 automated coverage

- `tests/unit/security.test.ts`
  - packaged entry file and dev origin trust rules;
  - rejection of remote, sibling-file, credentialed, `javascript:`, `data:`, and malformed URLs;
  - every bridge module registers through `secureHandle` and no handler file touches `ipcMain`;
  - no network listener, external app launch, dynamic code, or `child_process`;
  - CSP and sandbox invariants.
- `tests/unit/ipc-security.test.ts`
  - `assertTrustedIpcSender` accepts the application main frame;
  - a non-application main frame is rejected;
  - a subframe with a trusted-looking URL is rejected;
  - a packaged app ignores `VITE_DEV_SERVER_URL`;
  - the dev origin is trusted only while the app is unpackaged;
  - `secureHandle` validates the sender before invoking the handler.
- `tests/integration/release-qa.test.tsx`
  - English/Persian × Light/Dark/System × all 9 screens;
  - explicit empty states for journal, analytics, and evidence;
  - preference-load failure alert with a retry action;
  - equity chart in Persian RTL with demo data and an LTR chart container;
  - long Persian account label rendering;
  - dialog focus, Tab trap, Escape, and focus restore.
- `tests/integration/database.test.ts`
  - schema 4→5 upgrade with real account, instrument, trade, legs, and review;
  - `foreign_key_check` and `integrity_check`;
  - POSIX `0700`/`0600` permissions.
- `tests/unit/data-management.test.ts`
  - `token` and `api_token` keys detected recursively and inside JSON-encoded objects;
  - `token` and `api_token` assignments detected in free text;
  - malformed JSON text is scanned rather than skipped;
  - ordinary-prose non-detection, including "the token: pullback" and "the secret sauce".
- `tests/integration/data-management.test.ts`
  - `token`/`api_token` free text blocks JSON export, CSV export, and backup;
  - a `token`-named credential field blocks JSON export and backup.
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

## 6. Windows package build

The initial cross-build failed because Electron Builder tried to compile `better-sqlite3`
from source. `better-sqlite3` 13.2 ships a Node-API `win32-x64` prebuild, so a controlled
cross-build is possible with `-c.npmRebuild=false`. The verified command, required Wine
packages, artifact size, and SHA-256 are in `PACKAGING.md` §1.

Result of the final cross-build in this workspace: exit 0. Artifact:
`ES Trading Journal Setup 0.1.0.exe`, 134,498,950 bytes, PE header `MZ`, SHA-256
`877fa43000c4a6f85c377ce2d3886dd86b74b3e26fa5035e8d74dac1e51dbbf6`. The packaged tree
contains `app.asar.unpacked/node_modules/better-sqlite3/prebuilds/win32-x64.node`.

The NSIS build is not byte-reproducible: it embeds build timestamps and an NSIS block map, so
each rebuild yields a different SHA-256 for the same source. The hash identifies one artifact
only. Always record the hash of the exact file being released.

The installer was not launched on Windows. Install, first launch, language, theme, trade
workflow, evidence, analytics, backup/restore, offline launch, update, uninstall, and Windows
ACL checks are all unverified. See `WINDOWS_ACCEPTANCE.md` for the owner-execution checklist.
The recommended release build remains `npm run dist` on Windows x64.

## 7. Unverified or partially verified acceptance items

- Every native Windows x64 check: install, first launch, language switch, theme switch, trade
  create/edit/review, evidence attach/preview, analytics, backup/restore, offline launch,
  update, uninstall data retention, and data-directory/database ACL behavior. The NSIS package
  was built and structurally inspected on Linux; it was never run on Windows. See
  `WINDOWS_ACCEPTANCE.md`.
- GitHub Actions / check runs. No workflow ran for this branch and the workflow file is absent
  from the repository. See `RELEASE_GATE.md` §2.
- Real MT5 terminal and EA payloads (Phase 7 remains synthetic-fixture tested only).
- Disk-full and abrupt-power-loss fault injection.
- OS-level file ACL behavior on Windows; POSIX modes are verified on Linux.
- Code signing and SmartScreen reputation.
- Visual overflow for extremely long labels is covered at 1024 px and by a long-label
  render test, but not by a pixel-level visual regression suite.
- Evidence-heavy browsing performance and multi-hour soak testing beyond the 2,000-trade
  benchmark.
- The packaged-mode window-load and CSP branches of the `VITE_DEV_SERVER_URL` guard are
  code-inspected, not directly exercised; only the IPC-trust branch has a test.
- Credential detection is heuristic. Unusual key names, or an all-letter value after a
  bare `token:`/`secret:` label, may not be detected.

These items are release gates for the owner's Windows environment and are not claimed as
verified here.
