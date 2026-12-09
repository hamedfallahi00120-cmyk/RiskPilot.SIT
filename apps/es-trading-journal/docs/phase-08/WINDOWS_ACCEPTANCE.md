# Windows x64 acceptance

**Historical status at the time this document was first written:** native Windows x64 acceptance had not been executed. The owner-reported Stage 1 result is recorded in §5.1 below; all other gates remain subject to their own evidence. Phase 8 is merged into
`main`, but merging does not complete acceptance.

## 1. Phase 8 verification environment (historical)

The Phase 8 verification workspace was **Linux x64**, not Windows:

| Item              | Observed value                             |
| ----------------- | ------------------------------------------ |
| Kernel            | `Linux 6.8.0-1055-gke`                     |
| Distribution      | Debian GNU/Linux 13 (trixie)               |
| Architecture      | `x86_64`                                   |
| Windows host      | None available                             |
| Windows CI runner | None configured (see `RELEASE_GATE.md` §2) |
| Windows VM        | None available                             |

No genuine Windows x64 execution environment was available during Phase 8. Therefore:

- **No native Windows check was executed.** Install, first launch, language/theme switching,
  trade workflow, evidence preview, analytics, backup/restore, offline launch, update,
  uninstall data retention, and Windows data-directory/ACL behavior are all **NOT VERIFIED**.
- Nothing in this document is simulated. A Windows NSIS installer _was_ cross-built on Linux
  and structurally inspected; that is a packaging check, not a Windows acceptance check. See
  `PACKAGING.md` §1.
- Running the installer under Wine is **not** accepted as Windows evidence and was not used
  as such. Wine only ran `rcedit` to stamp version resources during the cross-build.

This section records why Phase 8 could not close the Windows gates. It is not a statement
about the current repository and it is not a substitute for the checklist below.

## 2. Current baseline (post-merge)

PR #16 is merged. Start every acceptance run from the current `main`, not from the old Phase 8
feature branch.

```powershell
git clone https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT.git
cd RiskPilot.SIT
git fetch origin
git switch main
git pull --ff-only origin main
git status --short
git rev-parse HEAD
```

- `git status --short` must print nothing before testing begins.
- `git rev-parse HEAD` must match the `main` HEAD currently shown on GitHub. Record it in
  §2.1, and verify it again after the run.
- If a clone already exists, skip `git clone` and `cd`, then start at `git fetch origin`.
- Do not check out `feature/es-journal-phase-08-release-hardening`; it is merged and is no
  longer the baseline.
- Do not test from a stale local `main`. `git pull --ff-only` must succeed; if it fails,
  resolve the divergence before testing.

### 2.1 Baseline record

Fill this in before running any gate. Leave a field blank if it was not observed; do not
guess.

| Field                                                             | Value |
| ----------------------------------------------------------------- | ----- |
| Tested `main` commit SHA (`git rev-parse HEAD`)                   |       |
| `main` tree SHA (`git rev-parse HEAD^{tree}`, optional)           |       |
| `git status --short` output                                       |       |
| Date and time of test                                             |       |
| Tester                                                            |       |
| Windows edition and build (`winver`)                              |       |
| Architecture (`Is64BitOperatingSystem`, `PROCESSOR_ARCHITECTURE`) |       |
| Application version                                               |       |
| Installer filename, size, and SHA-256                             |       |

## 3. Requirements before testing

- Native Windows 10 or Windows 11 x64 only. Linux results, Wine runs, and cross-builds are
  not substitutes for native Windows acceptance.
- Use a clean Windows user profile where the checklist requires it, so first-launch and
  per-user install behavior are exercised honestly.
- Protect existing application data before testing. If the machine already has
  `%LOCALAPPDATA%\ES-Trading-Journal`, back it up first. Do not overwrite, delete, or migrate
  real journal data during acceptance testing.
- Record command output, logs, screenshots, and defects as you go. A gate is not passed
  unless reproducible evidence is recorded in §5.

## 4. Owner-execution checklist

Run this on a real Windows 10 or Windows 11 x64 machine, in a clean user profile, from a
fresh clone of the current `main`. Record the command output and the installer SHA-256 with
the results.

### 4.1 Build from source

```powershell
cd apps\es-trading-journal
npm ci
npm run rebuild:native
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run dist
Get-FileHash "release\ES Trading Journal Setup 0.1.0.exe" -Algorithm SHA256
```

| #   | Gate                       | Expected                                    | Result |
| --- | -------------------------- | ------------------------------------------- | ------ |
| 1   | `npm ci`                   | Exit 0                                      | [ ]    |
| 2   | `npm run rebuild:native`   | Exit 0; `better-sqlite3` built for Electron | [ ]    |
| 3   | `npm run typecheck`        | Exit 0                                      | [ ]    |
| 4   | `npm run lint`             | Exit 0                                      | [ ]    |
| 5   | `npm run format:check`     | Exit 0                                      | [ ]    |
| 6   | `npm test`                 | Exit 0 (Phase 8 run: 30 files, 271 tests)   | [ ]    |
| 7   | `npm run build`            | Exit 0                                      | [ ]    |
| 8   | `npm run dist`             | Exit 0; NSIS `.exe` produced                | [ ]    |
| 9   | Installer SHA-256 recorded | 64 hex characters                           | [ ]    |

### 4.2 Install and first launch

