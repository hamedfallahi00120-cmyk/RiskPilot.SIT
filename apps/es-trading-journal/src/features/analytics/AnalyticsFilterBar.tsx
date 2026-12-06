import { useTranslation } from 'react-i18next';
import { BEHAVIOUR_FLAGS, type BehaviourFlag } from '@domain/review/types';
import { CONTEXT_QUALITIES, RULE_ADHERENCE_VALUES, type TradeSource } from '@domain/trading/types';
import type { AnalyticsFilter, AnalyticsOptions } from '@domain/analytics/types';
import { Button } from '@/components/Button';
import { translate } from './analytics-view';

export function AnalyticsFilterBar({
  filter,
  options,
  t,
  setupName,
  onChange,
  onReset,
}: {
  filter: AnalyticsFilter;
  options: AnalyticsOptions | undefined;
  t: ReturnType<typeof useTranslation>['t'];
  setupName: (id: string) => string;
  onChange: <K extends keyof AnalyticsFilter>(key: K, value: AnalyticsFilter[K]) => void;
  onReset: () => void;
}) {
  return (
    <div className="filter-bar" role="search">
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.fromDate')}</span>
        <input
          className="input"
          type="date"
          value={filter.fromDate ?? ''}
          onChange={(event) => onChange('fromDate', event.target.value || null)}
        />
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.toDate')}</span>
        <input
          className="input"
          type="date"
          value={filter.toDate ?? ''}
          onChange={(event) => onChange('toDate', event.target.value || null)}
        />
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.account')}</span>
        <select
          className="select"
          value={filter.accountId ?? ''}
          onChange={(event) => onChange('accountId', event.target.value || null)}
        >
          <option value="">{translate(t, 'analytics.filters.allAccounts')}</option>
          {options?.accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.alias}
              {account.isDemo ? ` · ${translate(t, 'common.demo')}` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.instrument')}</span>
        <select
          className="select"
          value={filter.instrumentId ?? ''}
          onChange={(event) => onChange('instrumentId', event.target.value || null)}
        >
          <option value="">{translate(t, 'analytics.filters.allInstruments')}</option>
          {options?.instruments.map((instrument) => (
            <option key={instrument.id} value={instrument.id}>
              {instrument.symbol} · {instrument.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.scope')}</span>
        <select
          className="select"
          value={filter.scope}
          onChange={(event) => onChange('scope', event.target.value as AnalyticsFilter['scope'])}
        >
          <option value="default">{translate(t, 'analytics.filters.scopeDefault')}</option>
          <option value="futures">{translate(t, 'analytics.filters.scopeFutures')}</option>
          <option value="index_cfd">{translate(t, 'analytics.filters.scopeIndexCfd')}</option>
          <option value="all">{translate(t, 'analytics.filters.scopeAll')}</option>
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.source')}</span>
        <select
          className="select"
          value={filter.source ?? ''}
          onChange={(event) =>
            onChange('source', (event.target.value || null) as TradeSource | null)
          }
        >
          <option value="">{translate(t, 'analytics.filters.allSources')}</option>
          {options?.sources.map((source) => (
            <option key={source} value={source}>
              {translate(t, `analytics.sources.${source}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.session')}</span>
        <select
          className="select"
          value={filter.sessionName ?? ''}
          onChange={(event) => onChange('sessionName', event.target.value || null)}
        >
          <option value="">{translate(t, 'analytics.filters.allSessions')}</option>
          {options?.sessions.map((session) => (
            <option key={session} value={session}>
              {session}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.setupType')}</span>
        <select
          className="select"
          value={filter.setupTypeId ?? ''}
          onChange={(event) => onChange('setupTypeId', event.target.value || null)}
        >
          <option value="">{translate(t, 'analytics.filters.allSetupTypes')}</option>
          {options?.setupTypes.map((setup) => (
            <option key={setup.id} value={setup.id}>
              {setupName(setup.id)}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.entryLocation')}</span>
        <select
          className="select"
          value={filter.entryLocation ?? ''}
          onChange={(event) => onChange('entryLocation', event.target.value || null)}
        >
          <option value="">{translate(t, 'analytics.filters.allEntryLocations')}</option>
          {options?.entryLocations.map((location) => (
            <option key={location} value={location}>
              {location}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.marketCondition')}</span>
        <select
          className="select"
          value={filter.marketCondition ?? ''}
          onChange={(event) => onChange('marketCondition', event.target.value || null)}
        >
          <option value="">{translate(t, 'analytics.filters.allMarketConditions')}</option>
          {options?.marketConditions.map((condition) => (
            <option key={condition} value={condition}>
              {condition}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.contextQuality')}</span>
        <select
          className="select"
          value={filter.contextQuality ?? ''}
          onChange={(event) =>
            onChange(
              'contextQuality',
              (event.target.value || null) as AnalyticsFilter['contextQuality'],
            )
          }
        >
          <option value="">{translate(t, 'analytics.filters.allContextQualities')}</option>
          {CONTEXT_QUALITIES.map((quality) => (
            <option key={quality} value={quality}>
              {translate(t, `analytics.contextQuality.${quality}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.ruleAdherence')}</span>
        <select
          className="select"
          value={filter.ruleAdherence ?? ''}
          onChange={(event) =>
            onChange(
              'ruleAdherence',
              (event.target.value || null) as AnalyticsFilter['ruleAdherence'],
            )
          }
        >
          <option value="">{translate(t, 'analytics.filters.allAdherence')}</option>
          {RULE_ADHERENCE_VALUES.map((value) => (
            <option key={value} value={value}>
              {translate(t, `analytics.adherence.${value}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.psychologyFlag')}</span>
        <select
          className="select"
          value={filter.psychologyFlag ?? ''}
          onChange={(event) =>
            onChange('psychologyFlag', (event.target.value || null) as BehaviourFlag | null)
          }
        >
          <option value="">{translate(t, 'analytics.filters.allFlags')}</option>
          {BEHAVIOUR_FLAGS.map((flag) => (
            <option key={flag} value={flag}>
              {translate(t, `analytics.flags.${flag}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.demoData')}</span>
        <select
          className="select"
          value={filter.demo}
          onChange={(event) => onChange('demo', event.target.value as AnalyticsFilter['demo'])}
        >
          <option value="exclude">{translate(t, 'analytics.filters.demoExclude')}</option>
          <option value="include">{translate(t, 'analytics.filters.demoInclude')}</option>
          <option value="only">{translate(t, 'analytics.filters.demoOnly')}</option>
        </select>
      </label>
      <label className="inline-field">
        <span>{translate(t, 'analytics.filters.minSample')}</span>
        <input
          className="input"
          type="number"
          min={1}
          max={1000}
          value={filter.minSample}
          onChange={(event) => onChange('minSample', Math.max(1, Number(event.target.value) || 1))}
        />
      </label>
      <Button size="sm" variant="ghost" onClick={onReset}>
        {translate(t, 'analytics.filters.reset')}
      </Button>
    </div>
  );
}
