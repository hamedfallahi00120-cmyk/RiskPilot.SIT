# Phase 8 — System QA, security hardening, and production release

Phase 8 verifies the integrated ES Trading Journal and hardens the local desktop shell. It
does not add trading rules, new analytics, NinjaTrader/Rithmic integration, or live MT5
order capability.

## Release documents

| Document                                             | Purpose                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| [RELEASE_GATE.md](RELEASE_GATE.md)                   | Release decision: local vs Windows vs owner-only gates, CI status.      |
| [WINDOWS_ACCEPTANCE.md](WINDOWS_ACCEPTANCE.md)       | Windows x64 status and the owner-execution checklist.                   |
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

## Release status

Read [RELEASE_GATE.md](RELEASE_GATE.md) for the authoritative decision. In short:

- **Automated and local checks**: pass on Linux x64 in the Phase 8 workspace.
- **Native Windows x64 acceptance**: not executed. No Windows host or runner was available.
  Every Windows gate is open; see [WINDOWS_ACCEPTANCE.md](WINDOWS_ACCEPTANCE.md).
- **GitHub CI**: no check runs or Actions runs exist for the Phase 8 branch, and the workflow
  file is absent from the repository. This PR is **not** CI-green.
- **Packaging**: a Windows NSIS installer was cross-built on Linux and structurally inspected.
  It was never run on Windows. The recommended release build is `npm run dist` on Windows x64.

PR #16 stays open and in Draft until the owner completes the Windows acceptance checklist or
explicitly accepts those gates as a post-merge risk in writing.
