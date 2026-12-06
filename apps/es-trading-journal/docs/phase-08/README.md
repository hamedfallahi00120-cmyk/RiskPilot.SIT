# Phase 8 — System QA, security hardening, and production release

Phase 8 verifies the integrated ES Trading Journal and hardens the local desktop shell. It
does not add trading rules, new analytics, NinjaTrader/Rithmic integration, or live MT5
order capability.

## Release documents

| Document                                             | Purpose                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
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

The application and its automated gates are green on Linux x64. A Windows x64 NSIS
installer was cross-built from the `better-sqlite3` 13.2 Node-API prebuild and structurally
inspected. It has not been launched on Windows, so install/first-launch/update/uninstall
remain owner/CI gates. Run `npm run dist` on a Windows x64 build host before publishing.
See [PACKAGING.md](PACKAGING.md) and [RELEASE_QA_REPORT.md](RELEASE_QA_REPORT.md).
