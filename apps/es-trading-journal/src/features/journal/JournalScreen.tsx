import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function JournalScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');

  return (
    <>
      <PageHeader
        eyebrow={t('journal.eyebrow')}
        title={t('journal.title')}
        description={t('journal.description')}
        actions={
          <Button variant="primary" disabled title={t('shell.logTradeUnavailable')}>
            ＋ {t('shell.logTrade')}
          </Button>
        }
      />

      <Card
        title={t('journal.title')}
        subtitle={t('journal.summary', { count: 0 })}
        action={<Badge tone="muted">{t('common.phase2')}</Badge>}
      >
        <div className="filter-bar" role="search">
          <input
            className="input"
            type="search"
            disabled
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('journal.filters.searchPlaceholder')}
            aria-label={t('journal.filters.searchPlaceholder')}
          />
          <label className="inline-field">
            <span>{t('journal.filters.result')}</span>
            <select
              className="select"
              defaultValue="all"
              disabled
              aria-label={t('journal.filters.result')}
            >
              <option value="all">{t('journal.filters.allResults')}</option>
              <option value="win">{t('journal.filters.win')}</option>
              <option value="loss">{t('journal.filters.loss')}</option>
              <option value="breakeven">{t('journal.filters.breakeven')}</option>
              <option value="open">{t('journal.filters.open')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.instrument')}</span>
            <select
              className="select"
              defaultValue="all"
              disabled
              aria-label={t('journal.filters.instrument')}
            >
              <option value="all">{t('journal.filters.allInstruments')}</option>
              <option value="es">{t('journal.filters.esFutures')}</option>
              <option value="mes">{t('journal.filters.mesFutures')}</option>
              <option value="cfd">{t('journal.filters.sp500Cfd')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.account')}</span>
            <select
              className="select"
              defaultValue="all"
              disabled
              aria-label={t('journal.filters.account')}
            >
              <option value="all">{t('journal.filters.allAccounts')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.source')}</span>
            <select
              className="select"
              defaultValue="all"
              disabled
              aria-label={t('journal.filters.source')}
            >
              <option value="all">{t('journal.filters.allSources')}</option>
              <option value="manual">{t('journal.filters.manual')}</option>
              <option value="csv">{t('journal.filters.csv')}</option>
              <option value="mt5">{t('journal.filters.mt5')}</option>
              <option value="demo">{t('journal.filters.demo')}</option>
            </select>
          </label>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">{t('journal.title')}</caption>
            <thead>
              <tr>
                <th>{t('journal.columns.tradeId')}</th>
                <th>{t('journal.columns.dateTime')}</th>
                <th>{t('journal.columns.instrument')}</th>
                <th>{t('journal.columns.direction')}</th>
                <th>{t('journal.columns.setup')}</th>
                <th>{t('journal.columns.location')}</th>
                <th className="numeric">{t('journal.columns.quantity')}</th>
                <th className="numeric">{t('journal.columns.risk')}</th>
                <th className="numeric">{t('journal.columns.netPnl')}</th>
                <th className="numeric">{t('journal.columns.execution')}</th>
                <th>{t('journal.columns.status')}</th>
                <th>{t('journal.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              <tr className="empty-row">
                <td colSpan={12}>
                  <EmptyState
                    icon="▤"
                    title={t('journal.emptyTitle')}
                    body={t('journal.emptyBody')}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="note">{t('journal.phaseNote')}</p>
      </Card>
    </>
  );
}
