import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BREAKDOWN_DIMENSIONS,
  type AnalyticsDataset,
  type AnalyticsFilter,
  type AnalyticsReport,
  type BreakdownDimension,
  type BreakdownGroup,
} from '@domain/analytics/types';
import { METRIC_DEFINITION_LIST } from '@domain/analytics/definitions';
import { DEFAULT_ANALYTICS_FILTER } from '@shared/analytics-schemas';
import type { AnalyticsReportResult } from '@shared/analytics-ipc';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { Ltr } from '@/components/Ltr';
import { PageHeader } from '@/components/PageHeader';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import type { ScreenProps } from '@/app/AppShell';
import { PRIMARY_METRICS, SECONDARY_METRICS, translate } from './analytics-view';
import { AnalyticsFilterBar } from './AnalyticsFilterBar';
import { datasetLabel } from './analytics-view';
import { EquityChart } from './EquityChart';
import { MetricTile } from './MetricTile';

const TRACE_LIMIT = 50;
const ISSUE_LIMIT = 10;

function percentOrNa(
  value: number | null,
  formatting: ReturnType<typeof useFormatting>,
  na: string,
) {
  return value === null ? na : formatting.percent(value);
}

function groupLabel(group: BreakdownGroup, t: ReturnType<typeof useTranslation>['t']): string {
  switch (group.labelKind) {
    case 'psychFlag':
      return translate(t, `analytics.flags.${group.label}`);
    case 'adherence':
      return translate(t, `analytics.adherence.${group.label}`);
    case 'contextQuality':
      return translate(t, `analytics.contextQuality.${group.label}`);
    case 'evidenceCombination': {
      if (group.label === 'not_recorded') return translate(t, 'analytics.labels.notRecorded');
      if (group.label === 'none_confirmed') return translate(t, 'analytics.labels.noneConfirmed');
      return group.label
        .split('+')
        .map((flag) => translate(t, `analytics.flags.${flag}`))
        .join(' + ');
    }
    case 'score':
      return group.label === 'unscored'
        ? translate(t, 'analytics.breakdown.unscored')
        : translate(t, 'analytics.breakdown.executionScoreValue', {
            score: group.label.replace('score:', ''),
          });
    case 'setup':
      return group.key === 'unclassified'
        ? translate(t, 'analytics.labels.unclassified')
        : group.label;
    default:
      if (group.label === 'not_recorded') return translate(t, 'common.notRecorded');
      if (group.label === 'no_account') return translate(t, 'analytics.labels.noAccount');
      return group.label;
  }
}

