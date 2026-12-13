import { computePositionAggregate } from '@domain/trading/aggregate';
import type { InstrumentSpec, TradeSource } from '@domain/trading/types';
import { qualityClassFromAdherence } from '@domain/trading/types';
import { uuidv7 } from '@domain/trading/uuid';
import { buildDemoTrades } from '@shared/demo-fixtures';
import {
  accountInputSchema,
  formatZodIssues,
  instrumentInputSchema,
  instrumentSpecInputSchema,
  setupTypeInputSchema,
  tradeInputSchema,
  tradeListQuerySchema,
} from '@shared/trade-schemas';
import type {
  AccountInputPayload,
  InstrumentInputPayload,
  SetupTypeInputPayload,
  TradeInputPayload,
} from '@shared/trade-schemas';
import {
  TradeBridgeError,
  type AccountBridge,
  type InstrumentBridge,
  type SetupTypeBridge,
  type TradeBridge,
} from '@shared/trade-ipc';
import type {
  AccountRecord,
  DemoStatus,
  ExecutionRecord,
  InstrumentRecord,
  InstrumentSpecRecord,
  SessionDefinitionRecord,
  SetupTypeRecord,
  TradeContextRecord,
  TradeDetail,
  TradeListFilter,
  TradeListResult,
  TradeListRow,
  TradeReviewRecord,
} from '@shared/trade-types';

const NOW = () => new Date().toISOString();

const ES_ID = '018f0000-0000-7000-8000-000000000001';
const MES_ID = '018f0000-0000-7000-8000-000000000002';
const DEMO_ACCOUNT_ID = '018f0000-0000-7000-8000-000000000201';
const MANUAL_ACCOUNT_ID = '018f0000-0000-7000-8000-000000000202';

function spec(
  id: string,
  tickValueMicros: number,
  pointValueMicros: number,
  multiplierMicros: number,
): InstrumentSpecRecord {
  return {
    id,
    tickSizeMicros: 250_000,
    tickValueMicros,
    pointValueMicros,
    contractMultiplierMicros: multiplierMicros,
    minQuantityMicros: 1_000_000,
    quantityStepMicros: 1_000_000,
    maxQuantityMicros: null,
    validFromUtc: '2020-01-01T00:00:00.000Z',
    validToUtc: null,
    source: 'reference_default',
    notes: null,
  };
}

function referenceInstruments(): InstrumentRecord[] {
  return [
    {
      id: ES_ID,
      symbol: 'ES',
      displayName: 'E-mini S&P 500 Futures',
      assetClass: 'futures',
      marketVenue: 'CME',
      currency: 'USD',
      quantityUnit: 'contract',
      isActive: true,
      spec: spec('018f0000-0000-7000-8000-000000000011', 12_500_000, 50_000_000, 50_000_000),
      createdAtUtc: NOW(),
      updatedAtUtc: NOW(),
    },
    {
      id: MES_ID,
      symbol: 'MES',
      displayName: 'Micro E-mini S&P 500 Futures',
      assetClass: 'futures',
      marketVenue: 'CME',
      currency: 'USD',
      quantityUnit: 'contract',
      isActive: true,
      spec: spec('018f0000-0000-7000-8000-000000000012', 1_250_000, 5_000_000, 5_000_000),
      createdAtUtc: NOW(),
      updatedAtUtc: NOW(),
    },
    {
      id: '018f0000-0000-7000-8000-000000000013',
      symbol: 'US500.i',
      displayName: 'US 500 Index CFD',
      assetClass: 'index_cfd',
      marketVenue: 'MT5',
      currency: 'USD',
      quantityUnit: 'lot',
      isActive: true,
      spec: spec('018f0000-0000-7000-8000-000000000014', 1_000_000, 1_000_000, 100_000_000),
      createdAtUtc: NOW(),
      updatedAtUtc: NOW(),
    },
  ];
}

