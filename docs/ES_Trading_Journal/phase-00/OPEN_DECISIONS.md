# ES Trading Journal — Open Decisions Register v1.0

Status: proposed defaults are documented so work can proceed, but the owner must confirm
or change them. A decision marked **blocking** must be resolved before the named phase
starts. No item in this register authorizes inventing a trading rule.

## 1. Decision summary

| ID | Decision | Proposed default | Blocking | Phase |
|----|----------|------------------|----------|-------|
| OD-01 | Desktop stack | Electron + React + TypeScript + SQLite | Yes | 1 |
| OD-02 | Trade counting unit | Closed position; setup aggregates separately | No | 1 |
| OD-03 | Breakeven in Win Rate | Include in denominator; show separately | No | 1 |
| OD-04 | Initial risk includes costs | No; price risk only | No | 1 |
| OD-05 | Partial adherence treatment | Exclude from numerator; show separately | No | 1 |
| OD-06 | Drawdown basis | Account starting balance + closed net P/L | No | 2 |
| OD-07 | Calendar display | Gregorian default; Jalali option | No | 1 |
| OD-08 | Default timezone | System local; UTC stored | No | 1 |
| OD-09 | Database encryption at rest | Not in MVP; OS account protection | No | 1 |
| OD-10 | Multi-currency aggregation | Blocked in MVP; separate currencies | No | 1 |
| OD-11 | Evidence file policy | PNG/JPEG/WebP, configurable max size | No | 2 |
| OD-12 | Scale-in risk recalculation | Keep initial risk; record adjustment | No | 1 |
| OD-13 | Price off tick grid | Reject by default; explicit override | No | 1 |
| OD-14 | MAE/MFE data source | None in MVP; null until verified | No | 3 |
| OD-15 | Minimum sample warning | Default 10, configurable | No | 2 |
| OD-16 | Application lock | Deferred; Windows account only | No | 5 |
| OD-17 | Demo data lifecycle | Label, exclude from real stats, removable | No | 1 |
| OD-18 | Owner trading rules | Not supplied; do not invent | No | all |
| OD-19 | Integration transport | Evaluate file outbox first | No | 4 |
| OD-20 | Account identifier exposure | Alias only by default | No | 1 |
| OD-21 | Custom fields scope | Optional, typed, per entity | No | 2 |
| OD-22 | Deletion and retention | Soft delete; explicit purge | No | 1 |
| OD-23 | Win/loss and Profit Factor basis | Net of costs | No | 1 |
| OD-24 | Quality classification basis | Recorded rule adherence | No | 1 |
| OD-25 | Initial SQLite schema approval | Approve proposed DDL or record changes | Yes | 1 |

## 2. Blocking decisions

### OD-01 — Desktop stack

**Context.** The handoff allows Tauri or Electron after a feasibility assessment. The
application needs a rich bilingual UI, local SQLite, managed file storage, fast offline
startup, and maintainable packaging for a private Windows user.

**Options.**

| Option | Strengths | Costs |
|--------|-----------|-------|
| Electron + React + TypeScript + better-sqlite3 | One language across UI/main/domain; mature SQLite and packaging; consistent Chromium rendering for RTL | Larger installer and memory; requires strict security hardening |
| Tauri 2 + React + TypeScript + Rust/SQLx | Small installer, low memory, strong capability model | Rust plus TypeScript split; more complex SQLite/domain integration; WebView2 dependency |
| .NET 8 WPF/WinUI + C# + EF Core/SQLite | Native Windows, strong typing, good MSI tooling | More work to reproduce the web-style prototype; smaller ecosystem for the UI patterns |
| Python + PySide6 + SQLAlchemy | Reuses Python skills and the existing core repository | Packaging, UI polish, and RTL fidelity are harder; heavier distribution |

**Recommendation.** Electron + React + TypeScript with `better-sqlite3`, a typed IPC
boundary, Zod validation, Vitest, and Playwright. It gives the fastest path to a
maintainable, offline, bilingual desktop journal with one language and predictable
Chromium rendering. Tauri remains the fallback if installer size becomes a hard constraint.

**Why this is blocking.** The Phase 1 repository layout, build pipeline, and test harness
depend on it. Owner approval or a different choice is required before scaffolding.

### OD-25 — Initial SQLite schema approval

**Context.** The proposed DDL in `schema/0001_initial_part1.proposed.sql` and
`schema/0001_initial_part2.proposed.sql` is validated but not applied. Phase 1 turns it
into `data/migrations/0001_initial.up.sql` and builds repositories against it.

**Proposed default.** Approve the schema as the initial contract, with changes recorded
here and in the data dictionary before implementation. No destructive migration is
planned for Phase 1.

**Why this is blocking.** Repository code, migration tests, and export/import contracts
depend on the table and column names. A late rename would create avoidable migration debt.

## 3. Analytical decisions

### OD-02 — Trade counting unit

The domain counts a **closed position** as one trade. Multiple entries, partial exits, and
deals belong to that position. A setup with several positions is one thesis but multiple
positions. This prevents double counting. If the owner wants setup-level counting instead,
analytics labels and denominators must change.

### OD-03 — Breakeven in Win Rate

Proposed: denominator = all closed positions with known net P/L; wins = net > 0; losses =
net < 0; breakeven = net = 0. Show all three counts. Alternative: exclude breakeven from
the denominator. The difference is material when many trades close near flat after costs.

### OD-04 — Initial risk includes costs

