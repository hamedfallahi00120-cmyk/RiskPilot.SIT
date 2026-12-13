# Owner-Approved Multi-Database Architecture Contract

**Status:** OWNER-APPROVED ARCHITECTURE DECISIONS — BINDING FOR FUTURE IMPLEMENTATION  
**Decision record date:** 2026-12-13  
**Repository:** `hamedfallahi00120-cmyk/RiskPilot.SIT`  
**Decision basis:** The owner explicitly approved the proposed architecture principles and then delegated selection of the remaining architecture decisions to the engineering assistant, instructing that they be resolved on the owner's behalf and recorded in the repository as owner decisions.  
**Audited baseline:** `main` at `1ec4dbdcb570f7a643e9f7c8f2ff103036bf0f13`  
**Implementation state:** Documentation decision only. No application code, database, schema, runtime setting, exporter behaviour, or production routing is changed by this record.

---

## 1. Authority, scope and interpretation

This document is the authoritative owner decision record for the multi-database architecture of ES Trading Journal and its MT5 RiskPilot integration.

The choices below close the architecture decision set A-OD-01 through A-OD-22. They are recorded as owner decisions under the explicit delegation dated 2026-12-13. The engineering rationale and implementation constraints are binding. A future implementation phase may choose ordinary internal details only where they preserve these decisions and invariants.

A new owner decision is required only if implementation discovers that a selected decision is technically impossible, conflicts with a pre-existing approved contract, or would require changing one of the invariants below. Routine implementation details, test design, migration mechanics and code structure do not reopen these decisions.

### 1.1 Separation from other decision registers

- The product register `docs/ES_Trading_Journal/phase-00/OPEN_DECISIONS.md` retains its existing OD-01 through OD-25 identifiers and meanings. It is not modified or merged into this architecture register.
- This document uses the separate identifiers **A-OD-01 through A-OD-22**.
- The already approved MT5 policy record `apps/es-trading-journal/docs/integrations/MT5_DEMO_REBATE_DECISION_RECONCILIATION.md` remains authoritative for Demo/legacy-v1.0/rebate policy. This document does not supersede it.
- The existing MT5 JSONL schema and identity contract remain governed by `apps/es-trading-journal/docs/integrations/ADR-0001-mt5-journal-jsonl-contract-v1.md` and its companion contract, subject to their separately recorded approval status. This architecture record does not silently approve a wire-format change.

### 1.2 Terms

- **Workspace database:** `workspace.db`, the global control plane and authoritative account registry.
- **Account database:** one dedicated database for one internal `account_id`; it is the sole authoritative store for that account's trading records.
- **Legacy journal:** `journal.db` while it still contains pre-split or not-yet-cut-over data.
- **Full workspace backup:** a consistency bundle containing all components listed in A-OD-11, including the relevant MT5 outbox snapshot and matching import state.
- **Quarantine:** preserved, non-active legacy material that could not be safely assigned or reconciled. Quarantine is never silently discarded or guessed into an account.

---

## 2. Binding architecture invariants

