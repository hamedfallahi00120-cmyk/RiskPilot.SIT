# Analytics Calculation Catalogue — Version 1.0

Source of truth in code: `domain/analytics/definitions.ts`.
Metric definition version: `METRIC_DEFINITION_VERSION = '1.0'`.
Approved specification: `docs/ES_Trading_Journal/phase-00/ANALYTICS_SPEC_v1.0.md`.

All money values are stored and calculated as integer micro-units. Percent values are
calculated as fractions in the domain and formatted as percentages in the UI. Display
rounding never feeds back into another calculation.

## Sample and coverage rules

- `N` is the number of positions contributing to the metric numerator.
- `eligible` is the number of positions in the dataset that could contribute.
- `coverage = N / eligible` when `eligible > 0`; otherwise coverage is `n/a`.
- A metric is `n/a` when its denominator is zero, a required value is unknown, or the
  dataset mixes currencies for a money metric.
- `smallSample` is true when `0 < N < minSample`. The default `minSample` is 10 and is
  user-adjustable. Small samples never produce an edge or causality claim.
- Missing data is reported in the data-issues panel and is never silently zeroed.

## Metric catalogue

| Metric                  | Formula                                                            | Unit     | Required fields                             | Missing-data treatment                                                                                                                   | Counting unit     |
| ----------------------- | ------------------------------------------------------------------ | -------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Gross P/L               | `Σ gross_pnl_micros` over closed positions                         | currency | gross P/L, entry/exit legs, contract spec   | Positions without computable gross P/L are excluded; coverage falls                                                                      | closed position   |
| Costs                   | `Σ (commission + fee + swap)`                                      | currency | commission, fee, swap                       | Unknown commission or fee excludes the position; null swap is treated as zero per Phase 2 convention                                     | closed position   |
| Net P/L                 | `Σ net_pnl_micros`                                                 | currency | gross P/L, commission, fee                  | Unknown net P/L is excluded, never zero                                                                                                  | closed position   |
| Win rate                | `wins ÷ (wins + losses + breakeven) × 100`, classified on net P/L  | percent  | net P/L                                     | Unknown net P/L is excluded from the denominator; breakeven is included and shown separately                                             | known net P/L     |
| Net profit              | `Σ net_pnl_micros where net > 0`                                   | currency | net P/L                                     | Unknown net P/L is excluded                                                                                                              | known net P/L     |
| Net loss                | `Σ abs(net_pnl_micros) where net < 0`                              | currency | net P/L                                     | Unknown net P/L is excluded                                                                                                              | known net P/L     |
| Profit factor           | `net_profit ÷ net_loss`                                            | ratio    | net P/L                                     | `n/a` when net loss is zero or no known net P/L; never infinity                                                                          | known net P/L     |
| Average win             | `net_profit ÷ win_count`                                           | currency | net P/L                                     | `n/a` when there are no wins                                                                                                             | known net P/L     |
| Average loss            | `net_loss ÷ loss_count`, shown as a positive magnitude             | currency | net P/L                                     | `n/a` when there are no losses                                                                                                           | known net P/L     |
| Average win/loss ratio  | `average_win ÷ average_loss`                                       | ratio    | net P/L                                     | `n/a` when either average is undefined or average loss is zero                                                                           | known net P/L     |
| Expectancy (currency)   | `Σ net_pnl_micros ÷ closed_N`                                      | currency | net P/L for every included position         | `n/a` if any included position has unknown net P/L                                                                                       | closed position   |
| Expectancy (R)          | `Σ realized_R ÷ defined_R_count`                                   | R        | net P/L and positive initial risk           | Positions without positive initial risk are excluded from R; R is never inferred from the actual loss                                    | defined R         |
| Realized R              | `net_pnl_micros ÷ initial_risk_micros` per position                | R        | net P/L and positive initial risk           | `n/a` per position when initial risk is missing or zero                                                                                  | defined R         |
| Max drawdown            | `max(peak_equity − equity_i)` over the ordered curve               | currency | net P/L, close timestamp, position ID       | Unknown net P/L positions are excluded and listed; open positions are excluded; starting balance is the selected account balance or zero | closed position   |
| Max drawdown %          | `max((peak_equity − equity_i) ÷ peak_equity × 100)` where peak > 0 | percent  | net P/L, close timestamp, positive peak     | `n/a` when no peak is positive; absolute drawdown remains available                                                                      | closed position   |
| Rule adherence          | `followed_count ÷ reviewed_count × 100`                            | percent  | rule adherence in followed/partial/violated | Unknown adherence is excluded from the denominator; partial is excluded from the numerator and reported separately                       | reviewed position |
| Average execution score | `Σ execution_score ÷ scored_count`                                 | score    | execution score 1–10                        | Unscored positions are excluded and coverage falls                                                                                       | scored position   |

## Ordering, equity, and drawdown

- Equity points are ordered by `closed_at_utc ASC, position_id ASC` for deterministic
  ties.
- Starting equity is the selected account’s configured starting balance, or zero when no
  single account is selected. Deposits and withdrawals are not in the approved schema;
  the curve is a cumulative net P/L curve.
- Positions with unknown net P/L are excluded from the curve and counted in coverage and
  data issues.
- Every position currency must equal its account base currency. When a dataset contains
  more than one currency, or a position currency differs from its account base currency,
  money metrics and the equity curve are blocked and drawdown is `n/a`. No conversion is
  applied. The UI states the reason instead of plotting a pooled curve.

## Breakdowns

Breakdowns are produced only when the selected dataset has more than one distinct value
for the dimension and at least one contributing position. Dimensions include setup,
session, market condition, entry location, context quality, rule adherence, execution
quality band, and psychology flag. Empty categories are not rendered as zero-valued
performance claims.

## Deferred metrics

The following are intentionally not implemented:

- MAE/MFE (no price-path data).
- Predictive or machine-learning metrics.
- Automated setup scoring.
- Market-regime detection.
- Live external feeds.
- Any NinjaTrader/Rithmic integration.

## Golden fixture

`tests/fixtures/analytics-fixtures.ts` defines 10 deterministic closed positions
(W1, W2, L1, L2, B1, M1, G1, F1, S1, X1) and `EXPECTED` values used by unit tests.
Key expected values:

- N = 10, known net P/L = 9, wins/losses/breakeven/unknown = 5/3/1/1.
- Gross P/L = 1,055.00; costs = 55.00; net P/L = 950.00.
- Net profit = 1,300.00; net loss = 350.00; profit factor = 3.714285…
- Win rate = 5/9 = 55.56%; average win = 260.00; average loss = 116.666…;
  average win/loss ratio = 2.228571…
- Expectancy in currency = `n/a` because one included position has unknown net P/L.
- Expectancy in R = 0.50 over 7 defined-R positions.
- Rule adherence = 7/9 = 77.78%; average execution score = 66/9 = 7.333…
- Max drawdown = 350.00; max drawdown percent = 350/10,900 = 3.211…
