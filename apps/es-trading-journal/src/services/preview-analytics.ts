import { BEHAVIOUR_FLAGS, type BehaviourFlag } from '@domain/review/types';
import { CONTEXT_QUALITIES, TRADE_SOURCES, type AssetClass } from '@domain/trading/types';
import { buildAnalyticsReport } from '@domain/analytics/report';
import { resolveAnalyticsScope } from '@domain/analytics/scope';
import type {
  AnalyticsFilter,
  AnalyticsOptions,
  AnalyticsPosition,
  AnalyticsReport,
  EquityPercentageBlockedReason,
  PsychologyFlagSummary,
} from '@domain/analytics/types';
import { METRIC_DEFINITION_VERSION } from '@shared/constants';
import { normalizeAnalyticsFilter } from '@shared/analytics-schemas';
import type {
  AnalyticsBridge,
  AnalyticsReportResult,
  CombinedStartingEquity,
  CrossAccountAccountSummary,
  CrossAccountDiagnostic,
  CrossAccountDiagnosticCode,
} from '@shared/analytics-ipc';
import type { PsychologyRecord } from '@shared/review-types';
import type { TradeDetail } from '@shared/trade-types';
import type { PreviewTradeStore } from './preview-trades';
import type { PreviewReviewStore } from './preview-review';

const ASSET_CLASS_ORDER: AssetClass[] = ['futures', 'index_cfd', 'forex', 'equity', 'other'];

const FLAG_FIELDS: Record<BehaviourFlag, keyof PsychologyRecord> = {
  fomo: 'fomo',
  hesitation: 'hesitation',
  revenge_trading: 'revengeTrading',
  early_exit: 'earlyExit',
  late_entry: 'lateEntry',
  overtrading: 'overtrading',
  rule_violation: 'ruleViolation',
  size_increase: 'sizeIncrease',
};

function aggregatePsychology(records: readonly PsychologyRecord[]): PsychologyFlagSummary | null {
  if (records.length === 0) return null;
  const flags = {} as Record<BehaviourFlag, boolean | null>;
  for (const flag of BEHAVIOUR_FLAGS) {
    let value: boolean | null = null;
    for (const record of records) {
      const raw = record[FLAG_FIELDS[flag]];
      if (raw === true) {
        value = true;
        break;
      }
      if (raw === false) value = false;
    }
    flags[flag] = value;
  }
  return { flags };
}

function matchesFilter(detail: TradeDetail, filter: AnalyticsFilter): boolean {
  if (filter.demo === 'only' && !detail.isDemo) return false;
  if (filter.demo === 'exclude' && detail.isDemo) return false;
  if (filter.fromDate && detail.tradingDate < filter.fromDate) return false;
  if (filter.toDate && detail.tradingDate > filter.toDate) return false;
  if (filter.accountId && detail.accountId !== filter.accountId) return false;
  if (filter.instrumentId && detail.instrumentId !== filter.instrumentId) return false;
  if (filter.source && detail.source !== filter.source) return false;
  if (filter.sessionName && detail.sessionName !== filter.sessionName) return false;
  if (filter.setupTypeId && detail.setupTypeId !== filter.setupTypeId) return false;
  if (filter.entryLocation && detail.entryLocation !== filter.entryLocation) return false;
  if (filter.marketCondition && detail.marketCondition !== filter.marketCondition) return false;
  if (filter.contextQuality && detail.setup.contextQuality !== filter.contextQuality) return false;
  if (filter.ruleAdherence && detail.ruleAdherence !== filter.ruleAdherence) return false;
  if (filter.scope === 'futures' && detail.assetClass !== 'futures') return false;
  if (filter.scope === 'index_cfd' && detail.assetClass !== 'index_cfd') return false;
  return true;
}