1. **One owner per trading record.** Every active trading record has exactly one authoritative account database. A retained legacy copy is archival evidence, not a second writable authority.
2. **Account isolation.** An operation for account X may not read or write account Y's database. Cross-account analytics is the only normal cross-account read path and is read-only.
3. **Real/Demo separation.** Each Real or Demo account has its own dedicated database. No Real and Demo data share an account database.
4. **Strict MT5 classification.** MT5 Contest and Unknown events are rejected. Real and Demo events must match the explicitly mapped destination account. Legacy v1.0 classification follows its separately approved explicit-mapping rule.
5. **No silent global fallback.** An account-scoped operation with a missing, unverified, incompatible or unavailable account database fails closed. It never writes to `journal.db` as a fallback.
6. **Workspace is the control plane.** Canonical account identity/registry, global settings, shared catalogue, source registration/configuration and global operation history belong to `workspace.db`; no trade rows or evidence bytes belong there.
7. **Account database is the data plane.** An account database owns its trade lifecycle, reviews, preparation, evidence metadata, account-scoped integration state and account audit history.
8. **Catalogue replicas are not authorities.** Account databases carry read-only catalogue replicas with an explicit revision. They cannot independently redefine shared catalogue rows.
9. **Evidence locality.** An account's evidence metadata and file bytes resolve under that account's evidence root. No account may resolve evidence through another account's root.
10. **Backup completeness.** A backup is called `full` only when every required database, evidence component, registered MT5 outbox snapshot and matching producer/import state has been captured and verified.
11. **Restore consistency.** Multi-component restore is a coordinated, journaled operation with staging, pre-swap validation and rollback. A partial restore is never reported as successful.
12. **Worker quiescence.** Backup, restore, move and split do not proceed while an affected worker/runtime can write to the affected files.
13. **No unsafe checkpoint transfer.** A queue offset/checkpoint is restored or moved only with the exact source-file snapshot it describes. Otherwise replay starts from a safe beginning only when idempotent deduplication is proven; if not, the source is quarantined.
14. **Legacy retention.** `journal.db` and original evidence are retained through migration and after cutover as read-only recovery material. No automatic deletion or destructive compaction is permitted.
15. **No silent reconciliation.** Duplicates, missing parents, ambiguous account ownership and missing evidence are reported and quarantined; no heuristic account assignment or best-effort drop is allowed.
16. **Append-only schema evolution.** Database migrations are forward-only. No schema downgrade or silent destructive repair is allowed.
17. **Minimal global disclosure.** Global diagnostics expose operational aggregates only. Fingerprints, raw logins, passwords, salts, outbox paths, raw payloads and account-level error details are not exposed in global diagnostics.
18. **Existing trading behaviour is outside this architecture change.** Trading decisions, order execution, RiskPilot risk rules, sizing, Copy Trading and broker interaction are not changed by database-routing work.

---

## 3. Owner-approved architecture decision register

All 22 architecture decisions are **CLOSED — OWNER-APPROVED**. The decisions below resolve both the previously approved principles and the remaining implementation-level choices.

