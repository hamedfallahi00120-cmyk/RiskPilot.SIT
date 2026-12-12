# P28 — Journal-side integrated regression and acceptance report

**Report date (UTC):** 2026-12-12
**Branch:** `feature/es-journal-p28-acceptance-verification`
**Verified base commit:** `73e12264e43c04425aca7d155e5332b534c8f8ff` (current `main`, P27 merged)
**Working tree at start:** clean (`git status --porcelain` produced no output)
**Application:** `apps/es-trading-journal` (ES Trading Journal `0.1.0`)
**Nature of this change:** documentation only. No runtime source, migration, schema, fixture, or configuration file was modified.

This report records what was actually executed on the verified base commit. It does not claim any test that was not run. It does not claim MetaTrader 5 (MT5) or EA end-to-end behaviour, because that behaviour is produced outside this repository and cannot be proven by Journal-only fixtures.

## 1. Scope and method

The verification checked the merged `main` branch against the P01 JSONL contract and the accepted P-series PR sequence, then ran:

- the full existing Vitest regression suite;
- a focused acceptance subset covering every area named in the P28 task;
- TypeScript typecheck, production build, and ESLint;
- the existing release performance benchmark;
- Prettier formatting status (reported, not changed);
- a read-only inspection of the migration chain for forward-only integrity.

All databases used by the tests are disposable. No owner production database, real MT5 account, or live outbox was read or written.

## 2. Baseline and merge verification

| Check                                              | Command                                                                      | Result                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------- |
| Audit baseline is an ancestor of the verified base | `git merge-base --is-ancestor 62f1709325337658ecc603594e3da06eedc829e5 HEAD` | PASS (exit 0)                    |
| P01 and P02 branches merged                        | `git branch -r --merged main \| grep -E "es-journal-p0[12]"`                 | Both present                     |
| P04–P12, P18–P27 branches merged                   | `git branch -r --merged main \| grep -E "es-journal-p"`                      | All 21 P-series branches present |
| Unmerged P-series branches                         | `git branch -r --no-merged main \| grep -E "es-journal-p"`                   | None                             |
| Working tree clean at start                        | `git status --porcelain`                                                     | PASS (empty)                     |

The P01 contract document [`docs/integrations/MT5_JOURNAL_JSONL_CONTRACT_V1.md`](../integrations/MT5_JOURNAL_JSONL_CONTRACT_V1.md) is present on the verified base commit. It still records owner approval as **not recorded**, so this report does not claim owner approval of the contract.

## 3. Toolchain and environment

| Item               | Value                                                |
| ------------------ | ---------------------------------------------------- |
| Node.js            | `v24.22.3`                                           |
| npm                | `12.2.2`                                             |
| better-sqlite3     | `13.2.0` (in-memory open verified: SQLite `3.54.1`)  |
| OS                 | Linux x64, 4 CPUs, ~15.9 GB RAM                      |
| Dependency install | `npm ci --no-audit --no-fund` — exit 0, 524 packages |

## 4. Commands executed and results

| #   | Command                                            | Exit code | Result                                                                              |
| --- | -------------------------------------------------- | --------- | ----------------------------------------------------------------------------------- |
| 1   | `npm ci --no-audit --no-fund`                      | 0         | 524 packages installed                                                              |
| 2   | `npm run typecheck`                                | 0         | `tsc --noEmit` for renderer and Electron configs passed                             |
| 3   | `npx vitest run` (full suite)                      | 0         | **61 test files, 641 tests passed**, 0 failed                                       |
| 4   | Focused acceptance subset (26 files, listed in §5) | 0         | **26 test files, 377 tests passed**, 0 failed                                       |
| 5   | `npm run build`                                    | 0         | `vite build` + Electron bundles built (renderer, main, preload, integration worker) |
| 6   | `npm run lint`                                     | 0         | ESLint passed with no findings                                                      |
| 7   | `npx vitest run --config vitest.perf.config.ts`    | 0         | 1 performance test passed (see §7)                                                  |
| 8   | `npm run format:check`                             | 1         | 6 pre-existing files fail Prettier; none touched by this change (see §8)            |

The focused subset command was:

