# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- ES Trading Journal Phase 8 release hardening: trusted-sender IPC validation, packaged
  dev-server rejection, CSP and renderer sandbox guards, `0700`/`0600` local file
  permissions, SQLite `secure_delete`, redacted main-process errors, credential detection
  in JSON/CSV/backup exports, release QA matrix tests, and a 2,000-trade performance
  benchmark. Release QA, security, performance, user, packaging, and deferred-work
  documents are under `apps/es-trading-journal/docs/phase-08/`. A Windows x64 NSIS
  installer was cross-built from the `better-sqlite3` Node-API prebuild; Windows
  install/first-launch remains an owner gate, and this repository has no GitHub CI for the
  Phase 8 branch. See `docs/phase-08/RELEASE_GATE.md`. No schema migration and no
  NinjaTrader/Rithmic integration were added.
- ES Trading Journal Phase 00 package under `docs/ES_Trading_Journal/phase-00/`:
  PRD, technical design, data dictionary, analytics specification, screen/field
  inventory, open decisions, traceability matrix, and a proposed SQLite schema review
  copy. No application code, migration, or integration adapter is included.
- ES Trading Journal Phase 5 performance analytics: domain metric catalogue, closed
  position aggregation, net/gross P/L, win rate, profit factor, averages, expectancy in
  currency and R, realized R, deterministic equity/drawdown, rule adherence, execution
  score, N/coverage, data issues, breakdowns, source trace, dashboard filters, and
  English/Persian light/dark/RTL screens. Read-only over the Phase 2–4 schema; no new
  migration. No NinjaTrader/Rithmic integration or predictive analytics.

## [0.1.0] - 2026-11-19

### Added

- Position sizing with `InstrumentSpec` and `size_position`: exact `Decimal`
  maths, never rounds a quantity up, `BELOW_MIN_QTY` / `CAPPED_AT_MAX` statuses,
  round-turn commission and slippage in ticks.
- Daily risk guard with `DailyRiskGuard`, `GuardConfig`, `EquityUpdate`,
  `OrderRequest`, `Fill`, `Decision`, `DecisionKind`, `GuardState` and `Reason`:
  session baselines, absolute or percentage loss limits, warning threshold,
  trailing drawdown, open-position and trade-count caps, sticky lockout with a
  single `FLATTEN_ALL`, and JSON-serialisable state that survives restarts.
- DST-safe session boundaries with an explicit definition for gap and overlap
  days (`America/Chicago` tests on 2026-03-08 and 2026-11-01).
- Strict TOML configuration (`load_config`, `load_instruments`, `AppConfig`) with
  dotted-key error messages and no floating point anywhere.
- Command-line interface (`riskpilot size`, `riskpilot simulate`,
  `riskpilot validate-config`, `riskpilot --version`) with documented exit codes
  `0`, `2` and `3`.
- Examples: `examples/instruments.toml`, `examples/config.toml`,
  `examples/config_chicago.toml`, `examples/day_breach.csv`,
  `examples/dst_day.csv`.
- Documentation: `docs/ARCHITECTURE.md`, `docs/CONFIG.md`, `docs/DECISIONS.md`.
- CI workflow running ruff (lint + format), mypy `--strict` and pytest with a
  90 % line and branch coverage gate on Python 3.11, 3.12 and 3.13.

### Notes

- Runtime dependencies: none (standard library only).
- No `LICENSE` file is shipped, by the owner's decision.

[Unreleased]: https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/hamedfallahi00120-cmyk/RiskPilot.SIT/releases/tag/v0.1.0
