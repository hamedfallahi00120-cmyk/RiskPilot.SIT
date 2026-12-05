# Proposed Schema Files

These files are a **review copy** of the proposed initial SQLite schema. They are not an
applied migration and are not loaded by the application.

| File | Contents |
|------|----------|
| `0001_initial_part1.proposed.sql` | Migration bookkeeping, settings, accounts, instruments, specs, sessions, setup types, integration sources, raw events, imports |
| `0001_initial_part2.proposed.sql` | Trading days, setups, positions, orders, executions, deals, context, reviews, psychology, evidence, audit, custom fields, indexes |

Part 1 must be applied before part 2 with `PRAGMA foreign_keys = ON`. In Phase 1 the two
review parts become one migration file, `data/migrations/0001_initial.up.sql`, after owner
approval. The migration runner, not the SQL file, inserts the `schema_migrations` row and
sets `PRAGMA user_version`.

## Local validation performed in Phase 00

- Applied both files to an in-memory SQLite 3.46 database with foreign keys enabled.
- `PRAGMA integrity_check` returned `ok`; `PRAGMA foreign_key_check` returned no rows.
- Inserted a synthetic account, ES futures instrument, instrument spec, session, setup
  type, trading day, setup, position, execution, context, review, psychology review, and
  evidence row.
- Confirmed a closed position with mismatched quantities is rejected.
- Confirmed `draft` and `cancelled` positions with fills are rejected.
- Confirmed a path-traversal evidence path is rejected.
- Confirmed `NULL` tri-state evidence remains `NULL`.
- Confirmed several deals can link to one execution without violating a uniqueness rule.
- Confirmed duplicate account aliases and duplicate external IDs across soft deletes are
  rejected.
- Counted 25 tables after both parts; `PRAGMA integrity_check` returned `ok`.

These checks validate the DDL shape, not the future application behaviour. Phase 1 must add
automated migration and repository tests.
