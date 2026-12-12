# MT5 to Journal JSONL contract v1

**Contract line:** `mt5-riskpilot/1.1` (major line 1, canonical deal-only revision)
**Status:** Proposed canonical contract. Owner approval is **not recorded**.
**Phase:** P01 — Contract and identity freeze
**Repository:** `hamedfallahi00120-cmyk/RiskPilot.SIT`
**Reference baselines:** RiskPilot.SIT `62f1709325337658ecc603594e3da06eedc829e5`; RiskPilot-mql5-app `6a40bc8f3f47d315780db44947040a9caa269fb5`
**Companion ADR:** [ADR-0001-mt5-journal-jsonl-contract-v1.md](./ADR-0001-mt5-journal-jsonl-contract-v1.md)

## 0. Document control

This document is the single authoritative specification for the read-only deal events that the
RiskPilot MetaTrader 5 (MT5) exporter writes and ES Trading Journal consumes. It is a
documentation and decision artefact. It does not change runtime source, the database, settings,
the EA, or any test behaviour.

The Phase 7 contract at [`../phase-07/EVENT_CONTRACT.md`](../phase-07/EVENT_CONTRACT.md) remains
the description of the currently implemented `mt5-riskpilot/1.0` consumer. This document
supersedes it **for new producers** and defines the `1.1` target. Section 15 records the exact
compatibility boundary between the two.

### 0.1 Audit evidence limitation

The P01 prompt refers to an audit with recommendations `D-01` through `D-10`. That audit
document was not present in either referenced repository at the stated baseline SHAs, and no
copy was supplied with the prompt. The ten decision topics in section 17 are therefore
reconstructed from:

- the explicit P01 task scope;
- the Phase 7 source capability audit, contract, reconciliation code, and migration;
- the MT5 fields verified in the RiskPilot MQL5 source.

They are **proposed** decisions, not evidence that the owner previously approved them. No
decision in this document is silently presented as owner-approved. Items that cannot be safely
finalised are listed in section 18 as open decisions.

### 0.2 Normative language

`MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT`, and `MAY` are used as requirement levels.

- **Producer**: the RiskPilot EA or any local exporter that writes JSONL.
- **Consumer**: ES Trading Journal.
- **Journal workspace**: one local ES Trading Journal data root.
- **Deal part**: one of the two synthetic deals produced by decomposing an MT5
  `DEAL_ENTRY_INOUT` deal.

## 1. Scope

### 1.1 In scope

- One JSON object per line (JSONL), UTF-8, local file transport.
- Read-only deal events for MT5 `DEAL_TYPE_BUY` and `DEAL_TYPE_SELL`.
- Deal identity, account identity, instrument identity, time, decimal representation, cost
  signs, revision/correction, duplicate handling, and `DEAL_ENTRY_INOUT` decomposition.
- The minimum journal-side validation and rejection rules needed to consume the contract.

### 1.2 Out of scope

- Order transport, order events, position snapshot events, account-ledger events, and
  `account.snapshot`.
- Any journal-to-EA command, order routing, SL/TP change, risk-setting change, or copy trading.
- Network listeners, loopback HTTP, cloud relay, or remote authentication.
- Runtime implementation, database migrations, UI changes, EA source changes, and test changes.
- Real account data, raw login values, passwords, investor passwords, tokens, and secrets.
- Conversion of MT5 CFD data into CME ES futures or order-flow data.

## 2. Versioning and compatibility policy

### 2.1 Version string

The version string is `mt5-riskpilot/<major>.<minor>`.

- The canonical v1 producer emits `mt5-riskpilot/1.1`.
- `mt5-riskpilot/1.0` is the Phase 7 interim contract. It remains a legacy input line.
- A consumer that claims `1.1` support MUST accept every `1.x` line whose added fields are
  optional and whose semantics remain compatible with `1.0` and `1.1`.
- A consumer MUST reject a different major line with `UNSUPPORTED_SCHEMA_VERSION`.
- A producer MUST NOT emit a higher minor line until that minor is published and the consumer
  has been updated.

### 2.2 What requires a major bump

Any of the following is a major-version change:

- removing or renaming a field;
- changing a field from optional to required;
- changing the meaning or sign of an existing field;
- changing the account-fingerprint algorithm, input order, or salt handling;
- changing the revision or idempotency identity model;
- allowing a previously forbidden event family into the canonical line;
- changing the canonical decimal or timestamp encoding.

### 2.3 What may be a minor bump

A minor bump may add optional fields, add optional metadata, or add a new optional extension
key. A minor bump MUST NOT change the meaning of an existing field or make an existing optional
field required.

### 2.4 Compatibility matrix

| Producer line                                                                                       | Consumer `1.0` (Phase 7)                                                           | Consumer `1.1` (target)                                                  |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `mt5-riskpilot/1.0` deal events                                                                     | Accepted, current behaviour                                                        | MUST accept for backward compatibility                                   |
| `mt5-riskpilot/1.0` position/order/account events                                                   | Accepted, current behaviour                                                        | MAY accept as legacy; MUST NOT treat them as canonical v1                |
| `mt5-riskpilot/1.1` with `account.account_alias` present, no rebate, scale at most 6 decimal places | Accepted through the transition profile (section 15.2)                             | Accepted                                                                 |
| `mt5-riskpilot/1.1` without `account.account_alias`                                                 | Rejected (`account.account_alias` is required by the 1.0 schema)                   | Accepted; alias is optional                                              |
| `mt5-riskpilot/1.1` with a rebate                                                                   | Rejected by the non-negative cost schema                                           | Accepted only after the rebate decision in section 18 is resolved        |
| `mt5-riskpilot/1.1` with decimal scale above 6                                                      | Rejected by the micros parser                                                      | Rejected with `UNSUPPORTED_DECIMAL_SCALE`; the producer must not emit it |
| `mt5-riskpilot/1.1` with `deal.part`                                                                | `deal.part` is ignored by the 1.0 schema; each part is treated as an ordinary deal | Verified as an INOUT part pair                                           |
| `mt5-riskpilot/2.0`                                                                                 | Rejected (`UNSUPPORTED_SCHEMA_VERSION`)                                            | Rejected until a 2.x consumer exists                                     |

## 3. Transport and framing

### 3.1 File and line format

- One JSON object per line (JSONL), UTF-8 without a byte-order mark.
- Each line ends with a single LF (`0x0A`). A trailing CR before LF is tolerated and removed by
  the consumer, but a producer SHOULD emit LF only.
- No blank lines, comments, trailing commas, or concatenated objects on one line.
- The consumer processes only complete newline-terminated lines. A partial final line is left
  unread until its newline arrives.
- The maximum accepted line size is 256 KiB (the Phase 7 limit). A larger line is rejected with
  `EVENT_TOO_LARGE` and is not stored.
- The consumer reads local files only. It MUST NOT open a network listener or a remote path for
  this integration.

### 3.2 File naming and rotation

- The producer owns file creation and rotation.
- A file name SHOULD match `^mt5-journal-[A-Za-z0-9._-]{8,64}-[0-9]{8}T[0-9]{6}Z-[0-9]{4}\.jsonl$`.
  Example: `mt5-journal-rp-ea-7f3c9a12-20261205T083000Z-0001.jsonl`.
- The producer MUST NOT use `:` or other characters that are invalid in a Windows file name.
- The producer MUST append only. It MUST NOT rewrite or truncate a file that the consumer may
  already have read.
- If a file is replaced or shrinks, the consumer resets its byte offset to 0 and re-reads it.
  `event_id` and `idempotency_key` prevent double application.

### 3.3 Ordering

- Arrival order is not authoritative.
- The consumer MUST recompute a position from the complete set of the latest deal revisions,
  sorted by `(occurred_at ascending, revision ascending, deal ticket numeric ascending)`.
- A late or out-of-order line therefore converges to the same result.
- `producer_sequence` is advisory for gap detection only. It MUST NOT be used as the primary
  ordering key.

## 4. Envelope

Every line is one JSON object with the fields below. Unknown top-level fields outside
`extensions` are rejected with `UNKNOWN_FIELD` by a `1.1` consumer. A `1.0` consumer strips them.

| Field                 | Required | Type           | Meaning                                                                                    |
| --------------------- | -------- | -------------- | ------------------------------------------------------------------------------------------ |
| `schema_version`      | yes      | string         | Exactly `mt5-riskpilot/1.1` for a canonical v1 producer.                                   |
| `event_id`            | yes      | string         | Stable emission identifier. 8–200 characters from `A-Z a-z 0-9 . _ : -`.                   |
| `event_type`          | yes      | enum           | `deal.executed` or `deal.corrected` in v1.                                                 |
| `source`              | yes      | literal        | `MetaTrader5`.                                                                             |
| `producer_id`         | yes      | string         | Opaque, stable exporter installation identifier. 8–80 characters from `A-Z a-z 0-9 . _ -`. |
| `producer_sequence`   | yes      | integer        | Monotonic per `producer_id`, at least 0, incremented by one per new logical line.          |
| `ea_name`             | yes      | string         | Program name, for example `RiskPilot`. 1–80 characters.                                    |
| `ea_version`          | yes      | string         | EA version or build identifier. 1–80 characters.                                           |
| `occurred_at`         | yes      | string         | Deal execution time in UTC. RFC 3339 with exactly three fractional digits and `Z`.         |
| `idempotency_key`     | yes      | string         | Canonical logical identity. 8–200 characters.                                              |
| `revision`            | yes      | integer        | Per-deal revision, at least 0. Default is not implicit; the producer MUST emit it.         |
| `supersedes_event_id` | no       | string or null | The event this correction replaces.                                                        |
| `account`             | yes      | object         | Account identity and metadata.                                                             |
| `instrument`          | yes      | object         | Instrument identity and metadata.                                                          |
| `deal`                | yes      | object         | Deal economics. Required for every v1 event.                                               |
| `time_source`         | no       | object         | How the producer resolved server time to UTC.                                              |
| `extensions`          | no       | object         | Producer-specific optional data. The consumer MUST ignore unknown keys here.               |

`position`, `order`, and any other event-family object are not part of canonical v1. A `1.1`
producer MUST NOT emit them. A `1.1` consumer MUST reject an event that carries them with
`UNSUPPORTED_EVENT_TYPE` or `UNSUPPORTED_FIELD`.

## 5. Field source matrix

Every field below has either a verified MT5 source or a stated derivation. The MT5 source names
are the documented MQL5 constants/functions; the RiskPilot MQL5 source at the reference baseline
uses the same names for deals and account/symbol data.

### 5.1 Envelope fields

| Field                 | Source or derivation                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `schema_version`      | Contract constant. Not an MT5 field.                                                                                    |
| `event_id`            | Producer-generated. Recommended UUIDv7, or `<producer_id>:<producer_sequence>`.                                         |
| `event_type`          | Producer classification: `deal.executed` for a first emission, `deal.corrected` for a higher-revision correction.       |
| `source`              | Contract literal. Not an MT5 field.                                                                                     |
| `producer_id`         | Producer-generated once per installation, from a CSPRNG. Not derived from login, password, or account number.           |
| `producer_sequence`   | Producer-maintained counter. MT5 has no equivalent.                                                                     |
| `ea_name`             | `MQL_PROGRAM_NAME` or the configured EA name.                                                                           |
| `ea_version`          | `#property version` or the build identifier.                                                                            |
| `occurred_at`         | `DEAL_TIME_MSC` (or `DEAL_TIME` if millisecond data is unavailable), converted from server time to UTC. See section 10. |
| `idempotency_key`     | Derived as `mt5:1:<account_fingerprint>:<deal.ticket>:<revision>`.                                                      |
| `revision`            | Producer-maintained. MT5 has no deal revision field.                                                                    |
| `supersedes_event_id` | Producer-maintained. Optional.                                                                                          |
| `time_source`         | Derived from the server-time conversion. See section 10.3.                                                              |
| `extensions`          | Producer-defined. Must not contain credentials.                                                                         |

### 5.2 Account object

| Field                 | Required   | Source or derivation                                                                                                        |
| --------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| `account_fingerprint` | yes        | Derived from `ACCOUNT_COMPANY`, `ACCOUNT_SERVER`, `ACCOUNT_LOGIN`, `ACCOUNT_CURRENCY`, and a workspace salt. See section 6. |
| `account_alias`       | no in 1.1  | Owner-chosen display label. Not an MT5 identity and not a credential.                                                       |
| `broker`              | yes        | `ACCOUNT_COMPANY`.                                                                                                          |
| `server`              | yes        | `ACCOUNT_SERVER`.                                                                                                           |
| `currency`            | yes        | `ACCOUNT_CURRENCY`, uppercase ISO 4217.                                                                                     |
| `account_kind`        | yes in 1.1 | `ACCOUNT_TRADE_MODE`: `ACCOUNT_TRADE_MODE_REAL`, `ACCOUNT_TRADE_MODE_DEMO`, or `ACCOUNT_TRADE_MODE_CONTEST`.                |