| ID | Topic | Owner-approved decision |
|---|---|---|
| A-OD-01 | Account identity authority | `workspace.db` is canonical for account identity and account-to-database registration. Each account DB contains a verified local replica of its own `trading_accounts` row solely for local foreign-key integrity and account-local queries. |
| A-OD-02 | Long-term role of `journal.db` | `journal.db` is a transitional legacy source. After all active accounts are cut over and all write paths are routed, it becomes a read-only legacy archive. It is not a permanent shared trading store and is not automatically deleted. |
| A-OD-03 | Write-routing scope and order | Establish and pass full backup/restore first. Then establish Workspace identity/catalogue, evidence locality, manual trading-data routing, account-owned integration state, account-specific integration workers, analytics/diagnostics, and finally legacy split/cutover. Activate per account only after that account passes its gate. |
| A-OD-04 | Evidence ownership and location | Dedicated account evidence is stored under `<account-database-directory>/evidence/`. The DB stores safe relative paths. Legacy evidence remains in the legacy workspace evidence root until copied and verified. Shared evidence roots between accounts are forbidden. |
| A-OD-05 | Evidence migration and move | Copy evidence bytes; verify SHA-256, byte length and file type; write a migration manifest; retain originals. A missing or mismatched file is explicitly quarantined and reported. Never fabricate a placeholder or delete the original automatically. |
| A-OD-06 | Shared catalogue authority | `workspace.db` is the single authority for shared catalogue data, including instruments, instrument specifications, setup types, session definitions, catalog terms, shared broker/server/symbol mappings and custom-field definitions. Account DBs hold read-only replicas. |
| A-OD-07 | Schema/catalogue compatibility | Fail closed for writes on schema or catalogue mismatch. Permit read-only diagnostics where safe. Known forward migrations require an explicit maintenance/upgrade operation and a verified pre-upgrade backup. Unknown/newer schemas, checksum drift or unrepairable catalogue mismatch are quarantined; no auto-rewrite, downgrade or destructive auto-repair. |
| A-OD-08 | Single-account analytics | A selected dedicated account is read from its verified account DB using a read-only connection. A not-yet-split legacy account may be read from `journal.db` only while its Workspace storage mode explicitly remains `legacy_shared`. A missing or invalid mapping yields an unavailable result, never a fallback to another account. |
| A-OD-09 | Multi-account analytics population | Include all active, registered accounts whose storage is verified, including explicitly selected Demo accounts. Exclude Demo and archived accounts from default totals; expose explicit filters to include them. Include legacy accounts only through an explicit legacy adapter. Missing/unavailable accounts must appear as diagnostics and make completeness visible; they are never silently omitted. Unknown manual accounts are excluded from default aggregate views and require explicit selection. |
| A-OD-10 | Aggregation mechanism | Use live, read-only fan-out over the registered account DBs, with in-memory aggregation. Do not materialise copied trade rows in Workspace. Any later cache is a disposable read-only derivative with explicit invalidation and cannot become an authority. |
| A-OD-11 | Full backup scope and consistency | Full backup includes `workspace.db`, every registered account DB, `journal.db` until legacy retirement, every referenced evidence file, all registered active MT5 JSONL outbox files/snapshots, source/file identity metadata, producer state, queues, checkpoints, sequence diagnostics and the manifest. Capture under a global maintenance lock; use consistent SQLite snapshots, SHA-256 hashes and an atomic archive publish. If any required source is unavailable or inconsistent, report the operation as incomplete—not as a successful full backup. The initial release performs no automatic backup pruning; backups remain until explicit user deletion. |
| A-OD-12 | Workspace backup/restore | `workspace.db` is always part of a full backup and is restored as part of the same bundle. Registry entries are validated against restored account IDs, DB UUIDs, schema and catalogue revisions before the restored workspace is made active. An orphaned registry or unregistered account DB is a restore failure requiring recovery, not a silent repair. |
| A-OD-13 | Restore coordination and rollback | One global operation coordinator serializes backup, restore, move and split. It stops polling, requests worker cancellation, confirms worker exit, closes account runtimes, stages all components, validates the complete set, performs a journaled swap and verifies the result. Any failure triggers rollback. If rollback cannot be verified, the application enters recovery/read-only mode and refuses writes. |
| A-OD-14 | Integration configuration ownership | `workspace.db` owns global integration defaults and the control-plane source registry: source ID, account binding, explicit enablement, registered local outbox location and redacted health summary. Shared instrument mappings live in the Workspace catalogue. Each account DB owns import runs, event application state, producer sequence state, deduplication/replay state, queue/checkpoint offsets and account-specific diagnostics. Raw account logins, credentials and Workspace Salt are never stored or logged. |
| A-OD-15 | Queue/checkpoint ownership | Queue offsets, producer state, sequence diagnostics, deduplication identities and import-run state are owned by the account DB. Every checkpoint is bound to account ID, source ID, producer ID, file identity/hash and a complete-line byte offset. Never copy a checkpoint without the matching outbox bytes. |
| A-OD-16 | Audit and diagnostics ownership | Workspace audit records cover control-plane actions (account registration, attach, move, split, backup, restore, catalogue publication and global configuration). Account DB audit records cover trading, review, preparation, evidence and account-specific import actions. Global diagnostics contain only redacted aggregate health. Audit records are append-only. |
| A-OD-17 | Cross-account information leakage | Global diagnostics may expose status, counts, schema/compatibility state and aggregate health only. Account aliases and per-account aggregate trading metrics may appear only in an explicitly requested multi-account analytics view. Raw fingerprints, logins, file paths, outbox names/content, evidence paths, trade-level rows and unredacted errors remain account-scoped. |
| A-OD-18 | Legacy split activation/retention | Split remains explicit and per-account: verified full backup, fresh preview, user-confirmed target, staged copy, evidence copy/hash verification, queue/outbox consistency, reconciliation manifest, target identity verification, and only then atomic registry cutover. Retain the old rows as read-only archive evidence. Never dual-write and never automatically delete legacy rows. |
| A-OD-19 | Duplicate/missing reconciliation | Exact duplicate identity plus identical payload is deduplicated and recorded. Same identity with conflicting payload, missing parent, unknown account ownership, unassignable row or missing evidence is quarantined with stable reason code and source hash. No guessing, silent skip or automatic assignment. Cutover is allowed only when every source item is migrated or explicitly represented in quarantine; quarantine remains backed up and inspectable. |
| A-OD-20 | Real/Demo/Contest/Unknown policy | Apply the already approved MT5 policy: v1.1 Real must map to a non-Demo account; v1.1 Demo must map to an explicitly Demo account; mismatches are rejected; Contest and Unknown MT5 events are rejected. Legacy v1.0 remains accepted only through an explicit mapping and uses the destination account's authoritative `is_demo` flag because v1.0 has no `account_kind`. Demo data is isolated and excluded from default analytics. An Unknown account may exist only as an explicitly created manual/legacy account; it is never an MT5 import destination by inference. Contest is not a supported journal account class in this scope. |
| A-OD-21 | Worker lifecycle and locking | Fail closed if identity, registration, schema, catalogue, or DB ownership cannot be verified. No fallback to `journal.db`. A single global operation lock is acquired before worker/runtime shutdown and DB operations. If a worker cannot be confirmed exited within the configured timeout, backup/restore/move/split aborts without replacing files. Transient SQLite busy/lock errors may retry without changing event order; permanent identity or compatibility failures do not retry into another DB. |
| A-OD-22 | Preferences authority | `workspace.db` owns global UI/app preferences (language, theme, display timezone, calendar, window/UI preferences and global defaults). Account DBs own account-specific trading defaults (default instrument/session and other account-local preferences). Canonical account facts such as account alias, broker/server, environment, Demo flag, currency and starting balance are Workspace-owned and replicated locally for FK/query needs. During migration, legacy preferences are imported deterministically once; conflicts are recorded, not silently dual-written. |

