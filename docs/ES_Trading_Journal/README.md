# ES Trading Journal — Documentation Index

This directory holds the product handoff, the visual reference, and the Phase 00
specification package.

| Path | Purpose |
|------|---------|
| `ES_Trading_Journal_Developer_Handoff_FA.md` | Product and architecture handoff |
| `references/ES_Trading_Journal_Blueprint_v0.2_Bilingual_Theme.html` | Authoritative visual/interaction prototype |
| `references/README.md` | Role of each HTML reference |
| `phase-00/` | PRD, technical design, data dictionary, analytics, screens, decisions, traceability |
| `phase-00/schema/` | Proposed SQLite DDL review files |
| `phase-03/OWNER_APPROVED_MULTI_DATABASE_ARCHITECTURE.md` | Binding owner-approved multi-database architecture decisions (A-OD-01…A-OD-22), data ownership, backup/restore, MT5 outbox, migration and activation gates |

The legacy `ES_Trading_Journal_Blueprint.html` in this directory is not a specification
for the current phases. It is retained as owner-provided historical material; do not delete
it. The Handoff document points to v0.2 as the authoritative reference. The v0.2 HTML is a
prototype only: it uses `localStorage` and demo records and is not production persistence.

Start with `phase-00/README.md`. Phase 1 must not start until the owner approves the
package or records different decisions in `phase-00/OPEN_DECISIONS.md`.
