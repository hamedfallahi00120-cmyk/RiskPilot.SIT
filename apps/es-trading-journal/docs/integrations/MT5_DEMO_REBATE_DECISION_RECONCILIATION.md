# MT5 Journal Demo and Rebate Contract Reconciliation

**Status:** Owner decision required. Neither option is selected or approved by this document.  
**Audit date:** 2026-12-12  
**Inspected baselines:**  
- `RiskPilot.SIT` `main`: `e998e4596d205d986cdc14e1e943fa0d51bd65f8`
- `RiskPilot-mql5-app` `main`: `03c60c32b1b7a8918bd1d6f9dd909831bb7a5bea`

This is a documentation-only reconciliation. It does not approve a contract interpretation, change runtime behaviour, migrate data, or alter trading/risk logic.

## 1. Executive finding

The current implementation and the P01/P07 contract text do not agree on either topic:

1. **Demo:** the current Journal importer accepts demo events and propagates a demo flag to imported trading-day, setup, and position records. It does not currently enforce the P01 real-only policy, and it does not reject `contest` or `unknown`.
2. **Rebate:** the current Journal importer accepts positive MT5 commission/fee values, normalises them to negative internal costs, persists them, and includes them in net P/L. Migration `0010_signed_rebate_costs` removed the earlier non-negative database checks. P01 and the MQL fixture README still describe rebate rejection.

The MQL exporter currently emits account kind and preserves the broker's raw cost signs. It does not make the Journal's acceptance decision. The SIT tests prove the Journal-side behaviour with synthetic fixtures; they do not prove a live MT5-to-Journal run.

## 2. Current actual behaviour

### 2.1 Demo account events

| Layer | Current behaviour on inspected `main` |
|---|---|
| MQL producer | Reads `ACCOUNT_TRADE_MODE` and emits `account_kind` as `real`, `demo`, `contest`, or `unknown`. |
| SIT parser | The v1.1 schema requires `account_kind` and accepts all four values. Legacy v1.0 has no account-kind field. |
| SIT importer | Resolves an explicit account mapping and does not reject based on account kind. `eventIsDemo(account.isDemo, event)` returns true when either the mapped Journal account has `is_demo=1` or the event says `demo`. |
| Propagation | Deal and position import pass that result into imported positions, setups and trading days. Default analytics exclude flagged demo rows; an explicit demo-only filter can include them. |
| Contest / unknown | Not rejected by the importer and not treated as demo by `eventIsDemo`, unless the mapped Journal account itself has `is_demo=1`. They can therefore enter the ordinary non-demo dataset. |

**Important mismatch:** the existing v1.1 integration test sends `account_kind=demo` while mapping the fingerprint to a non-demo Journal account. The event is applied and its position/day/setup are flagged demo, while the destination account remains non-demo. This proves propagation, but also proves there is no account-kind-to-mapped-account consistency gate.

There is a second account-model gap: `trading_accounts.environment` and `trading_accounts.is_demo` are separate fields. The account repository can insert with an `isDemo` option, but the normal AccountService create/update input path does not expose or persist that option. The demo integration test sets `is_demo=1` directly in SQL after account creation.

**Evidence locations**
- Producer mapping: `RiskPilot-mql5-app/Journal/TM_JournalExporterConfig.mqh`, `Journal/TM_JournalEventMapper.mqh`, `Journal/RiskPilotJournalExporter.mq5`.
- Consumer parser/types: `RiskPilot.SIT/apps/es-trading-journal/src/shared/integration-schemas.ts`, `domain/integration/types.ts`.
- Import decision and propagation: `data/services/integration-service.ts` — `eventIsDemo`, `processEvent`, `applyDealEvent`, `applyPositionEvent`, `ensurePosition`.
- Account flag storage/configuration: `data/migrations/0001_initial.up.sql`, `0002_manual_trade_core.up.sql`, `data/repositories/account-repository.ts`, `data/services/account-service.ts`, `src/shared/trade-schemas.ts`, `src/shared/trade-types.ts`.
- Behaviour tests: `tests/integration/integration-service.test.ts` (legacy demo import around the demo-account test; v1.1 demo-kind test later in the file).

### 2.2 Rebate and signed costs