---

## 4. Data ownership matrix

| Data | Canonical owner | Replication / access rule |
|---|---|---|
| Account ID, alias, broker/server, environment, Demo flag, base currency, starting balance, account active/archive state | `workspace.db` | Verified local `trading_accounts` replica in that account DB only |
| Account-to-DB path, DB UUID, verification state, move/split history | `workspace.db` | No trade data in Workspace |
| Global UI preferences and global integration defaults | `workspace.db` | No account DB becomes global preferences authority |
| Shared catalogue and shared instrument mappings | `workspace.db` | Read-only, revisioned replicas in account DBs |
| Account trades: trading days, setups, positions, orders, executions, deals | That account DB | Never copied as active rows into another account DB |
| Manual trades, notes, reviews, psychology, preparation and trade context | That account DB | Selected account is explicit; unresolved account means refusal |
| Evidence metadata and evidence bytes | That account DB + its evidence folder | Relative paths and verified content hashes; no shared roots |
| Account-bound integration source mirror and import state | Account DB for operational state; Workspace for source registry/configuration | Workspace source binding is the routing authority; queue/checkpoint remains account-owned |
| JSONL outbox source bytes and file manifest | Account import archive/backup bundle | Exact file identity and byte boundary bound to checkpoint |
| Import runs, producer ID/sequence, deduplication, checkpoint, sequence diagnostics | That account DB | Never shared between accounts |
| Control-plane audit (create/attach/move/split/backup/restore/config) | `workspace.db` | Append-only; redacted global index |
| Trading/import/review audit | That account DB | Account-scoped; aggregate-only global diagnostics |
| Analytics output | Derived, not authoritative | Live read-only fan-out; no data ownership transfer |
| Legacy, unmigrated trading rows and unresolved source rows | `journal.db` until explicit per-account cutover; then read-only archive/quarantine | No new account-scoped writes after cutover |
| Backup/restore manifests and operation state | `workspace.db` plus archive manifest | Cross-component hashes and recovery journal |

---

## 5. Backup, outbox and restore contract

This section is deliberately normative because a database-only backup cannot safely restore an importer whose checkpoint points into a missing JSONL file.

### 5.1 Full workspace backup components

A successful full backup contains:

1. The Workspace DB snapshot.
2. Every registered account DB snapshot, including its `account_db_uuid`, account ID and schema/catalogue metadata.
3. The legacy `journal.db` snapshot until the owner-approved legacy-retirement gate is satisfied.
4. Every evidence file referenced by the included databases, plus its relative path, byte length and SHA-256.
5. Every registered active MT5 JSONL outbox file or a precisely bounded immutable snapshot of it.
6. Source identity, producer ID, producer sequence/high-watermark, file identity, complete-line byte boundary, import queues, checkpoints, deduplication state, import runs and sequence diagnostics.
7. A manifest that records each component's identity, relative archive path, size, hash, capture boundary, schema/catalogue revision and validation outcome.

Passwords, broker credentials, raw MT5 logins, Workspace Salt and other secrets are never copied into logs or diagnostic metadata or embedded in the ordinary backup archive. The outbox payload is included as source evidence, not decoded into a second uncontrolled data store. Workspace Salt remains an owner-managed secret and must be preserved separately out-of-band. A restore that lacks the matching secret may restore trading/history data, but MT5 ingestion must remain disabled until the owner re-enters the original secret or explicitly re-establishes the fingerprint mapping. The application must never generate a replacement Salt or silently remap accounts during restore.

### 5.2 Outbox snapshot and checkpoint consistency

