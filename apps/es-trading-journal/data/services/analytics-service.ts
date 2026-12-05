import { pickSpecAt } from '@domain/trading/spec-selection';
import { CONTEXT_QUALITIES, TRADE_SOURCES, type AssetClass } from '@domain/trading/types';
import { BEHAVIOUR_FLAGS, type BehaviourFlag } from '@domain/review/types';
import { buildAnalyticsReport } from '@domain/analytics/report';
import { resolveAnalyticsScope } from '@domain/analytics/scope';
import type {
  AnalyticsFilter,
  AnalyticsOptions,
  AnalyticsPosition,
  AnalyticsReport,
  PsychologyFlagSummary,
} from '@domain/analytics/types';
import { METRIC_DEFINITION_VERSION } from '@shared/constants';
import { analyticsQuerySchema, normalizeAnalyticsFilter } from '@shared/analytics-schemas';
import { formatZodIssues } from '@shared/trade-schemas';
import type { AccountRepository } from '../repositories/account-repository';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import type { SessionRepository } from '../repositories/session-repository';
import type { SetupTypeRepository } from '../repositories/setup-type-repository';
import type {
  AnalyticsPsychologyRow,
  AnalyticsRepository,
  AnalyticsRow,
  AnalyticsSpecRow,
} from '../repositories/analytics-repository';
import { ServiceError } from './service-errors';

export interface AnalyticsServiceDeps {
  analytics: AnalyticsRepository;
  accounts: AccountRepository;
  instruments: InstrumentRepository;
  setupTypes: SetupTypeRepository;
  sessions: SessionRepository;
}

function toBoolean(value: number | null): boolean | null {
  if (value === null) return null;
  return value === 1;
}

function aggregatePsychology(rows: readonly AnalyticsPsychologyRow[]): PsychologyFlagSummary {
  const flags = {} as Record<BehaviourFlag, boolean | null>;
  for (const flag of BEHAVIOUR_FLAGS) {
    let value: boolean | null = null;
    for (const row of rows) {
      const raw = row[flag];
      if (raw === 1) {
        value = true;
        break;
      }
      if (raw === 0) value = false;
    }
    flags[flag] = value;
  }
  return { flags };
}

const ASSET_CLASS_ORDER: AssetClass[] = ['futures', 'index_cfd', 'forex', 'equity', 'other'];

export class AnalyticsService {
  constructor(private readonly deps: AnalyticsServiceDeps) {}

  report(query: unknown): AnalyticsReport {
    const parsed = analyticsQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The analytics filter is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const filter = normalizeAnalyticsFilter(parsed.data.filter);

    const rows = this.deps.analytics.listClosedPositions(filter);
    const instrumentIds = [...new Set(rows.map((row) => row.instrument_id))];
    const specs = this.deps.analytics.listSpecs(instrumentIds);
    const psychology = this.deps.analytics.listPsychology(rows.map((row) => row.id));
    const specsByInstrument = new Map<string, AnalyticsSpecRow[]>();
    for (const spec of specs) {
      const list = specsByInstrument.get(spec.instrument_id) ?? [];
      list.push(spec);
      specsByInstrument.set(spec.instrument_id, list);
    }
    const psychologyByPosition = new Map<string, AnalyticsPsychologyRow[]>();
    for (const row of psychology) {
      const list = psychologyByPosition.get(row.position_id) ?? [];
      list.push(row);
      psychologyByPosition.set(row.position_id, list);
    }

    let positions = rows.map((row) =>
      this.toPosition(
        row,
        specsByInstrument.get(row.instrument_id) ?? [],
        psychologyByPosition.get(row.id) ?? [],
      ),
    );

    const psychologyFlag = filter.psychologyFlag;
    if (psychologyFlag) {
      positions = positions.filter(
        (position) => position.psychology?.flags[psychologyFlag] === true,
      );
    }

    const resolvedScope = resolveAnalyticsScope(filter.scope, positions);
    const scopeDefaulted = filter.scope === 'default';
    const scopedFilter: AnalyticsFilter = {
      ...filter,
      scope: resolvedScope === 'all' ? 'all' : resolvedScope,
    };

    const counts = this.deps.analytics.countOpenPositions(scopedFilter);
    const startingBalanceMicros = this.resolveStartingBalance(filter);
    const options = this.buildOptions();

    return buildAnalyticsReport({
      filters: scopedFilter,
      resolvedScope,
      scopeDefaulted,
      positions,
      startingBalanceMicros,
      openPositions: counts.open,
      partiallyClosedPositions: counts.partiallyClosed,
      demoIncluded: filter.demo !== 'exclude',
      options,
      metricDefinitionVersion: METRIC_DEFINITION_VERSION,
      generatedAtUtc: new Date().toISOString(),
    });
  }

  private resolveStartingBalance(filter: AnalyticsFilter): number {
    if (!filter.accountId) return 0;
    const account = this.deps.accounts
      .list({ includeDemo: true })
      .find((item) => item.id === filter.accountId);
    return account?.startingBalanceMicros ?? 0;
  }

