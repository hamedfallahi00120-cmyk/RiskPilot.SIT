# Phase 8 release gate decision

This is the release-readiness record for the ES Trading Journal Phase 8 work delivered in
PR #16 (`feature/es-journal-phase-08-release-hardening`). It separates four categories that
must not be conflated:

1. checks verified automatically or locally in this workspace;
2. checks verified natively on Windows x64;
3. remaining owner-only acceptance gates;
4. known deferred limitations.

## 0. Current status (post-merge)

| Item                               | Value                                                                |
| ---------------------------------- | -------------------------------------------------------------------- |
| PR #16                             | **Merged** into `main` on 2026-12-06T15:01:58Z                       |
| Merge commit (current `main` HEAD) | `adf6a31a975c98807d5e2477dca7a34ec1f84e9d`                           |
| Merge tree                         | `2b5bc01aff3a057525ebd45b05406e21b5a11031`                           |
| PR tip at merge                    | `904800e22509f367a5d7500dd721679e20433321`                           |
| Phase 8 implementation present     | Yes                                                                  |
| Release gate                       | **NOT SATISFIED** — merging PR #16 does not complete Windows testing |
| Native Windows x64 acceptance      | Outstanding; no verified evidence exists                             |
| GitHub Actions / check runs        | None for the merge commit (re-checked 2026-12-06)                    |

Sections 1–3 and 7 below are the **historical pre-merge record**. They describe PR head
`ff88e5a54f787822c1046cc02e4a4d8abd495dbb` as reviewed on 2026-12-06 in the Phase 8
workspace. The branch advanced one commit before merge (tip `904800e`), so §1–§3 are the
review snapshot, not the final merged tip. They were not re-run against the post-merge `main`
and must not be read as results obtained from it. New work must fetch the current `main` from
GitHub and record its actual HEAD SHA; do not reuse the SHAs in this document as a starting
baseline.

## 1. Verification provenance (pre-merge snapshot)

Recorded before the merge, against PR head `ff88e5a54f787822c1046cc02e4a4d8abd495dbb`. The
"PR state" row describes that moment; PR #16 is now merged (see §0).

| Question                           | Answer                                          |
| ---------------------------------- | ----------------------------------------------- |
| Where were local checks run?       | Linux x64, Debian 13, Node v24.22.3, npm 12.2.2 |
| Is there a Windows x64 host?       | No                                              |
| Does GitHub Actions verify PR #16? | No — see §2                                     |
| PR state (historical, at review)   | Open, **Draft**                                 |
| PR head at review                  | `ff88e5a54f787822c1046cc02e4a4d8abd495dbb`      |

## 2. GitHub CI status (Task B, pre-merge snapshot)

The PR is **not** GitHub-CI-green. This is not a judgement about code quality; it is a
statement that no GitHub verification exists.

Re-checked after the merge on 2026-12-06: the merge commit
`adf6a31a975c98807d5e2477dca7a34ec1f84e9d` also reports `total_count: 0` check runs and a
combined status of `pending` with `total_count: 0`. The repository still has only the two
2026-11-18 runs on `feat/riskpilot-core-v0.1.0`, and no `.github` directory exists in the
`main` tree. No Phase 8 GitHub verification exists before or after the merge.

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

## 3. Verified automated and local checks (pre-merge, Linux x64)

All commands were run in `apps/es-trading-journal` on the PR head in this workspace. These
results are Linux x64 evidence from the pre-merge Phase 8 workspace; they were not re-run
against the post-merge `main`.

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

**Partial — owner-reported Stage 1 smoke test only (2026-12-09).**

The owner reports that the Windows installer completed without error; the application and
main screen launched correctly; English/Persian switching and Light/Dark themes worked; the
application relaunched after closing; and a full uninstall/reinstall was followed by a
successful launch. A small number of warnings remain in English in the Persian UI.

This closes the initial installation-and-launch smoke-test stage. It is not independent
verification and does not establish a full Windows acceptance pass. Exact OS/build, tested
commit, installer SHA-256, clean-profile status, database/ACL checks, and retained user data
after uninstall were not supplied. See WINDOWS_ACCEPTANCE.md §5.1 for the owner-reported
record and its evidence limitations.

## 5. Remaining owner-only acceptance gates

These statuses are unchanged by the merge. The referenced sections are in
`WINDOWS_ACCEPTANCE.md`.

| Gate                                             | Status       | Owner action / evidence                                  |
| ------------------------------------------------ | ------------ | -------------------------------------------------------- |
| Initial installer execution and application launch | **PASS — owner-reported** | Stage 1 closed; WINDOWS_ACCEPTANCE.md §5.1 |
| Main screen opens without reported errors         | **PASS — owner-reported** | Stage 1 closed; §5.1 |
| English/Persian switching                          | **PASS WITH MINOR DEFECT — owner-reported** | Track remaining English warnings; §5.1 |
| Light/Dark theme switching                         | **PASS — owner-reported** | Stage 1 closed; §5.1 |
| Relaunch after close and after reinstall           | **PASS — owner-reported** | Does not prove data retention; §5.1 |
| npm run dist on Windows x64                         | NOT VERIFIED | Run WINDOWS_ACCEPTANCE.md §4.1 |
| Clean-profile install and data-root/database creation | NOT VERIFIED | §4.2 |
| Windows data-directory and database ACL behavior   | NOT VERIFIED | §4.2 |
| System theme follows live OS theme change           | NOT VERIFIED | §4.3 |
| Manual trade create/edit/review on Windows       | NOT VERIFIED | §4.3                                         |
| Evidence attachment and preview on Windows       | NOT VERIFIED | §4.3                                         |
| Analytics on Windows                             | NOT VERIFIED | §4.3                                         |
| Backup and restore on Windows                    | NOT VERIFIED | §4.3                                         |
| Launch with network disabled on Windows          | NOT VERIFIED | §4.3                                         |
| Update installation on Windows                   | NOT VERIFIED | §4.4                                         |
| Uninstall preserves user data on Windows         | NOT VERIFIED | §4.4                                         |
| Windows data-directory and database ACL behavior | NOT VERIFIED | §4.2                                         |
| Installer SHA-256 for the released build         | NOT VERIFIED | Record from `Get-FileHash` after §4.1        |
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

## 7. Release decision (pre-merge)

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

**Historical recommendation (pre-merge): do not approve or merge PR #16 yet.**

The code-level gates are green in this workspace and the Phase 8 hardening work is internally
consistent. However, mandatory Windows x64 acceptance is outstanding, and there is no GitHub
CI signal to substitute for it. The recommendation was that PR #16 stay open and in **Draft**
until the owner completed `WINDOWS_ACCEPTANCE.md` and recorded the results, or explicitly
accepted the Windows gates as a post-merge risk in writing.

### Post-merge note

PR #16 was subsequently merged into `main` on 2026-12-06T15:01:58Z as commit
`adf6a31a975c98807d5e2477dca7a34ec1f84e9d`. That merge is a delivery decision, **not** a
release-gate pass:

- Phase 08 implementation is present in `main`.
- Native Windows x64 acceptance is partially evidenced by the owner-reported Stage 1 smoke test (§4); the remaining Windows gates are still outstanding.
- No GitHub Actions or check-run evidence exists for the merge commit.
- The release gate therefore remains **NOT SATISFIED**, and the application is not
  release-ready.

Do not change this gate to PASS merely because PR #16 is merged. The gate changes only when
native Windows x64 acceptance is executed and recorded with reproducible evidence in
`WINDOWS_ACCEPTANCE.md`, or when the owner explicitly accepts the outstanding gates as a
documented risk.
