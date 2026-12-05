# ES Trading Journal — Analytics Specification v1.0

Every metric below has a formula, unit, required fields, inclusion rules, missing-data
treatment, and N/coverage guidance. Calculations run in the tested domain layer using
exact decimal arithmetic. Display rounding happens only after calculation. A metric that
cannot be defined from available data is shown as `n/a` with a reason; it is never
replaced by zero, infinity, or a fabricated value.

This document is metric definition version `1.0`. The version is stored in `app_meta` as
`metric_definition_version` and included in exports. A formula change requires a new
version, a migration note, and a documented recalculation; historical exports keep the
version they were produced with.

## 1. Scope and counting unit

| Term | Definition |
|------|------------|
| Position | The logical exposure opened for one setup. This is the counting unit for "trade" metrics |
| Closed position | `status = closed`, `quantity_closed = quantity_opened > 0`, `closed_at_utc` present |
| Open position | Entries exist and `quantity_closed < quantity_opened` |
| Execution leg | One entry or exit fill linked to a position; never counted as a trade |
| Deal | A broker/platform fill record linked to at most one canonical execution leg; one execution may aggregate several deals |
| Reviewed position | Has a `trade_reviews` row with at least one reviewed quality field |
| Scored position | Has `execution_score` between 1 and 10 |
| Sample count N | Number of closed positions included after filters, before any metric-specific exclusion |
| Coverage | Metric-specific eligible count divided by N, shown as a percentage |

Realized P/L metrics use closed positions only. Open and partially closed positions are
shown separately and never mixed into realized statistics. A setup with multiple positions
is one thesis but each position is counted separately; setup-level aggregates show the
number of positions.

## 2. Money, price, and quantity conventions

- Money is stored as integer micros: `amount_micros = currency_amount * 1,000,000`.
- Price is stored as integer micros: `price_micros = price * 1,000,000`.
- Quantity is stored as integer micros: `quantity_micros = quantity * 1,000,000`.
- Instrument tick size and tick value are stored as micros in `instrument_specs`.
- Gross P/L for one leg:
  `leg_gross_micros = round((exit_price_micros - entry_price_micros) / tick_size_micros
  * tick_value_micros * quantity_micros / 1,000,000)`.
  The sign is positive for long positions when exit > entry, and reversed for short.
- `net_pnl_micros = gross_pnl_micros - commission_micros - fee_micros - swap_micros`.
  Swap may be negative. All costs are positive amounts unless the source provides a
  signed value; the adapter normalizes the sign and records the original.
- No FX conversion is applied in MVP. A position's currency must equal its account base
  currency before aggregation; otherwise the metric is blocked and reported.

## 3. Reference dataset used by the worked examples

All examples use ES futures: tick size `0.25`, tick value `$12.50`, point value `$50.00`.
Three closed positions plus one open position are used.

| Position | Entry legs | Exit legs | Gross | Commission | Fees | Swap | Net | Initial risk | Rule adherence |
|----------|------------|-----------|-------|------------|------|------|-----|--------------|----------------|
| A | 2 @ 6000.00; 1 @ 6002.00 | 1 @ 6006.00; 2 @ 6004.00 | $600.00 | $6.00 | $0.00 | $0.00 | $594.00 | $400.00 | followed |
| B | 1 @ 6010.00 | 1 @ 6006.00 | -$200.00 | $2.00 | $0.00 | $0.00 | -$202.00 | $200.00 | followed |
| C | 1 @ 6020.00 | 1 @ 6020.00 | $0.00 | $2.00 | $0.00 | $0.00 | -$2.00 | $200.00 | followed |
| D | 1 @ 6030.00 | open | - | $0.00 | $0.00 | $0.00 | - | $250.00 | unknown |

Position A demonstrates multiple entries and partial exits. Weighted average entry is
`(2 * 6000.00 + 1 * 6002.00) / 3 = 6000.666667`. Gross P/L is
`(6006.00 - 6000.666667) * 1 * 50 + (6004.00 - 6000.666667) * 2 * 50 = 266.6667 +
333.3333 = $600.00`. Initial risk uses the weighted entry and stop `5998.00`:
`(6000.666667 - 5998.00) / 0.25 * 12.50 * 3 = $400.00`.

Position B is a losing trade. Position C is a breakeven gross trade with costs, so its net
P/L is negative. Position D is open and excluded from realized metrics. Closed N = 3.

## 4. Core P/L metrics

### 4.1 Gross P/L

| Item | Definition |
|------|------------|
| Formula | Sum of realized gross P/L of closed positions: `sum(gross_pnl_micros)` |
| Unit | Account base currency |
| Required | Closed positions, instrument specs, entry/exit legs or deals |
| Missing | Exclude open positions; if a closed position lacks a price or spec, report it and exclude with coverage |
| N / coverage | N = closed positions; coverage = positions with computable gross P/L / N |
| Worked example | `600.00 + (-200.00) + 0.00 = $400.00` |