### 5.3 Instrument object

| Field                 | Required | Source or derivation                                                                                                          |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `symbol`              | yes      | `DEAL_SYMBOL` or `SYMBOL_NAME`. Exact raw symbol, no case folding.                                                            |
| `asset_class`         | yes      | Journal classification, not an MT5 field. The producer may use `SYMBOL_PATH` as a hint. The journal mapping is authoritative. |
| `currency`            | yes      | `SYMBOL_CURRENCY_PROFIT`, uppercase ISO 4217. This is the symbol's profit currency, not the account currency.                 |
| `digits`              | no       | `SYMBOL_DIGITS`.                                                                                                              |
| `point`               | no       | `SYMBOL_POINT`, decimal string.                                                                                               |
| `trade_contract_size` | no       | `SYMBOL_TRADE_CONTRACT_SIZE`, decimal string.                                                                                 |
| `volume_min`          | no       | `SYMBOL_VOLUME_MIN`, decimal string.                                                                                          |
| `volume_step`         | no       | `SYMBOL_VOLUME_STEP`, decimal string.                                                                                         |
| `volume_max`          | no       | `SYMBOL_VOLUME_MAX`, decimal string.                                                                                          |
| `tick_size`           | no       | `SYMBOL_TRADE_TICK_SIZE`, decimal string.                                                                                     |
| `tick_value`          | no       | `SYMBOL_TRADE_TICK_VALUE`, decimal string.                                                                                    |

The optional instrument fields are advisory. The journal uses its own `instruments` and
`instrument_specs` records for P/L and R calculations. If an advisory value differs from the
journal specification, the journal records `INSTRUMENT_SPEC_MISMATCH` as an informational issue
and does not overwrite its own specification.

### 5.4 Deal object

| Field             | Required       | Source or derivation                                                                                                                                                            |
| ----------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticket`          | yes            | `DEAL_TICKET`. Canonical unsigned decimal string, or a synthetic part identity `"<parent_ticket>:c"` / `"<parent_ticket>:o"`.                                                   |
| `order_ticket`    | yes (nullable) | `DEAL_ORDER`. Canonical unsigned decimal string or `null`.                                                                                                                      |
| `position_ticket` | yes            | `DEAL_POSITION_ID`, or the resolved close/open position ticket for an INOUT part.                                                                                               |
| `symbol`          | yes            | `DEAL_SYMBOL`. Must equal `instrument.symbol`.                                                                                                                                  |
| `type`            | yes            | `DEAL_TYPE`: `DEAL_TYPE_BUY` maps to `buy`, `DEAL_TYPE_SELL` maps to `sell`. Other deal types are rejected.                                                                     |
| `entry`           | yes            | `DEAL_ENTRY`: `DEAL_ENTRY_IN` maps to `in`, `DEAL_ENTRY_OUT` maps to `out`, `DEAL_ENTRY_OUT_BY` maps to `out_by`. `DEAL_ENTRY_INOUT` must be decomposed; `unknown` is rejected. |
| `volume`          | yes            | `DEAL_VOLUME`, decimal string in lots.                                                                                                                                          |
| `price`           | yes            | `DEAL_PRICE`, decimal string in the symbol's quote currency.                                                                                                                    |
| `commission`      | yes (nullable) | `DEAL_COMMISSION`, decimal string in account currency, broker sign convention.                                                                                                  |
| `fee`             | yes (nullable) | `DEAL_FEE`, decimal string in account currency, broker sign convention.                                                                                                         |
| `swap`            | yes (nullable) | `DEAL_SWAP`, decimal string in account currency.                                                                                                                                |
| `profit`          | yes (nullable) | `DEAL_PROFIT`, decimal string in account currency.                                                                                                                              |
| `occurred_at`     | no             | `DEAL_TIME_MSC`. If present, must equal the envelope `occurred_at`.                                                                                                             |
| `comment`         | no             | `DEAL_COMMENT`, string or null. Maximum 512 characters. Must not contain credentials or account identifiers.                                                                    |
| `part`            | no             | Derived INOUT decomposition metadata. Required on both synthetic parts of a decomposed INOUT; forbidden otherwise.                                                              |

### 5.5 Deal part object

| Field              | Required on an INOUT part | Source or derivation                                                               |
| ------------------ | ------------------------- | ---------------------------------------------------------------------------------- |
| `parent_ticket`    | yes                       | The original `DEAL_TICKET` of the `DEAL_ENTRY_INOUT` deal.                         |
| `role`             | yes                       | `close` or `open`. Derived from the decomposition.                                 |
| `parent_volume`    | yes                       | The original `DEAL_VOLUME`.                                                        |
| `parent_economics` | yes                       | The original `DEAL_COMMISSION`, `DEAL_FEE`, `DEAL_SWAP`, and `DEAL_PROFIT` values. |

## 6. Account identity and fingerprint

### 6.1 Three different identities

The contract keeps three identities separate:

| Identity              | Where it lives                          | Emitted? | Purpose                                                            |
| --------------------- | --------------------------------------- | -------- | ------------------------------------------------------------------ |
| Journal `account_id`  | Journal database, `trading_accounts.id` | No       | Internal UUID primary key.                                         |
| `account_fingerprint` | Event `account.account_fingerprint`     | Yes      | Opaque, salted external identity used for mapping and idempotency. |
| `account_alias`       | Event `account.account_alias`           | Optional | Human-readable display label only. Never an identity key.          |

The journal MUST NOT use an MT5 ticket, login, account number, alias, broker name, or server
name as a primary key. The journal MUST NOT emit its internal `account_id` to the exporter.

### 6.2 Fingerprint format

```
^mt5fp1_[A-Za-z0-9_-]{43}$
```

- Prefix `mt5fp1_` identifies algorithm version 1.
- The remaining 43 characters are unpadded base64url of a 32-byte HMAC-SHA256 digest.
- The fingerprint is pseudonymous, not anonymous. It is stable for the same account and salt,
  and it is not reversible without the salt and the raw login tuple.

### 6.3 Salt

- The salt is 32 bytes from a cryptographically secure random source.
- The journal workspace generates the salt once, at integration setup, and stores it at
  `<journal data root>/integration/account-fingerprint.salt` with owner-only permissions
  (`0600` on POSIX, owner-only ACL on Windows).
- The journal supplies the salt to the exporter out of band, by a local file copy or a local
  setup action. It is never sent over a network.
- The exporter stores its copy in a protected local file outside the outbox, for example
  `<MT5 Common Files>/RiskPilot/mt5-journal.salt`, with owner-only permissions.
- The production salt MUST NOT appear in any JSONL line, log, export, plain backup payload,
  PR, issue, chat, or test fixture. A test fixture may use a publicly labelled test-only salt
  that is never used in production. Whether an encrypted, access-controlled backup may include
  the salt is OD-P01-01.
- Rotating or losing the salt changes every fingerprint. The journal MUST NOT rotate it silently.
  A new salt is a new identity namespace; the owner must re-map accounts. See open decision
  OD-P01-01 for backup and recovery.

### 6.4 Canonical input

The HMAC message is the UTF-8 encoding of:

```
v1\n
<escaped broker>\n
<escaped server>\n
<escaped login>\n
<escaped currency>\n
```

Rules:

1. Fixed field order: version, broker, server, login, currency.
2. `broker` is `ACCOUNT_COMPANY`, Unicode NFC, with leading and trailing ASCII whitespace
   removed. Internal whitespace is preserved.
3. `server` is `ACCOUNT_SERVER`, Unicode NFC, with leading and trailing ASCII whitespace
   removed. Internal whitespace is preserved.
4. `login` is `ACCOUNT_LOGIN` formatted as unsigned base-10 ASCII with no sign and no leading
   zeros. It is used only as an HMAC input and is never emitted.
5. `currency` is `ACCOUNT_CURRENCY`, uppercase ISO 4217.
6. `escaped` means: replace `\` with `\\`, LF with `\n`, and CR with `\r`. The replacements are
   two-character sequences, not control characters.
7. Case is significant. Do not lowercase or uppercase broker or server names.
8. If any input is missing, empty, or cannot be encoded as UTF-8, the producer MUST NOT emit a
   fingerprint or an event for that account.

The trailing newline after the currency is part of the message. There are no spaces around the
field values.

### 6.5 Hash

```
fingerprint = "mt5fp1_" + base64url_nopad(HMAC-SHA256(key = salt, message = UTF8(canonical input)))
```

### 6.6 Golden fingerprint vector

This vector is for implementation verification only. Its salt is not a production salt.

- Salt (hex): `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f`
- Broker: `BrokerName`
- Server: `BrokerServer`
- Login: `12345678`
- Currency: `USD`
- Message (escaped, shown with `\n` as a newline): `v1\nBrokerName\nBrokerServer\n12345678\nUSD\n`
- Fingerprint:
  `mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU`

### 6.7 Account alias

- `account_alias` is optional in `1.1` and required only by the legacy `1.0` consumer.
- It is 1–120 characters, must not contain credentials, and must not be used for mapping or
  deduplication.
- During the transition, a `1.1` producer SHOULD include the alias so the current `1.0` consumer
  can ingest the event. The alias is a display convenience, not a compatibility promise.
- If two different fingerprints use the same alias, the journal displays a warning. It does not
  merge the accounts.

### 6.8 Account kind and demo policy

- `account_kind` is `real`, `demo`, `contest`, or `unknown`.
- The default journal policy accepts `real` only.
- `demo` is rejected with `DEMO_ACCOUNT`.
- `contest` is rejected with `CONTEST_ACCOUNT`.
- `unknown` is rejected with `ACCOUNT_KIND_UNKNOWN`.
- The owner may explicitly enable demo import in a later decision. That decision must not change
  the fingerprint algorithm.

### 6.9 Raw credentials and identifiers

The producer MUST NOT emit any of the following keys anywhere in the payload, including inside
`extensions` or `comment`:

`password`, `passwd`, `secret`, `token`, `api_key`, `api-key`, `apikey`, `private_key`,
`private-key`, `credential`, `authorization`, `bearer`, `login`, `account_number`,
`account-number`, `server_password`, `server-password`.

The consumer MUST reject a line that contains a credential-like key with
`CREDENTIAL_FIELD_REJECTED`. The match is case-insensitive and substring-based.

The consumer MUST also reject a line that contains credential-like text in any string value,
including `password=...`, `token: ...`, `login=...`, `authorization: Bearer ...`, or a URL with
userinfo (`scheme://user:secret@host`). The rejection code is `CREDENTIAL_TEXT_REJECTED`.

A rejected credential line is never stored as a raw payload. The consumer may write a quarantine
record containing the file name, offset, reason, and a SHA-256 hash, but it MUST NOT copy the
raw line. This matches the Phase 7 quarantine behaviour.

## 7. Instrument identity

### 7.1 Raw symbol

- `instrument.symbol` and `deal.symbol` MUST be the exact MT5 symbol string from `DEAL_SYMBOL`.
- Do not uppercase, lowercase, trim, or replace characters.
- Unicode NFC is allowed; leading or trailing whitespace is invalid (`INVALID_SYMBOL`).
- Maximum 80 characters.
- `instrument.symbol` MUST equal `deal.symbol`. A mismatch is `SYMBOL_MISMATCH`.
- The journal maps the raw symbol to an internal `instrument_id` through an explicit
  `integration_instrument_maps` row. It never auto-merges symbols and never guesses a mapping.

### 7.2 Asset class

- Allowed producer values: `index_cfd`, `forex`, `equity`, `other`.
- `futures` is forbidden for an MT5 source. A `futures` value is rejected with
  `FUTURES_SOURCE_MISMATCH`.
- The journal mapping is authoritative. If the event value differs from the mapped instrument's
  asset class, the journal rejects with `ASSET_CLASS_MISMATCH`.
- MT5 CFD data is never labelled as CME ES futures or used to infer CME order flow.

### 7.3 Currency

- `instrument.currency` is the symbol's profit currency from `SYMBOL_CURRENCY_PROFIT`.
- It is metadata. All money fields in `deal` are in `account.currency`, not in
  `instrument.currency`. MT5 reports `DEAL_PROFIT`, `DEAL_COMMISSION`, `DEAL_FEE`, and
  `DEAL_SWAP` in the account currency.
