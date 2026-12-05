# ES Trading Journal — Phase 00 Package

Status: **specification complete, awaiting owner approval**. No product feature code,
desktop shell, database migration, or integration adapter is implemented by this phase.

## Baseline

| Item | Value |
|------|-------|
| Repository | `hamedfallahi00120-cmyk/RiskPilot.SIT` |
| Baseline branch | `main` |
| Baseline HEAD | `8c0ec984651f46f12be7c8ac593e4c83089ac95b` |
| Baseline tree | `08efb11993af1e00a8063930d7d9e02548123b12` |
| Phase branch | `feature/es-journal-phase-00-product-spec` |
| Source handoff | `docs/ES_Trading_Journal/ES_Trading_Journal_Developer_Handoff_FA.md` |
| Visual reference | `docs/ES_Trading_Journal/references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` |

The v0.2 HTML is the authoritative visual/interaction reference. The older
`docs/ES_Trading_Journal/ES_Trading_Journal_Blueprint.html` is legacy and is not a
specification for this phase. The HTML prototype uses `localStorage` and demo records;
neither is production persistence.

## Deliverables

| Document | Purpose |
|----------|---------|
| `PRD_v1.0.md` | Product requirements, workflows, scope, states, acceptance criteria |
| `TECHNICAL_DESIGN_v1.0.md` | Architecture, stack decision, migrations, backup, security, test strategy |
| `DATA_DICTIONARY_v1.0.md` | Domain relationships, ERD, deletion policy, samples |
| `DATA_DICTIONARY_COLUMNS_CORE_v1.0.md` | Column definitions for trading-day, setup, position, execution, review, psychology, and evidence tables |
| `DATA_DICTIONARY_COLUMNS_CATALOG_v1.0.md` | Column definitions for catalog, integration, audit, and custom-field tables |
| `OPEN_DECISIONS.md` | Owner decisions required before or during implementation |
| `SCREEN_INVENTORY_v1.0.md` | Screens, fields, validation, persistence, localization |
| `ANALYTICS_SPEC_v1.0.md` | Metric formulas, units, prerequisites, worked examples |
| `TRACEABILITY_MATRIX_v1.0.md` | Handoff requirement to screen/entity/phase/test mapping |
| `PHASE_00_COMPLETION_REPORT.md` | Baseline, checks actually run, limitations, and Phase 1 handoff |
| `schema/0001_initial_part1.proposed.sql` and `schema/0001_initial_part2.proposed.sql` | Proposed initial SQLite DDL; not applied by this phase |

## Reading order

1. `OPEN_DECISIONS.md` — identify decisions that block Phase 1.
2. `PRD_v1.0.md` — confirm product intent and scope.
3. `TECHNICAL_DESIGN_v1.0.md` — confirm architecture and stack.
4. `DATA_DICTIONARY_v1.0.md` and the proposed DDL — confirm the data contract.
5. `ANALYTICS_SPEC_v1.0.md` — confirm metric definitions.
6. `SCREEN_INVENTORY_v1.0.md` — confirm field behaviour.
7. `TRACEABILITY_MATRIX_v1.0.md` — confirm nothing in the handoff was dropped.

## Phase gate

Phase 1 must not start until the owner either approves this package or records
different decisions in `OPEN_DECISIONS.md`. Decisions marked **blocking** must be
resolved before the affected implementation work begins. No trading rule, risk
limit, or strategy criterion is defined by this package.

## Explicit exclusions

No feature implementation, live EA or broker connection, NinjaTrader/Rithmic work,
production data migration, or UI redesign. The prototype is not described as a
production application.
