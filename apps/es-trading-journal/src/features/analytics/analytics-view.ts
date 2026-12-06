import type { TFunction } from 'i18next';
import type { FormattingApi } from '@/app/providers/FormattingProvider';
import type { AnalyticsDataset, MetricId, MetricResult } from '@domain/analytics/types';

export type SimpleTranslate = (key: string, options?: Record<string, unknown>) => string;

export function translate(t: unknown, key: string, options?: Record<string, unknown>): string {
  return (t as SimpleTranslate)(key, options);
}

export const PRIMARY_METRICS: MetricId[] = [
  'netPnl',
  'grossPnl',
  'costs',
  'winRate',
  'profitFactor',
  'averageWin',
  'averageLoss',
  'averageWinLossRatio',
  'expectancyCurrency',
  'expectancyR',
  'maxDrawdown',
  'maxDrawdownPercent',
  'ruleAdherence',
  'averageExecutionScore',
];

export const SECONDARY_METRICS: MetricId[] = ['netProfit', 'netLoss'];

export function formatMetricValue(
  metric: MetricResult,
  dataset: AnalyticsDataset,
  formatting: FormattingApi,
  t: TFunction,
): string {
  if (metric.value === null) return t('common.notAvailable');
  switch (metric.unit) {
    case 'currency':
      return formatting.moneyMicros(metric.value, dataset.currency ?? undefined);
    case 'percent':
      return formatting.percent(metric.value);
    case 'ratio':
      return formatting.decimal(metric.value, 2);
    case 'r':
      return `${formatting.decimal(metric.value, 2)} R`;
    case 'score':
      return formatting.score(metric.value);
    default:
      return formatting.integer(metric.value);
  }
}

export function coverageText(metric: MetricResult, t: TFunction): string {
  const coverage =
    metric.coverage === null ? t('common.notAvailable') : `${Math.round(metric.coverage * 100)}%`;
  return t('analytics.summary.coverageLine', {
    n: metric.n,
    eligible: metric.eligible,
    coverage,
  });
}

export function datasetLabel(dataset: AnalyticsDataset, t: TFunction): string {
  if (dataset.assetClass === 'all') return t('analytics.scope.all');
  return t(`journal.assetClass.${dataset.assetClass}` as never);
}

export function reasonText(metric: MetricResult, t: TFunction): string | null {
  if (!metric.reason) return null;
  return t(`analytics.reasons.${metric.reason}` as never);
}