- If `instrument.currency` differs from `account.currency`, the journal records
  `MIXED_CURRENCY_INSTRUMENT` as an informational issue and MUST NOT convert the money fields
  again. Cross-account aggregation across different base currencies remains blocked by OD-10.
- The journal rejects an event whose `instrument.currency` differs from the mapped instrument's
  currency with `INSTRUMENT_CURRENCY_MISMATCH`.

### 7.4 Optional symbol specification

The optional `digits`, `point`, `trade_contract_size`, `volume_min`, `volume_step`,
`volume_max`, `tick_size`, and `tick_value` fields are advisory. They help diagnose a mapping
mistake but do not replace the journal's versioned `instrument_specs`. If an advisory value
differs, the journal records `INSTRUMENT_SPEC_MISMATCH` and continues with its own specification.

## 8. Decimal representation and deal economics

### 8.1 Decimal strings, not JSON numbers

Every volume, price, commission, fee, swap, and profit value is a JSON **string**. A producer MUST
NOT emit a JSON number for these fields. A consumer MUST parse them as exact decimal values and
MUST NOT use binary floating point.

Accepted grammar:

```
^-?(0|[1-9][0-9]*)(\.[0-9]+)?$
```

Additional rules:

- `+` is not allowed.
- Exponent notation (`1e3`), `NaN`, `Infinity`, and hexadecimal are not allowed.
- A leading zero is allowed only for `0` or `0.x`.
- A trailing decimal point is not allowed.
- `-0` is normalised to `0`.
- Whitespace and thousands separators are not allowed.
- Trailing zeros are allowed and preserve the broker's reported value. The consumer compares
  decimal values, not string equality, when checking revision conflicts.
- If a value exceeds the consumer's supported scale, the consumer MUST reject with
  `UNSUPPORTED_DECIMAL_SCALE` rather than round. Contract v1 supports at most 6 significant
  decimal places for every deal value because the Journal stores integer micros. A producer MUST
  reject a value that needs more precision; it MUST NOT round or truncate it.

### 8.2 Scale limits

| Field                                                                                                           | Maximum significant decimal places | Sign              |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------- |
| `deal.volume`                                                                                                   | 6                                  | strictly positive |
| `deal.price`                                                                                                    | 6                                  | strictly positive |
| `deal.commission`                                                                                               | 6                                  | signed or null    |
| `deal.fee`                                                                                                      | 6                                  | signed or null    |
| `deal.swap`                                                                                                     | 6                                  | signed or null    |
| `deal.profit`                                                                                                   | 6                                  | signed or null    |
| `instrument.point`, `tick_size`, `tick_value`, `trade_contract_size`, `volume_min`, `volume_step`, `volume_max` | 12 (producer emits at most 8)      | non-negative      |

Significant decimal places exclude trailing zeros. `1.2300000` is the same value as `1.23` and
does not exceed the limit. The limit is a value limit, not a formatting limit: a value such as
`0.0000001` is rejected, not rewritten as `0.000000`.

The 0.001-lot example in section 14.7 is valid because its volume has three decimal places. The
shared precision fixtures under `tests/fixtures/ea-golden-jsonl/precision` cover the six-place
ceiling, the 0.001-lot case, trailing zeros, and one over-scale rejection for each deal field.

The producer enforces the same limit before serialization. An over-scale value is not emitted;
the exporter reports `DEAL_<FIELD>_PRECISION_UNSUPPORTED` and skips the deal. The consumer
reports `UNSUPPORTED_DECIMAL_SCALE`. Both diagnostics name the unsupported field, so a value is
never silently rounded on either side.

### 8.3 Missing versus zero

- Every money key (`commission`, `fee`, `swap`, `profit`) MUST be present in the JSON object.
- A value of `null` means "the broker did not report a value".
- A value of `"0"` means "the broker reported zero".
- A consumer MUST NOT convert `null` to zero.
- If any deal that contributes to an aggregate has `null` for a cost, the aggregate cost is
  `null`, not a guessed sum. If any closing deal has `null` profit, the aggregate gross P/L is
  `null`.

### 8.4 Sign semantics

MT5 uses the broker sign convention for costs. The journal uses the opposite convention for
commission and fee. Normalisation happens exactly once, at the wire boundary.

| Field        | MT5 wire meaning                                                             | Journal internal meaning                                | Transformation      |
| ------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------- |
| `profit`     | Positive is profit, negative is loss. Account currency.                      | Same.                                                   | None.               |
| `swap`       | Positive is a credit to the account, negative is a charge. Account currency. | Same.                                                   | None.               |
| `commission` | Negative is a charge, positive is a rebate or credit. Account currency.      | Positive is an expense, negative is a rebate or credit. | `internal = -wire`. |
| `fee`        | Negative is a charge, positive is a rebate or credit. Account currency.      | Positive is an expense, negative is a rebate or credit. | `internal = -wire`. |

The consumer MUST NOT use `Math.abs()` or any other operation that loses the rebate sign. It
MUST NOT negate a cost a second time when storing, aggregating, or exporting it.

Net P/L is computed once from the normalised internal values:

```
net = gross_profit - commission_internal - fee_internal + swap
```

Using the wire values, the equivalent is:

```
net = gross_profit + commission_wire + fee_wire + swap
```

### 8.5 Rebates

A positive wire `commission` or `fee` is a rebate. It normalises to a negative internal cost.
The Phase 7 schema stores `commission_micros` and `fee_micros` with a non-negative `CHECK`
constraint, so it rejects a rebate with `UNSUPPORTED_REBATE_COST` rather than silently turning it
into an expense.

The canonical `1.1` contract preserves the rebate sign. Whether the journal should persist
negative costs is an open owner decision (OD-P01-02). Until that decision is made and a migration
exists, a `1.1` consumer MUST reject a rebate with `UNSUPPORTED_REBATE_COST`; it MUST NOT convert
it. Section 14.6 shows the wire event and the expected rejection.

### 8.6 Which deal carries the economics

- `commission`, `fee`, `swap`, and `profit` are deal-level values. The producer MUST emit each
  value on the deal where MT5 reports it.
- The producer MUST NOT also copy position-level or account-level costs into a deal. That would
  double count.
- An account-ledger deal (`DEAL_TYPE_BALANCE`, `DEAL_TYPE_CREDIT`, `DEAL_TYPE_CHARGE`,
  `DEAL_TYPE_CORRECTION`, `DEAL_TYPE_BONUS`, commission, tax, dividend, interest, or similar) is
  not a trade deal and is excluded from v1. It must not be merged into a `DEAL_TYPE_BUY` or
  `DEAL_TYPE_SELL` event.
- Summing all non-null deal-level costs across the latest revision of every deal in a position
  produces the position cost. The consumer does this exactly once.

### 8.7 Profit

- `profit` is the raw `DEAL_PROFIT` value. Entry deals normally report `"0"`.
- On a closing deal, `profit` is the broker's realised profit for that deal.
- The consumer sums `profit` across closing deals (`entry` is `out` or `out_by`).
- The consumer MUST NOT derive profit from price and volume when the broker profit is present.
  It may derive a price-based estimate only as a diagnostic and must record
  `PROFIT_PRICE_MISMATCH` if the two differ by more than one minor unit.
- If the broker profit is `null`, the consumer records `MISSING_PROFIT` and does not invent a
  value.

## 9. Time semantics

### 9.1 UTC instant

`occurred_at` is the deal execution instant in UTC, encoded as:

```
YYYY-MM-DDTHH:MM:SS.sssZ
```

- Exactly three fractional digits.
- Literal `Z`, not `+00:00`.
- Gregorian calendar, proleptic where needed.
- The value is the actual UTC instant, not the server wall clock.

### 9.2 MT5 time source

- `DEAL_TIME_MSC` is the deal time in milliseconds since 1970-01-01 in the MT5 **server** time
  zone. It is not UTC.
- If `DEAL_TIME_MSC` is unavailable, the producer may use `DEAL_TIME` (seconds) and emit `.000`
  milliseconds. It MUST record that precision loss in `time_source` if it uses `DEAL_TIME`.
- The producer MUST convert server time to UTC before emitting. It MUST NOT label a server wall
  clock as `Z`.

### 9.3 Time source object

A `1.1` producer SHOULD include `time_source`:

```json
{
  "server_time": "2026-12-05T11:30:00.000",
  "server_utc_offset_minutes": 180,
  "offset_source": "broker_config",
  "confidence": "exact",
  "precision": "millisecond"
}
```

| Field                       | Required | Meaning                                                              |
| --------------------------- | -------- | -------------------------------------------------------------------- |
| `server_time`               | yes      | Server wall-clock time, `YYYY-MM-DDTHH:MM:SS.sss`, no offset suffix. |
| `server_utc_offset_minutes` | yes      | Offset in minutes east of UTC. Range -840 to 840.                    |
| `offset_source`             | yes      | `broker_config`, `terminal`, `owner`, or `inferred`.                 |
| `confidence`                | yes      | `exact`, `assumed`, or `ambiguous`.                                  |
| `precision`                 | no       | `millisecond` or `second`. Default `millisecond`.                    |

The producer MUST ensure:

```
occurred_at = server_time - server_utc_offset_minutes
```

If the equation does not hold, the consumer rejects with `TIME_OFFSET_MISMATCH`.

### 9.4 Confidence policy

| Confidence  | Meaning                                                                 | Consumer action                                                    |
| ----------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `exact`     | The offset was known and DST-correct for the deal time.                 | Accept.                                                            |
| `assumed`   | The offset is the best available assumption.                            | Accept and record `ASSUMED_TIME_OFFSET` as an informational issue. |
| `ambiguous` | The offset is unknown, or the local time falls in a DST gap or overlap. | Reject with `AMBIGUOUS_EVENT_TIME`.                                |

`offset_source: inferred` requires `confidence: assumed` or `ambiguous`. A producer MUST NOT claim
`exact` for an inferred offset.

### 9.5 Uncertain historical offsets

- The producer MUST use the offset that was in effect at the deal time, not the current offset.
- If it cannot determine the historical offset, it MUST NOT guess. It MUST either omit the deal
  or emit `confidence: ambiguous` and let the consumer reject it.
- For a historical backfill, the owner may supply an offset table. In that case the producer uses
  `offset_source: owner` and `confidence: exact` for the covered dates.
- A DST gap means the wall-clock time does not exist. A DST overlap means it maps to two UTC
  instants. Both are ambiguous and must be rejected unless an explicit offset is supplied.
- The consumer stores the UTC instant and the original `time_source` for audit. It never
  re-derives UTC from the server wall clock later.

### 9.6 Missing time_source

- If `time_source` is absent, the consumer treats `occurred_at` as authoritative UTC and records
  `TIME_SOURCE_UNVERIFIED` as an informational issue.
- A `1.1` producer SHOULD include `time_source` for every event. It MUST include it for a
  historical backfill or any event whose server offset is not the current offset.

### 9.7 Future and past timestamps

- If `occurred_at` is more than 24 hours ahead of the consumer's receive clock, the consumer
  rejects with `EVENT_TIME_IN_FUTURE`.
- A smaller future skew (more than 5 minutes but at most 24 hours) is accepted with an
  `EVENT_TIME_SKEW` warning.
- A timestamp before 2000-01-01 is accepted only for an explicit historical backfill; otherwise
  it is rejected with `IMPLAUSIBLE_EVENT_TIME`.

### 9.8 Trading date

- v1 does not carry a trading-date field. The journal derives the trading date from the UTC event
  date, as Phase 7 does.
- A session-aware trading-date boundary is not finalised. It remains an open decision
  (OD-P01-04). The producer MUST NOT send a trading date until that decision is made.

## 10. Revision, correction, duplicate, and conflict

### 10.1 Identity tuple

The canonical deal identity is:

```
(account_fingerprint, deal.ticket)
```

`revision` is scoped to that tuple. The highest revision wins.

### 10.2 Revision rules

- The first emission of a deal uses `revision: 0`.
- A correction uses a strictly higher integer. The producer SHOULD increment by exactly one.
- A lower revision is stale. The consumer MUST NOT apply it. It is counted as a duplicate or
  stale event, not as a failure.
- The same revision with the same decimal values is a duplicate.
- The same revision with different decimal values is `DEAL_REVISION_CONFLICT` and is not applied.
  The first value is kept.
