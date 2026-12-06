# ES Trading Journal — AI Execution Start Here

**Repository:** `hamedfallahi00120-cmyk/RiskPilot.SIT`
**Application:** ES Trading Journal (Windows desktop)
**Current baseline:** `main` — inspect the live HEAD before every phase; never assume a prior SHA.
**Status:** Phases 00–08 are merged on `main`. Phase 8 system QA, security hardening, and release packaging was delivered through PR #16, which is **merged** — not open, draft, or awaiting review. Phase 8 implementation is present in `main`, but the merge does not mean native Windows acceptance is complete or that the application is release-ready. The next outstanding priority is native Windows x64 acceptance testing, run from the current `main` branch with the tested commit SHA recorded. The EA-side emitter remains blocked on the owner-provided RiskPilot MQL5 source.

## Purpose

Build a private, local-first Windows desktop trading journal for discretionary ES intraday trading. This is a journal and analysis application, not a trading bot, signal engine, or order-routing system.

## Existing repository — preserve

The repository already contains the `riskpilot-core` Python library, its CLI, tests, docs, examples, CI and historical media. These are unrelated existing assets and must be preserved. Do not refactor, rename, delete, or weaken their tests/CI merely to accommodate the journal.

The journal must be an isolated application, provisionally under:

```
apps/es-trading-journal/
```

The exact application layout and technology choice are for Phase 00 to assess and document.

## Source references (owner-provided)

Use these as product/design inputs when present:

- `docs/ES_Trading_Journal/ES_Trading_Journal_Developer_Handoff_FA.md` — product and architecture handoff.
- `docs/ES_Trading_Journal/references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` — visual/interaction blueprint.
- `PHASE_00_PRODUCT_SPECIFICATION_TECHNICAL_DESIGN.md` through the approved phase prompt set — execution contracts.

HTML is a prototype and UI reference only. Its LocalStorage implementation is not production persistence. Do not mistake its incomplete UI interactions for approved final behavior.

## Product constraints

- Windows desktop application; choose Tauri/Electron only after the Phase 00 feasibility assessment.
- Local-first production persistence using SQLite and managed filesystem storage for evidence.
- UI must support English and Persian, correct LTR/RTL, and language selection persisted by the user.
- Theme options: System (follows OS preference), Light, Dark; persist explicit preference. System mode must react to OS theme changes.
- Keep numeric trading fields, timestamps, prices, IDs, and technical values correctly LTR in Persian UI.
- Manual trade journaling is core. RiskPilot/MT5 integration is later and read-only initially.
- NinjaTrader/Rithmic is NOT in the current implementation scope. Preserve a clean, source-agnostic adapter boundary so a future connector can be added without rewriting the domain core; do not build, research, or depend on an NT integration now.
- Never invent the owner's entry, exit, risk, or strategy rules. Unknown information stays configurable, optional, or explicitly unresolved.
- Keep ES futures and MT5 CFD data distinct; do not infer CME order-flow data from CFD feeds.
- Separate trade quality/process adherence from financial outcome.
- Synthetic/demo records must be labeled and removable.

## Phase execution protocol

1. The owner supplies **one phase prompt at a time**. Execute only that phase.
2. Before work, fetch current `main` and record actual HEAD SHA and tree SHA in the phase report.
3. Inspect the repository and all relevant references. Identify scope and impacted files.
4. Work on one dedicated branch per phase, named `feature/es-journal-phase-XX-short-name`.
5. Do not automatically merge PRs. Open a PR against `main` when the phase is complete, unless the owner explicitly directs otherwise.
6. Do not proceed to the next phase or implement its scope in advance.
7. Preserve existing riskpilot-core code, tests, documentation, CI behavior and user-owned media.
8. Do not claim tests/builds passed unless they were actually run; include exact commands and results.

## Required phase handoff

For each implementation phase (not Phase 00), provide:

- Updated source code and a runnable/testable Windows build when technically achievable at that phase.
- A UI preview (HTML or app preview) only when that phase changes UI; it must not replace the real app.
- Tests and a test report, including failures and unrun tests.
- A concise phase completion report: scope, key decisions, files changed, build/run instructions, known issues, database migrations/data impact, and next-phase handoff.
- A PR with focused changes; no auto-merge.

Phase 00 must deliver PRD, technical design, data model, technology decision with rationale, phased acceptance criteria, risk/ambiguity register, and a proposed repo layout. Phase 00 must not begin product implementation.

## Final release expectations

The release phase should produce a tested Windows installer (e.g. `.msi` or `.exe` as supported by chosen framework), app build artifacts, source, install/upgrade/uninstall guidance, test report, and validated backup/restore instructions.

Phase 08 is merged, but the release is not complete until native Windows x64 acceptance passes. Start from the current `main` and follow `apps/es-trading-journal/docs/phase-08/WINDOWS_ACCEPTANCE.md`. Linux results and the Windows cross-build are not substitutes for native Windows acceptance.

## Security and safety

- No trading/order-routing capability is to be introduced.
- MT5/RiskPilot connector is read-only at first, independently disableable, resilient to missing/duplicate/delayed events, and must not block app or EA behavior.
- Do not commit credentials, account identifiers, tokens, private trading records, or personal screenshots.
- Use aliases and synthetic data in tests and documentation.
- No destructive database changes without migration, backup, and explicit acceptance.

## Owner approval gate

At the end of each phase, stop and wait for owner review/approval before the next phase.