### 4.2 Costs

| Item | Definition |
|------|------------|
| Formula | `total_commission + total_fees + total_swap` over closed positions |
| Unit | Account base currency |
| Required | Cost fields; missing cost is unknown, not zero, unless the source explicitly reports zero |
| Missing | Show `cost coverage`; a position with unknown costs makes net P/L unknown |
| Worked example | `6.00 + 2.00 + 2.00 = $10.00` |

### 4.3 Net P/L

| Item | Definition |
|------|------------|
| Formula | `gross_pnl - commission - fees - swap` per position; sum over closed positions |
| Unit | Account base currency |
| Required | Gross P/L and all cost fields |
| Missing | If any cost is unknown, net P/L is `n/a`; do not assume zero |
| N / coverage | N = closed positions; coverage = positions with complete net P/L / N |
| Worked example | `594.00 + (-202.00) + (-2.00) = $390.00` |

### 4.4 Win / loss / breakeven classification

| Class | Rule on net P/L |
|-------|-----------------|
| Win | `net_pnl > 0` |
| Loss | `net_pnl < 0` |
| Breakeven | `net_pnl = 0` |

The classification uses net P/L, because costs are part of the result. A gross breakeven
trade with costs is a net loss. The gross-basis alternative is OD-23; do not silently switch.

## 5. Win Rate

| Item | Definition |
|------|------------|
| Formula | `wins / positions_with_known_net_pnl * 100` |
| Unit | Percent, one decimal at display |
| Required | Closed positions with known net P/L |
| Missing | Positions with unknown net P/L are excluded from the denominator and shown in coverage |
| N / coverage | N = closed positions; coverage = positions with known net P/L / N |
| Worked example | Wins = A only; `1 / 3 * 100 = 33.3%` |
| Owner decision required | Whether breakeven positions belong in the denominator. Proposed default: yes, as shown |

## 6. Net Profit, Net Loss, and Profit Factor

| Metric | Formula | Unit | Worked example |
|--------|---------|------|----------------|
| Net Profit | `sum(net_pnl for net_pnl > 0)` | Currency | `$594.00` |
| Net Loss | `abs(sum(net_pnl for net_pnl < 0))` | Currency | `$204.00` |
| Profit Factor | `net_profit / net_loss` | Ratio | `594.00 / 204.00 = 2.9118` |

The handoff calls these sums "gross profit" and "gross loss"; this spec uses net P/L
for both per OD-23. A gross-basis variant would be a separate, versioned definition.

Profit Factor is **undefined** when net loss is zero. Display `n/a (no losing trades)`
or `n/a (no closed trades)`. Never display infinity. If net profit is zero and net loss
is positive, the value is `0.00`. N = closed positions with known net P/L. If any closed
position has unknown net P/L, show coverage and a warning that the ratio is incomplete.

## 7. Average Win, Average Loss, and Win/Loss Ratio

| Metric | Formula | Worked example |
|--------|---------|----------------|
| Average Win | `net_profit / win_count` | `594.00 / 1 = $594.00` |
| Average Loss | `net_loss / loss_count` | `204.00 / 2 = $102.00` |
| Average Win/Loss Ratio | `average_win / average_loss` | `594.00 / 102.00 = 5.8235` |

All are undefined when the relevant count is zero; the ratio is also undefined when average loss is zero. Average loss is displayed as a positive
magnitude and labelled "average loss"; the underlying losing values remain negative.
N = closed positions with known net P/L; counts shown beside each average.

## 8. Initial Risk and Realized R

### 8.1 Initial risk

| Item | Definition |
|------|------------|
| Formula (preferred) | `abs(weighted_entry_price - initial_stop_price) / tick_size * tick_value * quantity_opened` |
| Formula (fallback) | Explicit `initial_risk_amount` entered by the owner |
| Unit | Account base currency |
| Required | Entry, stop, quantity, instrument spec, or explicit risk amount |
| Missing | If stop or risk amount is absent, R is undefined; do not infer risk from the actual loss |
| Worked example | A: `abs(6000.666667 - 5998.00) / 0.25 * 12.50 * 3 = $400.00` |
| Owner decision required | Whether initial risk includes planned commissions/fees; proposed default: price risk only |

### 8.2 Realized R

| Item | Definition |
|------|------------|
| Formula | `net_pnl / initial_risk_amount` |
| Unit | R (dimensionless), four decimals at display |
| Required | Net P/L and positive initial risk |
| Missing | Undefined when initial risk is missing or zero; exclude from R aggregates and show coverage |
| Worked examples | A: `594.00 / 400.00 = 1.4850R`; B: `-202.00 / 200.00 = -1.0100R`; C: `-2.00 / 200.00 = -0.0100R` |