- `revision` MUST be an integer at least 0. A negative, fractional, or missing revision is
  rejected with `INVALID_REVISION`.

### 10.3 Correction rules

- `deal.corrected` SHOULD have `revision` greater than 0. A `deal.corrected` with `revision: 0`
  is rejected with `INVALID_REVISION`.
- `supersedes_event_id` is optional. When present, it SHOULD reference the immediately previous
  event for the same deal. If it references a different account or deal, the consumer rejects
  with `INVALID_SUPERSEDES`. If it references an event that is not stored, the consumer applies
  the correction by revision and records `SUPERSEDES_NOT_FOUND` as a warning.
- A `deal.executed` with `revision` greater than 0 is accepted as a correction, with an
  `EVENT_TYPE_REVISION_MISMATCH` warning. The revision is authoritative; the event type is
  informational.
- The following fields are immutable across revisions: `deal.ticket`, `account.account_fingerprint`,
  `deal.symbol`, `deal.type`, and `deal.entry`. A correction that changes one of them is rejected
  with `IMMUTABLE_FIELD_CHANGED`.
- `deal.position_ticket`, `deal.volume`, `deal.price`, the economics, `deal.comment`, and
  `deal.occurred_at` may be corrected. If `position_ticket` changes, the consumer moves the deal
  to the new position and recomputes both positions.
- A correction to an INOUT part uses the part ticket (`<parent>:c` or `<parent>:o`), not the
  parent ticket. A correction that changes `deal.part.parent_ticket`, `deal.part.role`, or
  `deal.part.parent_volume` is rejected with `IMMUTABLE_FIELD_CHANGED`.

### 10.4 Duplicate rules

- Same `event_id` and same canonical payload: duplicate. Count once, do not apply twice.
- Same `event_id` and different canonical payload: `EVENT_IDENTITY_CONFLICT`. Do not apply.
- Same `idempotency_key` and same canonical payload: duplicate.
- Same `idempotency_key` and different payload: `IDEMPOTENCY_CONFLICT`. Do not apply.
- Same `(account_fingerprint, deal.ticket, revision)` and same decimal values: duplicate.
- Same `(account_fingerprint, deal.ticket, revision)` and different decimal values:
  `DEAL_REVISION_CONFLICT`. Keep the first value.

The consumer SHOULD compare canonical JSON (RFC 8785 or an equivalent stable serialisation) for
event-identity checks, so whitespace and key-order differences are duplicates. The Phase 7
consumer compares the raw line; that is a compatibility difference to close in P02.

### 10.5 Producer sequence

`producer_sequence` is a per-producer counter. It is not a deal identity and not an ordering key.

- The producer MUST increment it by one for every new logical line, including a correction and
  a deliberately re-emitted line with a new `event_id`. A byte-identical retry of the same
  emission reuses the same `producer_sequence` and does not increment it.
- A gap is recorded as `PRODUCER_SEQUENCE_GAP` with the missing range. The consumer still
  processes the line.
- A lower value for the same `producer_id` is recorded as `PRODUCER_SEQUENCE_REGRESSION`. The
  consumer still processes the line.
- A repeated value with a different `event_id` is recorded as `PRODUCER_SEQUENCE_DUPLICATE`. The
  consumer still processes the line.
- A new `producer_id` after an EA reinstall starts a new sequence space. This is allowed.
- The consumer MUST NOT use `producer_sequence` to reject a deal. Only `event_id`,
  `idempotency_key`, and `revision` protect against double application.

### 10.6 Event ID and idempotency key formats

`event_id`:

- 8–200 characters from `A-Z a-z 0-9 . _ : -`.
- Recommended: a UUIDv7, or `<producer_id>:<producer_sequence>`.
- Stable across a retry of the same emission. The producer SHOULD persist it before appending the
  line.

`idempotency_key`:

- 8–200 characters.
- Canonical form: `mt5:1:<account_fingerprint>:<deal.ticket>:<revision>`.
- For an INOUT part, `deal.ticket` is the part ticket, so the key is
  `mt5:1:<account_fingerprint>:<parent>:c:<revision>` or
  `mt5:1:<account_fingerprint>:<parent>:o:<revision>`.
- The key is a logical identity, not a secret. It contains no raw login.

## 11. INOUT decomposition

### 11.1 Why decompose

MT5 `DEAL_ENTRY_INOUT` is a single deal that both closes an existing position and opens a new
position in the opposite direction. A single `entry: "inout"` deal is ambiguous for the journal:
it cannot tell how much volume closed and how much opened, and it cannot assign the close and open
to different position identities. Canonical v1 therefore forbids emitting `entry: "inout"` and
requires the producer to decompose it into two synthetic deals.

A producer that emits `entry: "inout"` is rejected with `UNSUPPORTED_REVERSAL`. A producer that
emits `entry: "unknown"` is rejected with `UNSUPPORTED_DEAL_ENTRY`.

### 11.2 Inputs the producer must know

To decompose an INOUT deal, the producer must know:

1. The original deal: `DEAL_TICKET`, `DEAL_TYPE`, `DEAL_VOLUME`, `DEAL_PRICE`,
   `DEAL_COMMISSION`, `DEAL_FEE`, `DEAL_SWAP`, `DEAL_PROFIT`, `DEAL_TIME_MSC`, and `DEAL_SYMBOL`.
2. The volume of the position being closed immediately before the INOUT deal.
3. The identity of the position being closed.
4. The identity of the position being opened.

The producer can obtain the new position identity from the trade transaction (`trans.position`)
or from the terminal after the transaction. If it cannot resolve both position identities, it
MUST NOT invent one. It MUST reject the INOUT locally with `INOUT_POSITION_UNRESOLVED` and emit
nothing for that deal.

### 11.3 Allocation rule

Let:

- `V` be the original `DEAL_VOLUME`.
- `C` be the volume of the position being closed before the deal.
- `close_volume = min(V, C)`.
- `open_volume = V - close_volume`.

Both volumes are exact decimals. The rule requires `close_volume > 0` and `open_volume > 0`. If
either is zero, the deal is not a true INOUT; the producer MUST reject it locally with
`INVALID_INOUT_DECOMPOSITION`.

The two synthetic parts are:

| Part  | `ticket`     | `entry` | `type`                    | `position_ticket`     | `volume`       |
| ----- | ------------ | ------- | ------------------------- | --------------------- | -------------- |
| Close | `<parent>:c` | `out`   | same as the original deal | position being closed | `close_volume` |
| Open  | `<parent>:o` | `in`    | same as the original deal | position being opened | `open_volume`  |

Both parts use the original `price` and the original `occurred_at`. The original deal ticket is
never emitted as a separate deal.

### 11.4 Economics allocation

The close and open parts must total the original deal exactly.

- `profit`: the close part receives the full original `DEAL_PROFIT`; the open part receives `"0"`
  (or `null` if the original is `null`). Realised profit belongs to the close.
- `swap`: the close part receives the full original `DEAL_SWAP`; the open part receives `"0"` (or
  `null` if the original is `null`). The new position has not accrued swap at the deal instant.
- `commission` and `fee`: allocate proportionally by volume. For a field `m`:
  - if `m` is `null`, both parts are `null`;
  - otherwise `close_m = round_half_even(m * close_volume / V, scale(m))`;
  - `open_m = m - close_m`;
  - `close_m + open_m` MUST equal `m` exactly at the field's scale.
- `price` is not additive. Both parts carry the original price.
- If the allocation cannot be represented exactly at the field's scale, the producer MUST NOT
  round silently. It MUST reject locally with `INOUT_ALLOCATION_UNREPRESENTABLE`.

The producer MUST include the original values in `deal.part.parent_economics` on both parts so
the consumer can verify the totals.

### 11.5 Part metadata

Both parts MUST include:

```json
{
  "parent_ticket": "2001",
  "role": "close",
  "parent_volume": "1.5",
  "parent_economics": {
    "commission": "-3.0",
    "fee": "-1.5",
    "swap": "0.0",
    "profit": "150.0"
  }
}
```

The close part uses `role: "close"`; the open part uses `role: "open"`. The `parent_ticket`,
`parent_volume`, and `parent_economics` values MUST be identical on both parts. A mismatch is
`INOUT_PARENT_MISMATCH`.

### 11.6 Consumer verification

When both parts of a parent are present, the consumer MUST verify:

- both `role` values are present, one `close` and one `open`;
- both parts have the same `parent_ticket`, `parent_volume`, and `parent_economics`;
- `close.volume + open.volume == parent_volume`;
- for each of `commission`, `fee`, `swap`, and `profit`:
  - if the parent value is `null`, both part values are `null`;
  - otherwise both part values are non-null and `close + open == parent`;
- the close part has `entry: "out"` and the open part has `entry: "in"`;
- the part ticket suffix matches the role (`:c` for close, `:o` for open).

A failure is `INOUT_ALLOCATION_MISMATCH` or `INVALID_PART_METADATA`. The consumer MUST NOT apply
either part of a failing pair.

### 11.7 Missing part

If only one part is present, the consumer records `INOUT_PART_MISSING` with the parent ticket and
the missing role.

- A `1.1` consumer MUST store the part as raw provenance but MUST NOT apply it to the position
  until the sibling arrives. This prevents a half-reversal.
- The legacy `1.0` consumer applies each part immediately because it does not know about
  `deal.part`. It relies on recomputation from the complete deal set. The final state converges
  when the sibling arrives.
- If the sibling never arrives, the position remains incomplete and the issue remains visible.

### 11.8 Revision and correction of parts

- Each part has its own revision, scoped to the part ticket.
- A correction to a part uses `deal.corrected` and the part ticket.
- A correction MUST NOT change `parent_ticket`, `role`, or `parent_volume`.
- If a correction changes a part's volume or economics, the consumer re-verifies the pair totals.
  A correction that makes the pair inconsistent is rejected with `INOUT_ALLOCATION_MISMATCH`.
- The parent ticket is never revised directly. Correct the parts.

## 12. Event types and v1 scope freeze

### 12.1 Allowed event types

| `event_type`     | Meaning                                                            |
| ---------------- | ------------------------------------------------------------------ |
| `deal.executed`  | A new deal or a new INOUT part was emitted.                        |
| `deal.corrected` | A higher-revision correction to a previously emitted deal or part. |

No other event type is allowed in canonical v1.

### 12.2 Excluded event families

The following are excluded from v1:

- `position.opened`, `position.modified`, `position.partial_closed`, `position.closed`;
- `order.created`, `order.updated`, `order.cancelled`;
- `account.snapshot`;
- account-ledger deals such as balance, credit, charge, correction, bonus, commission, tax,
  dividend, interest, and similar non-trade deal types;
- any remote command, acknowledgement, heartbeat, or order-routing message.

Reasons:

- Deal events are sufficient to reconstruct positions, costs, and realised P/L.
- Order events are not needed for the journal's read-only trade history and add a second,
  inconsistent source of truth.
- Account-ledger events are not trade deals. Merging them into trade deals would double count
  costs or create trades that never existed.
- Position snapshots are a reconciliation aid, not proof of every partial close. The Phase 7
  consumer may still accept them as legacy `1.0` input, but they are not canonical v1.

### 12.3 Consumer behaviour for excluded families

- A `1.1` consumer MUST reject an excluded event type with `UNSUPPORTED_EVENT_TYPE`.
- A `1.1` consumer MUST reject a deal whose `type` is not `buy` or `sell` with
  `UNSUPPORTED_DEAL_TYPE`.
- A `1.1` consumer MUST reject a raw `entry: "inout"` with `UNSUPPORTED_REVERSAL`.
- A `1.0` consumer retains its Phase 7 behaviour for legacy input. That behaviour is not a
  promise for new producers.

### 12.4 Why the freeze is safe

- The journal's domain aggregate already recomputes a position from the latest revision of every
  deal, sorted by time and revision. Deal-only input is sufficient.
- The journal's analytics use closed positions, costs, and realised P/L, all of which are
  derivable from deals.
- The journal's evidence, review, and psychology features are independent of order events.
- A future order or account-ledger contract can be added as a new major line without changing
  this deal identity.

## 13. Validation and rejection codes

### 13.1 Transport and envelope

