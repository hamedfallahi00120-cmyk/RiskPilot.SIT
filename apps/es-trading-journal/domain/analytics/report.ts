import type { AssetClass } from '@domain/trading/types';
import { computeAnalyticsDataset } from './dataset';
import type {
  AnalyticsDataset,
  AnalyticsNoteCode,
  AnalyticsPosition,
  AnalyticsReport,
  AnalyticsReportInput,
} from './types';

const ASSET_CLASS_ORDER: AssetClass[] = ['futures', 'index_cfd', 'forex', 'equity', 'other'];

const NOTE_TEXT: Record<AnalyticsNoteCode, string> = {
  separate_series:
    'Asset classes are shown as separate series. They are never merged into one statistic.',
  mixed_currency:
    'Multiple currencies are present. Money totals, profit factor, currency averages, expectancy in currency, and drawdown are blocked. Win rate and R remain available.',
  demo_included: 'Demo records are included in this view. They are synthetic and clearly labelled.',
  open_excluded:
    'Open and partially closed positions are excluded from realized P/L, R, win rate, and drawdown.',
  default_scope:
    'The default scope keeps Futures first so ES futures and index CFDs stay separate.',
  psychology_filter:
    'The psychology filter keeps only positions where the selected flag was recorded as Yes.',
  missing_combined_starting_equity:
    'All-account drawdown percentages are blocked because no combined starting equity is configured. Account balances are not summed or inferred.',
};

function groupByAssetClass(
  positions: readonly AnalyticsPosition[],
): Map<AssetClass, AnalyticsPosition[]> {
  const groups = new Map<AssetClass, AnalyticsPosition[]>();
  for (const position of positions) {
    const group = groups.get(position.assetClass) ?? [];
    group.push(position);
    groups.set(position.assetClass, group);
  }
  return groups;
}

export function buildAnalyticsReport(input: AnalyticsReportInput): AnalyticsReport {
  const groups = groupByAssetClass(input.positions);
  const datasets: AnalyticsDataset[] = [];
  const startingBalanceMicros = input.startingBalanceMicros;
  const equityPercentageBlockedReason = input.equityPercentageBlockedReason ?? null;

  if (input.resolvedScope === 'all') {
    for (const assetClass of ASSET_CLASS_ORDER) {
      const positions = groups.get(assetClass);
      if (!positions || positions.length === 0) continue;
      datasets.push(
        computeAnalyticsDataset(positions, {
          assetClass,
          startingBalanceMicros,
          minSample: input.filters.minSample,
          equityPercentageBlockedReason,
        }),
      );
    }
    if (datasets.length === 0) {
      datasets.push(
        computeAnalyticsDataset([], {
          assetClass: 'all',
          startingBalanceMicros,
          minSample: input.filters.minSample,
          equityPercentageBlockedReason,
        }),
      );
    }
  } else {
    datasets.push(
      computeAnalyticsDataset(groups.get(input.resolvedScope) ?? [], {
        assetClass: input.resolvedScope,
        startingBalanceMicros,
        minSample: input.filters.minSample,
        equityPercentageBlockedReason,
      }),
    );
  }

  const noteCodes = new Set<AnalyticsNoteCode>();
  if (datasets.length > 1) noteCodes.add('separate_series');
  if (datasets.some((dataset) => dataset.currencyLocked)) noteCodes.add('mixed_currency');
  if (input.demoIncluded) noteCodes.add('demo_included');
  if (input.openPositions + input.partiallyClosedPositions > 0) noteCodes.add('open_excluded');
  if (input.scopeDefaulted) noteCodes.add('default_scope');
  if (input.filters.psychologyFlag) noteCodes.add('psychology_filter');
  if (equityPercentageBlockedReason) noteCodes.add(equityPercentageBlockedReason);

  return {
    filters: input.filters,
    resolvedScope: input.resolvedScope,
    scopeDefaulted: input.scopeDefaulted,
    generatedAtUtc: input.generatedAtUtc,
    metricDefinitionVersion: input.metricDefinitionVersion,
    datasets,
    options: input.options,
    openPositions: input.openPositions,
    partiallyClosedPositions: input.partiallyClosedPositions,
    demoIncluded: input.demoIncluded,
    notes: [...(input.notes ?? []), ...[...noteCodes].map((code) => NOTE_TEXT[code])],
    noteCodes: [...noteCodes],
  };
}