function toPosition(
  detail: TradeDetail,
  store: PreviewTradeStore,
  reviewStore: PreviewReviewStore,
): AnalyticsPosition {
  const instrument = store.instrumentRecords.find((item) => item.id === detail.instrumentId);
  const account = store.accountRecords.find((item) => item.id === detail.accountId);
  return {
    id: detail.id,
    tradingDate: detail.tradingDate,
    openedAtUtc: detail.openedAtUtc,
    closedAtUtc: detail.closedAtUtc,
    accountId: detail.accountId,
    accountAlias: detail.accountAlias,
    accountStartingBalanceMicros: account?.startingBalanceMicros ?? null,
    accountBaseCurrency: account?.baseCurrency ?? null,
    instrumentId: detail.instrumentId,
    instrumentSymbol: detail.instrumentSymbol,
    instrumentDisplayName: detail.instrumentDisplayName,
    assetClass: detail.assetClass,
    marketVenue: detail.marketVenue,
    currency: detail.currency,
    sessionName: detail.sessionName,
    setupTypeId: detail.setupTypeId,
    setupTypeNameEn: detail.setupTypeNameEn,
    setupTypeNameFa: detail.setupTypeNameFa,
    entryLocation: detail.entryLocation,
    marketCondition: detail.marketCondition,
    contextQuality: detail.setup.contextQuality,
    side: detail.side,
    source: detail.source,
    externalPositionId: detail.externalPositionId,
    grossPnlMicros: detail.grossPnlMicros,
    commissionMicros: detail.commissionMicros,
    feeMicros: detail.feeMicros,
    swapMicros: null,
    netPnlMicros: detail.netPnlMicros,
    averageEntryPriceMicros: detail.averageEntryPriceMicros,
    initialStopPriceMicros: detail.initialStopPriceMicros,
    quantityOpenedMicros: detail.quantityOpenedMicros,
    quantityClosedMicros: detail.quantityClosedMicros,
    storedInitialRiskMicros: detail.initialRiskMicros,
    tickSizeMicros: instrument?.spec?.tickSizeMicros ?? null,
    tickValueMicros: instrument?.spec?.tickValueMicros ?? null,
    executionScore: detail.executionScore,
    ruleAdherence: detail.ruleAdherence,
    qualityClass: detail.review?.qualityClass ?? 'unclassified',
    contextFlags: {
      absorption: detail.context?.absorption ?? null,
      dam_pressure: detail.context?.damPressure ?? null,
      big_trades: detail.context?.bigTrades ?? null,
      dom_confirmation: detail.context?.domConfirmation ?? null,
      footprint_confirmation: detail.context?.footprintConfirmation ?? null,
      price_reaction: detail.context?.priceReaction ?? null,
    },
    psychology: aggregatePsychology(reviewStore.psychologyRecordsFor(detail.id)),
  };
}

function buildOptions(
  store: PreviewTradeStore,
  positions: readonly AnalyticsPosition[],
): AnalyticsOptions {
  const entryLocations = new Set<string>();
  const marketConditions = new Set<string>();
  const sessions = new Set(store.sessionRecords.map((session) => session.name));
  const sources = new Set(TRADE_SOURCES);
  for (const position of positions) {
    if (position.entryLocation) entryLocations.add(position.entryLocation);
    if (position.marketCondition) marketConditions.add(position.marketCondition);
    if (position.sessionName) sessions.add(position.sessionName);
  }
  return {
    accounts: store.accountRecords.map((account) => ({
      id: account.id,
      alias: account.accountAlias,
      currency: account.baseCurrency,
      isDemo: account.isDemo,
    })),
    instruments: store.instrumentRecords.map((instrument) => ({
      id: instrument.id,
      symbol: instrument.symbol,
      displayName: instrument.displayName,
      assetClass: instrument.assetClass,
      currency: instrument.currency,
    })),
    setupTypes: store.setupTypeRecords.map((setupType) => ({
      id: setupType.id,
      nameEn: setupType.nameEn,
      nameFa: setupType.nameFa,
    })),
    sessions: [...sessions].sort(),
    entryLocations: [...entryLocations].sort(),
    marketConditions: [...marketConditions].sort(),
    contextQualities: [...CONTEXT_QUALITIES],
    sources: [...sources],
    currencies: [
      ...new Set(store.instrumentRecords.map((instrument) => instrument.currency)),
    ].sort(),
    assetClasses: [
      ...new Set(store.instrumentRecords.map((instrument) => instrument.assetClass)),
    ].sort((left, right) => ASSET_CLASS_ORDER.indexOf(left) - ASSET_CLASS_ORDER.indexOf(right)),
  };
}

interface ScopedReportOverride {
  startingBalanceMicros: number;
  equityPercentageBlockedReason: EquityPercentageBlockedReason | null;
  excludeAccountIds?: ReadonlySet<string>;
}

export interface PreviewAnalyticsOptions {
  combinedStartingEquity?: CombinedStartingEquity | null;
  /** Preview-only seam for the offline/unavailable account coverage UI. */
  unavailableAccounts?: Record<string, { code: CrossAccountDiagnosticCode; message: string }>;
}

function accountsInScope(
  store: PreviewTradeStore,
  filter: AnalyticsFilter,
): PreviewTradeStore['accountRecords'] {
  return store.accountRecords.filter((account) => {
    if (filter.accountId) return account.id === filter.accountId;
    if (filter.demo === 'only') return account.isDemo;
    if (filter.demo === 'exclude') return !account.isDemo;
    return true;
  });
}

function accountSummary(
  store: PreviewTradeStore,
  account: PreviewTradeStore['accountRecords'][number],
  filter: AnalyticsFilter,
): CrossAccountAccountSummary {
  const entries = [...store.positions.values()].filter(
    (entry) => !entry.archived && entry.detail.accountId === account.id,
  );
  const matches = (entry: (typeof entries)[number]) => matchesFilter(entry.detail, filter);
  return {
    accountId: account.id,
    accountAlias: account.accountAlias,
    status: 'verified',
    included: true,
    positionCount: entries.filter((entry) => entry.detail.status === 'closed' && matches(entry))
      .length,
    openPositions: entries.filter((entry) => entry.detail.status === 'open' && matches(entry))
      .length,
    partiallyClosedPositions: entries.filter(
      (entry) => entry.detail.status === 'partially_closed' && matches(entry),
    ).length,
    diagnostic: null,
  };
}