| Code                         | Meaning                                                                    |
| ---------------------------- | -------------------------------------------------------------------------- |
| `EVENT_TOO_LARGE`            | The line exceeds 256 KiB.                                                  |
| `INVALID_JSON`               | The line is not valid JSON.                                                |
| `UNKNOWN_FIELD`              | An unknown top-level field outside `extensions` is present.                |
| `MISSING_REQUIRED_FIELD`     | A required field is absent.                                                |
| `INVALID_TYPE`               | A field has the wrong JSON type.                                           |
| `UNSUPPORTED_SCHEMA_VERSION` | The version is not a supported `1.x` line.                                 |
| `INVALID_EVENT_ID`           | `event_id` does not match the safe identifier grammar.                     |
| `INVALID_IDEMPOTENCY_KEY`    | `idempotency_key` is missing or malformed.                                 |
| `INVALID_PRODUCER_ID`        | `producer_id` is missing or malformed.                                     |
| `INVALID_PRODUCER_SEQUENCE`  | `producer_sequence` is not a non-negative integer.                         |
| `INVALID_REVISION`           | `revision` is not a non-negative integer, or a correction uses revision 0. |
| `INVALID_EVENT_TYPE`         | `event_type` is not `deal.executed` or `deal.corrected`.                   |
| `UNSUPPORTED_EVENT_TYPE`     | The event type belongs to an excluded family.                              |
| `UNSUPPORTED_FIELD`          | A field from an excluded family is present.                                |

### 13.2 Identity and revision

| Code                           | Meaning                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `EVENT_IDENTITY_CONFLICT`      | The same `event_id` arrived with a different canonical payload.    |
| `IDEMPOTENCY_CONFLICT`         | The same `idempotency_key` arrived with a different payload.       |
| `DEAL_REVISION_CONFLICT`       | The same deal revision arrived with different values.              |
| `STALE_REVISION`               | A lower revision arrived. Counted as stale/duplicate, not applied. |
| `INVALID_SUPERSEDES`           | `supersedes_event_id` references a different account or deal.      |
| `SUPERSEDES_NOT_FOUND`         | The referenced event is not stored. Warning only.                  |
| `IMMUTABLE_FIELD_CHANGED`      | A correction changed an immutable field.                           |
| `EVENT_TYPE_REVISION_MISMATCH` | `deal.executed` carried a non-zero revision. Warning only.         |

### 13.3 Account and instrument

| Code                           | Meaning                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `INVALID_ACCOUNT_FINGERPRINT`  | The fingerprint does not match `^mt5fp1_[A-Za-z0-9_-]{43}$`.                                       |
| `UNMAPPED_ACCOUNT`             | The fingerprint has no explicit journal account mapping.                                           |
| `ACCOUNT_NOT_FOUND`            | The mapped journal account no longer exists.                                                       |
| `DEMO_ACCOUNT`                 | The account is a demo account and demo import is not enabled.                                      |
| `CONTEST_ACCOUNT`              | The account is a contest account and is not enabled.                                               |
| `ACCOUNT_KIND_UNKNOWN`         | The account kind is unknown and is not enabled.                                                    |
| `ACCOUNT_CURRENCY_MISMATCH`    | The event account currency differs from the mapped account currency.                               |
| `INVALID_SYMBOL`               | The symbol is empty, too long, or has leading/trailing whitespace.                                 |
| `SYMBOL_MISMATCH`              | `deal.symbol` differs from `instrument.symbol`.                                                    |
| `UNMAPPED_INSTRUMENT`          | The raw symbol has no explicit journal instrument mapping.                                         |
| `INSTRUMENT_NOT_FOUND`         | The mapped journal instrument no longer exists.                                                    |
| `ASSET_CLASS_MISMATCH`         | The event asset class differs from the mapped instrument.                                          |
| `FUTURES_SOURCE_MISMATCH`      | An MT5 event was mapped to a futures instrument.                                                   |
| `INSTRUMENT_CURRENCY_MISMATCH` | The event instrument currency differs from the mapped instrument.                                  |
| `UNSUPPORTED_QUANTITY_UNIT`    | The mapped instrument is not measured in lots.                                                     |
| `MIXED_CURRENCY_INSTRUMENT`    | Informational: instrument profit currency differs from account currency. No conversion is applied. |
| `INSTRUMENT_SPEC_MISMATCH`     | Informational: an advisory symbol specification differs from the journal specification.            |

### 13.4 Deal economics

| Code                        | Meaning                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `INVALID_DECIMAL`           | A decimal string does not match the canonical grammar.                                |
| `UNSUPPORTED_DECIMAL_SCALE` | A decimal value exceeds the supported scale.                                          |
| `INVALID_DEAL`              | Volume or price is not strictly positive.                                             |
| `UNSUPPORTED_DEAL_TYPE`     | The MT5 deal type is not buy or sell.                                                 |
| `UNSUPPORTED_DEAL_ENTRY`    | The entry is `unknown`.                                                               |
| `UNSUPPORTED_REVERSAL`      | A raw `inout` entry was emitted. Decompose it instead.                                |
| `MISSING_DEAL`              | A v1 event has no `deal` object.                                                      |
| `MISSING_PROFIT`            | A closing deal has a null profit.                                                     |
| `UNSUPPORTED_REBATE_COST`   | A rebate normalises to a negative internal cost that the current schema cannot store. |
| `DEAL_TIME_MISMATCH`        | `deal.occurred_at` differs from the envelope `occurred_at`.                           |
| `COMMENT_TOO_LONG`          | `deal.comment` exceeds 512 characters.                                                |

### 13.5 Time

| Code                     | Meaning                                                               |
| ------------------------ | --------------------------------------------------------------------- |
| `INVALID_TIMESTAMP`      | `occurred_at` is not a valid RFC 3339 UTC instant.                    |
| `TIME_OFFSET_MISMATCH`   | `server_time` minus the offset does not equal `occurred_at`.          |
| `INVALID_TIME_OFFSET`    | The offset is outside -840 to 840 minutes.                            |
| `AMBIGUOUS_EVENT_TIME`   | The offset is ambiguous, or the time falls in a DST gap or overlap.   |
| `ASSUMED_TIME_OFFSET`    | Informational: the offset was assumed.                                |
| `TIME_SOURCE_UNVERIFIED` | Informational: no `time_source` was supplied.                         |
| `EVENT_TIME_IN_FUTURE`   | The event is more than 24 hours ahead of the consumer clock.          |
| `EVENT_TIME_SKEW`        | Warning: the event is more than 5 minutes but at most 24 hours ahead. |
| `IMPLAUSIBLE_EVENT_TIME` | The event predates 2000-01-01 and is not an explicit backfill.        |

### 13.6 INOUT

| Code                               | Meaning                                                           |
| ---------------------------------- | ----------------------------------------------------------------- |
| `INVALID_INOUT_DECOMPOSITION`      | Close or open volume is zero, or the parent is not a true INOUT.  |
| `INOUT_POSITION_UNRESOLVED`        | The producer could not resolve the close/open position identity.  |
| `INOUT_ALLOCATION_UNREPRESENTABLE` | The economics cannot be allocated exactly at the field scale.     |
| `INVALID_PART_METADATA`            | `deal.part` is inconsistent with `entry`, role, or ticket suffix. |
| `INOUT_PARENT_MISMATCH`            | The two parts disagree on parent ticket, volume, or economics.    |
| `INOUT_ALLOCATION_MISMATCH`        | The part totals do not equal the parent values.                   |
| `INOUT_PART_MISSING`               | One part of an INOUT pair has not arrived.                        |

### 13.7 Credentials

| Code                        | Meaning                                                                        |
| --------------------------- | ------------------------------------------------------------------------------ |
| `CREDENTIAL_FIELD_REJECTED` | A credential-like key is present. The raw line is not stored.                  |
| `CREDENTIAL_TEXT_REJECTED`  | Credential-like text is present in a string value. The raw line is not stored. |

### 13.8 Informational issues and warnings

Informational codes do not reject the event. They are recorded with the event or the position so
the owner can review them:

`ASSUMED_TIME_OFFSET`, `TIME_SOURCE_UNVERIFIED`, `EVENT_TIME_SKEW`,
`MIXED_CURRENCY_INSTRUMENT`, `INSTRUMENT_SPEC_MISMATCH`, `PRODUCER_SEQUENCE_GAP`,
`PRODUCER_SEQUENCE_REGRESSION`, `PRODUCER_SEQUENCE_DUPLICATE`, `SUPERSEDES_NOT_FOUND`,
`EVENT_TYPE_REVISION_MISMATCH`, `INOUT_PART_MISSING`, `PROFIT_PRICE_MISMATCH`, `OVER_CLOSED`,
`NO_ENTRY`, `SIDE_CONFLICT`, `EXIT_BEFORE_ENTRY`, `DUPLICATE_DEAL_REVISION`.

## 14. Golden examples

Each block below is one complete JSONL line. The examples share a test-only account
fingerprint from section 6.6 and a synthetic `US500.i` instrument. Optional instrument
specification fields and `time_source` are shown in the first example and omitted from later
examples for brevity; they are optional unless a rule says otherwise. Every example is valid JSON
and can be parsed independently.

| Example | Scenario                                            | Expected outcome                                                 |
| ------- | --------------------------------------------------- | ---------------------------------------------------------------- |
| 14.1    | Valid entry deal                                    | Applied                                                          |
| 14.2    | Valid partial close                                 | Applied                                                          |
| 14.3    | Duplicate of 14.2                                   | Duplicate, not applied twice                                     |
| 14.4    | Correction of 14.2                                  | Revision 1 applied, revision 0 superseded                        |
| 14.5    | INOUT reversal decomposed into close and open parts | Both parts verified and applied                                  |
| 14.6    | Rebate (positive wire commission)                   | Rejected with `UNSUPPORTED_REBATE_COST` under the current schema |
| 14.7    | 0.001-lot deal                                      | Applied; volume scale 3                                          |
| 14.8    | Mixed-currency instrument                           | Applied with `MIXED_CURRENCY_INSTRUMENT`; no conversion          |
| 14.9    | Credential-like key                                 | Rejected with `CREDENTIAL_FIELD_REJECTED`; raw line not stored   |
| 14.10   | Raw `inout` entry                                   | Rejected with `UNSUPPORTED_REVERSAL`                             |
| 14.11   | Excluded order event                                | Rejected with `UNSUPPORTED_EVENT_TYPE`                           |

### 14.1 Valid entry deal

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e6f",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1042,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T08:30:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:1001:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD",
    "digits": 1,
    "point": "0.1",
    "trade_contract_size": "1",
    "volume_min": "0.01",
    "volume_step": "0.001",
    "volume_max": "100",
    "tick_size": "0.1",
    "tick_value": "0.1"
  },
  "deal": {
    "ticket": "1001",
    "order_ticket": "9001",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "buy",
    "entry": "in",
    "volume": "1.0",
    "price": "6000.0",
    "commission": "-2.0",
    "fee": "-1.0",
    "swap": "0.0",
    "profit": "0.0",
    "occurred_at": "2026-12-05T08:30:00.000Z",
    "comment": null
  },
  "time_source": {
    "server_time": "2026-12-05T11:30:00.000",
    "server_utc_offset_minutes": 180,
    "offset_source": "broker_config",
    "confidence": "exact",
    "precision": "millisecond"
  }
}
```

### 14.2 Valid partial close

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e70",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1043,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T09:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:1002:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "1002",
    "order_ticket": "9002",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "0.4",
    "price": "6010.0",
    "commission": "-1.0",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "400.0",
    "occurred_at": "2026-12-05T09:00:00.000Z",
    "comment": null
  }
}
```

### 14.3 Duplicate

The producer may retry the same emission after a crash. A retry reuses the exact same line,
including the same `event_id` and `producer_sequence`. The second line is byte-identical to 14.2:

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e70",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1043,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T09:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:1002:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "1002",
    "order_ticket": "9002",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "0.4",
    "price": "6010.0",
    "commission": "-1.0",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "400.0",
    "occurred_at": "2026-12-05T09:00:00.000Z",
    "comment": null
  }
}
```

Expected: the second line is counted as a duplicate and is not applied twice. The position
remains at closed volume 0.4.

### 14.4 Corrected deal

This correction has the same deal ticket as 14.2, a higher revision, and a new event ID. It
references the event it supersedes. `occurred_at` remains the deal execution time.

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e71",
  "event_type": "deal.corrected",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1044,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T09:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:1002:1",
  "revision": 1,
  "supersedes_event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e70",
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "1002",
    "order_ticket": "9002",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "0.4",
    "price": "6021.0",
    "commission": "-1.0",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "840.0",
    "occurred_at": "2026-12-05T09:00:00.000Z",
    "comment": "corrected execution price"
  }
}
```

Expected: revision 1 replaces revision 0. The old revision is never applied again. The
position recomputes from the complete deal set.

### 14.5 Reversal (INOUT) decomposed into two parts

