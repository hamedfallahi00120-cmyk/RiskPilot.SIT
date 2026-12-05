# ES Trading Journal — Application Workspace

This directory is reserved for the standalone Windows desktop journal application.

## Current status

Phase 00 specification is complete and awaiting owner approval. No application code,
desktop shell, database migration, or integration adapter has been implemented.

The approved design package is in
`docs/ES_Trading_Journal/phase-00/README.md`. It defines the stack, repository layout,
domain model, proposed SQLite schema, analytics definitions, screen/field behaviour,
open decisions, and acceptance tests. Phase 1 must not start until the owner approves
the package or records different decisions in
`docs/ES_Trading_Journal/phase-00/OPEN_DECISIONS.md`.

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
