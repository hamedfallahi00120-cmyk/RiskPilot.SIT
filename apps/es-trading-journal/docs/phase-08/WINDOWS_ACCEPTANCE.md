# Windows x64 acceptance status

## 1. Environment determination

The Phase 8 verification workspace is **Linux x64**, not Windows:

| Item              | Observed value                             |
| ----------------- | ------------------------------------------ |
| Kernel            | `Linux 6.8.0-1055-gke`                     |
| Distribution      | Debian GNU/Linux 13 (trixie)               |
| Architecture      | `x86_64`                                   |
| Windows host      | None available                             |
| Windows CI runner | None configured (see `RELEASE_GATE.md` §2) |
| Windows VM        | None available                             |

No genuine Windows x64 execution environment was available for this review. Therefore:

- **No native Windows check was executed.** Install, first launch, language/theme switching,
  trade workflow, evidence preview, analytics, backup/restore, offline launch, update,
  uninstall data retention, and Windows data-directory/ACL behavior are all **NOT VERIFIED**.
- Nothing in this document is simulated. A Windows NSIS installer _was_ cross-built on Linux
  and structurally inspected; that is a packaging check, not a Windows acceptance check. See
  `PACKAGING.md` §1.
- Running the installer under Wine is **not** accepted as Windows evidence and was not used
  as such. Wine only ran `rcedit` to stamp version resources during the cross-build.

## 2. Owner-execution checklist

Run this on a real Windows 10 or Windows 11 x64 machine, in a clean user profile, from a
fresh clone. Record the command output and the installer SHA-256 with the results.

### 2.1 Build from source

```powershell
git clone https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT.git
cd RiskPilot.SIT
git checkout feature/es-journal-phase-08-release-hardening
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
| 6   | `npm test`                 | 30 files, 271 tests pass                    | [ ]    |
| 7   | `npm run build`            | Exit 0                                      | [ ]    |
| 8   | `npm run dist`             | Exit 0; NSIS `.exe` produced                | [ ]    |
| 9   | Installer SHA-256 recorded | 64 hex characters                           | [ ]    |

### 2.2 Install and first launch

| #   | Gate                                                                               | Result |
| --- | ---------------------------------------------------------------------------------- | ------ |
| 10  | Install into a clean Windows user profile; no admin prompt for per-user install    | [ ]    |
| 11  | First launch creates the data root `%LOCALAPPDATA%\ES-Trading-Journal`             | [ ]    |
| 12  | `journal.db` is created and the app reaches the dashboard without errors           | [ ]    |
| 13  | Data directory ACL: only the current user (and `SYSTEM`/`Administrators`) can read | [ ]    |
| 14  | `journal.db` inherits a restrictive ACL; no `Everyone`/`Users` write access        | [ ]    |

### 2.3 Functional acceptance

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

### 2.4 Update, uninstall, and data retention

| #   | Gate                                                                        | Result |
| --- | --------------------------------------------------------------------------- | ------ |
| 23  | Install a newer build over the existing installation                        | [ ]    |
| 24  | After update, existing data is intact and migrations complete               | [ ]    |
| 25  | Uninstall removes the app binaries                                          | [ ]    |
| 26  | Uninstall **preserves** `%LOCALAPPDATA%\ES-Trading-Journal`                 | [ ]    |
| 27  | Manual deletion of the data root removes all journal data (documented path) | [ ]    |

### 2.5 Recording the result

Attach to the PR:

- `Get-FileHash` output for the installer;
- `winver` output (Windows version and build);
- `[Environment]::Is64BitOperatingSystem` and `$env:PROCESSOR_ARCHITECTURE`;
- the exact commands run and their exit codes;
- a note for every gate marked `[ ]` above.

## 3. What the Linux cross-build does and does not prove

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