- The supported v1 transport remains a local JSONL file outbox. No loopback HTTP listener is introduced by this architecture.
- Outbox files are treated as append-only source evidence. Before implementation relies on prefix snapshots, tests must prove that the producer never mutates bytes before the captured boundary. If that cannot be proven, the backup operation must use a supported producer pause/rotation boundary instead.
- The backup records the source file identity and byte size before copying, captures only a complete newline-terminated prefix, verifies the copied bytes by SHA-256, and records the last complete-line offset.
- The importer checkpoint must not point beyond the captured complete-line boundary. Worker shutdown and DB snapshot occur under the same global operation lock.
- If a registered active outbox is missing, inaccessible, changing before the captured boundary, or inconsistent with its producer/checkpoint state, the operation may produce a clearly labelled partial recovery bundle, but it must not report **Full Workspace Backup: Success**.
- Restore preserves the matching outbox snapshot and checkpoint pair. If a snapshot is unavailable, the importer may reset to the beginning only when stable event identity and deduplication make replay demonstrably idempotent. Otherwise the source remains quarantined and scanning is disabled until reconciled.
- On restore to another machine or a different terminal path, archived JSONL is retained under the account's import archive. Reconnecting the live producer path is a separate explicit source-registration action; the application must not invent or silently rewrite external paths.

### 5.4 Backup retention

The initial implementation does not automatically delete, rotate away or compact backups. The owner may explicitly delete a backup after checking that another verified recovery point exists. A future retention setting may be added as a non-destructive product feature, but it must never remove the last known-good full backup or any archive required by an incomplete migration.

### 5.3 Restore transaction and recovery

1. Acquire the global maintenance lock and enter maintenance mode.
2. Stop the integration polling timer; request worker cancellation and verify all worker processes have exited.
3. Close account runtimes and all writable database handles.
4. Stage and validate the archive without touching active files: manifest, hashes, DB identity, account UUIDs, schema compatibility, catalogue revision, evidence hashes, outbox identity and checkpoint boundaries.
5. Create a safety snapshot of the current installed data set.
6. Swap the complete staged set using a restore journal that records each component's old/new location and state.
7. Validate the installed registry-to-database mapping and run read-only integrity checks.
8. Mark restore complete only after every component passes. Otherwise roll back every swapped component.
9. If rollback cannot be verified, remain in recovery/read-only mode and refuse all trading-data and integration writes until repaired.

Filesystem replacement is not assumed to be a native multi-file atomic transaction. The required guarantee is a journaled all-or-nothing logical restore with verified rollback or explicit recovery mode.

---

## 6. Catalogue, identity and lifecycle rules

- The Workspace catalogue is the single write authority. Stable catalogue IDs are immutable. Referenced items are deprecated or versioned rather than destructively deleted or silently redefined.
- Account DB catalogue replicas must match the authoritative Workspace revision exactly, including the absence of unexpected extra rows. A mismatch blocks writes and triggers explicit synchronization/repair.
- The account registry is authoritative for account ID, database path, database UUID, environment, Demo status and storage mode. Account DB metadata must match the registry before open.
- Account creation reserves a Workspace identity first, creates a new database in a staging location, writes its local identity replica, verifies schema/catalogue/UUID, then marks the registry entry verified. Failure leaves an explicit failed/pending record or removes only the reservation created by that operation; it never replaces an existing file.
- Preference cutover is deterministic: for a global preference key, an existing Workspace value wins; otherwise the legacy Journal value is imported once. A differing legacy value is recorded as a migration conflict and retained in the legacy archive, not dual-written. Account-specific trading defaults are initialized from the approved app defaults (or a one-time explicit legacy selection) and thereafter are owned by that account DB. No trading/risk rule is invented as part of preference migration.
- A database may not be attached to a different account merely because broker, server, symbol, alias or account currency match. The internal account ID and database UUID must match.
- One active writable runtime owns a given database path. Analytics uses read-only connections. Move, split, backup and restore are serialized by the global coordinator.
- Schema upgrades are forward-only. A known older schema may be upgraded only through the explicit maintenance path after a verified backup. Newer/unknown schemas and checksum drift are not downgraded or auto-repaired.

---

## 7. Legacy migration and cutover contract

