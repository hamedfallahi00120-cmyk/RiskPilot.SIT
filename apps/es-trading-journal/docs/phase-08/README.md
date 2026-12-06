# Phase 8 — System QA, security hardening, and production release

Phase 8 verifies the integrated ES Trading Journal and hardens the local desktop shell. It
does not add trading rules, new analytics, NinjaTrader/Rithmic integration, or live MT5
order capability.

## Release documents

| Document                                             | Purpose                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| [RELEASE_GATE.md](RELEASE_GATE.md)                   | Pre-merge release decision plus current post-merge status.              |
| [WINDOWS_ACCEPTANCE.md](WINDOWS_ACCEPTANCE.md)       | Current-main acceptance baseline and the owner-execution checklist.     |
| [RELEASE_QA_REPORT.md](RELEASE_QA_REPORT.md)         | Test matrix, exact commands, pass/fail evidence, and unverified items.  |
| [SECURITY_REVIEW.md](SECURITY_REVIEW.md)             | Threat model, findings, remediation, and residual risk.                 |
| [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md)       | Documented 2,000-trade benchmark and budgets.                           |
| [USER_GUIDE.md](USER_GUIDE.md)                       | Setup, language/theme, journal workflow, backup/restore, MT5 read-only. |
| [RELEASE_NOTES.md](RELEASE_NOTES.md)                 | Changes, versioning policy, migration compatibility, limitations.       |
| [PACKAGING.md](PACKAGING.md)                         | Build commands, artifacts, install/update/uninstall, data retention.    |
| [DEFERRED_WORK.md](DEFERRED_WORK.md)                 | Explicitly out-of-scope and blocked work.                               |
| [performance-results.json](performance-results.json) | Machine-readable benchmark output from `npm run test:perf`.             |

## Scope guard

- ES CME discretionary intraday journaling remains manual-first.
- Auction Market Theory and market context stay first; Order Flow remains evidence.
- ES Futures and index CFDs remain separate datasets.
- The MT5/RiskPilot integration remains read-only and optional.
- NinjaTrader and Rithmic are not implemented and are not part of this release.

## Status

### Implementation and merge

Phase 8 implementation is complete and merged into `main` through PR #16. PR #16 is
**merged** — not open, draft, or awaiting review. The merge commit is
`adf6a31a975c98807d5e2477dca7a34ec1f84e9d` (2026-12-06). The implementation described in this
directory is therefore present in `main`.

### Verification performed

Checks were run in the Phase 8 workspace on Linux x64 (Debian 13): `npm ci`, native rebuild,
typecheck, lint, formatting checks, unit tests, UI release tests, build, and a packaged Linux
smoke test passed. A Windows NSIS installer was cross-built on Linux with Wine and
structurally inspected. See [RELEASE_GATE.md](RELEASE_GATE.md) §3 for the exact commands,
results, and environment.

These are local Linux results. The Windows cross-build proves only that the NSIS target
produces a PE installer and that the `win32-x64` `better-sqlite3` binary is packaged; it does
not prove that the installer runs or that the application launches on Windows.

### Outstanding acceptance

- Native Windows x64 acceptance has **not** been executed. Every Windows gate is open; see
  [WINDOWS_ACCEPTANCE.md](WINDOWS_ACCEPTANCE.md).
- No GitHub Actions runs or check runs exist for Phase 8; see
  [RELEASE_GATE.md](RELEASE_GATE.md) §2.
- Merging PR #16 does not satisfy the release gate and does not make the application
  release-ready. See [RELEASE_GATE.md](RELEASE_GATE.md) §7.

The next activity is native Windows x64 acceptance testing from the current `main` branch.