function referenceSetupTypes(): SetupTypeRecord[] {
  const names: Array<[string, string]> = [
    ['Absorption Reversal', 'بازگشت جذب'],
    ['Initiative Breakout', 'شکست ابتکاری'],
    ['Failed Auction', 'حراج ناموفق'],
    ['Responsive Rejection', 'رد واکنشی'],
    ['Continuation', 'ادامه حرکت'],
    ['Other / Unclassified', 'سایر / طبقه‌بندی‌نشده'],
  ];
  return names.map(([nameEn, nameFa], index) => ({
    id: `018f0000-0000-7000-8000-0000000001${String(index).padStart(2, '0')}`,
    nameEn,
    nameFa,
    descriptionEn: null,
    descriptionFa: null,
    isSystem: true,
    isActive: true,
    sortOrder: index + 1,
  }));
}

function referenceSessions(): SessionDefinitionRecord[] {
  return [
    {
      id: '018f0000-0000-7000-8000-000000000301',
      name: 'New York Open',
      timezone: 'America/New_York',
      startLocalTime: null,
      endLocalTime: null,
      isActive: true,
      sortOrder: 1,
    },
    {
      id: '018f0000-0000-7000-8000-000000000302',
      name: 'Early New York',
      timezone: 'America/New_York',
      startLocalTime: null,
      endLocalTime: null,
      isActive: true,
      sortOrder: 2,
    },
    {
      id: '018f0000-0000-7000-8000-000000000303',
      name: 'London',
      timezone: 'Europe/London',
      startLocalTime: null,
      endLocalTime: null,
      isActive: true,
      sortOrder: 3,
    },
  ];
}

function manualAccount(): AccountRecord {
  return {
    id: MANUAL_ACCOUNT_ID,
    displayName: 'Preview manual account',
    broker: null,
    server: null,
    platform: 'manual',
    environment: 'unknown',
    accountAlias: 'preview-manual',
    baseCurrency: 'USD',
    startingBalanceMicros: 0,
    isActive: true,
    isDemo: false,
    createdAtUtc: NOW(),
    updatedAtUtc: NOW(),
  };
}

export interface StoredPosition {
  detail: TradeDetail;
  archived: boolean;
}

function toSpec(instrument: InstrumentRecord): InstrumentSpec | null {
  if (!instrument.spec) return null;
  return {
    tickSizeMicros: instrument.spec.tickSizeMicros,
    tickValueMicros: instrument.spec.tickValueMicros,
    contractMultiplierMicros: instrument.spec.contractMultiplierMicros,
    minQuantityMicros: instrument.spec.minQuantityMicros,
    quantityStepMicros: instrument.spec.quantityStepMicros,
  };
}

function parseOrThrow<T>(
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T; error?: unknown } },
  value: unknown,
  message: string,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success || !parsed.data) {
    const issues = parsed.error as Parameters<typeof formatZodIssues>[0];
    throw new TradeBridgeError({
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: formatZodIssues(issues),
    });
  }
  return parsed.data;
}

export interface PreviewTradeStore {
  trades: TradeBridge;
  accounts: AccountBridge;
  instruments: InstrumentBridge;
  setupTypes: SetupTypeBridge;
  positions: Map<string, StoredPosition>;
  accountRecords: AccountRecord[];
  instrumentRecords: InstrumentRecord[];
  setupTypeRecords: SetupTypeRecord[];
  sessionRecords: SessionDefinitionRecord[];
}