The original MT5 deal is a single `DEAL_ENTRY_INOUT` sell of 1.5 lots against a long position of
1.0 lot. The producer emits two synthetic deals. The close part closes the long; the open part
opens a new short.

Close part:

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e72",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1045,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T10:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:2001:c:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "2001:c",
    "order_ticket": "9101",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "1.0",
    "price": "6010.0",
    "commission": "-2.0",
    "fee": "-1.0",
    "swap": "0.0",
    "profit": "150.0",
    "occurred_at": "2026-12-05T10:00:00.000Z",
    "comment": null,
    "part": {
      "parent_ticket": "2001",
      "role": "close",
      "parent_volume": "1.5",
      "parent_economics": {
        "commission": "-3.0",
        "fee": "-1.5",
        "swap": "0.0",
        "profit": "150.0"
      }
    }
  }
}
```

Open part:

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e73",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1046,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T10:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:2001:o:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "2001:o",
    "order_ticket": "9101",
    "position_ticket": "7002",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "in",
    "volume": "0.5",
    "price": "6010.0",
    "commission": "-1.0",
    "fee": "-0.5",
    "swap": "0.0",
    "profit": "0.0",
    "occurred_at": "2026-12-05T10:00:00.000Z",
    "comment": null,
    "part": {
      "parent_ticket": "2001",
      "role": "open",
      "parent_volume": "1.5",
      "parent_economics": {
        "commission": "-3.0",
        "fee": "-1.5",
        "swap": "0.0",
        "profit": "150.0"
      }
    }
  }
}
```

Verification:

- `close.volume + open.volume = 1.0 + 0.5 = 1.5`, equal to `parent_volume`.
- `close.commission + open.commission = -2.0 + -1.0 = -3.0`, equal to the parent commission.
- `close.fee + open.fee = -1.0 + -0.5 = -1.5`, equal to the parent fee.
- `close.swap + open.swap = 0.0 + 0.0 = 0.0`, equal to the parent swap.
- `close.profit + open.profit = 150.0 + 0.0 = 150.0`, equal to the parent profit.

### 14.6 Rebate

A positive wire commission is a rebate. It normalises to a negative internal cost. The current
non-negative cost schema rejects it.

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e74",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1047,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T12:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:3001:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "3001",
    "order_ticket": "9201",
    "position_ticket": "7003",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "out",
    "volume": "1.0",
    "price": "6010.0",
    "commission": "0.5",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "100.0",
    "occurred_at": "2026-12-05T12:00:00.000Z",
    "comment": "rebate"
  }
}
```

Expected: `UNSUPPORTED_REBATE_COST`. The wire event is semantically valid; the rejection is a
persistence limitation, not a contract error. See OD-P01-02.

### 14.7 0.001-lot deal

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e75",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1048,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T13:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:4001:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "EURUSD",
    "asset_class": "forex",
    "currency": "USD",
    "digits": 5,
    "point": "0.00001",
    "trade_contract_size": "100000",
    "volume_min": "0.01",
    "volume_step": "0.001",
    "volume_max": "100",
    "tick_size": "0.00001",
    "tick_value": "1.0"
  },
  "deal": {
    "ticket": "4001",
    "order_ticket": "9301",
    "position_ticket": "7101",
    "symbol": "EURUSD",
    "type": "buy",
    "entry": "in",
    "volume": "0.001",
    "price": "1.23456",
    "commission": "-0.01",
    "fee": "0.0",
    "swap": "0.0",
    "profit": "0.0",
    "occurred_at": "2026-12-05T13:00:00.000Z",
    "comment": null
  }
}
```

Expected: applied. The volume has three decimal places, at or below the six-place v1 limit.

### 14.8 Mixed-currency instrument

The account is USD. The instrument's profit currency is EUR. MT5 reports the deal money in the
account currency, so the journal must not convert it again.

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e76",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1049,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T14:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:5001:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "GER40.i",
    "asset_class": "index_cfd",
    "currency": "EUR"
  },
  "deal": {
    "ticket": "5001",
    "order_ticket": "9401",
    "position_ticket": "7201",
    "symbol": "GER40.i",
    "type": "sell",
    "entry": "out",
    "volume": "1.0",
    "price": "18100.0",
    "commission": "-2.0",
    "fee": "-1.0",
    "swap": "0.0",
    "profit": "100.0",
    "occurred_at": "2026-12-05T14:00:00.000Z",
    "comment": null
  }
}
```

Expected: applied with `MIXED_CURRENCY_INSTRUMENT` as an informational issue. The `profit`,
`commission`, `fee`, and `swap` values are USD. The journal does not multiply by an FX rate and
does not relabel them as EUR. Cross-account aggregation with an EUR-base account remains blocked.

The Phase 7 consumer nulls P/L when the instrument currency differs from the account currency.
That is a known compatibility gap; section 15.4 records it.

### 14.9 Credential rejection

A credential-like key is forbidden even if it is otherwise well formed. The raw line is not
stored.

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e77",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1050,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T15:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:6001:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real",
    "login": "12345678"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "6001",
    "order_ticket": "9501",
    "position_ticket": "7301",
    "symbol": "US500.i",
    "type": "buy",
    "entry": "in",
    "volume": "1.0",
    "price": "6000.0",
    "commission": "-2.0",
    "fee": "-1.0",
    "swap": "0.0",
    "profit": "0.0",
    "occurred_at": "2026-12-05T15:00:00.000Z",
    "comment": null
  }
}
```

Expected: `CREDENTIAL_FIELD_REJECTED`. The consumer may store a quarantine record with a hash and
reason, but not the raw line.

A credential-like string in `comment` is also rejected. For example, replacing the comment above
with `"token=abc123"` produces `CREDENTIAL_TEXT_REJECTED`.

### 14.10 Raw INOUT rejection

