import { useTranslation } from 'react-i18next';
import type { AnalyticsDataset, MetricId } from '@domain/analytics/types';
import { METRIC_DEFINITIONS } from '@domain/analytics/definitions';
import { Badge } from '@/components/Badge';
import { InfoTip } from '@/components/InfoTip';
import { MetricCard } from '@/components/MetricCard';
import type { useFormatting } from '@/app/providers/FormattingProvider';
import { coverageText, formatMetricValue, reasonText, translate } from './analytics-view';

export function MetricTile({
  metricId,
  dataset,
  t,
  formatting,
}: {
  metricId: MetricId;
  dataset: AnalyticsDataset;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
}) {
  const metric = dataset.metrics[metricId];
  const definition = METRIC_DEFINITIONS[metricId];
  const reason = reasonText(metric, t);
  const tooltip = [
    translate(t, `analytics.metricHelp.${metricId}`),
    `${translate(t, 'analytics.definitionsPanel.formula')}: ${definition.formula}`,
    `${translate(t, 'analytics.definitionsPanel.unit')}: ${translate(t, `analytics.units.${definition.unit}`)}`,
    `${translate(t, 'analytics.definitionsPanel.inclusion')}: ${translate(
      t,
      `analytics.counting.${definition.countingUnit}`,
    )}`,
    `${translate(t, 'analytics.definitionsPanel.missing')}: ${definition.missingTreatment}`,
  ].join(' ');
  return (
    <MetricCard
      label={translate(t, `analytics.metrics.${metricId}`)}
      value={formatMetricValue(metric, dataset, formatting, t)}
      icon={<InfoTip label={translate(t, 'analytics.definitions')} text={tooltip} />}
      foot={
        <div className="metric-foot-stack">
          <span>{coverageText(metric, t)}</span>
          {reason ? <span className="metric-reason">{reason}</span> : null}
          <span className="metric-badges">
            {metric.smallSample ? (
              <Badge tone="warning">{translate(t, 'analytics.summary.smallSample')}</Badge>
            ) : null}
            {!metric.complete ? (
              <Badge tone="muted">{translate(t, 'analytics.summary.incomplete')}</Badge>
            ) : null}
          </span>
        </div>
      }
    />
  );
}