| Layer | Current behaviour on inspected `main` |
|---|---|
| MQL producer | Reads `DEAL_COMMISSION` and `DEAL_FEE`; serialises their original signed values. A charge remains negative on the wire; a rebate remains positive. |
| SIT parser | Accepts signed decimal values. `normalizeMt5Cost` negates commission and fee exactly once; null remains null. Swap and profit pass through. |
| Database | Migration `0010_signed_rebate_costs` removes the prior non-negative CHECK constraints for commission/fee in `positions`, `executions`, and `deals`. |
| Accounting | Internal positive commission/fee means expense; internal negative means rebate/credit. Net P/L is `gross - commission_internal - fee_internal + swap`. |
| Tests | Unit, integration, and cross-repository golden-fixture tests assert that positive wire rebate is accepted and persisted as a negative internal cost. |

**Evidence locations**
- Producer raw-sign mapping: `RiskPilot-mql5-app/Journal/TM_JournalEventMapper.mqh`; producer contract map: `docs/journal-exporter/PRODUCER_FIELD_MAP_V1.md`.
- Consumer sign normalisation: `RiskPilot.SIT/apps/es-trading-journal/src/shared/integration-schemas.ts` — `normalizeMt5Cost` and v1.1 payload mapping.
- Schema migration: `RiskPilot.SIT/apps/es-trading-journal/data/migrations/0001_initial.up.sql` (original CHECK constraints) and `0010_signed_rebate_costs.up.sql` (removes them).
- Aggregation: `domain/integration/reconcile.ts`, `domain/trading/aggregate.ts`.
- Tests/fixtures: `tests/unit/integration-schemas.test.ts`; `tests/integration/integration-service.test.ts`; `tests/integration/ea-journal-contract.test.ts`; SIT golden fixture `tests/fixtures/ea-golden-jsonl/14_06_rebate.jsonl`; producer fixture `RiskPilot-mql5-app/tests/journal_exporter/fixtures/14_06_rebate.json`.

## 3. Conflicting contract statements

| Topic | Contract / documentation statement | Current implementation evidence |
|---|---|---|
| Demo default | P01 `MT5_JOURNAL_JSONL_CONTRACT_V1.md` §6.8: accept real only; reject demo, contest and unknown. | v1.1 parser accepts all four; importer has no such rejection gate; demo propagation test passes. |
| Demo legacy | P07 `EVENT_CONTRACT.md` error table identifies `DEMO_ACCOUNT` as a rejection. | The legacy demo import test applies demo events when the mapped Journal account is flagged demo. |
| Demo exporter policy | MQL `PRODUCER_FIELD_MAP_V1.md` says the default Journal policy rejects non-real. | Producer emits the account kind; current importer accepts demo and does not reject contest/unknown. |
| Rebate persistence | P01 ADR §7 and P01 contract §§2.4, 8.5, 14.6 say a rebate is rejected until an owner decision and migration. | Migration 0010 and P19 importer accept and persist signed rebates; P29 round-trip test asserts the result. |
| Rebate fixture result | MQL `tests/journal_exporter/fixtures/README.md` expects `UNSUPPORTED_REBATE_COST`. | That README describes a stale consumer result; the producer fixture itself correctly preserves the positive wire sign. SIT's `tests/fixtures/ea-golden-jsonl/README.md` already records this drift. |

The P01 ADR and contract both label themselves **Proposed** and explicitly state that owner approval is not recorded. The later migration and tests establish actual implementation behaviour; they do **not**, by themselves, establish owner approval of the changed contract.

## 4. Owner decisions required

### OD-D1 — Demo account acceptance and propagation

**Option A — Real accounts only (strict P01 default)**

- Accept v1.1 only when `account_kind=real`.
- Reject `demo`, `contest`, and `unknown` with explicit, stable rejection codes.
- For legacy v1.0, which has no `account_kind`, accept only through a mapping to a non-demo Journal account; reject mappings to demo accounts.
- Do not create new demo positions from MT5 import. Existing demo records remain untouched.

**Compatibility impact:** preserves the P01 real-only rule, but breaks current demo-import workflows and the existing demo-import tests. Legacy v1.0 cannot independently prove the upstream account kind, so the mapping becomes the policy boundary. Existing stored demo rows are not deleted by this option.

