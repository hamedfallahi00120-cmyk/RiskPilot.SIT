import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { Ltr } from '@/components/Ltr';
import { MetricCard } from '@/components/MetricCard';
import { PageHeader } from '@/components/PageHeader';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';

const FOUNDATION_ITEMS = [
  'localization',
  'direction',
  'theme',
  'persistence',
  'navigation',
] as const;

export function DashboardScreen({ onNavigate }: ScreenProps) {
  const { t } = useTranslation();
  const { appInfo } = usePreferences();
  const formatting = useFormatting();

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

      <div className="notice-banner" role="note">
        <Badge tone="accent">{t('common.phase1')}</Badge>
        <span>{t('dashboard.note')}</span>
      </div>

      <div className="metrics-grid">
        <MetricCard
          label={t('dashboard.metrics.netPnl')}
          value={t('common.notAvailable')}
          valueLtr={false}
          foot={
            <span>
              {t('dashboard.metrics.noData')} · <Ltr>{t('dashboard.metrics.noSample')}</Ltr>
            </span>
          }
          icon="＄"
          testId="metric-net-pnl"
        />
        <MetricCard
          label={t('dashboard.metrics.ruleAdherence')}
          value={t('common.notAvailable')}
          valueLtr={false}
          foot={
            <span>
              {t('dashboard.metrics.noData')} · <Ltr>{t('dashboard.metrics.noSample')}</Ltr>
            </span>
          }
          icon="✓"
          testId="metric-adherence"
        />
        <MetricCard
          label={t('dashboard.metrics.averageExecution')}
          value={t('common.notAvailable')}
          valueLtr={false}
          foot={
            <span>
              {t('dashboard.metrics.noData')} · <Ltr>{t('dashboard.metrics.noSample')}</Ltr>
            </span>
          }
          icon="◎"
          testId="metric-execution"
        />
        <MetricCard
          label={t('dashboard.metrics.closedTrades')}
          value={formatting.integer(0)}
          foot={t('dashboard.metrics.closedTradesFoot')}
          icon="▤"
          testId="metric-closed-trades"
        />
      </div>

      <div className="dashboard-grid">
        <Card
          title={t('dashboard.equity.title')}
          subtitle={t('dashboard.equity.subtitle')}
          action={<Badge tone="muted">{t('common.phase2')}</Badge>}
          className="chart-card"
        >
          <div className="chart-placeholder" aria-hidden="true">
            <svg viewBox="0 0 600 220" preserveAspectRatio="none">
              <defs>
                <linearGradient id="equity-empty" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[40, 80, 120, 160, 200].map((y) => (
                <line key={y} x1="0" y1={y} x2="600" y2={y} className="chart-grid-line" />
              ))}
            </svg>
          </div>
          <EmptyState
            icon="∿"
            title={t('dashboard.equity.emptyTitle')}
            body={t('dashboard.equity.emptyBody')}
          />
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
                  <th>{t('journal.columns.direction')}</th>
                  <th>{t('journal.columns.setup')}</th>
                  <th>{t('journal.columns.netPnl')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="empty-row">
                  <td colSpan={4}>
                    <EmptyState
                      icon="▤"
                      title={t('dashboard.recent.emptyTitle')}
                      body={t('dashboard.recent.emptyBody')}
                    />
                  </td>
                </tr>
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