R aggregates use only positions with defined R. A position with P/L but no risk is shown
in currency metrics but not in R metrics; coverage makes the difference visible.

## 9. Expectancy

| Metric | Formula | Worked example |
|--------|---------|----------------|
| Expectancy (currency) | `net_pnl_total / closed_N` | `390.00 / 3 = $130.00` |
| Expectancy (R) | `sum(realized_R) / count(defined_R)` | `(1.4850 - 1.0100 - 0.0100) / 3 = 0.1550R` |

Expectancy in currency requires complete net P/L for all included positions. Expectancy in
R requires defined R for all included positions; if some are missing, either exclude them
and show the reduced count, or mark the metric incomplete. The proposed default is to
exclude and show both counts. Neither value is a prediction or a promise of future return.

## 10. Equity curve and drawdown

### 10.1 Equity series

| Item | Definition |
|------|------------|
| Formula | `equity_0 = starting_balance`; `equity_i = equity_(i-1) + net_pnl_i` for closed positions ordered by `closed_at_utc`, tie-break `position.id` |
| Starting balance | Account-configured value; default `0` for a pure P/L curve |
| Unit | Account base currency |
| Missing | Positions with unknown net P/L are excluded and listed; the curve is incomplete |

### 10.2 Maximum drawdown

| Item | Definition |
|------|------------|
| Absolute drawdown | `max(peak_equity - equity_i)` over the series, floored at zero |
| Percent drawdown | `max((peak_equity - equity_i) / peak_equity * 100)` only where `peak_equity > 0` |
| Worked example | Starting balance `$10,000`: equity after A `$10,594`, after B `$10,392`, after C `$10,390`. Peak `$10,594`; max absolute drawdown `$204`; percent `1.93%` |
| Missing | Percent drawdown is `n/a` when peak equity is zero or negative; absolute drawdown is still defined |
| Owner decision required | Whether drawdown uses starting balance, peak balance, or closed-trade P/L only; proposed default: starting balance plus closed net P/L |

Open positions are excluded from realized drawdown. An intraday mark-to-market drawdown is
a different metric and requires price-path data; it is not implemented in MVP.

## 11. MAE and MFE

| Item | Definition |
|------|------------|
| MFE (long) | `max(high_price during holding window) - entry_price` |
| MAE (long) | `entry_price - min(low_price during holding window)` |
| MFE (short) | `entry_price - min(low_price during holding window)` |
| MAE (short) | `max(high_price during holding window) - entry_price` |
| Unit | Price ticks, and currency via tick value and quantity |
| Required | A timestamped price path covering the position window, with provenance and granularity |
| Missing | If no suitable price path exists, MAE/MFE are `null`; they are never estimated from entry and exit prices |
| Owner decision required | Data source, bar/tick granularity, bid/ask/mid convention, and whether to include partial-exit sub-windows |

Example with a long position entered at `6000.00`, path high `6007.00`, path low
`5996.00`: MFE = `7.00 / 0.25 = 28 ticks = $350.00` per contract; MAE = `4.00 / 0.25 =
16 ticks = $200.00` per contract. These values are only valid when the path is recorded.

## 12. Rule adherence, execution score, and coverage

### 12.1 Rule adherence

| Item | Definition |
|------|------------|
| Formula | `followed_count / reviewed_count * 100` |
| Reviewed count | Positions with `rule_adherence` in `followed`, `partial`, or `violated` |
| Partial treatment | Excluded from the numerator by default and shown separately; proposed default, owner decision required |
| Unknown treatment | Excluded from the denominator and reported in coverage |
| Worked example | 10 reviewed: 7 followed, 2 partial, 1 violated -> adherence `70%`; partial `20%`; coverage `10/12 = 83.3%` if 2 positions are unreviewed |

### 12.2 Average execution score

| Item | Definition |
|------|------------|
| Formula | `sum(execution_score) / scored_count` |
| Range | 1-10 |
| Missing | Unscored positions are excluded; show `scored_count / eligible_count` |
| Worked example | Scores 8, 6, 9 -> `23 / 3 = 7.67`; coverage `3/4 = 75%` if one position is unscored |

### 12.3 N and coverage

Every metric card and breakdown shows `N`, the metric-specific eligible count, and a
coverage warning when the denominator is reduced. A configurable small-sample threshold
(default 10) triggers a caution; the threshold is a display setting, not a trading rule.
A ratio or average with a zero denominator is `n/a`; never show `0`, infinity, or a
fabricated value.
No category is described as an edge based on a handful of trades.

## 13. Quality versus outcome

Quality is recorded independently of P/L. The proposed default classification uses rule
adherence, because it is observable and does not require an invented score threshold:

