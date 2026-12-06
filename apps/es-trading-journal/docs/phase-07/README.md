# Phase 7 — Read-only MT5 / RiskPilot integration

This phase adds a read-only ingestion path from the local MetaTrader 5 (MT5) / RiskPilot
environment into the journal. The journal remains fully usable when MT5, the EA, or the
bridge is offline.

## Documents

| Document                                                   | Purpose                                                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [SOURCE_CAPABILITY_AUDIT.md](./SOURCE_CAPABILITY_AUDIT.md) | What MT5 can actually provide, from which API, and with which limits. Also records the missing RiskPilot MQL5 source. |
| [EVENT_CONTRACT.md](./EVENT_CONTRACT.md)                   | Versioned JSONL event contract, identity rules, field tables, and examples.                                           |
| [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)               | Local setup, outbox location, mapping, scan, and recovery steps.                                                      |
| [FAILURE_MODES.md](./FAILURE_MODES.md)                     | Offline, duplicate, late, out-of-order, partial-close, correction, and security failure modes.                        |
| [COMPLETION_REPORT.md](./COMPLETION_REPORT.md)             | Delivered files, migrations, commands, test results, and known gaps.                                                  |

## Implementation map

| Layer                              | Files                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain contract and reconciliation | `domain/integration/types.ts`, `domain/integration/reconcile.ts`, `domain/integration/redact.ts`                                                                         |
| Database migration                 | `data/migrations/0005_mt5_readonly_integration.up.sql`                                                                                                                   |
| Persistence                        | `data/repositories/integration-repository.ts`, `data/services/journal-data.ts`                                                                                           |
| Ingestion orchestration            | `data/services/integration-service.ts`, `data/services/integration-log.ts`                                                                                               |
| Desktop bridge                     | `electron/integration-handlers.ts`, `electron/main.ts`, `electron/preload.ts`                                                                                            |
| Renderer                           | `src/features/integration/IntegrationScreen.tsx`, `src/services/preview-integration.ts`, `src/shared/integration-schemas.ts`                                             |
| Tests                              | `tests/integration/integration-service.test.ts`, `tests/integration/integration-ui.test.tsx`, `tests/unit/integration-reconcile.test.ts`, `tests/fixtures/mt5-events.ts` |

## Provider boundary

The provider-neutral boundary is the versioned event envelope stored in `ea_events` plus
explicit source, account, and instrument mapping. MT5-specific validation is isolated in
`src/shared/integration-schemas.ts`; MT5-specific reconciliation is isolated in
`data/services/integration-service.ts`. No speculative NinjaTrader/Rithmic interface or
placeholder class is added. A future adapter can reuse the same envelope, mapping,
idempotency, and raw-payload rules.

## Non-goals

This phase does not route orders, change SL/TP, alter EA risk settings, relay through the
cloud, listen on a LAN, or infer CME futures order flow from an MT5 CFD feed. It does not
add a NinjaTrader or Rithmic adapter.