```bash
npx vitest run \
  tests/integration/database.test.ts \
  tests/integration/workspace-database.test.ts \
  tests/integration/account-database.test.ts \
  tests/integration/account-storage-service.test.ts \
  tests/integration/account-storage-move.test.ts \
  tests/integration/account-split-preview.test.ts \
  tests/integration/account-split-migration.test.ts \
  tests/integration/account-backup-service.test.ts \
  tests/integration/integration-service.test.ts \
  tests/integration/integration-account-sources.test.ts \
  tests/integration/integration-outbox-incremental.test.ts \
  tests/integration/integration-replay-safety.test.ts \
  tests/integration/integration-instrument-scope.test.ts \
  tests/integration/integration-source-health.test.ts \
  tests/integration/integration-worker-host.test.ts \
  tests/integration/integration-paths.test.ts \
  tests/integration/cross-account-analytics.test.ts \
  tests/integration/analytics-service.test.ts \
  tests/unit/scoped-analytics-service.test.ts \
  tests/unit/integration-schemas.test.ts \
  tests/unit/integration-reconcile.test.ts \
  tests/unit/credential-redaction.test.ts \
  tests/unit/local-paths.test.ts \
  tests/unit/fs-utils.test.ts \
  tests/unit/security.test.ts \
  tests/unit/ipc-security.test.ts
```

## 5. Acceptance criterion → test mapping

Test counts below are from the full-suite run on the verified base commit. Every mapped file passed.