**Option B — Explicitly mapped real and demo accounts (recommended technically)**

- Accept v1.1 `real` only when mapped to a non-demo Journal account; accept v1.1 `demo` only when mapped to a Journal account explicitly flagged `is_demo=1`.
- Reject mismatches (demo event to a non-demo account and real event to a demo account), plus reject `contest` and `unknown` until separately decided.
- For legacy v1.0, where the event has no account kind, classify only from the explicitly mapped Journal account's `is_demo` flag. Do not infer the account kind from an alias or environment string.
- Propagate `is_demo=1` consistently to the imported day, setup and position. Keep demo rows excluded from default analytics and available only through explicit demo filters.
- Before implementation, make the account's `is_demo` designation configurable through the supported account input path; today the database field exists but the normal AccountService input path does not maintain it.

**Compatibility impact:** retains intentional demo testing with isolation, but a mapped demo account must be configured before import. Existing v1.1 tests that route a demo event into a non-demo account must be changed to assert rejection; add matching-map pass and mismatch rejection tests. v1.0 remains usable, but its classification is only as reliable as the explicit mapping.

### OD-D2 — Rebate acceptance and accounting sign convention

**Option A — Reject rebates (strict non-negative internal costs)**

- Preserve raw MT5 sign on the wire and keep the one-time parser normalisation.
- Reject any event whose wire commission or fee is positive, using `UNSUPPORTED_REBATE_COST`; negative charges and zero remain acceptable.
- Do not use `Math.abs` or reinterpret a positive rebate as an expense.
- Decide how to treat already persisted negative internal rebate rows before restoring any non-negative database CHECK. A new CHECK cannot be safely added while those rows remain.

**Compatibility impact:** stops new rebate ingestion and conflicts with the current signed-cost database model. Existing negative rows need an explicit preservation, quarantine, or approved conversion plan; they must not be silently rewritten. Tests and golden fixture outcomes must change to expect rejection at the consumer boundary.

**Option B — Accept signed costs (recommended technically; current implementation)**

- Preserve MT5 raw sign on the wire.
- Normalise commission and fee exactly once: `internal = -wire`; positive internal value is expense and negative is rebate/credit.
- Pass swap and profit through unchanged.
- Keep signed values in storage and calculate `net = gross - commission_internal - fee_internal + swap`.
- Never apply `Math.abs` or negate costs a second time.

**Compatibility impact:** matches the existing migration, importer and tests, preserves broker-reported economics and requires no new production schema migration on the inspected main. It requires the P01/P07 and MQL fixture documentation to be reconciled after owner approval. Existing v1.0 and v1.1 event signs remain compatible because the producer emits raw MT5 values and the consumer owns the single normalisation boundary.

## 5. Technical recommendation (not an owner decision)

- **Demo:** prefer **Option B**, but only with strict mapping consistency. The Journal already has a demo data model and analytics exclusion; rejecting all demo data would discard a useful isolated test stream. The current permissive implementation is not the recommended final policy because it allows a demo event to attach to a non-demo account and lets contest/unknown events enter ordinary analytics. The account `is_demo` flag should be made explicitly configurable and used as the mapping-side authority.
- **Rebate:** prefer **Option B**. It preserves the source's signed economic meaning, is already implemented end-to-end in the importer, and avoids silently converting a credit into an expense. The signed storage migration is already present. The P01 proposed rejection rule is stale relative to this implementation.

These are technical recommendations only. Owner must select OD-D1 and OD-D2 separately before any runtime or schema-policy change.

## 6. Files affected after owner approval

The lists below are conditional change inventories, not authorisation to modify them.

### RiskPilot.SIT — consumer and contract