- New accounts are provisioned directly as dedicated account databases after P1 backup/restore readiness exists.
- Existing legacy accounts remain on `journal.db` until individually split and verified. The account registry explicitly identifies `legacy_shared` versus `dedicated`; the mode is never inferred from file existence alone.
- Before a split: obtain a full backup, generate a fresh deterministic preview, show counts and exclusions, and require explicit account/target confirmation.
- Copy only the selected account's records and account-specific integration sources/state. Never copy every `integration_sources` row into every account DB. Shared instrument maps remain in Workspace.
- Copy and hash-verify evidence bytes. Copy the exact outbox files required by queue/checkpoint state. Never copy a checkpoint ahead of its source bytes.
- Reconcile each source row. Exact duplicate identity and payload is recorded as deduplicated; conflicting or unassignable material is quarantined with stable reason and hash.
- Verify row identity sets, stable IDs, parent relationships, event IDs, file hashes, queue/checkpoint boundaries and database identity. Counts alone are insufficient.
- Switch the Workspace registry to the dedicated target only after all required verification passes. The target becomes the sole active authority. Do not dual-write.
- Retain the legacy source rows and original evidence as read-only archive material. There is no automatic deletion, compaction or sync-back. A rollback after new writes have reached the dedicated DB must preserve those writes; simply pointing the registry back to the stale legacy copy is forbidden.
- `journal.db` becomes globally read-only only when all active account-scoped write paths are routed, all active accounts are dedicated or explicitly quarantined, all integration state is account-owned, evidence migration is reconciled, analytics/diagnostics use the new ownership model, and a full backup plus restore drill has passed.

---

## 8. MT5 integration compatibility boundaries

This architecture decision does not change the producer's trading behaviour or its approved wire contract.

- Keep the existing local JSONL outbox transport for v1. No HTTP listener, network endpoint or alternate transport is added in this work.
- Preserve `mt5-riskpilot/1.0` as the legacy input line and `mt5-riskpilot/1.1` as the current deal-only line unless a separate contract ADR approves a version change.
- The producer continues to emit observed account kind and raw broker commission/fee signs. SIT remains responsible for destination-account validation and the one-time commission/fee sign normalization.
- v1.1 Real must map to a non-Demo account; v1.1 Demo must map to an explicitly Demo account; mismatches, Contest and Unknown are rejected.
- v1.0 has no `account_kind`; it is accepted only through an explicit account mapping and uses that destination account's authoritative `is_demo` flag. Do not infer from alias or `environment` text.
- Demo records remain isolated, propagated with their Demo flag and excluded from default analytics. Explicit Demo analytics remains possible.
- Rebate/signed-cost policy remains as already owner-approved: raw producer signs are preserved; commission and fee are normalized exactly once at the SIT consumer boundary; swap and profit pass through. Do not apply `Math.abs`, negate twice, or rewrite existing signed records.
- Workspace Salt and fingerprint construction are not changed by this document. The Salt is secret material and must not enter source control, ordinary backup archives, logs or diagnostic output. Preserve/restore it through an owner-managed secure channel; without it, integration remains disabled until identity is explicitly re-established.

---

## 9. Implementation roadmap and release gates

The roadmap below is the required dependency order. Each package is a small, separately reviewable PR. No phase authorizes a merge, production deployment or release by itself.

| Phase | Scope | Mandatory exit gate |
|---|---|---|
| P0 | This owner decision record and implementation traceability | Decision record merged; no runtime changes |
| P1 | Full workspace backup v2, including DBs, evidence, outbox snapshots and matching producer/import state; global restore coordinator | Full backup succeeds; disposable full restore drill succeeds; fault-injection rollback/recovery checks pass |
| P2 | Workspace account identity authority, account resolver, shared catalogue authority, preferences/configuration ownership | Registry, account DB identity replicas and catalogue revisions verify; no silent fallback |
| P3 | Account-scoped evidence root, copy/move service and hash manifest | Dedicated test account evidence copy/restore verifies byte-for-byte; originals remain |
| P4 | Manual trade, review, psychology, preparation, note and other trading-data write routing | Selected account is required; writes go only to its verified DB; negative isolation tests pass |
| P5 | Workspace integration source registry/configuration and account-owned producer/queue/checkpoint state; outbox archival and backup/restore handling | Outbox/checkpoint replay and restore tests prove no skipped or duplicated accepted events |
| P6 | Per-account Integration Worker routing and account-specific polling | Two-account isolation, Real/Demo matching, fail-closed routing, dedupe and crash recovery pass |
| P7 | Single/multi-account analytics and diagnostics alignment | Single-account source is correct; multi-account fan-out is read-only; unavailable accounts are disclosed |
| P8 | Legacy preview, evidence/outbox copy, reconciliation/quarantine and per-account split activation | Every source item is migrated or explicitly quarantined; identity/hash/row-set checks pass |
| P9 | Global legacy cutover and `journal.db` read-only state | All active write paths are account-routed; no legacy writer remains; full backup/restore gate passes again |
| P10 | Windows x64 end-to-end acceptance, performance and failure-recovery acceptance | Owner's documented release gate passes; no account leakage, silent fallback or unbacked data path |