| Acceptance area                    | Test files (tests)                                                                                                                                            | Representative assertions                                                                                                                                                                                 | Result |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P01 contract and schema validation | `tests/unit/integration-schemas.test.ts` (63), `tests/unit/integration-reconcile.test.ts` (15)                                                                | v1.1 golden fixtures; mandatory identity rejection; decimal-string rejection; INOUT part rejection; 1.0 legacy compatibility; major-version rejection; highest-revision reconciliation; rebate signs      | PASS   |
| Migration chain and checksums      | `tests/integration/database.test.ts` (14), `tests/integration/workspace-database.test.ts` (13)                                                                | initial migration checksum recorded; changed file rejected; schema 4→5→6→7→8 upgrades without data loss; workspace migrations checksummed and forward-only                                                | PASS   |
| Account identity and fingerprint   | `tests/integration/account-database.test.ts` (15), `tests/integration/integration-service.test.ts` (43)                                                       | identity metadata in `app_meta`; wrong account/fingerprint rejected; fingerprint resolved to exactly one account and survives alias rename; unknown fingerprint fails closed                              | PASS   |
| External-ticket collision          | `tests/integration/integration-service.test.ts` (43), `tests/integration/account-split-preview.test.ts` (7)                                                   | identical MT5 tickets independent per account; cross-account reference fails closed; duplicate external tickets reported with account-scope resolution                                                    | PASS   |
| Broker/server symbol mapping       | `tests/integration/integration-instrument-scope.test.ts` (4)                                                                                                  | same raw symbol independent per broker; explicit confirmation before repointing; per-broker routing; instrument spec effective at deal time                                                               | PASS   |
| Workspace bootstrap                | `tests/integration/workspace-database.test.ts` (13)                                                                                                           | independent workspace DB; legacy DB left byte-identical; preferences copied idempotently; conflicts reported; duplicate registrations rejected                                                            | PASS   |
| Two-account runtime                | `tests/integration/account-database.test.ts` (15)                                                                                                             | two independent account DBs; closing one does not affect the other; duplicate account/file opens rejected                                                                                                 | PASS   |
| Create / attach / move / recovery  | `tests/integration/account-storage-service.test.ts` (13), `tests/integration/account-storage-move.test.ts` (27)                                               | create+verify+register; never overwrite; attach without migrating; corrupt/newer/wrong-account rejection; crash-safe move; recovery at each failure phase; reconnect after disconnected destination       | PASS   |
| Explicit legacy split              | `tests/integration/account-split-preview.test.ts` (7), `tests/integration/account-split-migration.test.ts` (19)                                               | per-account preview reconciliation; null/ambiguous/orphan handling; stale preview refusal; explicit confirmation; verified backup requirement; rollback/resume of interrupted split                       | PASS   |
| Source / outbox configuration      | `tests/integration/integration-account-sources.test.ts` (4), `tests/integration/integration-outbox-incremental.test.ts` (3)                                   | independent outboxes; fail-closed for network/relative/protected/duplicate paths; wrong-fingerprint rejection; incremental appended-range reads; cached queue depth                                       | PASS   |
| Demo / rebate / reversal           | `tests/integration/integration-service.test.ts` (43), `tests/unit/integration-schemas.test.ts` (63)                                                           | demo events excluded from default analytics; signed rebates preserved; reversal close/open parts applied with distinct identities and exact economics                                                     | PASS   |
| Replay / offset safety             | `tests/integration/integration-replay-safety.test.ts` (9)                                                                                                     | replaced file offset reset; truncated file re-read with idempotency; rewrite detection; partial last/first line handling; crash after commit; offset not advanced past failed line; sequence gap recorded | PASS   |
| Analytics parity                   | `tests/integration/cross-account-analytics.test.ts` (7), `tests/integration/analytics-service.test.ts` (9), `tests/unit/scoped-analytics-service.test.ts` (3) | union of verified account facts matches single-dataset report; explicit combined starting equity; mixed-currency blocking; unavailable accounts disclosed; single-account scope unchanged                 | PASS   |
| Backup / restore isolation         | `tests/integration/account-backup-service.test.ts` (5)                                                                                                        | one-account backup/restore leaves the other unchanged; foreign backup refused; interrupted restore rolled back; shared evidence root refused; wrong-account DB refused                                    | PASS   |
| Worker                             | `tests/integration/integration-worker-host.test.ts` (8)                                                                                                       | own connection; duplicate worker refused; cancel/resume without duplication; main thread stays responsive; busy DB recovery; restart after worker exit; clean shutdown                                    | PASS   |
| Path security                      | `tests/integration/integration-paths.test.ts` (22), `tests/unit/local-paths.test.ts` (20), `tests/unit/fs-utils.test.ts` (5)                                  | control characters/null bytes rejected; ancestor/protected-path collision rejected; symlink/junction/reparse rejection; UNC rejection; managed-root containment including filesystem roots                | PASS   |
| Redaction and IPC security         | `tests/unit/credential-redaction.test.ts` (33), `tests/unit/security.test.ts` (7), `tests/unit/ipc-security.test.ts` (6)                                      | nested sensitive-key redaction; credential text detection; fingerprint/alias not flagged; IPC sender validation; packaged vs dev origin handling                                                          | PASS   |
| Source health and logs             | `tests/integration/integration-source-health.test.ts` (3), `tests/unit/integration-health.test.ts` (10), `tests/unit/integration-log.test.ts` (5)             | idle→sequence-gap transition; unread bytes and quarantine; unavailable outbox; stored error sanitization; bounded logs                                                                                    | PASS   |

## 6. Migration chain and integrity inspection

The migration directories were inspected read-only:

- Account database: `data/migrations/0001_initial.up.sql` through `0011_outbox_replay_identity.up.sql` — 11 files, versions contiguous `0001`–`0011`, no gaps, no duplicates.
- Workspace database: `data/migrations/workspace/0001_workspace_registry.up.sql` through `0004_account_split_migrations.up.sql` — 4 files, contiguous `0001`–`0004`.
- No `*.down.sql` files exist anywhere in the application tree. The chain is forward-only.
- `data/db/migration-runner.ts`:
  - reads files matching `^(\d+)_(.+)\.up\.sql$`, sorts ascending, and rejects duplicate versions;
  - stores a SHA-256 checksum per applied migration in `schema_migrations`;
  - rejects a changed migration file after it was applied (`Checksum mismatch`);
  - rejects a database newer than the bundled schema;
  - applies each migration and its registry insert inside one transaction.
- The `DROP INDEX`, `DROP TABLE`, and `DROP COLUMN` statements in migrations `0007`, `0008`, and `0010` are data-preserving rebuild steps (drop old index after replacing it, copy rows into a new table before dropping the old table, copy a column before dropping the temporary source column). The upgrade tests assert data preservation across schema 4→8.

Conclusion: the chain is checksum-verified and forward-only, and the existing rollback/transaction controls are intact. This change does not add, remove, or edit a migration.