function BreakdownPanel({
  dataset,
  dimension,
  setDimension,
  t,
  formatting,
}: {
  dataset: AnalyticsDataset;
  dimension: BreakdownDimension;
  setDimension: (value: BreakdownDimension) => void;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
}) {
  const groups = dataset.breakdowns[dimension];
  return (
    <Card
      title={translate(t, 'analytics.breakdown.title')}
      subtitle={translate(t, 'analytics.breakdown.subtitle')}
      action={
        <label className="inline-field">
          <span>{translate(t, 'analytics.breakdown.dimension')}</span>
          <select
            className="select"
            value={dimension}
            onChange={(event) => setDimension(event.target.value as BreakdownDimension)}
            aria-label={translate(t, 'analytics.breakdown.dimension')}
          >
            {BREAKDOWN_DIMENSIONS.map((item) => (
              <option key={item} value={item}>
                {translate(t, `analytics.breakdown.dimensions.${item}`)}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {groups.length === 0 ? (
        <EmptyState
          title={translate(t, 'analytics.breakdown.title')}
          body={translate(t, 'analytics.breakdown.empty')}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">{translate(t, 'analytics.breakdown.title')}</caption>
            <thead>
              <tr>
                <th>{translate(t, 'analytics.breakdown.dimension')}</th>
                <th className="numeric">{translate(t, 'analytics.breakdown.n')}</th>
                <th className="numeric">{translate(t, 'analytics.breakdown.netPnl')}</th>
                <th className="numeric">{translate(t, 'analytics.breakdown.winRate')}</th>
                <th className="numeric">{translate(t, 'analytics.breakdown.averageR')}</th>
                <th className="numeric">{translate(t, 'analytics.breakdown.netPnlCoverage')}</th>
                <th className="numeric">{translate(t, 'analytics.breakdown.rCoverage')}</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => (
                <tr key={group.key}>
                  <td>
                    {groupLabel(group, t)}{' '}
                    {group.smallSample ? (
                      <Badge tone="warning">
                        {translate(t, 'analytics.breakdown.smallSample')}
                      </Badge>
                    ) : null}
                  </td>
                  <td className="numeric">
                    <Ltr>{group.n}</Ltr>
                  </td>
                  <td className="numeric">
                    {group.netPnlMicros === null
                      ? translate(t, 'common.notAvailable')
                      : formatting.moneyMicros(group.netPnlMicros, dataset.currency ?? undefined)}
                  </td>
                  <td className="numeric">
                    {percentOrNa(group.winRate, formatting, translate(t, 'common.notAvailable'))}
                  </td>
                  <td className="numeric">
                    {group.averageR === null
                      ? translate(t, 'common.notAvailable')
                      : `${formatting.decimal(group.averageR, 2)} R`}
                  </td>
                  <td className="numeric">
                    {percentOrNa(
                      group.netPnlCoverage,
                      formatting,
                      translate(t, 'common.notAvailable'),
                    )}
                  </td>
                  <td className="numeric">
                    {percentOrNa(group.rCoverage, formatting, translate(t, 'common.notAvailable'))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function QualityPanel({
  dataset,
  t,
  formatting,
}: {
  dataset: AnalyticsDataset;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
}) {
  const quality = dataset.qualityOutcome;
  return (
    <Card
      title={translate(t, 'analytics.quality.title')}
      subtitle={translate(t, 'analytics.quality.subtitle')}
    >
      {quality.classified === 0 ? (
        <EmptyState
          title={translate(t, 'analytics.quality.title')}
          body={translate(t, 'analytics.quality.empty')}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{translate(t, 'analytics.quality.quality')}</th>
                  <th className="numeric">{translate(t, 'analytics.quality.positive')}</th>
                  <th className="numeric">{translate(t, 'analytics.quality.negative')}</th>
                  <th className="numeric">{translate(t, 'analytics.quality.total')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{translate(t, 'analytics.quality.good')}</td>
                  <td className="numeric">
                    <Ltr>{quality.goodPositive}</Ltr>
                  </td>
                  <td className="numeric">
                    <Ltr>{quality.goodNegative}</Ltr>
                  </td>
                  <td className="numeric">
                    <Ltr>{quality.goodPositive + quality.goodNegative}</Ltr>
                  </td>
                </tr>
                <tr>
                  <td>{translate(t, 'analytics.quality.bad')}</td>
                  <td className="numeric">
                    <Ltr>{quality.badPositive}</Ltr>
                  </td>
                  <td className="numeric">
                    <Ltr>{quality.badNegative}</Ltr>
                  </td>
                  <td className="numeric">
                    <Ltr>{quality.badPositive + quality.badNegative}</Ltr>
                  </td>
                </tr>
                <tr>
                  <td>{translate(t, 'analytics.quality.unclassified')}</td>
                  <td className="numeric" colSpan={2}>
                    —
                  </td>
                  <td className="numeric">
                    <Ltr>{quality.unclassified}</Ltr>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="field-hint">
            {translate(t, 'analytics.quality.coverage', {
              coverage: percentOrNa(
                quality.coverage,
                formatting,
                translate(t, 'common.notAvailable'),
              ),
            })}
          </p>
        </>
      )}
    </Card>
  );
}

function PsychologyPanel({
  dataset,
  t,
  formatting,
}: {
  dataset: AnalyticsDataset;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
}) {
  const psychology = dataset.psychology;
  return (
    <Card
      title={translate(t, 'analytics.psychology.title')}
      subtitle={translate(t, 'analytics.psychology.subtitle')}
    >
      {psychology.reviewedPositions === 0 ? (
        <EmptyState
          title={translate(t, 'analytics.psychology.title')}
          body={translate(t, 'analytics.psychology.empty')}
        />
      ) : (
        <>
          <div className="analytics-inline-stats">
            <span>
              {translate(t, 'analytics.psychology.reviewed')}:{' '}
              <Ltr>{psychology.reviewedPositions}</Ltr>
            </span>
            <span>
              {translate(t, 'analytics.psychology.anyFlag')}: <Ltr>{psychology.anyFlagCount}</Ltr> (
              {percentOrNa(psychology.anyFlagRate, formatting, translate(t, 'common.notAvailable'))}
              )
            </span>
            <span>
              {translate(t, 'analytics.psychology.overlap')}: <Ltr>{psychology.overlapCount}</Ltr>
            </span>
            <span>
              {translate(t, 'analytics.psychology.coverage', {
                coverage: percentOrNa(
                  psychology.coverage,
                  formatting,
                  translate(t, 'common.notAvailable'),
                ),
              })}
            </span>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{translate(t, 'analytics.psychology.flag')}</th>
                  <th className="numeric">{translate(t, 'analytics.psychology.yes')}</th>
                  <th className="numeric">{translate(t, 'analytics.psychology.no')}</th>
                  <th className="numeric">{translate(t, 'analytics.psychology.unknown')}</th>
                  <th className="numeric">{translate(t, 'analytics.psychology.rate')}</th>
                </tr>
              </thead>
              <tbody>
                {psychology.flags.map((flag) => (
                  <tr key={flag.flag}>
                    <td>{translate(t, `analytics.flags.${flag.flag}`)}</td>
                    <td className="numeric">
                      <Ltr>{flag.yesCount}</Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>{flag.noCount}</Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>{flag.unknownCount}</Ltr>
                    </td>
                    <td className="numeric">
                      {percentOrNa(flag.rate, formatting, translate(t, 'common.notAvailable'))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

function TracePanel({
  dataset,
  t,
  formatting,
}: {
  dataset: AnalyticsDataset;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
}) {
  const rows = dataset.trace.slice(0, TRACE_LIMIT);
  return (
    <details className="analytics-details">
      <summary>{translate(t, 'analytics.trace.title')}</summary>
      <p className="field-hint">{translate(t, 'analytics.trace.subtitle')}</p>
      {dataset.trace.length === 0 ? (
        <EmptyState
          title={translate(t, 'analytics.trace.title')}
          body={translate(t, 'analytics.trace.empty')}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{translate(t, 'analytics.trace.position')}</th>
                  <th>{translate(t, 'analytics.trace.date')}</th>
                  <th>{translate(t, 'analytics.trace.instrument')}</th>
                  <th>{translate(t, 'analytics.trace.outcome')}</th>
                  <th className="numeric">{translate(t, 'analytics.trace.netPnl')}</th>
                  <th className="numeric">{translate(t, 'analytics.trace.r')}</th>
                  <th>{translate(t, 'analytics.trace.adherence')}</th>
                  <th className="numeric">{translate(t, 'analytics.trace.execution')}</th>
                  <th>{translate(t, 'analytics.trace.included')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.positionId}>
                    <td>
                      <Ltr>{row.positionId}</Ltr>
                    </td>
                    <td>{formatting.tradingDate(row.tradingDate)}</td>
                    <td>{row.instrumentSymbol}</td>
                    <td>{translate(t, `analytics.outcome.${row.outcome}`)}</td>
                    <td className="numeric">
                      {row.netPnlMicros === null
                        ? translate(t, 'common.notAvailable')
                        : formatting.moneyMicros(row.netPnlMicros, row.currency)}
                    </td>
                    <td className="numeric">
                      {row.realizedR === null
                        ? translate(t, 'common.notAvailable')
                        : `${formatting.decimal(row.realizedR, 2)} R`}
                    </td>
                    <td>{translate(t, `analytics.adherence.${row.ruleAdherence}`)}</td>
                    <td className="numeric">
                      {row.executionScore === null ? '—' : formatting.score(row.executionScore)}
                    </td>
                    <td>
                      <Badge tone={row.includedInEquity ? 'success' : 'muted'}>
                        {row.includedInEquity
                          ? translate(t, 'analytics.trace.included')
                          : translate(t, 'analytics.trace.excluded')}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="field-hint">
            {translate(t, 'analytics.trace.showing', {
              shown: rows.length,
              total: dataset.trace.length,
            })}
          </p>
        </>
      )}
    </details>
  );
}

function IssuesPanel({
  dataset,
  t,
}: {
  dataset: AnalyticsDataset;
  t: ReturnType<typeof useTranslation>['t'];
}) {
  if (dataset.dataIssues.length === 0) return null;
  const rows = dataset.dataIssues.slice(0, ISSUE_LIMIT);
  return (
    <Card
      title={translate(t, 'analytics.issues.title')}
      subtitle={translate(t, 'analytics.issues.subtitle')}
      tone="warning"
    >
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{translate(t, 'analytics.issues.code')}</th>
              <th>{translate(t, 'analytics.issues.position')}</th>
              <th>{translate(t, 'analytics.issues.message')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((issue, index) => (
              <tr key={`${issue.code}-${issue.positionId ?? 'none'}-${index}`}>
                <td>
                  <Ltr>{issue.code}</Ltr>
                </td>
                <td>{issue.positionId ? <Ltr>{issue.positionId}</Ltr> : '—'}</td>
                <td>{issue.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="field-hint">
        {translate(t, 'analytics.issues.showing', {
          shown: rows.length,
          total: dataset.dataIssues.length,
        })}
      </p>
    </Card>
  );
}

function DatasetSection({
  dataset,
  dimension,
  setDimension,
  t,
  formatting,
  minSample,
}: {
  dataset: AnalyticsDataset;
  dimension: BreakdownDimension;
  setDimension: (value: BreakdownDimension) => void;
  t: ReturnType<typeof useTranslation>['t'];
  formatting: ReturnType<typeof useFormatting>;
  minSample: number;
}) {
  const dateRange =
    dataset.dateRange.from && dataset.dateRange.to
      ? translate(t, 'analytics.summary.dateRange', {
          from: formatting.tradingDate(dataset.dateRange.from),
          to: formatting.tradingDate(dataset.dateRange.to),
        })
      : '—';
  const currencyLabel =
    dataset.currencies.length === 0
      ? translate(t, 'common.notAvailable')
      : dataset.currencies.length === 1
        ? translate(t, 'analytics.summary.currency', { currency: dataset.currencies[0] })
        : translate(t, 'analytics.summary.currencies', {
            currencies: dataset.currencies.join(', '),
          });
  const datasetSmallSample = dataset.n > 0 && dataset.n < minSample;

  return (
    <section className="analytics-dataset" aria-labelledby={`analytics-${dataset.assetClass}`}>
      <div className="analytics-section-head">
        <div>
          <h2 id={`analytics-${dataset.assetClass}`}>{datasetLabel(dataset, t)}</h2>
          <p className="field-hint">{dateRange}</p>
        </div>
        <div className="analytics-meta">
          <Badge tone="accent">
            {translate(t, 'analytics.summary.closedPositions')}: <Ltr>{dataset.n}</Ltr>
          </Badge>
          <Badge tone={dataset.currencyLocked ? 'warning' : 'neutral'}>{currencyLabel}</Badge>
          {dataset.currencyLocked ? (
            <Badge tone="warning">{translate(t, 'analytics.summary.incomplete')}</Badge>
          ) : null}
          {datasetSmallSample ? (
            <Badge tone="warning">{translate(t, 'analytics.summary.smallSample')}</Badge>
          ) : null}
        </div>
      </div>

      {dataset.n === 0 ? (
        <Card>
          <EmptyState
            title={translate(t, 'analytics.emptyTitle')}
            body={translate(t, 'analytics.emptyBody')}
          />
        </Card>
      ) : (
        <>
          <div className="metrics-grid">
            {[...PRIMARY_METRICS, ...SECONDARY_METRICS].map((metricId) => (
              <MetricTile
                key={metricId}
                metricId={metricId}
                dataset={dataset}
                t={t}
                formatting={formatting}
              />
            ))}
          </div>

          <div className="analytics-meta analytics-classification">
            <strong>{translate(t, 'analytics.classification.title')}:</strong>
            <Badge tone="success">
              {translate(t, 'analytics.classification.wins')}:{' '}
              <Ltr>{dataset.classification.wins}</Ltr>
            </Badge>
            <Badge tone="danger">
              {translate(t, 'analytics.classification.losses')}:{' '}
              <Ltr>{dataset.classification.losses}</Ltr>
            </Badge>
            <Badge tone="neutral">
              {translate(t, 'analytics.classification.breakeven')}:{' '}
              <Ltr>{dataset.classification.breakeven}</Ltr>
            </Badge>
            <Badge tone="muted">
              {translate(t, 'analytics.classification.unknown')}:{' '}
              <Ltr>{dataset.classification.unknown}</Ltr>
            </Badge>
            <Badge tone="accent">
              {translate(t, 'analytics.classification.knownNetPnl')}:{' '}
              <Ltr>{dataset.classification.knownNetPnl}</Ltr>
            </Badge>
          </div>

          <Card
            title={translate(t, 'analytics.equity.title')}
            subtitle={translate(t, 'analytics.equity.subtitle')}
          >
            <EquityChart dataset={dataset} t={t} formatting={formatting} />
          </Card>

          <BreakdownPanel
            dataset={dataset}
            dimension={dimension}
            setDimension={setDimension}
            t={t}
            formatting={formatting}
          />

          <div className="analytics-subgrid">
            <QualityPanel dataset={dataset} t={t} formatting={formatting} />
            <PsychologyPanel dataset={dataset} t={t} formatting={formatting} />
          </div>

          <TracePanel dataset={dataset} t={t} formatting={formatting} />
          <IssuesPanel dataset={dataset} t={t} />
        </>
      )}
    </section>
  );
}

function AccountCoveragePanel({
  result,
  t,
}: {
  result: AnalyticsReportResult;
  t: ReturnType<typeof useTranslation>['t'];
}) {
  if (result.accounts.length === 0) return null;
  const included = result.accounts.filter((account) => account.included).length;
  return (
    <Card
      title={translate(t, 'analytics.accountCoverage.title')}
      subtitle={translate(t, 'analytics.accountCoverage.subtitle')}
    >
      <div className="analytics-meta">
        <Badge tone="accent">
          {translate(t, 'analytics.accountCoverage.includedCount', {
            included,
            total: result.accounts.length,
          })}
        </Badge>
      </div>
      <div className="table-wrap">
        <table className="data-table" data-testid="analytics-account-coverage">
          <thead>
            <tr>
              <th>{translate(t, 'analytics.accountCoverage.account')}</th>
              <th>{translate(t, 'analytics.accountCoverage.statusLabel')}</th>
              <th>{translate(t, 'analytics.accountCoverage.included')}</th>
              <th className="numeric">{translate(t, 'analytics.accountCoverage.positions')}</th>
              <th>{translate(t, 'analytics.accountCoverage.exclusion')}</th>
            </tr>
          </thead>
          <tbody>
            {result.accounts.map((account) => (
              <tr key={account.accountId} data-testid={`analytics-account-${account.accountId}`}>
                <td>
                  {account.accountAlias ? account.accountAlias : <Ltr>{account.accountId}</Ltr>}
                </td>
                <td>
                  {translate(
                    t,
                    account.status === 'unregistered'
                      ? 'analytics.accountCoverage.unregistered'
                      : `accountStorage.status.${account.status}`,
                  )}
                </td>
                <td>
                  <Badge tone={account.included ? 'success' : 'warning'}>
                    {account.included
                      ? translate(t, 'analytics.accountCoverage.yes')
                      : translate(t, 'analytics.accountCoverage.no')}
                  </Badge>
                </td>
                <td className="numeric">
                  <Ltr>{account.positionCount}</Ltr>
                </td>
                <td>
                  {account.diagnostic
                    ? translate(
                        t,
                        `analytics.accountCoverage.diagnostics.${account.diagnostic.code}`,
                      )
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {result.diagnostics.length > 0 ? (
        <ul className="analytics-notes">
          {result.diagnostics.map((diagnostic) => (
            <li key={`${diagnostic.accountId}-${diagnostic.code}`}>
              <Ltr>{diagnostic.accountId}</Ltr>: {diagnostic.message}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function DefinitionsPanel({
  report,
  t,
}: {
  report: AnalyticsReport;
  t: ReturnType<typeof useTranslation>['t'];
}) {
  return (
    <details className="analytics-details analytics-definitions">
      <summary>{translate(t, 'analytics.definitionsPanel.title')}</summary>
      <p className="field-hint">
        {translate(t, 'analytics.definitionsPanel.subtitle', {
          version: report.metricDefinitionVersion,
        })}
      </p>
      <div className="table-wrap">
        <table className="data-table analytics-definitions-table">
          <thead>
            <tr>
              <th>{translate(t, 'analytics.definitionsPanel.metric')}</th>
              <th>{translate(t, 'analytics.definitionsPanel.formula')}</th>
              <th>{translate(t, 'analytics.definitionsPanel.unit')}</th>
              <th>{translate(t, 'analytics.definitionsPanel.required')}</th>
              <th>{translate(t, 'analytics.definitionsPanel.inclusion')}</th>
              <th>{translate(t, 'analytics.definitionsPanel.missing')}</th>
              <th>{translate(t, 'analytics.definitionsPanel.decisions')}</th>
            </tr>
          </thead>
          <tbody>
            {METRIC_DEFINITION_LIST.map((definition) => (
              <tr key={definition.id}>
                <td>{translate(t, `analytics.metrics.${definition.id}`)}</td>
                <td>
                  <Ltr>{definition.formula}</Ltr>
                </td>
                <td>{translate(t, `analytics.units.${definition.unit}`)}</td>
                <td>
                  <Ltr>{definition.requiredFields.join(', ')}</Ltr>
                </td>
                <td>{translate(t, `analytics.counting.${definition.countingUnit}`)}</td>
                <td>{definition.missingTreatment}</td>
                <td>
                  <Ltr>{definition.decisionRefs.join(', ')}</Ltr>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="field-hint">{translate(t, 'analytics.definitionsPanel.sampleBody')}</p>
    </details>
  );
}

export function AnalyticsScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  const { bridge } = usePreferences();
  const { resolvedLanguage } = useLocalization();
  const formatting = useFormatting();
  const [filter, setFilter] = useState<AnalyticsFilter>(DEFAULT_ANALYTICS_FILTER);
  const [scoped, setScoped] = useState<AnalyticsReportResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [dimension, setDimension] = useState<BreakdownDimension>('setup');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      bridge.analytics
        .reportScoped({ filter })
        .then((result) => {
          if (!active) return;
          setScoped(result);
          setLoading(false);
        })
        .catch((cause: unknown) => {
          if (!active) return;
          setError(cause instanceof Error ? cause.message : translate(t, 'analytics.loadError'));
          setLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [bridge, filter, refreshToken, t]);

  const setFilterValue = <K extends keyof AnalyticsFilter>(key: K, value: AnalyticsFilter[K]) => {
    setFilter((current) => ({ ...current, [key]: value }));
  };

  const reset = () => setFilter(DEFAULT_ANALYTICS_FILTER);

  const report = scoped?.report ?? null;
  const options = report?.options;
  const selectedAccount = filter.accountId
    ? options?.accounts.find((account) => account.id === filter.accountId)
    : null;
  const includedAccounts = scoped?.accounts.filter((account) => account.included).length ?? 0;
  const hasSmallSample = useMemo(
    () =>
      report?.datasets.some(
        (dataset) =>
          dataset.n > 0 &&
          (dataset.n < report.filters.minSample ||
            Object.values(dataset.metrics).some((metric) => metric.smallSample)),
      ) ?? false,
    [report],
  );

  const setupName = (id: string) => {
    const setup = options?.setupTypes.find((item) => item.id === id);
    if (!setup) return id;
    return resolvedLanguage === 'fa' ? setup.nameFa : setup.nameEn;
  };

  return (
    <>
      <PageHeader
        eyebrow={translate(t, 'analytics.eyebrow')}
        title={translate(t, 'analytics.title')}
        description={translate(t, 'analytics.description')}
        actions={
          <>
            <Button onClick={() => setRefreshToken((token) => token + 1)}>
              {translate(t, 'analytics.refresh')}
            </Button>
            <Badge tone="muted">{translate(t, 'common.localOnly')}</Badge>
          </>
        }
      />

      <AnalyticsFilterBar
        filter={filter}
        options={options}
        t={t}
        setupName={setupName}
        onChange={setFilterValue}
        onReset={reset}
      />

      {error ? (
        <Card tone="warning">
          <p className="form-error" role="alert">
            {error}
          </p>
          <Button onClick={() => setRefreshToken((token) => token + 1)}>
            {translate(t, 'common.retry')}
          </Button>
        </Card>
      ) : null}

      {loading && !report ? (
        <Card>
          <p>{translate(t, 'analytics.loading')}</p>
        </Card>
      ) : null}

      {report ? (
        <>
          {report.demoIncluded ? (
            <div className="notice-banner warning" role="note">
              <Badge tone="warning">{translate(t, 'common.demo')}</Badge>
              <span>{translate(t, 'analytics.demoBanner')}</span>
            </div>
          ) : null}
          {report.filters.accountId ? (
            <div className="notice-banner" role="note" data-testid="analytics-account-scope">
              <Badge tone="neutral">{translate(t, 'analytics.accountScope.single')}</Badge>
              <span>
                {translate(t, 'analytics.accountScope.singleBanner', {
                  account: selectedAccount?.alias ?? report.filters.accountId,
                })}
              </span>
            </div>
          ) : (
            <div className="notice-banner" role="note" data-testid="analytics-account-scope">
              <Badge tone="accent">{translate(t, 'analytics.accountScope.allVerified')}</Badge>
              <span>
                {translate(t, 'analytics.accountScope.allVerifiedBanner', {
                  included: includedAccounts,
                  total: scoped?.accounts.length ?? 0,
                })}
              </span>
            </div>
          )}
          {report.noteCodes.includes('missing_combined_starting_equity') ? (
            <div className="notice-banner warning" role="note">
              <Badge tone="warning">{translate(t, 'analytics.missingCombinedEquity.badge')}</Badge>
              <span>{translate(t, 'analytics.missingCombinedEquity.banner')}</span>
            </div>
          ) : null}
          {report.resolvedScope === 'all' && report.datasets.length > 1 ? (
            <div className="notice-banner" role="note">
              <Badge tone="accent">{translate(t, 'analytics.scope.all')}</Badge>
              <span>{translate(t, 'analytics.allScopeBanner')}</span>
            </div>
          ) : null}
          {report.datasets.some((dataset) => dataset.currencyLocked) ? (
            <div className="notice-banner warning" role="note">
              <Badge tone="warning">{translate(t, 'analytics.summary.incomplete')}</Badge>
              <span>{translate(t, 'analytics.mixedCurrencyBanner')}</span>
            </div>
          ) : null}
          {report.openPositions + report.partiallyClosedPositions > 0 ? (
            <div className="notice-banner" role="note">
              <Badge tone="muted">{translate(t, 'common.open')}</Badge>
              <span>
                {translate(t, 'analytics.openBanner', {
                  open: report.openPositions,
                  partial: report.partiallyClosedPositions,
                })}
              </span>
            </div>
          ) : null}
          {hasSmallSample ? (
            <div className="notice-banner warning" role="note">
              <Badge tone="warning">{translate(t, 'analytics.summary.smallSample')}</Badge>
              <span>
                {translate(t, 'analytics.smallSampleBanner', {
                  minSample: report.filters.minSample,
                })}{' '}
                {translate(t, 'analytics.noEdge')}
              </span>
            </div>
          ) : null}
          {report.noteCodes.length > 0 ? (
            <Card title={translate(t, 'analytics.notesTitle')}>
              <ul className="analytics-notes">
                {report.noteCodes.map((code) => (
                  <li key={code}>{translate(t, `analytics.notes.${code}`)}</li>
                ))}
              </ul>
            </Card>
          ) : null}

          {scoped ? <AccountCoveragePanel result={scoped} t={t} /> : null}

          {report.datasets.map((dataset) => (
            <DatasetSection
              key={dataset.assetClass}
              dataset={dataset}
              dimension={dimension}
              setDimension={setDimension}
              t={t}
              formatting={formatting}
              minSample={report.filters.minSample}
            />
          ))}

          <DefinitionsPanel report={report} t={t} />
        </>
      ) : null}
    </>
  );
}
