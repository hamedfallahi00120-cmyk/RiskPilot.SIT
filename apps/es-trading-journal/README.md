# ES Trading Journal — Application Workspace

This directory is reserved for the standalone Windows desktop journal application.

## Current status

Workspace prepared; implementation has not started. The Phase 00 Product Specification & Technical Design must define the concrete stack, directory layout, domain model, SQLite schema, build pipeline, and acceptance criteria before implementation begins.

## Mandatory product requirements

- Bilingual UI: English and Persian with proper LTR/RTL behavior.
- Themes: System (OS-following), Light, Dark.
- User language/theme choices persist across restarts.
- Local-first app; production persistence must not use browser LocalStorage.
- SQLite with versioned migrations; managed local filesystem storage for screenshot/evidence files.
- Manual trade management is the initial workflow.
- Future RiskPilot/MT5 integration is read-only at first.
- NinjaTrader/Rithmic is out of current scope; keep only a source-agnostic adapter seam for possible future addition.
- Do not introduce trading signals, order routing, or invented trading rules.

See repository-root `ES_TRADING_JOURNAL_START_HERE.md` for the execution protocol and handoff requirements.