| Quality | Rule | Outcome | Matrix cell |
|---------|------|---------|-------------|
| Good process | `rule_adherence = followed` | `net_pnl >= 0` | Good / positive |
| Good process | `rule_adherence = followed` | `net_pnl < 0` | Good / negative |
| Bad process | `rule_adherence = violated` | `net_pnl >= 0` | Bad / positive |
| Bad process | `rule_adherence = violated` | `net_pnl < 0` | Bad / negative |
| Mixed / unknown | `partial` or unknown | any | Unclassified; excluded from the 2x2 |

Worked example from the reference dataset: A followed and positive; B followed and
negative; C followed and negative; D open and excluded. Good/positive = 1, good/negative =
2, bad/positive = 0, bad/negative = 0. The matrix is descriptive; it is not a diagnosis or
a causal claim.

## 14. Breakdowns and filters

Breakdowns may group by instrument, account, session, setup type, entry location, market
condition, evidence combination, rule adherence, execution score band, and psychology
flag. Each group reports N, sum net P/L, average R (with R coverage), win rate, and a
small-sample warning. ES Futures and index CFDs are separate datasets. A cross-dataset
comparison view may exist, but it must label each series and must not merge them into one
statistic.

### 14.1 Mistake frequency and psychology correlations

Mistake frequency is the share of reviewed positions that carry a recorded behaviour flag.
It is descriptive, not a diagnosis or a causal claim.

| Item | Definition |
|------|------------|
| Denominator | Closed positions with at least one `psychology_reviews` row in the selected period; show this count as coverage |
| Numerator per flag | Positions where the flag is `1` |
| Overall mistake rate | Positions with any flag `1` divided by the denominator; a position with several flags counts once |
| Output | Count, percentage, denominator, and coverage for each flag; flag overlap is shown separately |
| Missing data | A flag left `NULL` is not counted as `0`; positions without a psychology review are excluded from the denominator and reduce coverage |

Worked example: 20 reviewed positions; 5 have FOMO, 3 have revenge trading, 2 have early
exit, and 4 positions carry more than one flag. FOMO = 5/20 = 25%; revenge = 3/20 = 15%;
early exit = 2/20 = 10%; any-flag = 6/20 = 30%. The per-flag percentages can sum above
100% because flags overlap, so the UI must not present them as exclusive categories.

## 15. Undefined or owner-dependent details

| Item | Status | Proposed handling |
|------|--------|-------------------|
| Breakeven in win-rate denominator | Owner decision required | Include by default; show breakeven count |
| Risk includes costs | Owner decision required | Price risk only by default; document if changed |
| Partial adherence in adherence numerator | Owner decision required | Exclude and show separately |
| Drawdown starting balance | Owner decision required | Account starting balance, default 0 |
| Percent drawdown when peak <= 0 | Undefined | Show `n/a` |
| MAE/MFE data source and granularity | Owner decision required | `null` until a verified path exists |
| Minimum N threshold | Display setting | Default 10, configurable |
| Multi-currency conversion | Not in MVP | Block aggregation; show currency separately |
| Expectancy with missing R | Ambiguous | Exclude missing and show reduced count |
| Quality score threshold | Not invented | Use recorded adherence, not a made-up cutoff (OD-24) |
| Win/loss and Profit Factor basis | Owner decision required | Net P/L by default (OD-23) |
| Mistake-frequency denominator | Display setting | Reviewed positions with a psychology review; show coverage |
| Metric definition version | Fixed for this spec | `1.0`; stored in `app_meta` and exports |

## 16. Worked summary

| Metric | Value | N / coverage |
|--------|-------|--------------|
| Gross P/L | `$400.00` | 3/3 |
| Costs | `$10.00` | 3/3 |
| Net P/L | `$390.00` | 3/3 |
| Wins / losses / breakeven | `1 / 2 / 0` | 3 |
| Win Rate | `33.3%` | 3/3 |
| Net Profit / Net Loss | `$594.00 / $204.00` | 3/3 |
| Profit Factor | `2.9118` | 3/3 |
| Average Win / Average Loss | `$594.00 / $102.00` | 1 win, 2 losses |
| Expectancy (currency) | `$130.00` | 3/3 |
| Expectancy (R) | `0.1550R` | 3/3 defined R |
| Max drawdown (starting `$10,000`) | `$204.00` / `1.93%` | 3/3 |
| Rule adherence | `100%` (3 followed) | 3 reviewed |
| Average execution | Depends on recorded scores | Scored count shown |
| Quality/outcome | 1 good/positive, 2 good/negative | 3 classified |
| Mistake frequency | Not available in the reference dataset | 0/3 psychology reviewed |

All values are examples, not a claim about the owner's performance. Displayed currency uses
the account base currency; displayed R and percentages are dimensionless. The worked
summary uses metric definition version `1.0`.
