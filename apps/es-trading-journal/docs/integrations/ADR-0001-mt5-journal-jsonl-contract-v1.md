# ADR-0001: Canonical MT5 to Journal JSONL contract v1

**Status:** Proposed. Owner approval is **not recorded**.
**Date:** 2026-12-11
**Phase:** P01
**Deciders:** Owner (pending), engineering
**Companion specification:** [MT5_JOURNAL_JSONL_CONTRACT_V1.md](./MT5_JOURNAL_JSONL_CONTRACT_V1.md)

## Context

ES Trading Journal already has a read-only MT5 ingestion path from Phase 7. That path accepts
`mt5-riskpilot/1.x` JSONL and supports deal, position, order, and account snapshot events. It
keys account mapping on broker/server/account alias and stores volume, price, and money as
micros with at most six decimal places. It rejects `DEAL_ENTRY_INOUT` and rejects rebates because
the cost columns are non-negative.

The P01 prompt asks for one canonical, versioned, deal-only contract with a salted opaque account
identity, exact decimal strings, explicit UTC semantics, a single cost-sign normalisation, and a
producer-side INOUT decomposition. The prompt also refers to audit recommendations `D-01` through
`D-10`. That audit document was not present in RiskPilot.SIT at `62f1709` or in
RiskPilot-mql5-app at `6a40bc8`, and no copy was supplied. The decision topics in the companion
specification are therefore reconstructed from the P01 scope and the existing source. They are
proposed decisions, not evidence of owner approval.

## Decision

Adopt `mt5-riskpilot/1.1` as the canonical deal-only line:

1. **Versioning.** `1.1` is the frozen v1 deal line. `1.0` remains a legacy input. Additive
   minors are accepted. Removing or changing a field, changing a sign, changing the fingerprint
   algorithm, or changing the identity model requires a major bump.
2. **Scope.** Only `deal.executed` and `deal.corrected` are canonical. Order, position,
   account-snapshot, and account-ledger events are excluded.
3. **Identity.** The journal keeps its internal UUID `account_id`. The external identity is
   `account_fingerprint`, an HMAC-SHA256 of the canonical account message with a workspace salt,
   encoded as `mt5fp1_` plus unpadded base64url. The alias is display-only. Raw login, passwords,
   and tokens are never emitted.
4. **Salt.** A 32-byte workspace salt is generated locally, stored with owner-only permissions,
   supplied to the exporter out of band, and never serialised in an event or log.
5. **Time.** `occurred_at` is a UTC RFC 3339 instant with milliseconds. The producer converts
   MT5 server time using the offset in effect at the deal time and records the evidence in
   `time_source`. Ambiguous or DST-gap offsets are rejected rather than guessed.
6. **Numbers.** Volume, price, commission, fee, swap, and profit are decimal strings, never JSON
   numbers. Missing is `null`, not zero. Contract v1 caps deal values at 6 significant decimal
   places, matching the Journal's integer micros storage. An unsupported scale is rejected rather
   than rounded, by the producer (`DEAL_<FIELD>_PRECISION_UNSUPPORTED`) and by the consumer
   (`UNSUPPORTED_DECIMAL_SCALE`).
7. **Signs.** MT5 commission and fee are negated exactly once at the wire boundary. Profit and
   swap pass through. A rebate stays a rebate. The current schema rejects a rebate with
   `UNSUPPORTED_REBATE_COST` instead of converting it.
8. **INOUT.** Raw `inout` is forbidden. The producer emits `<parent>:c` (`out`) and
   `<parent>:o` (`in`) with `close_volume = min(V, C)`, `open_volume = V - close_volume`, and
   exact economics allocation. Both parts carry `parent_volume` and `parent_economics` so the
   consumer can verify the totals.
9. **Revision.** Revision is scoped to `(account_fingerprint, deal.ticket)`. Highest revision
   wins. A lower revision is stale. Same revision with different values is a conflict. Immutable
   fields are explicit.
10. **Producer identity.** `producer_id` is an opaque stable installation ID. `producer_sequence`
    is a per-producer gap detector. Neither is a deal identity or an ordering key.

## Alternatives considered

| Alternative                                              | Why rejected                                                                                                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep `1.0` as the canonical line and add fields in place | `1.0` already includes order/position/account events. Narrowing it in place would be a silent breaking change for existing producers and tests. |
| Use the raw MT5 login as the external identity           | It exposes an account identifier and is easy to enumerate.                                                                                      |
| Use an unsalted hash of the login                        | It is reversible by enumeration and produces the same value in every workspace.                                                                 |
| Use `Math.abs()` for commission/fee                      | It turns a rebate into an expense and overstates costs.                                                                                         |
| Accept JSON numbers for volume and price                 | Binary floating point cannot represent 0.001 lots or broker prices exactly.                                                                     |
| Accept a raw `inout` deal                                | It does not say how much volume closed or opened and cannot be assigned to two position identities.                                             |
| Allocate INOUT profit proportionally                     | Realised profit belongs to the close part. Proportional allocation would put unrealised profit on the new position.                             |
| Use `producer_sequence` as the ordering key              | It is per-producer and can reset after a reinstall. Arrival order and sequence are not authoritative.                                           |
| Include the salt in the JSONL payload                    | It would let anyone recompute fingerprints and would leak the workspace secret.                                                                 |

## Consequences

- The current `1.0` consumer can ingest a `1.1` deal event only through the transition profile:
  alias present, no rebate, scale at most six decimal places, and no reliance on `deal.part`
  verification. The six-place scale is also the canonical v1 limit for deal values.
- A full `1.1` consumer needs a parser update, fingerprint-keyed mapping, producer columns,
  deal-only scope enforcement, exact-decimal handling, INOUT pair verification, time-source
  validation, numeric ticket ordering, and canonical JSON comparison. None of that is in P01.
- A future additive migration is needed for `account_fingerprint`, `producer_id`, and
  `producer_sequence`. A separate decision is needed before allowing negative commission/fee for
  rebates.
- The fingerprint salt becomes an operational secret. Losing it breaks fingerprint continuity
  for new events; restoring it or re-mapping the account is required.
- The contract does not change runtime source, the database, settings, the EA, or test
  behaviour. It is a documentation and decision artefact.

## Open issues

The following are recorded in the companion specification, section 18:

- salt backup and recovery policy;
- rebate persistence;
- alias retention and duplicate display;
- trading-date/session boundary;
- fixed-point versus decimal-string storage;
- INOUT swap allocation;
- lifetime of legacy `1.0` position/order input;
- HMAC availability in the target MQL5 build;
- whether a correction may move a deal between positions;
- `producer_id` stability across an EA reinstall;
- demo/contest account policy;
- whether `account_alias` is permanent.

## References

- [MT5_JOURNAL_JSONL_CONTRACT_V1.md](./MT5_JOURNAL_JSONL_CONTRACT_V1.md)
- `apps/es-trading-journal/docs/phase-07/EVENT_CONTRACT.md`
- `apps/es-trading-journal/docs/phase-07/SOURCE_CAPABILITY_AUDIT.md`
- `apps/es-trading-journal/src/shared/integration-schemas.ts`
- `apps/es-trading-journal/domain/integration/reconcile.ts`
- `apps/es-trading-journal/data/migrations/0005_mt5_readonly_integration.up.sql`
