# EA golden JSONL fixtures (`mt5-riskpilot/1.1`)

These files are the producer side of the cross-repository contract proof in
`tests/integration/ea-journal-contract.test.ts`. Each `.jsonl` file holds exactly one compact
JSONL line, byte for byte what the standalone exporter writes on the wire.

## Provenance

| Item                       | Value                                                                     |
| -------------------------- | ------------------------------------------------------------------------- |
| Producer repository        | `RiskPilot-mql5-app`                                                      |
| Producer commit            | pinned in `MANIFEST.json` (`producerCommit`)                              |
| Producer fixture directory | `tests/journal_exporter/fixtures` (P17 golden pack)                       |
| Contract                   | `mt5-riskpilot/1.1`, `docs/integrations/MT5_JOURNAL_JSONL_CONTRACT_V1.md` |

The 12 canonical files are the P17 golden fixtures re-serialized as a single line. Field
names, values, and key order are preserved; only the pretty-printed JSON indentation is
removed. `MANIFEST.json` records the source file, the source file SHA-256, and the vendored
line SHA-256 for every entry.

Two derived vectors cover cases the canonical examples cannot express on their own. They are
deterministic transforms of a canonical fixture and are labelled `"kind": "derived"` in the
manifest:

| File                                 | Derived from | Transform                                                                                                                                   |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `derived/14_02_out_by.jsonl`         | 14.2         | `entry` `out` -> `out_by`, new event id and idempotency key                                                                                 |
| `derived/14_01_second_account.jsonl` | 14.1         | second published test-salt fingerprint (login `87654321`), alias B, new event id and idempotency key; ticket numbers deliberately unchanged |

## Decimal precision pack

The `precision/` subdirectory holds the shared contract-v1 decimal precision fixtures. The same
JSONL lines and `MANIFEST.json` are vendored from `RiskPilot-mql5-app`. They cover the six-place
ceiling, 0.001 lots, trailing zeros, and one over-scale rejection for each deal field. The
Journal must accept the accepted lines and reject the over-scale lines with
`UNSUPPORTED_DECIMAL_SCALE`.

## Synthetic data only

The account fingerprints use the published test salt from contract section 6.6. No production
salt, live/demo credential, real account number, token, or password is present.
`14_09_credential_field.jsonl` deliberately carries the synthetic `login` key and the fake
value `12345678`; it is a rejection vector, not a credential.

## Regenerating

Regeneration requires a sibling checkout of `RiskPilot-mql5-app` at the pinned commit. For
each canonical fixture, parse the source JSON and write
`JSON.stringify(value)` with compact separators plus one trailing newline. Do not hand-edit a
line to make a test pass. If the contract changes, update the P01 contract, the P17 producer
fixtures, and this manifest together.

## Known documentation drift

The P01 contract sections 8.5 and 14.6 and the P17 fixture README still say a positive wire
commission must be rejected with `UNSUPPORTED_REBATE_COST`. Migration `0010_signed_rebate_costs`
and the P19 importer now accept a signed rebate, and this harness proves that accepted
behaviour. The raw INOUT fixture is rejected at the v1 schema boundary because the `entry`
enum excludes `inout`, so the P17 `UNSUPPORTED_REVERSAL` code is not the code the Journal
emits, although the deal is never applied. Both differences are recorded in the PR as
limitations, not hidden by changing the fixtures.
