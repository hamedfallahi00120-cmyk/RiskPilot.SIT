# Shared decimal precision fixtures

These nine JSONL lines are byte-identical to
`RiskPilot-mql5-app/tests/journal_exporter/fixtures/precision`.

Contract v1 accepts at most six significant decimal places for volume, price, commission, fee,
swap, and profit. `MANIFEST.json` pins the SHA-256 of every line and records the expected
producer reason for a rejection. Do not hand-edit a line to make a test pass. Change the
contract, the producer mapper, the consumer parser, and both fixture copies together.

`precision_09_trailing_zeros_accepted.jsonl` deliberately carries trailing zeros. The Journal
accepts them as the same decimal value; the producer canonicalises them away. This is the only
accepted fixture whose producer line is not byte-identical to the input line.
