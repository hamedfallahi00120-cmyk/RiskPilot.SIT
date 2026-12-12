import type { AssetClass } from '@domain/trading/types';
import { computeBreakdowns } from './breakdowns';
import { buildEquitySeries } from './equity';
import { buildFacts, currenciesOf } from './facts';
import { computeCoreMetrics } from './metrics';
import { computePsychologyFrequency } from './psychology';
import { toTraceRow } from './risk';
import type { AnalyticsDataset, AnalyticsPosition, EquityPercentageBlockedReason } from './types';

const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  futures: 'Futures',
  index_cfd: 'Index CFDs',
  forex: 'Forex',
  equity: 'Equities',
  other: 'Other',
};

export function assetClassLabel(assetClass: AssetClass): string {
  return ASSET_CLASS_LABELS[assetClass];
}

export interface DatasetOptions {
  assetClass: AssetClass | 'all';
  startingBalanceMicros: number;
  minSample: number;
  equityPercentageBlockedReason?: EquityPercentageBlockedReason | null;
}

export function computeAnalyticsDataset(
  positions: readonly AnalyticsPosition[],
  options: DatasetOptions,
): AnalyticsDataset {
  const currencies = currenciesOf(positions);
  const currencyLocked = currencies.length > 1;
  const facts = buildFacts(positions);
  const percentageBlockedReason = options.equityPercentageBlockedReason ?? null;
  const equity = buildEquitySeries(
    positions,
    options.startingBalanceMicros,
    currencyLocked ? 'mixed_currency' : null,
    currencyLocked ? null : percentageBlockedReason,
  );
  const core = computeCoreMetrics(facts, equity, options.minSample, currencyLocked);
  if (percentageBlockedReason && !currencyLocked) {
    core.metrics.maxDrawdownPercent = {
      ...core.metrics.maxDrawdownPercent,
      value: null,
      reason: percentageBlockedReason,
      complete: false,
    };
  }
  const excluded = new Set(equity.excludedPositionIds);
  const dates = positions
    .map((position) => position.tradingDate)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));

  return {
    assetClass: options.assetClass,
    label:
      options.assetClass === 'all'
        ? 'All asset classes (separate series)'
        : assetClassLabel(options.assetClass),
    currencies,
    currency: currencies.length === 1 ? (currencies[0] ?? null) : null,
    currencyLocked,
    n: positions.length,
    metrics: core.metrics,
    classification: core.classification,
    equity,
    breakdowns: computeBreakdowns(facts, options.minSample, currencyLocked),
    qualityOutcome: core.qualityOutcome,
    psychology: computePsychologyFrequency(facts, positions.length),
    trace: facts.map((fact) => toTraceRow(fact.position, !excluded.has(fact.position.id))),
    dataIssues: core.dataIssues,
    dateRange: {
      from: dates[0] ?? null,
      to: dates[dates.length - 1] ?? null,
    },
  };
}