export function createPreviewTradeStore(): PreviewTradeStore {
  const accounts: AccountRecord[] = [manualAccount()];
  const instruments = referenceInstruments();
  let setupTypes = referenceSetupTypes();
  const sessions = referenceSessions();
  const positions = new Map<string, StoredPosition>();

  const findAccount = (id: string | null) =>
    id ? (accounts.find((account) => account.id === id) ?? null) : null;
  const findInstrument = (id: string) =>
    instruments.find((instrument) => instrument.id === id) ?? null;
  const findSetupType = (id: string | null) =>
    id ? (setupTypes.find((setupType) => setupType.id === id) ?? null) : null;

  const demoStatus = (): DemoStatus => {
    const demoPositions = [...positions.values()].filter((entry) => entry.detail.isDemo).length;
    const demoAccount = accounts.find((account) => account.isDemo) ?? null;
    return {
      demoPositions,
      demoAccountAlias: demoAccount?.accountAlias ?? null,
      canRemove: demoPositions > 0,
    };
  };

  const buildDetail = (
    input: TradeInputPayload,
    existing: TradeDetail | null,
    options: { isDemo?: boolean; source?: TradeSource } = {},
  ): TradeDetail => {
    const instrument = findInstrument(input.instrumentId);
    if (!instrument) {
      throw new TradeBridgeError({
        code: 'NOT_FOUND',
        message: 'The selected instrument was not found.',
      });
    }
    const account = findAccount(input.accountId);
    if (input.accountId && !account) {
      throw new TradeBridgeError({
        code: 'NOT_FOUND',
        message: 'The selected account was not found.',
      });
    }
    if (input.setupTypeId) {
      const setupType = findSetupType(input.setupTypeId);
      if (!setupType) {
        throw new TradeBridgeError({
          code: 'NOT_FOUND',
          message: 'The selected setup type was not found.',
        });
      }
      if (!setupType.isActive && input.setupTypeId !== existing?.setupTypeId) {
        throw new TradeBridgeError({
          code: 'VALIDATION_FAILED',
          message: 'The selected setup type is archived.',
          fieldErrors: { setupTypeId: 'Select an active setup type.' },
        });
      }
    }
    const instrumentSpec = toSpec(instrument);
    const aggregate = computePositionAggregate({
      side: input.side,
      executions: input.legs.map((leg) => ({
        id: leg.id,
        executionType: leg.executionType,
        side: leg.side,
        quantityMicros: leg.quantityMicros,
        priceMicros: leg.priceMicros,
        occurredAtUtc: leg.occurredAtUtc,
        commissionMicros: leg.commissionMicros ?? null,
        feeMicros: leg.feeMicros ?? null,
        isCanonical: true,
      })),
      positionCommissionMicros: input.commissionMicros,
      positionFeeMicros: input.feeMicros,
      positionSwapMicros: input.swapMicros,
      initialStopPriceMicros: input.initialStopPriceMicros,
      spec: instrumentSpec,
    });
    if (aggregate.errors.length > 0) {
      throw new TradeBridgeError({
        code: 'VALIDATION_FAILED',
        message: aggregate.errors[0]!.message,
        fieldErrors: { legs: aggregate.errors[0]!.message },
      });
    }
    if (
      instrumentSpec &&
      input.initialStopPriceMicros !== null &&
      input.initialStopPriceMicros % instrumentSpec.tickSizeMicros !== 0
    ) {
      throw new TradeBridgeError({
        code: 'VALIDATION_FAILED',
        message: 'Stop price is not aligned to the instrument tick size.',
        fieldErrors: { initialStopPriceMicros: 'Stop price is off the instrument tick grid.' },
      });
    }

    const id = existing?.id ?? uuidv7();
    const setupId = existing?.setupId ?? uuidv7();
    const now = NOW();
    const executions: ExecutionRecord[] = input.legs.map((leg) => ({
      id: leg.id ?? uuidv7(),
      positionId: id,
      executionType: leg.executionType,
      side: leg.side,
      quantityMicros: leg.quantityMicros,
      priceMicros: leg.priceMicros,
      occurredAtUtc: leg.occurredAtUtc,
      commissionMicros: leg.commissionMicros ?? null,
      feeMicros: leg.feeMicros ?? null,
      swapMicros: null,
      externalOrderId: leg.externalOrderId ?? null,
      externalDealId: leg.externalDealId ?? null,
      notes: leg.notes ?? null,
      isCanonical: true,
      source: existing?.source ?? options.source ?? 'manual',
    }));
    const context: TradeContextRecord | null = input.context
      ? {
          id: existing?.context?.id ?? uuidv7(),
          setupId,
          positionId: id,
          ...input.context,
        }
      : null;
    const review: TradeReviewRecord | null = input.review
      ? {
          id: existing?.review?.id ?? uuidv7(),
          setupId,
          positionId: id,
          reviewedAtUtc: now,
          executionScore: input.review.executionScore,
          ruleAdherence: input.review.ruleAdherence,
          setupQualityScore: input.review.setupQualityScore,
          contextAccuracyScore: input.review.contextAccuracyScore,
          exitReason: input.review.exitReason,
          decisiveEvidence: input.review.decisiveEvidence,
          whatHappened: input.review.whatHappened,
          lessonLearned: input.review.lessonLearned,
          qualityClass: qualityClassFromAdherence(input.review.ruleAdherence),
          reviewNotes: input.review.reviewNotes,
          whatWentWell: input.review.whatWentWell,
          whatToImprove: input.review.whatToImprove,
        }
      : null;

    const row: TradeListRow = {
      id,
      tradingDayId: existing?.tradingDayId ?? uuidv7(),
      setupId,
      tradingDate: input.tradingDate,
      sessionName: input.sessionName,
      openedAtUtc: aggregate.openedAtUtc,
      closedAtUtc: aggregate.closedAtUtc,
      instrumentId: input.instrumentId,
      instrumentSymbol: instrument.symbol,
      instrumentDisplayName: instrument.displayName,
      assetClass: instrument.assetClass,
      marketVenue: instrument.marketVenue,
      accountId: input.accountId,
      accountAlias: account?.accountAlias ?? null,
      side: input.side,
      setupTypeId: input.setupTypeId,
      setupTypeNameEn: findSetupType(input.setupTypeId)?.nameEn ?? null,
      setupTypeNameFa: findSetupType(input.setupTypeId)?.nameFa ?? null,
      entryLocation: input.entryLocation,
      marketCondition: input.marketCondition,
      quantityOpenedMicros: aggregate.quantityOpenedMicros,
      quantityClosedMicros: aggregate.quantityClosedMicros,
      averageEntryPriceMicros: aggregate.averageEntryPriceMicros,
      averageExitPriceMicros: aggregate.averageExitPriceMicros,
      initialStopPriceMicros: input.initialStopPriceMicros,
      initialRiskMicros: aggregate.initialRiskMicros,
      grossPnlMicros: aggregate.grossPnlMicros,
      commissionMicros: aggregate.commissionMicros,
      feeMicros: aggregate.feeMicros,
      netPnlMicros: aggregate.netPnlMicros,
      realizedR: aggregate.realizedR,
      currency: instrument.currency,
      status: aggregate.status,
      isDemo: existing?.isDemo ?? Boolean(options.isDemo),
      archived: existing?.archived ?? false,
      source: existing?.source ?? options.source ?? 'manual',
      externalPositionId: input.externalPositionId,
      executionScore: input.review?.executionScore ?? null,
      ruleAdherence: input.review?.ruleAdherence ?? 'unknown',
      hasContext: context !== null,
      hasReview: review !== null,
      updatedAtUtc: now,
    };

    return {
      ...row,
      setup: {
        id: setupId,
        setupTypeId: input.setupTypeId,
        directionThesis: input.side,
        entryLocation: input.entryLocation,
        contextQuality: input.contextQuality,
        marketCondition: input.marketCondition,
        thesisText: input.thesisText,
        invalidationText: input.invalidationText,
        plannedEntryPriceMicros: input.plannedEntryPriceMicros,
        plannedStopPriceMicros: input.plannedStopPriceMicros,
        plannedRiskMicros: null,
        status: aggregate.status === 'closed' && review ? 'reviewed' : 'active',
      },
      executions,
      deals: [],
      context,
      review,
      createdAtUtc: existing?.createdAtUtc ?? now,
    };
  };

  const listTrades = (filter: TradeListFilter = {}): TradeListResult => {
    const rows = [...positions.values()]
      .filter((entry) => {
        if (filter.archived === 'only') return entry.archived;
        if (filter.archived === 'include') return true;
        return !entry.archived;
      })
      .map((entry) => entry.detail)
      .filter((row) => {
        if (filter.demo === 'only' && !row.isDemo) return false;
        if (filter.demo !== 'include' && filter.demo !== 'only' && row.isDemo) return false;
        if (filter.accountId && row.accountId !== filter.accountId) return false;
        if (filter.instrumentId && row.instrumentId !== filter.instrumentId) return false;
        if (filter.assetClass && row.assetClass !== filter.assetClass) return false;
        if (filter.source && row.source !== filter.source) return false;
        if (filter.setupTypeId && row.setupTypeId !== filter.setupTypeId) return false;
        if (filter.fromDate && row.tradingDate < filter.fromDate) return false;
        if (filter.toDate && row.tradingDate > filter.toDate) return false;
        if (filter.status === 'open' && !['open', 'partially_closed'].includes(row.status)) {
          return false;
        }
        if (
          filter.status &&
          filter.status !== 'all' &&
          filter.status !== 'open' &&
          row.status !== filter.status
        ) {
          return false;
        }
        if (filter.result === 'win' && !(row.status === 'closed' && (row.netPnlMicros ?? 0) > 0)) {
          return false;
        }
        if (filter.result === 'loss' && !(row.status === 'closed' && (row.netPnlMicros ?? 0) < 0)) {
          return false;
        }
        if (filter.result === 'breakeven' && !(row.status === 'closed' && row.netPnlMicros === 0)) {
          return false;
        }
        if (filter.result === 'open' && !['open', 'partially_closed'].includes(row.status)) {
          return false;
        }
        if (
          filter.result === 'unknown' &&
          !(row.status === 'closed' && row.netPnlMicros === null)
        ) {
          return false;
        }
        if (filter.search) {
          const needle = filter.search.toLowerCase();
          const haystack = [
            row.instrumentSymbol,
            row.instrumentDisplayName,
            row.accountAlias ?? '',
            row.setupTypeNameEn ?? '',
            row.setupTypeNameFa ?? '',
            row.entryLocation ?? '',
            row.marketCondition ?? '',
            row.externalPositionId ?? '',
            row.id,
            row.review?.reviewNotes ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(needle)) return false;
        }
        return true;
      });

    const demoCount = [...positions.values()].filter(
      (entry) => !entry.archived && entry.detail.isDemo,
    ).length;
    return { rows, total: rows.length, demoCount, limit: 500 };
  };

  const sortRows = (
    rows: TradeListRow[],
    sort: { field: string; direction: 'asc' | 'desc' } | undefined,
  ): TradeListRow[] => {
    const field = sort?.field ?? 'openedAt';
    const direction = sort?.direction === 'asc' ? 1 : -1;
    const value = (row: TradeListRow): string | number => {
      if (field === 'tradingDate') return row.tradingDate;
      if (field === 'netPnl') return row.netPnlMicros ?? Number.NEGATIVE_INFINITY;
      if (field === 'instrument') return row.instrumentSymbol;
      if (field === 'status') return row.status;
      if (field === 'updatedAt') return row.updatedAtUtc;
      return row.openedAtUtc ?? '';
    };
    return [...rows].sort((left, right) => {
      const a = value(left);
      const b = value(right);
      if (a === b) return 0;
      const comparison =
        typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
      return comparison > 0 ? direction : -direction;
    });
  };

  const trades: TradeBridge = {
    options: async () => ({
      options: {
        accounts: accounts.filter((account) => !account.isDemo),
        instruments: instruments.filter((instrument) => instrument.isActive),
        setupTypes: setupTypes.filter((setupType) => setupType.isActive),
        sessions,
        currencies: ['USD'],
      },
      demo: demoStatus(),
    }),
    list: async (query) => {
      const payload = parseOrThrow(
        tradeListQuerySchema,
        query ?? {},
        'The trade filter is invalid.',
      );
      const result = listTrades(payload.filter);
      return { ...result, rows: sortRows(result.rows, payload.sort) };
    },
    get: async (id) => {
      const entry = positions.get(id);
      if (!entry)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The trade was not found.' });
      return entry.detail;
    },
    create: async (input) => {
      const payload = parseOrThrow(tradeInputSchema, input, 'The trade details are invalid.');
      const detail = buildDetail(payload, null, { source: 'manual' });
      positions.set(detail.id, { detail, archived: false });
      return detail;
    },
    update: async (id, input) => {
      const entry = positions.get(id);
      if (!entry)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The trade was not found.' });
      if (entry.archived) {
        throw new TradeBridgeError({
          code: 'POSITION_ARCHIVED',
          message: 'Restore this archived trade before editing it.',
        });
      }
      const payload = parseOrThrow(tradeInputSchema, input, 'The trade details are invalid.');
      if (payload.instrumentId !== entry.detail.instrumentId) {
        throw new TradeBridgeError({
          code: 'IMMUTABLE_FIELD',
          message: 'The instrument of an existing position cannot be changed.',
        });
      }
      if (payload.side !== entry.detail.side) {
        throw new TradeBridgeError({
          code: 'IMMUTABLE_FIELD',
          message: 'The side of an existing position cannot be changed.',
        });
      }
      const detail = buildDetail(payload, entry.detail);
      entry.detail = detail;
      return detail;
    },
    archive: async (id) => {
      const entry = positions.get(id);
      if (!entry)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The trade was not found.' });
      entry.archived = true;
      entry.detail = { ...entry.detail, archived: true };
      return entry.detail;
    },
    restore: async (id) => {
      const entry = positions.get(id);
      if (!entry)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The trade was not found.' });
      entry.archived = false;
      entry.detail = { ...entry.detail, archived: false };
      return entry.detail;
    },
    seedDemo: async () => {
      if (demoStatus().demoPositions > 0) return demoStatus();
      const demoAccount: AccountRecord = {
        id: DEMO_ACCOUNT_ID,
        displayName: 'Demo account (synthetic)',
        broker: null,
        server: null,
        platform: 'manual',
        environment: 'demo',
        accountAlias: 'demo-seed',
        baseCurrency: 'USD',
        startingBalanceMicros: 0,
        isActive: true,
        isDemo: true,
        createdAtUtc: NOW(),
        updatedAtUtc: NOW(),
      };
      if (!accounts.some((account) => account.id === DEMO_ACCOUNT_ID)) accounts.push(demoAccount);
      for (const demo of buildDemoTrades(DEMO_ACCOUNT_ID, ES_ID)) {
        const detail = buildDetail(demo, null, { isDemo: true, source: 'demo' });
        positions.set(detail.id, { detail, archived: false });
      }
      return demoStatus();
    },
    removeDemo: async () => {
      for (const [id, entry] of [...positions.entries()]) {
        if (entry.detail.isDemo) positions.delete(id);
      }
      const index = accounts.findIndex((account) => account.isDemo);
      if (index >= 0) accounts.splice(index, 1);
      return demoStatus();
    },
  };

  const accountsBridge: AccountBridge = {
    list: async () => [...accounts],
    create: async (input) => {
      const payload = parseOrThrow<AccountInputPayload>(
        accountInputSchema,
        input,
        'The account details are invalid.',
      );
      if (accounts.some((account) => account.accountAlias === payload.accountAlias)) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_ACCOUNT_ALIAS',
          message: 'An account with this alias already exists.',
          fieldErrors: { accountAlias: 'This account alias is already in use.' },
        });
      }
      const record: AccountRecord = {
        id: uuidv7(),
        displayName: payload.displayName,
        broker: payload.broker ?? null,
        server: payload.server ?? null,
        platform: payload.platform ?? 'manual',
        environment: payload.environment ?? 'unknown',
        accountAlias: payload.accountAlias,
        baseCurrency: payload.baseCurrency,
        startingBalanceMicros: payload.startingBalanceMicros ?? 0,
        isActive: payload.isActive !== false,
        isDemo: payload.isDemo ?? false,
        createdAtUtc: NOW(),
        updatedAtUtc: NOW(),
      };
      accounts.push(record);
      return record;
    },
    update: async (id, input) => {
      const payload = parseOrThrow<AccountInputPayload>(
        accountInputSchema,
        input,
        'The account details are invalid.',
      );
      const index = accounts.findIndex((account) => account.id === id);
      if (index < 0)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The account was not found.' });
      if (
        accounts.some(
          (account) => account.id !== id && account.accountAlias === payload.accountAlias,
        )
      ) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_ACCOUNT_ALIAS',
          message: 'An account with this alias already exists.',
          fieldErrors: { accountAlias: 'This account alias is already in use.' },
        });
      }
      const existing = accounts[index]!;
      const updated: AccountRecord = {
        ...existing,
        displayName: payload.displayName,
        broker: payload.broker ?? null,
        server: payload.server ?? null,
        platform: payload.platform ?? 'manual',
        environment: payload.environment ?? 'unknown',
        accountAlias: payload.accountAlias,
        baseCurrency: payload.baseCurrency,
        startingBalanceMicros: payload.startingBalanceMicros ?? 0,
        isActive: payload.isActive !== false,
        isDemo: payload.isDemo ?? existing.isDemo,
        updatedAtUtc: NOW(),
      };
      accounts[index] = updated;
      return updated;
    },
    archive: async (id) => {
      const index = accounts.findIndex((account) => account.id === id);
      if (index < 0)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The account was not found.' });
      const [removed] = accounts.splice(index, 1);
      return removed!;
    },
  };

  const instrumentsBridge: InstrumentBridge = {
    list: async () => [...instruments],
    create: async (input) => {
      const payload = parseOrThrow<InstrumentInputPayload>(
        instrumentInputSchema,
        input,
        'The instrument details are invalid.',
      );
      if (
        instruments.some(
          (instrument) =>
            instrument.symbol === payload.symbol &&
            instrument.marketVenue === payload.marketVenue &&
            instrument.assetClass === payload.assetClass,
        )
      ) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_INSTRUMENT',
          message: 'This instrument already exists for the selected venue and asset class.',
        });
      }
      const record: InstrumentRecord = {
        id: uuidv7(),
        symbol: payload.symbol,
        displayName: payload.displayName,
        assetClass: payload.assetClass,
        marketVenue: payload.marketVenue,
        currency: payload.currency,
        quantityUnit: payload.quantityUnit ?? 'contract',
        isActive: true,
        spec: {
          id: uuidv7(),
          tickSizeMicros: payload.spec.tickSizeMicros,
          tickValueMicros: payload.spec.tickValueMicros,
          pointValueMicros:
            payload.spec.pointValueMicros ??
            Math.round((payload.spec.tickValueMicros / payload.spec.tickSizeMicros) * 1_000_000),
          contractMultiplierMicros: payload.spec.contractMultiplierMicros,
          minQuantityMicros: payload.spec.minQuantityMicros ?? 1_000_000,
          quantityStepMicros: payload.spec.quantityStepMicros ?? 1_000_000,
          maxQuantityMicros: payload.spec.maxQuantityMicros ?? null,
          validFromUtc: NOW(),
          validToUtc: null,
          source: 'manual',
          notes: payload.spec.notes ?? null,
        },
        createdAtUtc: NOW(),
        updatedAtUtc: NOW(),
      };
      instruments.push(record);
      return record;
    },
    update: async (id, input) => {
      const payload = parseOrThrow<InstrumentInputPayload>(
        instrumentInputSchema,
        input,
        'The instrument details are invalid.',
      );
      const index = instruments.findIndex((instrument) => instrument.id === id);
      if (index < 0) {
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The instrument was not found.' });
      }
      const updated: InstrumentRecord = {
        ...instruments[index]!,
        symbol: payload.symbol,
        displayName: payload.displayName,
        assetClass: payload.assetClass,
        marketVenue: payload.marketVenue,
        currency: payload.currency,
        quantityUnit: payload.quantityUnit ?? 'contract',
        updatedAtUtc: NOW(),
      };
      instruments[index] = updated;
      return updated;
    },
    versionSpec: async (id, input) => {
      const payload = parseOrThrow<InstrumentInputPayload['spec']>(
        instrumentSpecInputSchema,
        input,
        'The contract specification is invalid.',
      );
      const index = instruments.findIndex((instrument) => instrument.id === id);
      if (index < 0) {
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The instrument was not found.' });
      }
      const existing = instruments[index]!;
      const updated: InstrumentRecord = {
        ...existing,
        spec: {
          id: uuidv7(),
          tickSizeMicros: payload.tickSizeMicros,
          tickValueMicros: payload.tickValueMicros,
          pointValueMicros:
            payload.pointValueMicros ??
            Math.round((payload.tickValueMicros / payload.tickSizeMicros) * 1_000_000),
          contractMultiplierMicros: payload.contractMultiplierMicros,
          minQuantityMicros: payload.minQuantityMicros ?? 1_000_000,
          quantityStepMicros: payload.quantityStepMicros ?? 1_000_000,
          maxQuantityMicros: payload.maxQuantityMicros ?? null,
          validFromUtc: NOW(),
          validToUtc: null,
          source: 'manual',
          notes: payload.notes ?? null,
        },
        updatedAtUtc: NOW(),
      };
      instruments[index] = updated;
      return updated;
    },
    archive: async (id) => {
      const index = instruments.findIndex((instrument) => instrument.id === id);
      if (index < 0) {
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The instrument was not found.' });
      }
      const [removed] = instruments.splice(index, 1);
      return removed!;
    },
  };

  const setupTypesBridge: SetupTypeBridge = {
    list: async () => [...setupTypes],
    create: async (input) => {
      const payload = parseOrThrow<SetupTypeInputPayload>(
        setupTypeInputSchema,
        input,
        'The setup type details are invalid.',
      );
      if (setupTypes.some((setupType) => setupType.nameEn === payload.nameEn)) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_SETUP_TYPE',
          message: 'A setup type with this English name already exists.',
        });
      }
      const record: SetupTypeRecord = {
        id: uuidv7(),
        nameEn: payload.nameEn,
        nameFa: payload.nameFa,
        descriptionEn: payload.descriptionEn ?? null,
        descriptionFa: payload.descriptionFa ?? null,
        isSystem: false,
        isActive: true,
        sortOrder: setupTypes.length + 1,
      };
      setupTypes = [...setupTypes, record];
      return record;
    },
    update: async (id, input) => {
      const payload = parseOrThrow<SetupTypeInputPayload>(
        setupTypeInputSchema,
        input,
        'The setup type details are invalid.',
      );
      const index = setupTypes.findIndex((setupType) => setupType.id === id);
      if (index < 0) {
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The setup type was not found.' });
      }
      const existing = setupTypes[index]!;
      if (existing.isSystem) {
        throw new TradeBridgeError({
          code: 'IMMUTABLE_FIELD',
          message: 'System setup types are protected and cannot be edited or archived.',
        });
      }
      if (
        setupTypes.some((setupType) => setupType.id !== id && setupType.nameEn === payload.nameEn)
      ) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_SETUP_TYPE',
          message: 'A setup type with this English name already exists.',
          fieldErrors: { nameEn: 'This setup type already exists.' },
        });
      }
      const updated: SetupTypeRecord = {
        ...existing,
        nameEn: payload.nameEn,
        nameFa: payload.nameFa,
        descriptionEn:
          payload.descriptionEn === undefined ? existing.descriptionEn : payload.descriptionEn,
        descriptionFa:
          payload.descriptionFa === undefined ? existing.descriptionFa : payload.descriptionFa,
      };
      setupTypes[index] = updated;
      return updated;
    },
    archive: async (id) => {
      const index = setupTypes.findIndex((setupType) => setupType.id === id);
      if (index < 0) {
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The setup type was not found.' });
      }
      const existing = setupTypes[index]!;
      if (existing.isSystem) {
        throw new TradeBridgeError({
          code: 'IMMUTABLE_FIELD',
          message: 'System setup types are protected and cannot be edited or archived.',
        });
      }
      const archived: SetupTypeRecord = { ...existing, isActive: false };
      setupTypes[index] = archived;
      return archived;
    },
  };

  return {
    trades,
    accounts: accountsBridge,
    instruments: instrumentsBridge,
    setupTypes: setupTypesBridge,
    positions,
    accountRecords: accounts,
    instrumentRecords: instruments,
    // Read through the live binding so catalogues created after startup are visible.
    get setupTypeRecords() {
      return setupTypes;
    },
    sessionRecords: sessions,
  };
}
