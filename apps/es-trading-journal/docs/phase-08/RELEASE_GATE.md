# Phase 8 release gate decision

This is the authoritative release-readiness record for the ES Trading Journal at PR #16
(`feature/es-journal-phase-08-release-hardening`). It separates four categories that must
not be conflated:

1. checks verified automatically or locally in this workspace;
2. checks verified natively on Windows x64;
3. remaining owner-only acceptance gates;
4. known deferred limitations.

## 1. Verification provenance

| Question                           | Answer                                          |
| ---------------------------------- | ----------------------------------------------- |
| Where were local checks run?       | Linux x64, Debian 13, Node v24.22.3, npm 12.2.2 |
| Is there a Windows x64 host?       | No                                              |
| Does GitHub Actions verify PR #16? | No — see §2                                     |
| PR state                           | Open, **Draft**                                 |
| PR head at review                  | `ff88e5a54f787822c1046cc02e4a4d8abd495dbb`      |

## 2. GitHub CI status (Task B)

The PR is **not** GitHub-CI-green. This is not a judgement about code quality; it is a
statement that no GitHub verification exists.

Observed on 2026-12-06 for head `ff88e5a54f787822c1046cc02e4a4d8abd495dbb`:

| Query                                                                    | Result                                                            |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `GET /commits/{sha}/check-runs`                                          | `total_count: 0`, no check runs                                   |
| `GET /commits/{sha}/status`                                              | `state: pending`, `total_count: 0`                                |
| `GET /actions/runs?branch=feature/es-journal-phase-08-release-hardening` | `total_count: 0`                                                  |
| `GET /actions/runs` (whole repository)                                   | `total_count: 2`, both 2026-11-18 on `feat/riskpilot-core-v0.1.0` |
| `GET /contents/.github/workflows`                                        | `404 Not Found`                                                   |

`.github/workflows/ci.yml` still appears as an `active` workflow in the Actions API, but the
file is absent from the repository and no `.github` directory exists in the tree. That entry
is a leftover registration from the deleted workflow, which last ran on 2026-11-18. There is
therefore no CI configuration in this repository that could run for PR #16.

Consequences:

- Do not describe PR #16 as "CI green", "all checks passing", or "verified by GitHub".
- Do not add a broad or expensive Actions workflow only to obtain a green badge. CI setup is
  a separate decision for the owner.
- Local command results in §3 are **local evidence only**. They were produced by a human
  equivalent run in this workspace, not by GitHub.

## 3. Verified automated and local checks

All commands were run in `apps/es-trading-journal` on the PR head in this workspace.

| Command                              | Result                                                   | Evidence                     |
| ------------------------------------ | -------------------------------------------------------- | ---------------------------- |
| `npm ci`                             | Pass, exit 0                                             | Dependency install           |
| `npm run rebuild:native`             | Pass; `better-sqlite3` rebuilt for Electron              | `electron-rebuild` output    |
| `npm run typecheck`                  | Pass, exit 0                                             | `tsc` renderer + Electron    |
| `npm run lint`                       | Pass, exit 0                                             | `eslint .`                   |
| `npm run format:check`               | Pass; "All matched files use Prettier code style!"       | `prettier --check`           |
| `npm test`                           | Pass: 30 files, 271 tests                                | Vitest                       |
| `npm run test:perf`                  | Pass on re-run (1 file, 1 test)                          | `performance-results.json`   |
| `npm run test:ui-release`            | Pass: 36 checks, 0 failures                              | `narrow-window-results.json` |
| `npm run build`                      | Pass; renderer + `dist-electron/main.cjs`, `preload.cjs` | Vite + esbuild               |
| Linux `electron-builder --linux dir` | Pass; `release/linux-unpacked`                           | Packaging                    |
| Packaged Linux launch under Xvfb     | Pass; process alive at 30 s timeout; DB created          | `stat` output in §3.1        |
| Windows NSIS cross-build             | Pass; 134,498,950 B, PE `MZ`                             | `PACKAGING.md` §1            |

Notes:

- `npm run test:perf` failed on its first invocation in this workspace: `startupMs` measured
  7015.76 ms against a 5000 ms budget on a cold container. An immediate re-run passed
  (`startupMs` 98 ms, `seedMs` 9078 ms, `listMs` 17 ms). The budget is sensitive to cold-start
  conditions; treat a first-run failure as a signal to re-run, not as a product regression.
- The Linux packaged launch is evidence for the shared first-launch and data-path code. It is
  **not** Windows evidence.

### 3.1 Packaged Linux first-launch smoke

```bash
cd apps/es-trading-journal
rm -rf /tmp/es-journal-smoke && mkdir -p /tmp/es-journal-smoke
timeout 30 xvfb-run -a env HOME=/tmp/es-journal-smoke \
  ./release/linux-unpacked/es-trading-journal --no-sandbox --disable-gpu
```