  private toPosition(
    row: AnalyticsRow,
    specs: readonly AnalyticsSpecRow[],
    psychologyRows: readonly AnalyticsPsychologyRow[],
  ): AnalyticsPosition {
    const atUtc = row.opened_at_utc ?? row.closed_at_utc ?? `${row.trading_date}T00:00:00.000Z`;
    const spec = pickSpecAt(
      specs.map((item) => ({
        tickSizeMicros: item.tick_size_micros,
        tickValueMicros: item.tick_value_micros,
        validFromUtc: item.valid_from_utc,
        validToUtc: item.valid_to_utc,
      })),
      atUtc,
    );
    return {
      id: row.id,
      tradingDate: row.trading_date,
      openedAtUtc: row.opened_at_utc,
      closedAtUtc: row.closed_at_utc,
      accountId: row.account_id,
      accountAlias: row.account_alias,
      accountStartingBalanceMicros: row.account_starting_balance_micros,
      accountBaseCurrency: row.account_base_currency,
      instrumentId: row.instrument_id,
      instrumentSymbol: row.symbol,
      instrumentDisplayName: row.display_name,
      assetClass: row.asset_class,
      marketVenue: row.market_venue,
      currency: row.currency,
      sessionName: row.session_name ?? '',
      setupTypeId: row.setup_type_id,
      setupTypeNameEn: row.setup_type_name_en,
      setupTypeNameFa: row.setup_type_name_fa,
      entryLocation: row.entry_location,
      marketCondition: row.market_condition,
      contextQuality: row.context_quality,
      side: row.side,
      source: row.source,
      externalPositionId: row.external_position_id,
      grossPnlMicros: row.gross_pnl_micros,
      commissionMicros: row.commission_micros,
      feeMicros: row.fee_micros,
      swapMicros: row.swap_micros,
      netPnlMicros: row.net_pnl_micros,
      averageEntryPriceMicros: row.average_entry_price_micros,
      initialStopPriceMicros: row.initial_stop_price_micros,
      quantityOpenedMicros: row.quantity_opened_micros,
      quantityClosedMicros: row.quantity_closed_micros,
      storedInitialRiskMicros: row.initial_risk_micros,
      tickSizeMicros: spec?.tickSizeMicros ?? null,
      tickValueMicros: spec?.tickValueMicros ?? null,
      executionScore: row.execution_score,
      ruleAdherence: row.rule_adherence,
      qualityClass: row.quality_class,
      contextFlags: {
        absorption: toBoolean(row.absorption),
        dam_pressure: toBoolean(row.dam_pressure),
        big_trades: toBoolean(row.big_trades),
        dom_confirmation: toBoolean(row.dom_confirmation),
        footprint_confirmation: toBoolean(row.footprint_confirmation),
        price_reaction: toBoolean(row.price_reaction),
      },
      psychology: psychologyRows.length > 0 ? aggregatePsychology(psychologyRows) : null,
    };
  }

  private buildOptions(): AnalyticsOptions {
    const distinct = this.deps.analytics.listDistinctValues();
    const accounts = this.deps.accounts.list({ includeDemo: true }).map((account) => ({
      id: account.id,
      alias: account.accountAlias,
      currency: account.baseCurrency,
      isDemo: account.isDemo,
    }));
    const instruments = this.deps.instruments.list({ includeInactive: true }).map((instrument) => ({
      id: instrument.id,
      symbol: instrument.symbol,
      displayName: instrument.displayName,
      assetClass: instrument.assetClass,
      currency: instrument.currency,
    }));
    const setupTypes = this.deps.setupTypes.list({ includeInactive: true }).map((setupType) => ({
      id: setupType.id,
      nameEn: setupType.nameEn,
      nameFa: setupType.nameFa,
    }));
    const sessionNames = new Set([
      ...this.deps.sessions.list({ includeInactive: true }).map((session) => session.name),
      ...distinct.sessions,
    ]);
    const currencies = new Set([
      ...distinct.currencies,
      ...instruments.map((instrument) => instrument.currency),
    ]);
    const assetClasses = new Set<AssetClass>([
      ...distinct.assetClasses,
      ...instruments.map((instrument) => instrument.assetClass),
    ]);
    return {
      accounts,
      instruments,
      setupTypes,
      sessions: [...sessionNames].sort(),
      entryLocations: distinct.entryLocations,
      marketConditions: distinct.marketConditions,
      contextQualities: [...CONTEXT_QUALITIES],
      sources: [...new Set([...TRADE_SOURCES, ...distinct.sources])],
      currencies: [...currencies].sort(),
      assetClasses: [...assetClasses].sort(
        (left, right) => ASSET_CLASS_ORDER.indexOf(left) - ASSET_CLASS_ORDER.indexOf(right),
      ),
    };
  }
}
