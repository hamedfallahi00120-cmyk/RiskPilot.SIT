import { useTranslation } from 'react-i18next';
import type { AnalyticsDataset } from '@domain/analytics/types';
import { EmptyState } from '@/components/EmptyState';
import { Ltr } from '@/components/Ltr';
import type { useFormatting } from '@/app/providers/FormattingProvider';
import { formatMetricValue, translate } from './analytics-view';

export function EquityChart({
  dataset,
  t,
  formatting,
}: {
  dataset: AnalyticsDataset;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
}) {
  const points = dataset.equity.points;
  const values = points.map((point) => point.equityMicros);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 680;
  const height = 220;
  const pad = 16;
  const x = (index: number) => pad + (index / Math.max(points.length - 1, 1)) * (width - 2 * pad);
  const y = (value: number) => height - pad - ((value - min) / span) * (height - 2 * pad);
  const path = points
    .map(
      (point, index) =>
        `${index === 0 ? 'M' : 'L'}${x(index).toFixed(2)},${y(point.equityMicros).toFixed(2)}`,
    )
    .join(' ');
  const last = points[points.length - 1];
  const peak = Math.max(...values);

  if (dataset.equity.blockedReason === 'mixed_currency') {
    return (
      <EmptyState
        title={translate(t, 'analytics.equity.blockedTitle')}
        body={translate(t, 'analytics.equity.blockedCurrency')}
      />
    );
  }

  if (dataset.equity.includedCount === 0) {
    return (
      <EmptyState
        title={translate(t, 'analytics.equity.emptyTitle')}
        body={translate(t, 'analytics.equity.emptyBody')}
      />
    );
  }

  return (
    <div>
      <div className="analytics-inline-stats">
        <span>
          {translate(t, 'analytics.equity.start')}:{' '}
          <Ltr>
            {formatting.moneyMicros(points[0]?.equityMicros ?? 0, dataset.currency ?? undefined)}
          </Ltr>
        </span>
        <span>
          {translate(t, 'analytics.equity.end')}:{' '}
          <Ltr>
            {formatting.moneyMicros(last?.equityMicros ?? 0, dataset.currency ?? undefined)}
          </Ltr>
        </span>
        <span>
          {translate(t, 'analytics.equity.peak')}:{' '}
          <Ltr>{formatting.moneyMicros(peak, dataset.currency ?? undefined)}</Ltr>
        </span>
        <span>
          {translate(t, 'analytics.equity.maxDrawdown')}:{' '}
          <Ltr>{formatMetricValue(dataset.metrics.maxDrawdown, dataset, formatting, t)}</Ltr>
        </span>
      </div>
      <div className="analytics-chart" dir="ltr">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={translate(t, 'analytics.equity.ariaLabel', {
            count: dataset.equity.includedCount,
          })}
        >
          {[0, 0.5, 1].map((ratio) => (
            <line
              key={ratio}
              className="chart-grid-line"
              x1={pad}
              x2={width - pad}
              y1={pad + ratio * (height - 2 * pad)}
              y2={pad + ratio * (height - 2 * pad)}
            />
          ))}
          <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
          <circle cx={x(0)} cy={y(values[0] ?? 0)} r="3.5" fill="var(--accent)" />
          <circle
            cx={x(points.length - 1)}
            cy={y(last?.equityMicros ?? 0)}
            r="3.5"
            fill="var(--accent)"
          />
        </svg>
      </div>
      <p className="field-hint">
        {dataset.equity.complete
          ? translate(t, 'analytics.equity.subtitle')
          : translate(t, 'analytics.equity.incomplete')}{' '}
        {dataset.equity.excludedPositionIds.length > 0
          ? translate(t, 'analytics.equity.excluded', {
              count: dataset.equity.excludedPositionIds.length,
            })
          : null}
      </p>
      {dataset.equity.percentageBlockedReason ? (
        <p className="field-hint" data-testid="analytics-equity-percentage-blocked">
          {translate(t, 'analytics.equity.percentageBlocked')}
        </p>
      ) : null}
    </div>
  );
}