## 7. Performance benchmark result

`npx vitest run --config vitest.perf.config.ts` passed (exit 0, 1 test, ~11.6 s). Measured on the verified base commit:

| Metric                | Value    | Budget       | Result |
| --------------------- | -------- | ------------ | ------ |
| Startup               | 128 ms   | < 5,000 ms   | PASS   |
| Seed 2,000 trades     | 8,355 ms | < 120,000 ms | PASS   |
| Trade list            | 14 ms    | < 3,000 ms   | PASS   |
| Analytics report      | 60 ms    | < 10,000 ms  | PASS   |
| CSV export            | 124 ms   | < 5,000 ms   | PASS   |
| Evidence attach (100) | 408 ms   | < 30,000 ms  | PASS   |
| Evidence list         | 4 ms     | < 3,000 ms   | PASS   |
| Evidence preview      | 12 ms    | < 5,000 ms   | PASS   |
| Backup                | 1,168 ms | < 20,000 ms  | PASS   |

The benchmark rewrites the tracked `docs/phase-08/performance-results.json`. That file was restored with `git checkout --` after the run, so it is not part of this change.

## 8. Failures and unavailable checks

### Test failures

None. The full suite (641 tests) and the focused subset (377 tests) both passed with exit code 0.

### Pre-existing formatting failure

`npm run format:check` exits 1 on the verified base commit. It reports six files that this change does not touch:

- `tests/integration/database.test.ts`
- `tests/integration/setup-type-sync.test.tsx`
- `tests/unit/trade-form-state.test.ts`
- `docs/phase-08/OWNER_ACCEPTANCE_AND_TEST_LEDGER.md`
- `docs/phase-08/RELEASE_GATE.md`
- `docs/phase-08/WINDOWS_ACCEPTANCE.md`

This is a pre-existing repository condition, not a regression introduced here. Fixing it is out of scope for a verification-only change. The new report file is formatted with the repository Prettier configuration.

### Unavailable / out-of-scope manual checks

- **EA-side end-to-end ingestion:** the RiskPilot MQL5 exporter lives in a different repository (`RiskPilot-mql5-app`). Journal-only fixtures cannot prove that a real EA emits a contract-conformant line, that the file handshake succeeds, or that a real MT5 terminal writes the expected bytes. This report does not claim those results.
- **Native Windows runtime and installer:** Windows Acceptance is owner-accepted/closed in [`OWNER_ACCEPTANCE_AND_TEST_LEDGER.md`](./OWNER_ACCEPTANCE_AND_TEST_LEDGER.md). It was not re-run here and is not claimed.
- **Real account data:** never used. All integration tests run against temporary SQLite databases and synthetic JSONL fixtures.

## 9. Data safety

- All database and evidence tests create disposable directories via `mkdtemp` and remove them in `finally` blocks.
- Tests read the migration SQL from `data/migrations` but write databases only to temporary directories.
- The repository's `data/` directory contains no runtime database, and `git status --porcelain` was clean before this report was added.
- No production database, live outbox, or real MT5 account was opened.

## 10. Limitations

- This is a Journal-side regression and acceptance run. It is not an end-to-end MT5/EA acceptance.
- The P01 contract document itself states that owner approval is not recorded; this report does not imply otherwise.
- The verification ran on Linux. Windows-specific filesystem behaviour is covered by unit tests that simulate Windows paths, not by a native Windows execution.
- Formatting debt in six pre-existing files remains; it is reported here and deliberately not fixed.

## 11. Verdict

On base commit `73e12264e43c04425aca7d155e5332b534c8f8ff`:

- typecheck: PASS
- production build: PASS
- ESLint: PASS
- full regression suite: PASS (61 files / 641 tests)
- focused acceptance subset: PASS (26 files / 377 tests)
- performance benchmark: PASS (all budgets met)
- migration chain integrity: PASS (checksum-verified, forward-only, no down migrations, no new migration)
- pre-existing Prettier debt: OPEN (six unrelated files, unchanged)

No test failure was observed. No production data or unrelated file was changed. The remaining gaps are the explicitly unavailable EA-side and native-Windows checks described in §8.