Process ran until the timeout (`exit 124`, expected). Created:

```text
700 /tmp/es-journal-smoke/.config/es-trading-journal/ES-Trading-Journal
600 /tmp/es-journal-smoke/.config/es-trading-journal/ES-Trading-Journal/journal.db
600 /tmp/es-journal-smoke/.config/es-trading-journal/ES-Trading-Journal/journal.db-shm
600 /tmp/es-journal-smoke/.config/es-trading-journal/ES-Trading-Journal/journal.db-wal
```

The only logged errors were `dbus` connection failures, expected in a headless container.

## 4. Verified native Windows checks

**None.**

No Windows x64 execution environment was available. Every native Windows acceptance item is
`NOT VERIFIED`. See `WINDOWS_ACCEPTANCE.md` for the owner-execution checklist and the full
list of unexecuted gates.

## 5. Remaining owner-only acceptance gates

| Gate                                             | Status       | Owner action                                 |
| ------------------------------------------------ | ------------ | -------------------------------------------- |
| `npm run dist` on Windows x64                    | NOT VERIFIED | Run `WINDOWS_ACCEPTANCE.md` §2.1             |
| Install NSIS package in a clean Windows profile  | NOT VERIFIED | §2.2                                         |
| First launch and database creation on Windows    | NOT VERIFIED | §2.2                                         |
| English/Persian language switching on Windows    | NOT VERIFIED | §2.3                                         |
| Light/Dark/System theme behavior on Windows      | NOT VERIFIED | §2.3                                         |
| Manual trade create/edit/review on Windows       | NOT VERIFIED | §2.3                                         |
| Evidence attachment and preview on Windows       | NOT VERIFIED | §2.3                                         |
| Analytics on Windows                             | NOT VERIFIED | §2.3                                         |
| Backup and restore on Windows                    | NOT VERIFIED | §2.3                                         |
| Launch with network disabled on Windows          | NOT VERIFIED | §2.3                                         |
| Update installation on Windows                   | NOT VERIFIED | §2.4                                         |
| Uninstall preserves user data on Windows         | NOT VERIFIED | §2.4                                         |
| Windows data-directory and database ACL behavior | NOT VERIFIED | §2.2                                         |
| Installer SHA-256 for the released build         | NOT VERIFIED | Record from `Get-FileHash` after §2.1        |
| Code signing certificate                         | NOT VERIFIED | Owner must supply and sign                   |
| Live MT5 terminal and real EA payloads           | NOT VERIFIED | Requires EA source and a broker demo account |

## 6. Known deferred limitations

These are accepted gaps, not defects introduced by Phase 8.

| Limitation                                    | Consequence                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------- |
| No code signing                               | Windows SmartScreen may warn; publisher is unverified                     |
| No encryption at rest                         | Relies on OS full-disk encryption and account separation                  |
| No fault injection for disk-full / power loss | `synchronous=FULL`, WAL, and atomic file helpers are untested under fault |
| Live MT5 integration not validated            | Phase 7 is synthetic-fixture tested only                                  |
| EA-side MT5 emitter not complete              | Depends on the owner's separate `.mq5`/`.mqh` source                      |
| NinjaTrader / Rithmic not implemented         | Out of scope; no speculative connector                                    |
| No GitHub Actions verification                | No automated CI signal for this repository                                |
| Evidence-heavy soak testing not measured      | Only the 2,000-trade / 100-evidence benchmark exists                      |
| `style-src 'unsafe-inline'` remains           | Inline styling still permitted in the renderer CSP                        |
| Credential detection is heuristic             | Unusual key names or values may not be detected                           |

## 7. Release decision

| Category                                   | Verdict                   |
| ------------------------------------------ | ------------------------- |
| Automated and local checks (Linux x64)     | PASS                      |
| Windows NSIS installer build (cross-built) | PASS                      |
| Native Windows x64 acceptance              | NOT VERIFIED              |
| GitHub Actions / check runs                | NOT VERIFIED (none exist) |
| Code signing                               | NOT VERIFIED              |
| Encryption at rest                         | NOT VERIFIED (deferred)   |
| Fault injection                            | NOT VERIFIED (deferred)   |
| Live MT5 integration                       | NOT VERIFIED (deferred)   |

**Recommendation: do not approve or merge PR #16 yet.**

The code-level gates are green in this workspace and the Phase 8 hardening work is internally
consistent. However, mandatory Windows x64 acceptance is outstanding, and there is no GitHub
CI signal to substitute for it. PR #16 must stay open and in **Draft** until the owner
completes `WINDOWS_ACCEPTANCE.md` and records the results, or explicitly accepts the Windows
gates as a post-merge risk in writing.
