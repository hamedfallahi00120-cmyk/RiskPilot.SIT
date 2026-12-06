import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AnalyticsFilter, AnalyticsReport } from '@domain/analytics/types';
import { DEFAULT_ANALYTICS_FILTER } from '@shared/analytics-schemas';
import type { TradeListRow } from '@shared/trade-types';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { Ltr } from '@/components/Ltr';
import { MetricCard } from '@/components/MetricCard';
import { PageHeader } from '@/components/PageHeader';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { AnalyticsFilterBar } from '@/features/analytics/AnalyticsFilterBar';
import { datasetLabel } from '@/features/analytics/analytics-view';
import { EquityChart } from '@/features/analytics/EquityChart';
import { MetricTile } from '@/features/analytics/MetricTile';

const FOUNDATION_ITEMS = [
  'localization',
  'direction',
  'theme',
  'persistence',
  'navigation',
] as const;

export function DashboardScreen({ onNavigate }: ScreenProps) {
  const { t } = useTranslation();
  const { appInfo, bridge } = usePreferences();
  const { resolvedLanguage } = useLocalization();
  const formatting = useFormatting();
  const [filter, setFilter] = useState<AnalyticsFilter>(DEFAULT_ANALYTICS_FILTER);
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [recentRows, setRecentRows] = useState<TradeListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      bridge.analytics.report({ filter }),
      bridge.trades.list({
        filter: {
          demo: filter.demo,
          fromDate: filter.fromDate,
          toDate: filter.toDate,
          accountId: filter.accountId,
          instrumentId: filter.instrumentId,
          source: filter.source,
          setupTypeId: filter.setupTypeId,
          archived: 'exclude',
          status: 'all',
        },
        sort: { field: 'tradingDate', direction: 'desc' },
      }),
    ])
      .then(([nextReport, list]) => {
        if (!active) return;
        setReport(nextReport);
        setRecentRows(list.rows.slice(0, 5));
        setError(null);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : t('common.notAvailable'));
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bridge, filter, t]);

  const datasets = report?.datasets ?? [];
  const hasEquity = datasets.some((dataset) => dataset.equity.includedCount > 0);
  const recentSetupName = (row: TradeListRow) =>
    (resolvedLanguage === 'fa' ? row.setupTypeNameFa : row.setupTypeNameEn) ??
    t('common.notRecorded');
  const filterSetupName = (id: string) => {
    const setup = report?.options.setupTypes.find((item) => item.id === id);
    if (!setup) return t('analytics.labels.unclassified');
    return resolvedLanguage === 'fa' ? setup.nameFa : setup.nameEn;
  };
  const setFilterValue = <K extends keyof AnalyticsFilter>(key: K, value: AnalyticsFilter[K]) =>
    setFilter((current) => ({ ...current, [key]: value }));
  const resetFilter = () => setFilter(DEFAULT_ANALYTICS_FILTER);

  return (
    <>
      <PageHeader
        eyebrow={t('dashboard.eyebrow')}
        title={t('dashboard.title')}
        description={t('dashboard.description')}
        actions={
          <>
            <Button size="sm" onClick={() => onNavigate('preparation')}>
              ＋ {t('dashboard.actions.preparation')}
            </Button>
            <Button size="sm" onClick={() => onNavigate('analytics')}>
              {t('dashboard.actions.analytics')}{' '}
              <span className="directional-arrow" aria-hidden="true">
                →
              </span>
            </Button>
          </>
        }
      />

      <AnalyticsFilterBar
        filter={filter}
        options={report?.options}
        t={t}
        setupName={filterSetupName}
        onChange={setFilterValue}
        onReset={resetFilter}
      />

      <div className="notice-banner" role="note">
        <Badge tone="accent">{t('common.phase5')}</Badge>
        <span>{t('dashboard.note')}</span>
      </div>
      <p className="field-hint">{t('dashboard.scopeNote')}</p>

      {loading && !report ? (
        <Card title={t('dashboard.metrics.loadingTitle')} subtitle={t('common.loading')}>
          <p className="field-hint">{t('dashboard.metrics.loadingBody')}</p>
        </Card>
      ) : error ? (
        <Card title={t('dashboard.metrics.errorTitle')} subtitle={t('dashboard.metrics.errorBody')}>
          <p className="field-hint">{error}</p>
        </Card>
      ) : (
        datasets.map((dataset, index) => (
          <section
            key={dataset.assetClass}
            className="analytics-dataset"
            aria-labelledby={`dashboard-${dataset.assetClass}`}
          >
            <div className="analytics-section-head">
              <h2 id={`dashboard-${dataset.assetClass}`}>{datasetLabel(dataset, t)}</h2>
              <div className="analytics-meta">
                <Badge tone="muted">
                  {t('analytics.summary.closedPositions', { count: dataset.n })}
                </Badge>
                {dataset.currency ? (
                  <Badge tone="muted">
                    {t('analytics.summary.currency', { currency: dataset.currency })}
                  </Badge>
                ) : null}
                {dataset.metrics.netPnl.smallSample ? (
                  <Badge tone="warning">{t('analytics.summary.smallSample')}</Badge>
                ) : null}
              </div>
            </div>
            <div className="metrics-grid">
              <MetricTile metricId="netPnl" dataset={dataset} t={t} formatting={formatting} />
              <MetricTile
                metricId="ruleAdherence"
                dataset={dataset}
                t={t}
                formatting={formatting}
              />
              <MetricTile
                metricId="averageExecutionScore"
                dataset={dataset}
                t={t}
                formatting={formatting}
              />
              <MetricCard
                label={t('dashboard.metrics.closedTrades')}
                value={formatting.integer(dataset.n)}
                foot={t('dashboard.metrics.closedTradesFoot')}
                icon="▤"
                testId={
                  index === 0
                    ? 'metric-closed-trades'
                    : `metric-closed-trades-${dataset.assetClass}`
                }
              />
            </div>
          </section>
        ))
      )}

      <div className="dashboard-grid">
        <Card
          title={t('dashboard.equity.title')}
          subtitle={t('dashboard.equity.subtitle')}
          action={<Badge tone="muted">{t('common.phase5')}</Badge>}
          className="chart-card"
        >
          {hasEquity ? (
            <div className="analytics-equity-stack">
              {datasets.map((dataset) => (
                <div key={dataset.assetClass}>
                  {datasets.length > 1 ? <h3>{datasetLabel(dataset, t)}</h3> : null}
                  <EquityChart dataset={dataset} t={t} formatting={formatting} />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon="∿"
              title={t('dashboard.equity.emptyTitle')}
              body={t('dashboard.equity.emptyBody')}
            />
          )}
        </Card>

        <Card
          title={t('dashboard.recent.title')}
          subtitle={t('dashboard.recent.subtitle')}
          action={
            <Button size="sm" onClick={() => onNavigate('journal')}>
              {t('common.open')}
            </Button>
          }
        >
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('journal.columns.dateTime')}</th>
                  <th>{t('journal.columns.instrument')}</th>
                  <th>{t('journal.columns.direction')}</th>
                  <th>{t('journal.columns.setup')}</th>
                  <th>{t('journal.columns.netPnl')}</th>
                </tr>
              </thead>
              <tbody>
                {recentRows.length === 0 ? (
                  <tr className="empty-row">
                    <td colSpan={5}>
                      <EmptyState
                        icon="▤"
                        title={t('dashboard.recent.emptyTitle')}
                        body={t('dashboard.recent.emptyBody')}
                      />
                    </td>
                  </tr>
                ) : (
                  recentRows.map((row) => (
                    <tr key={row.id}>
                      <td>{formatting.tradingDate(row.tradingDate)}</td>
                      <td>{row.instrumentSymbol}</td>
                      <td>{t(`tradeForm.side.${row.side}` as never)}</td>
                      <td>{recentSetupName(row)}</td>
                      <td className="numeric">
                        {row.netPnlMicros === null
                          ? t('common.notAvailable')
                          : formatting.moneyMicros(row.netPnlMicros, row.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="dashboard-grid lower">
        <Card
          title={t('dashboard.foundation.title')}
          subtitle={t('dashboard.foundation.description')}
        >
          <ul className="foundation-list">
            {FOUNDATION_ITEMS.map((item) => (
              <li key={item}>
                <span className="foundation-check" aria-hidden="true">
                  ✓
                </span>
                <span>{t(`dashboard.foundation.${item}` as never)}</span>
                <Badge tone="success">{t('dashboard.foundation.statusReady')}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={t('settings.workspaceTitle')} subtitle={t('settings.workspaceNote')}>
          <dl className="kv-list">
            <div>
              <dt>{t('settings.runtime')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.runtime}</Ltr> : t('common.notAvailable')}</dd>
            </div>
            <div>
              <dt>{t('settings.dbSchemaVersion')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.dbSchemaVersion}</Ltr> : t('common.notAvailable')}</dd>
            </div>
            <div>
              <dt>{t('settings.appVersion')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.appVersion}</Ltr> : t('common.notAvailable')}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </>
  );
}