| #   | Gate                                                                               | Result |
| --- | ---------------------------------------------------------------------------------- | ------ |
| 10  | Install into a clean Windows user profile; no admin prompt for per-user install    | [ ]    |
| 11  | First launch creates the data root `%LOCALAPPDATA%\ES-Trading-Journal`             | [ ]    |
| 12  | `journal.db` is created and the app reaches the dashboard without errors           | [ ]    |
| 13  | Data directory ACL: only the current user (and `SYSTEM`/`Administrators`) can read | [ ]    |
| 14  | `journal.db` inherits a restrictive ACL; no `Everyone`/`Users` write access        | [ ]    |

### 4.3 Functional acceptance

| #   | Gate                                                                  | Result |
| --- | --------------------------------------------------------------------- | ------ |
| 15  | Switch English → Persian; layout becomes RTL; numeric fields stay LTR | [ ]    |
| 16  | Switch Persian → English; layout returns to LTR                       | [ ]    |
| 17  | Theme Light, Dark, and System; System follows an OS theme change live | [ ]    |
| 18  | Create a manual trade; edit it; open its post-trade review            | [ ]    |
| 19  | Attach a chart evidence image; preview it; reopen after restart       | [ ]    |
| 20  | Analytics screen renders with real recorded trades                    | [ ]    |
| 21  | Create a backup; restore it; confirm the restored data matches        | [ ]    |
| 22  | Launch with the network adapter disabled; app is fully usable         | [ ]    |

### 4.4 Update, uninstall, and data retention

| #   | Gate                                                                        | Result |
| --- | --------------------------------------------------------------------------- | ------ |
| 23  | Install a newer build over the existing installation                        | [ ]    |
| 24  | After update, existing data is intact and migrations complete               | [ ]    |
| 25  | Uninstall removes the app binaries                                          | [ ]    |
| 26  | Uninstall **preserves** `%LOCALAPPDATA%\ES-Trading-Journal`                 | [ ]    |
| 27  | Manual deletion of the data root removes all journal data (documented path) | [ ]    |

### 4.5 Recording the result

Attach to the acceptance PR or issue, and summarize in §5:

- `Get-FileHash` output for the installer;
- `winver` output (Windows version and build);
- `[Environment]::Is64BitOperatingSystem` and `$env:PROCESSOR_ARCHITECTURE`;
- the exact commands run and their exit codes;
- a note for every gate marked `[ ]` above.

## 5.1 Owner-reported Stage 1 — installation and initial launch

**Result: PASS for the Stage 1 smoke-test scope; owner-reported on 2026-12-09.**

The owner reported the following results from a native Windows x64 installation:

| Check | Result | Owner-reported observation |
| --- | --- | --- |
| Run the Windows installer | PASS | Installation completed without errors. |
| Launch the installed application | PASS | Application launched correctly. |
| Open the main screen | PASS | Main screen opened without errors. |
| Switch English and Persian | PASS WITH MINOR DEFECT | Language switching works; a small number of warnings remain in English while Persian is selected. |
| Switch Light and Dark themes | PASS | Both themes work correctly. |
| Close and relaunch the application | PASS | Application relaunched correctly. |
| Fully uninstall and reinstall, then launch again | PASS | A complete uninstall/reinstall was performed; the reinstalled application launched correctly. |

**Disposition:** Stage 1 (installation and initial launch) is complete and must not be repeated as a pending test stage. The Persian localization defect is tracked separately and does not invalidate the installation/launch pass.

**Evidence limitations:** This is an owner-reported result, not independently observed by the repository maintainer. The exact Windows edition/build, installer filename and SHA-256, tested commit SHA, screenshots/logs, clean-profile status, database creation, and Windows ACL behavior were not supplied. Do not infer or mark those separate gates as passed. The uninstall/reinstall observation confirms relaunch after reinstall; it does not establish that user data survives uninstall.

## 5. Evidence and result record

Do not mark any gate passed without recorded, reproducible evidence. Attach or link:

| Evidence item                                              | Value / location |
| ---------------------------------------------------------- | ---------------- |
| Tested `main` commit SHA                                   |                  |
| `git status --short` output                                |                  |
| Windows edition and build (`winver`)                       |                  |
| Architecture                                               |                  |
| Installer filename and SHA-256                             |                  |
| Application build/artifact identity                        |                  |
| Installation result (gates 10–14)                          |                  |
| Database creation and persistence result                   |                  |
| UI, language, RTL/LTR, and theme results                   |                  |
| Trade entry/edit/review results                            |                  |
| Evidence attachment and preview results                    |                  |
| Analytics results                                          |                  |
| Backup and restore results                                 |                  |
| Offline launch result                                      |                  |
| Update and uninstall data-retention results                |                  |
| Logs (paths and relevant excerpts)                         |                  |
| Screenshots and screen recordings                          |                  |
| Observed defects (ID, severity, description, reproduction) |                  |
| Overall result                                             |                  |

## 6. What the Linux cross-build does and does not prove

| Claim                                                | Status                                    |
| ---------------------------------------------------- | ----------------------------------------- |
| The NSIS target produces a PE installer              | Verified (cross-build, `MZ` header)       |
| `better-sqlite3` ships a `win32-x64` Node-API binary | Verified (present in `app.asar.unpacked`) |
| The installer runs on Windows                        | **Not verified**                          |
| The app launches on Windows                          | **Not verified**                          |
| Windows ACLs are restrictive                         | **Not verified**                          |
| Update and uninstall behave as documented            | **Not verified**                          |

A cross-built installer is a convenience for the owner. The authoritative release build
remains `npm run dist` on Windows x64.