export function createPreviewAnalyticsStore(
  store: PreviewTradeStore,
  reviewStore: PreviewReviewStore,
  options: PreviewAnalyticsOptions = {},
): AnalyticsBridge {
  const build = (
    query: Parameters<AnalyticsBridge['report']>[0],
    override?: ScopedReportOverride,
  ) => {
    const filter = normalizeAnalyticsFilter(query?.filter);
    const excluded = override?.excludeAccountIds ?? new Set<string>();
    const allEntries = [...store.positions.values()].filter(
      (entry) => !entry.detail.accountId || !excluded.has(entry.detail.accountId),
    );
    const closed = allEntries.filter(
      (entry) =>
        !entry.archived && entry.detail.status === 'closed' && matchesFilter(entry.detail, filter),
    );
    let positions = closed.map((entry) => toPosition(entry.detail, store, reviewStore));
    const psychologyFlag = filter.psychologyFlag;
    if (psychologyFlag) {
      positions = positions.filter(
        (position) => position.psychology?.flags[psychologyFlag] === true,
      );
    }
    const resolvedScope = resolveAnalyticsScope(filter.scope, positions);
    const scopedFilter: AnalyticsFilter = {
      ...filter,
      scope: resolvedScope === 'all' ? 'all' : resolvedScope,
    };
    const openPositions = allEntries.filter(
      (entry) =>
        !entry.archived && entry.detail.status === 'open' && matchesFilter(entry.detail, filter),
    ).length;
    const partiallyClosedPositions = allEntries.filter(
      (entry) =>
        !entry.archived &&
        entry.detail.status === 'partially_closed' &&
        matchesFilter(entry.detail, filter),
    ).length;
    const account = filter.accountId
      ? store.accountRecords.find((item) => item.id === filter.accountId)
      : null;
    return buildAnalyticsReport({
      filters: scopedFilter,
      resolvedScope,
      scopeDefaulted: filter.scope === 'default',
      positions,
      startingBalanceMicros: override?.startingBalanceMicros ?? account?.startingBalanceMicros ?? 0,
      openPositions,
      partiallyClosedPositions,
      demoIncluded: filter.demo !== 'exclude',
      options: buildOptions(store, positions),
      metricDefinitionVersion: METRIC_DEFINITION_VERSION,
      generatedAtUtc: new Date().toISOString(),
      equityPercentageBlockedReason: override?.equityPercentageBlockedReason ?? null,
    });
  };

  return {
    report: async (query): Promise<AnalyticsReport> => build(query),
    reportScoped: async (query): Promise<AnalyticsReportResult> => {
      const filter = normalizeAnalyticsFilter(query?.filter);
      if (filter.accountId) {
        return { report: build(query), accounts: [], diagnostics: [] };
      }
      const allScopedAccounts = accountsInScope(store, filter);
      const diagnostics: CrossAccountDiagnostic[] = [];
      const unavailableIds = new Set<string>();

      const accounts: CrossAccountAccountSummary[] = allScopedAccounts.map((account) => {
        const unavailable = options.unavailableAccounts?.[account.id];
        if (!unavailable) return accountSummary(store, account, filter);
        unavailableIds.add(account.id);
        const diagnostic: CrossAccountDiagnostic = {
          accountId: account.id,
          accountAlias: account.accountAlias,
          code: unavailable.code,
          message: unavailable.message,
        };
        diagnostics.push(diagnostic);
        return {
          accountId: account.id,
          accountAlias: account.accountAlias,
          status: 'unavailable',
          included: false,
          positionCount: 0,
          openPositions: 0,
          partiallyClosedPositions: 0,
          diagnostic,
        };
      });

      const scopedAccounts = allScopedAccounts.filter((account) => !unavailableIds.has(account.id));
      let startingBalanceMicros = 0;
      let equityPercentageBlockedReason: EquityPercentageBlockedReason | null = null;
      if (allScopedAccounts.length <= 1) {
        startingBalanceMicros = scopedAccounts[0]?.startingBalanceMicros ?? 0;
      } else if (scopedAccounts.length > 0) {
        const currencies = new Set(scopedAccounts.map((account) => account.baseCurrency));
        const singleCurrency = currencies.size === 1 ? [...currencies][0]! : null;
        const configured = options.combinedStartingEquity ?? null;
        if (
          singleCurrency !== null &&
          configured !== null &&
          configured.amountMicros > 0 &&
          configured.currency === singleCurrency
        ) {
          startingBalanceMicros = configured.amountMicros;
        } else {
          equityPercentageBlockedReason = 'missing_combined_starting_equity';
        }
      }

      return {
        report: build(query, {
          startingBalanceMicros,
          equityPercentageBlockedReason,
          excludeAccountIds: unavailableIds,
        }),
        accounts,
        diagnostics,
      };
    },
  };
}