A producer must not emit `entry: "inout"`. It must decompose the deal as in 14.5.

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e78",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1051,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T16:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:2001:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "2001",
    "order_ticket": "9101",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "sell",
    "entry": "inout",
    "volume": "1.5",
    "price": "6010.0",
    "commission": "-3.0",
    "fee": "-1.5",
    "swap": "0.0",
    "profit": "150.0",
    "occurred_at": "2026-12-05T16:00:00.000Z",
    "comment": null
  }
}
```

Expected: `UNSUPPORTED_REVERSAL`. No part is applied.

### 14.11 Excluded order event

Order events are not canonical v1. A `1.1` consumer rejects them.

```json
{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e79",
  "event_type": "order.created",
  "source": "MetaTrader5",
  "producer_id": "rp-ea-7f3c9a12",
  "producer_sequence": 1052,
  "ea_name": "RiskPilot",
  "ea_version": "2.86.0",
  "occurred_at": "2026-12-05T17:00:00.000Z",
  "idempotency_key": "mt5:1:mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU:9501:0",
  "revision": 0,
  "supersedes_event_id": null,
  "account": {
    "account_fingerprint": "mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU",
    "account_alias": "RiskPilot-Account",
    "broker": "BrokerName",
    "server": "BrokerServer",
    "currency": "USD",
    "account_kind": "real"
  },
  "instrument": {
    "symbol": "US500.i",
    "asset_class": "index_cfd",
    "currency": "USD"
  },
  "deal": {
    "ticket": "9501",
    "order_ticket": "9501",
    "position_ticket": "7001",
    "symbol": "US500.i",
    "type": "buy",
    "entry": "in",
    "volume": "1.0",
    "price": "6000.0",
    "commission": "-2.0",
    "fee": "-1.0",
    "swap": "0.0",
    "profit": "0.0",
    "occurred_at": "2026-12-05T17:00:00.000Z",
    "comment": null
  }
}
```

Expected: `UNSUPPORTED_EVENT_TYPE`. A `1.1` consumer rejects the event family before validating
the rest of the payload. A `1.0` consumer may still accept `order.created` as legacy input, but a
`1.1` producer must not emit it.

## 15. Backward compatibility with Phase 7 (`1.0`)

### 15.1 What the current consumer does

The current `main` consumer is the Phase 7 implementation:

- It accepts `schema_version` matching `^mt5-riskpilot/1\.\d+$`.
- It requires `account.broker`, `account.server`, `account.account_alias`, and
  `account.currency`.
- It accepts `deal.*`, `position.*`, `order.*`, and `account.snapshot` event types.
- It accepts `deal.entry` values `in`, `out`, `inout`, `out_by`, and `unknown`, then rejects
  `inout` and `unknown` in the service.
- It stores volume, price, and money as integer micros with at most 6 decimal places.
- It negates `commission` and `fee` exactly once and rejects a rebate because the cost columns
  are non-negative.
- It treats each deal line independently. It does not know about `deal.part`.
- It derives a position from the latest revision of every deal and recomputes on late or
  duplicate input.
- It nulls P/L when the position currency (instrument currency) differs from the account base
  currency.

### 15.2 Transition compatibility profile

A `1.1` event is ingestible by the current `1.0` consumer when all of the following are true:

1. `account.account_alias` is present. The current consumer requires it.
2. The deal is not a rebate. A positive wire `commission` or `fee` is rejected by the current
   non-negative cost schema.
3. Every decimal value has at most 6 significant decimal places. This is also the canonical v1
   limit; a `1.1` producer must reject a larger scale instead of emitting it.
4. The event does not rely on `deal.part` verification. The current consumer ignores `deal.part`
   and treats each INOUT part as an ordinary deal. The final position still converges when both
   parts arrive, but the current consumer does not verify the allocation totals.
5. The event is a deal event. The current consumer accepts legacy position/order/account events,
   but a `1.1` producer must not emit them.
6. The event does not rely on `account.account_fingerprint` for mapping. The current consumer
   strips the unknown fingerprint and maps by broker/server/alias.

This profile is a migration aid, not the canonical contract. A producer SHOULD include the alias
during the transition, but the alias is not part of the identity model.

### 15.3 Differences that require a consumer update

The following `1.1` requirements are not implemented in the current `1.0` consumer:

| Requirement               | Current `1.0` behaviour                    | Required `1.1` behaviour                                      |
| ------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| Fingerprint mapping       | Alias-keyed mapping                        | Fingerprint-keyed mapping; alias optional                     |
| Producer identity         | Unknown fields stripped                    | `producer_id` and `producer_sequence` stored and gap-checked  |
| Deal-only scope           | Accepts order/position/account events      | Rejects excluded families                                     |
| Decimal scale             | Micros, at most 6 places                   | Exact decimal or wider fixed-point; reject rather than round  |
| Rebate                    | Rejects with `UNSUPPORTED_REBATE_COST`     | Preserve sign; persist only after OD-P01-02                   |
| INOUT parts               | Ignored; each part applied immediately     | Verified pair; defer application until both parts are present |
| Canonical JSON comparison | Raw line hash                              | Canonical JSON hash                                           |
| Ticket ordering           | Lexicographic `localeCompare`              | Numeric unsigned decimal ordering                             |
| Mixed-currency P/L        | Nulls P/L when instrument currency differs | Stores account-currency P/L and flags the instrument currency |
| Time source               | No `time_source` audit                     | Stores and validates `time_source`                            |
| Unknown top-level fields  | Stripped                                   | Rejected with `UNKNOWN_FIELD`                                 |

### 15.4 Mixed-currency P/L gap

The Phase 7 service creates an imported position with `currency = instrument.currency`
(`integration-service.ts`, `ensureImportedPosition`). During reconciliation it sets
`currencyMismatch = account.baseCurrency !== position.currency` and nulls `grossPnlMicros`,
`commissionMicros`, `feeMicros`, `swapMicros`, and `netPnlMicros` when the mismatch is true.

That behaviour is correct for a source whose money is in the instrument currency. It is not
correct for MT5, where `DEAL_PROFIT`, `DEAL_COMMISSION`, `DEAL_FEE`, and `DEAL_SWAP` are reported
in the account currency. The `1.1` consumer must:

- store the account-currency values as reported;
- record `MIXED_CURRENCY_INSTRUMENT` as an informational issue;
- avoid converting the values again;
- keep cross-account aggregation blocked by base currency until OD-10 is resolved.

This is a P02 implementation item, not a P01 change.

### 15.5 Database and migration implications

P01 changes no schema. The following are future, additive changes for a later implementation
prompt:

1. `integration_account_maps`: add `account_fingerprint TEXT` and a unique index on
   `(source_id, account_fingerprint)`. Backfill from the existing broker/server/alias mapping
   only where the owner confirms the mapping. Keep broker/server/alias as display metadata.
2. `ea_events`: add `producer_id TEXT` and `producer_sequence INTEGER`, with an index for gap
   checks. These are additive columns with defaults or nullability for legacy rows.
3. `positions` and `deals`: no identity change. The external deal ID remains the MT5 ticket or
   the synthetic part ticket.
4. Cost columns: allowing negative commission/fee for rebates requires a new migration that
   relaxes the `CHECK (commission_micros >= 0)` and `CHECK (fee_micros >= 0)` constraints. This
   is blocked on OD-P01-02. Do not change the constraints in P01.
5. A possible `ea_event_parts` table or a JSON column for `deal.part` verification. This is a
   design option, not a P01 decision.

All future migrations must remain checksum-verified, forward-only, and backed up before
application. P01 does not create, alter, or migrate any database.

### 15.6 Backup, restore, and salt recovery

- The fingerprint salt is a local secret. It is not in the JSONL payload.
- If the journal database is restored to a new workspace without the salt, existing events still
  contain valid fingerprints, but the exporter cannot reproduce the same fingerprints for new
  events. The owner must either restore the salt or re-map the account under a new fingerprint.
- If the salt is backed up, the backup must be encrypted and access-controlled like the journal
  database. Whether to include it in the standard backup is OD-P01-01.
- Raw JSONL lines remain the immutable provenance. A restore must preserve them or re-read the
  outbox; the journal must not rewrite them.
- A rollback to the `1.0` consumer is safe for deal-only `1.1` events that fit the transition
  profile. A rollback after a fingerprint-only or rebate event requires re-processing or
  re-emitting those events under the legacy profile.

### 15.7 Recovery expectations

- A missing line is recoverable by re-emitting the same `event_id` and payload, or by a
  backfill.
- A lost producer sequence is a warning, not a data-loss condition. The journal can still
  process later lines.
- A lost INOUT sibling leaves `INOUT_PART_MISSING`; the owner can backfill the missing part.
- A stale revision is ignored; the higher revision remains authoritative.
- A conflict is preserved for diagnosis; it is not silently overwritten.

## 16. Implementation status and follow-up work

This section separates the contract from the current runtime. It is a status table, not a claim
that the `1.1` behaviour exists today.

| Contract element  | Current `main` (Phase 7, `1.0`)              | Canonical `1.1` target                       | Follow-up                                  |
| ----------------- | -------------------------------------------- | -------------------------------------------- | ------------------------------------------ |
| Schema line       | `mt5-riskpilot/1.x` regex                    | `mt5-riskpilot/1.1` deal-only                | Consumer parser update                     |
| Account identity  | Broker/server/alias mapping                  | Salted `account_fingerprint`; alias optional | Additive mapping migration                 |
| Producer identity | Absent                                       | `producer_id`, `producer_sequence`           | Additive event columns                     |
| Event families    | Deal, position, order, account snapshot      | Deal only                                    | Reject excluded families in `1.1`          |
| Decimal values    | Micros, at most 6 places                     | Decimal strings, wider scale                 | Exact-decimal parser                       |
| Cost signs        | Commission/fee negated once; rebate rejected | Same normalisation; rebate sign preserved    | Rebate schema decision                     |
| INOUT             | Raw `inout` rejected                         | Producer-side close/open decomposition       | Pair verification and deferred application |
| Corrections       | Revision per deal                            | Same, plus `deal.part` rules                 | Immutable-field checks                     |
| Time              | UTC ISO string                               | UTC plus `time_source` audit                 | Time-source validation                     |
| Mixed currency    | P/L nulled on currency mismatch              | Account-currency P/L stored                  | Remove nulling for MT5 deals               |
| Ordering          | Lexicographic ticket tie-break               | Numeric ticket tie-break                     | Comparator update                          |
| Event identity    | Raw-line hash                                | Canonical JSON hash                          | Canonicalisation helper                    |

None of these follow-ups are in P01. They are listed so the next prompt can be scoped without
re-discovering them.

## 17. Decision register (D-01 to D-10)

> **Status of every decision below:** proposed. Owner approval is **not recorded**. The audit
> document that the P01 prompt calls `D-01` to `D-10` was not available in either repository at
> the reference SHAs. These ten topics are reconstructed from the P01 scope and the Phase 7
> implementation. They are not evidence of prior owner approval.

| ID   | Topic                            | Proposed v1 decision                                                                                                                                                   | Status   | Open sub-decision                                                                                         |
| ---- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| D-01 | Version and compatibility line   | Canonical v1 is `mt5-riskpilot/1.1`; `1.0` remains a legacy input; additive minors are accepted; major bumps are required for breaking changes.                        | Proposed | Whether to retire `1.0` position/order input after a transition period (OD-P01-07).                       |
| D-02 | Scope freeze                     | v1 carries deal events only; order, position, and account-ledger events are excluded.                                                                                  | Proposed | None.                                                                                                     |
| D-03 | Identity model                   | Journal `account_id` is an internal UUID; external identity is `account_fingerprint`; alias is display-only; raw login/password/token are never emitted.               | Proposed | Alias retention and display policy after migration (OD-P01-03).                                           |
| D-04 | Fingerprint derivation           | HMAC-SHA256 with a 32-byte workspace salt over a fixed broker/server/login/currency message; `mt5fp1_` base64url; salt never serialised in events.                     | Proposed | Salt backup and recovery policy (OD-P01-01); MQL5 HMAC availability (OD-P01-08).                          |
| D-05 | Time semantics                   | `occurred_at` is UTC; the producer resolves server time with the historical offset; ambiguous offsets are rejected; `time_source` records the evidence.                | Proposed | Trading-date/session boundary (OD-P01-04).                                                                |
| D-06 | Numeric representation           | Raw symbol is preserved; volume/price/money are canonical decimal strings, never JSON floats; missing is null, not zero; deal scale is capped at 6 significant places. | Proposed | Whether to widen the journal's fixed-point representation or keep decimal strings internally (OD-P01-05). |
| D-07 | Cost signs and rebates           | MT5 commission/fee are negated exactly once; profit and swap pass through; a rebate remains a rebate; the current schema rejects rebates rather than converting them.  | Proposed | Persist negative costs or continue rejecting rebates (OD-P01-02).                                         |
| D-08 | INOUT decomposition              | `inout` is producer-side close/open decomposition with `<parent>:c` and `<parent>:o`, exact volume and economics allocation, and parent metadata for verification.     | Proposed | Exact swap allocation if a broker reports swap differently (OD-P01-06).                                   |
| D-09 | Revision and correction          | Revision is scoped to `(account_fingerprint, deal.ticket)`; highest revision wins; same revision with different values is a conflict; immutable fields are explicit.   | Proposed | Whether a correction may move a deal between positions (OD-P01-09).                                       |
| D-10 | Producer identity and sequencing | `producer_id` is an opaque stable installation ID; `producer_sequence` is a per-producer gap detector; neither is a deal identity.                                     | Proposed | Whether a reinstall keeps the same `producer_id` (OD-P01-10).                                             |

### 17.1 D-01 — Version and compatibility line

**Proposed decision:** Publish `mt5-riskpilot/1.1` as the canonical deal-only line. Keep
`mt5-riskpilot/1.0` as a legacy input. Accept additive `1.x` minors. Require a major bump for any
breaking change listed in section 2.2.

**Why:** The Phase 7 `1.0` line includes order and position events. Narrowing `1.0` in place
would be a silent breaking change for existing producers and tests. A new minor line makes the
freeze explicit and lets the consumer support both during a transition.

**Evidence:** `src/shared/integration-schemas.ts` accepts `^mt5-riskpilot/1\.\d+$` and lists
`INTEGRATION_EVENT_TYPES` from `domain/integration/types.ts`. `docs/phase-07/EVENT_CONTRACT.md`
documents the `1.0` event families.

### 17.2 D-02 — Scope freeze

**Proposed decision:** v1 carries only `deal.executed` and `deal.corrected`. Order, position, and
account-ledger events are excluded.

**Why:** Deal events are sufficient to reconstruct positions, costs, and realised P/L. Order
events add a second, inconsistent source of truth. Account-ledger events are not trade deals and
would double count or create phantom trades. The Phase 7 consumer already recomputes positions
from deals, so the freeze does not weaken the domain aggregate.

**Evidence:** `domain/integration/reconcile.ts` derives a position from `DealFact[]`.
`data/services/integration-service.ts` applies deal events and rejects `inout`. The Phase 7
contract lists the extra families; this decision removes them from canonical v1.

### 17.3 D-03 — Identity model

**Proposed decision:** The journal's internal `account_id` is a UUID and is never emitted. The
external identity is a salted `account_fingerprint`. `account_alias` is display-only. Raw login,
password, server password, investor password, token, and API key are never emitted.

**Why:** The current alias-keyed mapping is human-readable but not a stable or private identity.
An alias can be duplicated, renamed, or accidentally contain an account number. A fingerprint
gives a stable pseudonym without exposing the login. Keeping the internal UUID private prevents
the exporter from depending on journal internals.

**Evidence:** `trading_accounts.id` is a text UUID primary key (`0001_initial.up.sql`).
`integration_account_maps` currently keys on broker/server/alias (`0005_mt5_readonly_integration.up.sql`).
`domain/integration/redact.ts` already rejects credential-like fields and text.

### 17.4 D-04 — Fingerprint derivation

**Proposed decision:** Use HMAC-SHA256 with a 32-byte workspace salt over a fixed, escaped,
newline-delimited message of version, broker, server, login, and currency. Encode as
`mt5fp1_` plus unpadded base64url. The salt is generated by the journal workspace, supplied
locally to the exporter, stored with owner-only permissions, and never serialised in an event.

**Why:** A plain hash of the login is reversible by enumeration. A salted HMAC with a workspace
secret prevents offline enumeration and makes the same account produce a different fingerprint
in a different workspace. The fixed field order and escaping avoid delimiter ambiguity. The
version prefix allows a future algorithm change.

**Evidence:** `ACCOUNT_COMPANY`, `ACCOUNT_SERVER`, `ACCOUNT_LOGIN`, and `ACCOUNT_CURRENCY` are
documented MQL5 account properties and are used in the RiskPilot MQL5 source. The golden vector
in section 6.6 is reproducible.

### 17.5 D-05 — Time semantics

**Proposed decision:** `occurred_at` is an RFC 3339 UTC instant with milliseconds. The producer
converts MT5 server time to UTC using the offset in effect at the deal time. It records the
conversion in `time_source`. An unknown, assumed, or DST-ambiguous offset is either marked
`assumed` (accepted with a warning) or `ambiguous` (rejected). The producer must not guess a
historical offset.

**Why:** MT5 `DEAL_TIME_MSC` is server wall-clock time. Labelling it as UTC would shift deals by
the broker offset and corrupt ordering, trading date, and analytics. Historical offsets can
change with broker DST rules or server migration, so the producer must use the historical offset
and record the evidence.

**Evidence:** `DEAL_TIME_MSC` and `DEAL_TIME` are documented MQL5 deal properties and are used in
the RiskPilot MQL5 source (`UI/TM_Journal.mqh`). The Phase 7 audit records the conversion
requirement.

### 17.6 D-06 — Numeric representation

**Proposed decision:** Preserve the raw symbol exactly. Encode volume, price, commission, fee,
swap, and profit as decimal strings, never JSON numbers or binary floats. Define a canonical
grammar, explicit scale limits, and a strict missing-versus-zero rule. Reject an unsupported
scale rather than rounding.

**Why:** Binary floating point cannot represent 0.001 lots or broker prices exactly. Rounding
would change P/L and break revision comparisons. A string preserves the broker's value and is
stable across languages. The 0.001-lot example is a direct regression case.

**Evidence:** `parseDecimalToMicros` in `domain/trading/units.ts` is used by the Phase 7 schema
with `maxDecimals: 6`. The schema stores micros. The Phase 7 contract documents micros
conversion. This decision keeps the wire format exact and makes the consumer responsible for an
explicit scale policy.

**Contract v1 policy:** volume, price, commission, fee, swap, and profit accept at most 6
significant decimal places. The producer enforces the same limit and reports
`DEAL_<FIELD>_PRECISION_UNSUPPORTED` instead of rounding. The consumer reports
`UNSUPPORTED_DECIMAL_SCALE`. Instrument advisory fields remain at 12 places for the consumer;
the MQL5 producer emits at most 8 because `DoubleToString` supports 0-8 digits. This resolves
OD-P01-05 for v1 without changing the micros representation or any analytics.

### 17.7 D-07 — Cost signs and rebates

**Proposed decision:** Normalise MT5 commission and fee exactly once by negating the wire value.
Pass profit and swap through unchanged. Compute net P/L once from the normalised values. A
positive wire commission or fee is a rebate and must remain negative internally. The current
non-negative schema rejects a rebate with `UNSUPPORTED_REBATE_COST`; it must not convert it to an
expense.

**Why:** The broker sign convention and the journal sign convention are opposite for
commission/fee. Negating once maps one to the other. Using `Math.abs()` would turn a rebate into
an expense and overstate costs. Negating twice would reverse the sign. The current schema cannot
store a rebate, so an explicit rejection is safer than silent corruption.

**Evidence:** `normalizeMt5Cost` in `src/shared/integration-schemas.ts` negates once. `hasRebateCost`
in `data/services/integration-service.ts` rejects a rebate. `0001_initial.up.sql` has
`CHECK (commission_micros >= 0)` and `CHECK (fee_micros >= 0)`. The Phase 7 contract (`docs/phase-07/EVENT_CONTRACT.md`) section 4.1
documents the sign convention.

### 17.8 D-08 — INOUT decomposition

**Proposed decision:** Forbid raw `inout`. Decompose it into a close part (`<parent>:c`, `out`)
and an open part (`<parent>:o`, `in`). Use `close_volume = min(V, C)` and
`open_volume = V - close_volume`. Allocate profit and swap fully to the close, and commission
and fee proportionally by volume with an exact remainder. Require `parent_volume` and
`parent_economics` on both parts for verification.

**Why:** A raw INOUT deal does not say how much volume closed and how much opened, and it cannot
be assigned to two position identities. A deterministic decomposition preserves both the close
and the new open, and the parent metadata lets the consumer verify that the parts total the
original deal.

**Evidence:** `DEAL_ENTRY_INOUT` is a documented MQL5 deal entry and is used in the RiskPilot MQL5
source (`Analytics/TM_TradeAccountingLedger.mqh`, `Analytics/TM_AccountPnL.mqh`). The Phase 7
service rejects `inout` with `UNSUPPORTED_REVERSAL`; `reconcile.ts` also reports
`UNSUPPORTED_REVERSAL`.

### 17.9 D-09 — Revision and correction

**Proposed decision:** Revision is scoped to `(account_fingerprint, deal.ticket)`. The first
emission is revision 0. A correction uses a higher revision and optionally
`supersedes_event_id`. Highest revision wins. A lower revision is stale. The same revision with
different decimal values is a conflict. Immutable fields are `ticket`, `account_fingerprint`,
`symbol`, `type`, `entry`, and the INOUT parent metadata.

**Why:** MT5 has no deal revision field. A correction can arrive late or out of order. A
per-deal revision gives a deterministic winner without trusting arrival order. Immutable fields
prevent a correction from becoming a different deal or moving between accounts/symbols
silently.

**Evidence:** `latestDealRevisions` in `domain/integration/reconcile.ts` keeps the highest
revision and reports `DUPLICATE_DEAL_REVISION` on a same-revision conflict. `upsertDeal` in
`integration-service.ts` returns `stale`, `duplicate`, or `conflict`. The Phase 7 contract
section 7 documents the same rules.

### 17.10 D-10 — Producer identity and sequencing

**Proposed decision:** `producer_id` is an opaque, stable installation identifier generated from
a CSPRNG. `producer_sequence` is a per-producer counter incremented by one per new logical line;
a byte-identical retry reuses the same value. The consumer uses the sequence for gap detection
and warnings only. It never uses it as a deal
identity or ordering key.

**Why:** `event_id` alone does not reveal a lost line. A per-producer sequence lets the journal
report a gap without rejecting later deals. Keeping it advisory avoids blocking ingestion after
a restore, a reinstall, or a sequence reset. A random `producer_id` avoids deriving identity from
an account credential.

**Evidence:** The Phase 7 contract has no producer identity or sequence. The outbox file offset
and `event_id` dedupe are the current loss controls. This decision adds an explicit gap signal
without changing the deal identity.

## 18. Open decisions

These decisions cannot be finalised from the available evidence. They are recorded so a later
prompt can resolve them explicitly rather than inventing semantics.

| ID        | Question                                                                                                           | Why it is open                                                                                                                    | Default until resolved                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| OD-P01-01 | Should the fingerprint salt be included in the standard encrypted backup, or kept as a separate owner-held secret? | The prompt says the salt is never serialised; a backup is a form of serialisation. Losing the salt breaks fingerprint continuity. | Keep the salt out of JSONL and out of plain backups. Document a manual owner-held copy.                                         |
| OD-P01-02 | Should the journal persist negative commission/fee for rebates, or continue rejecting rebates?                     | The current schema has non-negative `CHECK` constraints. Changing them requires a migration and an analytics sign review.         | Reject with `UNSUPPORTED_REBATE_COST`; do not convert.                                                                          |
| OD-P01-03 | Should `account_alias` be retained after fingerprint mapping, and how is a duplicate alias displayed?              | The alias is useful for humans but is not an identity. The owner has not chosen a display policy.                                 | Keep it as optional display metadata; warn on duplicates; never merge.                                                          |
| OD-P01-04 | What session boundary defines the trading date: UTC date, broker server date, or a configured exchange session?    | Phase 7 derives the trading date from the UTC event date. The owner has not confirmed the session rule.                           | Use the UTC date; do not emit a trading date.                                                                                   |
| OD-P01-05 | Should the journal widen its fixed-point representation or keep decimal strings internally?                        | The current micros parser supports at most 6 decimal places. Some symbols may need more.                                          | Resolved for v1: keep micros; deal fields are capped at 6 significant places and rejected above it; advisory fields stay at 12. |
| OD-P01-06 | Should swap on an INOUT be allocated fully to the close part or proportionally?                                    | MT5 reports one swap value for the deal; the economically correct split depends on the broker's accrual.                          | Allocate fully to the close; open gets zero.                                                                                    |
| OD-P01-07 | How long should the `1.0` consumer keep accepting position/order/account events?                                   | Backward compatibility versus a clean deal-only line.                                                                             | Accept as legacy; do not emit from a `1.1` producer.                                                                            |
| OD-P01-08 | Is HMAC-SHA256 available in the target MQL5 build, or is a documented fallback needed?                             | The MQL5 standard library has cryptographic primitives, but the owner's build and licensing must be verified.                     | Do not implement a fallback in v1; verify the build first.                                                                      |
| OD-P01-09 | May a correction move a deal to a different `position_ticket`?                                                     | Moving a deal changes two position aggregates. The current consumer does not support it.                                          | Allow it in the contract; require the consumer to recompute both positions.                                                     |
| OD-P01-10 | Does an EA reinstall keep the same `producer_id`?                                                                  | Keeping it preserves sequence continuity; regenerating it starts a new sequence space.                                            | Regenerate on reinstall; `producer_sequence` is advisory.                                                                       |
| OD-P01-11 | Should demo or contest accounts be importable?                                                                     | The current policy rejects them. The owner may want a demo workflow.                                                              | Reject demo/contest; real only.                                                                                                 |
| OD-P01-12 | Should a `1.1` producer include `account_alias` permanently for readability?                                       | It helps humans and the transition consumer, but it is not identity.                                                              | Include during the transition; optional afterwards.                                                                             |

## 19. Acceptance checklist

This checklist maps to the P01 acceptance criteria. It is a review aid, not a claim that a later
implementation exists.

- [x] The document is internally consistent: field names, version line, sign rules, time rules,
      identity rules, and examples agree.
- [x] Backward compatibility is explicit: section 2.4, section 15, and section 16.
- [x] Every field has a verified MT5 source or a stated derivation: section 5.
- [x] All ten owner-decision topics are recorded: section 17 (`D-01` to `D-10`).
- [x] Golden JSON examples exist: section 14 (valid, duplicate, corrected, reversal, rebate,
      0.001 lot, mixed currency, credential rejection, raw INOUT rejection, excluded order event).
- [x] The identity model is explicit: section 6.
- [x] The fingerprint input order and canonical encoding are defined: section 6.4.
- [x] The salt is workspace-generated, supplied locally, and never serialised: section 6.3.
- [x] UTC semantics and uncertain historical offsets are defined: section 9.
- [x] Raw symbol and decimal strings are preserved: sections 7.1 and 8.1.
- [x] Commission, fee, swap, and profit signs are defined with a single normalisation: section
      8.4.
- [x] `INOUT` is producer-side close/open decomposition with distinct identities and an
      allocation rule: section 11.
- [x] Deal-only v1 is frozen; order and account-ledger events are excluded: section 12.
- [x] No runtime source, schema, database, setting, EA, or test behaviour is changed by P01.
- [x] Open decisions are recorded instead of invented: section 18.

## 20. References

### 20.1 Repository sources inspected

- `apps/es-trading-journal/src/shared/integration-schemas.ts` — Phase 7 wire schema, decimal
  parsing, sign normalisation, credential checks.
- `apps/es-trading-journal/src/shared/integration-types.ts` — event and mapping types.
- `apps/es-trading-journal/domain/integration/types.ts` — event types, deal entry types, payload
  interfaces.
- `apps/es-trading-journal/domain/integration/reconcile.ts` — revision selection, position
  derivation, reconciliation issues.
- `apps/es-trading-journal/domain/integration/redact.ts` — credential-like key and text
  detection.
- `apps/es-trading-journal/data/services/integration-service.ts` — ingestion, mapping, rebate
  rejection, position updates.
- `apps/es-trading-journal/data/migrations/0001_initial.up.sql` — account, instrument, cost, and
  position schema.
- `apps/es-trading-journal/data/migrations/0005_mt5_readonly_integration.up.sql` — Phase 7
  additive integration schema.
- `apps/es-trading-journal/docs/phase-07/EVENT_CONTRACT.md` — Phase 7 `1.0` contract.
- `apps/es-trading-journal/docs/phase-07/SOURCE_CAPABILITY_AUDIT.md` — MT5 capability audit and
  transport decision.
- `apps/es-trading-journal/docs/phase-07/FAILURE_MODES.md` — offline, duplicate, late, and
  correction behaviour.

### 20.2 MQL5 sources used for field verification

- `DEAL_TICKET`, `DEAL_ORDER`, `DEAL_POSITION_ID`, `DEAL_SYMBOL`, `DEAL_TYPE`, `DEAL_ENTRY`,
  `DEAL_VOLUME`, `DEAL_PRICE`, `DEAL_COMMISSION`, `DEAL_FEE`, `DEAL_SWAP`, `DEAL_PROFIT`,
  `DEAL_TIME`, `DEAL_TIME_MSC`, `DEAL_COMMENT`.
- `ACCOUNT_COMPANY`, `ACCOUNT_SERVER`, `ACCOUNT_LOGIN`, `ACCOUNT_CURRENCY`,
  `ACCOUNT_TRADE_MODE`.
- `SYMBOL_NAME`, `SYMBOL_PATH`, `SYMBOL_CURRENCY_PROFIT`, `SYMBOL_DIGITS`, `SYMBOL_POINT`,
  `SYMBOL_TRADE_CONTRACT_SIZE`, `SYMBOL_VOLUME_MIN`, `SYMBOL_VOLUME_STEP`, `SYMBOL_VOLUME_MAX`,
  `SYMBOL_TRADE_TICK_SIZE`, `SYMBOL_TRADE_TICK_VALUE`.
- `MQL_PROGRAM_NAME`, `#property version`.
- `TRADE_TRANSACTION_DEAL_ADD`, `MqlTradeTransaction.position` (for INOUT position resolution).

The RiskPilot MQL5 source at the reference baseline uses the deal, account, and symbol fields
above in `Analytics/TM_TradeAccountingLedger.mqh`, `Analytics/TM_AccountPnL.mqh`,
`UI/TM_Journal.mqh`, and `RiskPilot.mq5`. The source does not contain a journal JSONL exporter;
the producer-side requirements are therefore a specification, not a claim about current EA
behaviour.

### 20.3 Related decisions and documents

- `docs/ES_Trading_Journal/phase-00/OPEN_DECISIONS.md` — OD-08 (timezone), OD-09 (encryption),
  OD-10 (multi-currency).
- `apps/es-trading-journal/docs/phase-08/OWNER_ACCEPTANCE_AND_TEST_LEDGER.md` — current
  acceptance status; the MT5 end-to-end path is not accepted.
- `apps/es-trading-journal/docs/integrations/ADR-0001-mt5-journal-jsonl-contract-v1.md` — the
  short architecture decision record for this contract.