### 9.1 Non-negotiable activation gates

- No new account-scoped production write is activated before P1 has passed.
- Integration is activated only after P2–P5 have passed for the target account.
- A release that cannot create and restore a full workspace backup is not production-ready.
- A full backup that omits a registered active outbox or mismatched producer/checkpoint state is incomplete.
- A migration with silently dropped, guessed or unreported records cannot pass.
- A failed identity/compatibility check never falls back to `journal.db`.
- The old journal remains recoverable and read-only after cutover; deleting it is outside this approval.

---

## 10. Decision closure and change control

**Architecture owner decisions remaining open: NONE.**

A-OD-01 through A-OD-22 are resolved by this record. The previously identified implementation-level questions are closed as follows:

- Schema/catalogue mismatch: fail closed; explicit backup-protected repair only.
- Integration configuration: Workspace owns global/default/source-registration configuration; each account DB owns import execution state.
- Duplicate/missing reconciliation: deterministic deduplication only for identical identity and payload; all conflicts/unassignable material is quarantined.
- Preferences: global UI preferences in Workspace; account trading defaults in the relevant account DB.
- MT5 outbox: local JSONL v1 only; exact outbox snapshot and matching producer/checkpoint state are required for a successful full backup.

This closure does not mean that future code may guess at data or bypass tests. Implementation must follow this record. If repository evidence reveals an unavoidable conflict with an existing approved product or integration policy, the implementer must stop the affected work package and provide a narrow compatibility analysis; it must not silently reinterpret either contract.

Any proposal to change account ownership, Real/Demo isolation, the approved MT5 mapping policy, backup completeness, restore safety, evidence retention, no-fallback behaviour or legacy retention requires a new explicit owner decision record. Routine implementation details that preserve this contract do not require another owner decision.

---

## 11. Source and baseline references

The contract was prepared against the source state verified at `1ec4dbdcb570f7a643e9f7c8f2ff103036bf0f13` and the read-only Phase 3.1 / 3.1.1 / 3.2.0-F-R1 audit evidence supplied for this work.

Primary source surfaces reviewed or identified in the audits include:

- `apps/es-trading-journal/electron/main.ts`
- `apps/es-trading-journal/electron/integration-worker.ts`
- `apps/es-trading-journal/electron/integration-worker-host.ts`
- `apps/es-trading-journal/electron/data-management-handlers.ts`
- `apps/es-trading-journal/data/db/workspace.ts`
- `apps/es-trading-journal/data/db/account-database.ts`
- `apps/es-trading-journal/data/db/account-runtime-registry.ts`
- `apps/es-trading-journal/data/services/account-storage-service.ts`
- `apps/es-trading-journal/data/services/account-split-migration.ts`
- `apps/es-trading-journal/data/services/catalogue-replication.ts`
- `apps/es-trading-journal/data/services/evidence-service.ts`
- `apps/es-trading-journal/data/services/backup-service.ts`
- `apps/es-trading-journal/data/services/account-backup-service.ts`
- `apps/es-trading-journal/data/services/restore-service.ts`
- `apps/es-trading-journal/data/services/scoped-analytics-service.ts`
- `apps/es-trading-journal/data/services/cross-account-analytics-service.ts`
- `apps/es-trading-journal/data/services/integration-service.ts`
- `apps/es-trading-journal/data/repositories/preferences-repository.ts`
- `apps/es-trading-journal/domain/integration/account-environment.ts`
- `apps/es-trading-journal/docs/integrations/MT5_DEMO_REBATE_DECISION_RECONCILIATION.md`
- `apps/es-trading-journal/docs/integrations/ADR-0001-mt5-journal-jsonl-contract-v1.md`
- `docs/ES_Trading_Journal/phase-00/OPEN_DECISIONS.md`

The Phase-00 product decision register and the MT5 Demo/Rebate decision record remain separate and unchanged.