**Demo**
- `apps/es-trading-journal/src/shared/integration-schemas.ts` — retain/validate account-kind input; add targeted parser tests as required.
- `apps/es-trading-journal/data/services/integration-service.ts` — implement the selected acceptance and mapping-consistency gate; keep propagation in one place.
- `apps/es-trading-journal/data/repositories/account-repository.ts` and `data/services/account-service.ts` — expose and persist the account demo designation if Option B is chosen.
- `apps/es-trading-journal/src/shared/trade-schemas.ts` and `src/shared/trade-types.ts` — carry the explicit demo designation through account create/update inputs.
- `apps/es-trading-journal/domain/integration/types.ts` — only if stable decision/rejection types need to be added.
- Existing `trading_accounts.is_demo` storage was added by `data/migrations/0002_manual_trade_core.up.sql`; no new column is inherently required for Option B. Add a new migration only if the approved policy needs persisted policy metadata or a deliberate data repair.

**Rebate**
- `apps/es-trading-journal/src/shared/integration-schemas.ts` — Option A: reject positive wire commission/fee at the import boundary. Option B: current transform remains.
- `apps/es-trading-journal/data/migrations/0010_signed_rebate_costs.up.sql` — already provides signed storage for Option B. Option A needs an approved plan for existing negative rows before any CHECK restoration.
- `apps/es-trading-journal/domain/integration/reconcile.ts` and `domain/trading/aggregate.ts` — retain the current formula for Option B; change only if the owner chooses a different signed accounting convention.
- Contract/docs: `docs/integrations/ADR-0001-mt5-journal-jsonl-contract-v1.md`, `docs/integrations/MT5_JOURNAL_JSONL_CONTRACT_V1.md`, `docs/phase-07/EVENT_CONTRACT.md`, `tests/fixtures/ea-golden-jsonl/README.md`.

**SIT tests and fixtures**
- `apps/es-trading-journal/tests/unit/integration-schemas.test.ts`
- `apps/es-trading-journal/tests/integration/integration-service.test.ts`
- `apps/es-trading-journal/tests/integration/ea-journal-contract.test.ts`
- `apps/es-trading-journal/tests/integration/integration-account-sources.test.ts`
- `apps/es-trading-journal/tests/fixtures/mt5-contract-v1.ts`
- `apps/es-trading-journal/tests/fixtures/ea-golden-jsonl/14_06_rebate.jsonl` and `MANIFEST.json` only if a fixture's expected outcome or bytes change.

### RiskPilot-mql5-app — producer and producer contract

No MQL production logic change is inherently required for either recommended option: the exporter already emits account kind and preserves raw commission/fee signs. The Journal consumer owns acceptance and one-time sign normalisation.

- `docs/journal-exporter/PRODUCER_FIELD_MAP_V1.md` — reconcile the statement that non-real accounts are rejected once OD-D1 is approved.
- `tests/journal_exporter/fixtures/README.md` — correct the stale rebate consumer outcome once OD-D2 is approved. Keep the producer fixture's positive raw rebate value.
- `tests/journal_exporter/test_event_mapper.py`, `test_producer_fixtures.py`, `test_golden_pack.py` — adjust/add producer contract coverage only if the approved decision changes producer requirements or adds demo golden cases.
- `Journal/TM_JournalEventMapper.mqh`, `Journal/TM_JournalExporterConfig.mqh`, `Journal/RiskPilotJournalExporter.mq5` — touch only if the owner explicitly chooses a producer-side emission restriction. Neither proposed recommendation requires that restriction.

## 7. Compatibility and implementation guardrails

- Keep `mt5-riskpilot/1.0` as legacy input and `1.1` as the current deal-only line unless a separately approved versioning decision says otherwise.
- Do not add `account_kind` to the fingerprint input or change the fingerprint algorithm as part of this work; P01 treats that as a breaking identity change.
- Do not modify raw producer sign semantics. The producer must emit broker signs; the consumer must normalise once.
- Keep the two owner decisions independent: approving Demo Option B does not approve Rebate Option B, and vice versa.
- No behaviour is to be changed until the owner records both choices. No PR in this work is to be merged by the agent.

## 8. Owner decision record

| Decision | Option A | Option B | Owner selection | Date / note |
|---|---|---|---|---|
| OD-D1 Demo acceptance and propagation | Real only | Explicitly mapped real + demo | **PENDING** | |
| OD-D2 Rebate and signed-cost accounting | Reject rebates | Accept signed costs | **PENDING** | |

**Disposition:** Current implementation is documented above. Both owner decisions remain pending. This document does not authorise a production change.