Proposed: initial risk is price risk only, `abs(entry - stop) / tick_size * tick_value *
quantity`. Realized R uses net P/L, so costs are reflected in the numerator. Alternative:
include planned commissions/fees in the risk denominator. The owner must choose before R
statistics are compared over time.

### OD-05 — Partial adherence

Proposed: `rule_adherence = partial` is excluded from the adherence numerator, shown as a
separate percentage, and included in the reviewed denominator. Alternative: count partial
as compliant or non-compliant. This affects the headline adherence number.

### OD-06 — Drawdown basis

Proposed: account starting balance plus cumulative closed net P/L, ordered by close time.
Percent drawdown requires a positive peak. Alternatives: P/L-only curve starting at zero,
or peak-balance drawdown. The owner should confirm before publishing a drawdown headline.

### OD-07 — Calendar display

Proposed: Gregorian default with an optional Jalali display for Persian. Storage and
exports remain ISO Gregorian UTC. If Jalali is the expected default for Persian, the
formatter and date picker must implement it consistently.

### OD-14 — MAE/MFE

No suitable price-path source exists in the current manual workflow. Proposed: keep
MAE/MFE null until a verified, timestamped path with provenance is available. Do not
estimate from entry and exit. Phase 3 requires an owner decision on source and granularity.

### OD-15 — Minimum sample warning

Proposed: display a caution below N = 10 and let the owner change the threshold. This is a
presentation setting, not a trading rule. The owner may prefer a different threshold or a
confidence interval.

### OD-23 — Win/loss and Profit Factor basis

Proposed: classify wins/losses and compute Profit Factor, average win/loss, win rate, and
expectancy from **net** P/L, so commissions, fees, and swap are part of the result. The
handoff's "gross profit" wording is ambiguous; a gross-basis variant would change every
headline result. The owner must confirm before historical comparisons are published.

### OD-24 — Quality classification basis

Proposed: classify a trade's process quality from the recorded `rule_adherence` value
(`followed` = good, `violated` = bad, `partial`/unknown = unclassified). This avoids
inventing a score threshold. An alternative is a composite of context, setup, execution,
and adherence scores; that requires explicit weights from the owner.

## 4. Data and platform decisions

### OD-08 — Timezone

Proposed: store all timestamps as UTC ISO-8601 and display in the system timezone by
default, with UTC and explicit IANA zones selectable. Session dates are stored as local
calendar dates with the session timezone snapshot.

### OD-09 — Encryption at rest

Proposed: rely on the Windows user profile and file ACLs in MVP; do not claim database
encryption. If the owner requires encryption, SQLCipher or an encrypted container is a
separate design and key-management decision. Integration tokens, if added later, use
Windows DPAPI and are never written to journal records.

### OD-10 — Multi-currency

Proposed: one base currency per account; no implicit FX conversion. A position whose
currency differs from the account is blocked from aggregation and shown separately. A
future conversion feature requires a rate source, timestamp, and provenance.

### OD-11 — Evidence policy

Proposed: PNG, JPEG, and WebP; configurable maximum size (default 25 MB); validate magic
bytes, not only the extension; store a SHA-256 hash; never trust a user-supplied absolute
path. Other file types are deferred.

### OD-12 — Scale-in risk

Proposed: `initial_risk_amount` is captured at the first entry and not silently
recalculated on scale-in. Any later risk change is recorded as an auditable adjustment and
shown in the review. The owner may prefer a risk-weighted or final-risk definition.

### OD-13 — Off-grid prices

Proposed: reject prices that are not aligned to the instrument tick size. An explicit
override may be allowed for imported data with a warning. Silent rounding would corrupt
P/L and R.

### OD-19 — Integration transport

The handoff recommends evaluating a file outbox first and a loopback HTTP endpoint second.
No transport is implemented in Phase 00. The event contract and exact field semantics must
be verified against the then-current MQL5 source at the integration gate. The owner phase
prompt calls this "Phase 7"; in this package's condensed map it is Phase 4 (MVP-3).
Examples in the handoff and this package are illustrative only.

### OD-20 — Account identifiers

Proposed: store and display an account alias; do not store passwords, API secrets, or raw
login tokens. If a source requires an account identifier for reconciliation, store a
separate protected reference and redact it from logs and exports.

### OD-21 — Custom fields

Proposed: typed custom fields for setup, position, and review entities, with bilingual
labels and an active flag. Custom fields never override core financial fields and are
included in exports with their definitions.

### OD-22 — Deletion and retention

Proposed: soft-delete user records; keep audit history; require an explicit purge action
for evidence files and full data deletion. Financial records are not cascade-deleted.
Backups are retained according to a user-selected policy, not silently pruned.

## 5. Owner trading rules (not supplied)

The handoff explicitly leaves the following unspecified. They remain owner decisions and
must not be encoded as hidden defaults:

- Entry criteria and required evidence combinations.
- Stop-placement and invalidation rules.
- Daily loss limit and whether it is advisory or enforced.
- Maximum trade count and maximum contracts.
- Allowed scale-ins, re-entries, and exit-management rules.
- Any setup-quality threshold or minimum sample required before acting.

Phase 1 stores the owner's plan fields and shows them; it does not enforce them. If the
owner later wants enforcement, that is a separate feature with explicit rules, tests, and
an audit trail.

## 6. Decision workflow

1. Owner reviews this register and marks each item accepted or changed.
2. Changes are recorded here with date, decision, and rationale; the PRD, schema, and
   analytics spec are updated together.
3. Blocking items must be resolved before the named phase starts.
4. No implementation may silently choose a different default. If an item is still open,
   the feature shows an explicit "not configured" or `n/a` state.
