import { CATALOG_TERM_SEEDS } from '@shared/catalog-seed';
import type {
  CatalogTermInputPayload,
  DailyPlanInputPayload,
  DailyPlanListQueryPayload,
  PlanIdentityPayload,
  SessionInputPayload,
} from '@shared/preparation-schemas';
import {
  catalogTermInputSchema,
  dailyPlanInputSchema,
  dailyPlanListQuerySchema,
  formatZodIssues,
  planIdentitySchema,
  sessionInputSchema,
} from '@shared/preparation-schemas';
import type {
  CatalogTermRecord,
  DailyPlanRecord,
  DailyPlanSummary,
  PreparationOptions,
} from '@shared/preparation-types';
import type { CatalogueBridge, PreparationBridge } from '@shared/preparation-ipc';
import { TradeBridgeError, type AccountBridge, type InstrumentBridge } from '@shared/trade-ipc';
import type { SessionDefinitionRecord } from '@shared/trade-types';
import { uuidv7 } from '@domain/trading/uuid';

const NOW = () => new Date().toISOString();

function parseOrThrow<T>(
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T; error?: unknown } },
  value: unknown,
  message: string,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success || !parsed.data) {
    throw new TradeBridgeError({
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: formatZodIssues(parsed.error as Parameters<typeof formatZodIssues>[0]),
    });
  }
  return parsed.data;
}

function seedTerms(): CatalogTermRecord[] {
  return CATALOG_TERM_SEEDS.map((seed) => ({
    id: uuidv7(),
    catalogKey: seed.catalogKey,
    code: seed.code,
    labelEn: seed.labelEn,
    labelFa: seed.labelFa,
    descriptionEn: null,
    descriptionFa: null,
    isSystem: true,
    isActive: true,
    sortOrder: seed.sortOrder,
  }));
}

function seedSessions(): SessionDefinitionRecord[] {
  return [
    { name: 'New York Open', timezone: 'America/New_York' },
    { name: 'Early New York', timezone: 'America/New_York' },
    { name: 'London', timezone: 'Europe/London' },
  ].map((session, index) => ({
    id: uuidv7(),
    name: session.name,
    timezone: session.timezone,
    startLocalTime: null,
    endLocalTime: null,
    isActive: true,
    sortOrder: index + 1,
  }));
}

export interface PreviewPreparationReference {
  accounts: AccountBridge;
  instruments: InstrumentBridge;
}

export interface PreviewPreparationStore {
  preparation: PreparationBridge;
  catalogue: CatalogueBridge;
}

export function createPreviewPreparationStore(
  reference: PreviewPreparationReference,
): PreviewPreparationStore {
  let terms = seedTerms();
  let sessions = seedSessions();
  const plans = new Map<string, DailyPlanRecord>();

  const toRecord = (
    payload: DailyPlanInputPayload,
    base: DailyPlanRecord | null,
    symbol: string,
    displayName: string,
    accountAlias: string | null,
    sessionDefinitionId: string | null,
  ): DailyPlanRecord => {
    const timestamp = NOW();
    return {
      id: base?.id ?? uuidv7(),
      tradingDate: payload.tradingDate,
      sessionName: payload.sessionName,
      sessionDefinitionId,
      accountId: payload.accountId,
      accountAlias,
      instrumentId: payload.instrumentId,
      instrumentSymbol: symbol,
      instrumentDisplayName: displayName,
      marketBias: payload.marketBias,
      dailyStructure: payload.dailyStructure,
      marketCondition: payload.marketCondition,
      p2P3Context: payload.p2P3Context,
      dailyVwapContext: payload.dailyVwapContext,
      previousWeekVwapContext: payload.previousWeekVwapContext,
      importantHighLow: payload.importantHighLow,
      auctionLevels: payload.auctionLevels,
      newsRisk: payload.newsRisk,
      newsNotes: payload.newsNotes,
      scenarioNotes: payload.scenarioNotes,
      invalidationNotes: payload.invalidationNotes,
      planNotes: payload.planNotes,
      dailyRiskLimitMicros: payload.dailyRiskLimitMicros,
      maxPlannedTrades: payload.maxPlannedTrades,
      riskPerTradeMicros: payload.riskPerTradeMicros,
      maxContractsMicros: payload.maxContractsMicros,
      checklist: payload.checklist,
      status: payload.status,
      isDemo: false,
      createdAtUtc: base?.createdAtUtc ?? timestamp,
      updatedAtUtc: timestamp,
      linkedTrades: base?.linkedTrades ?? [],
    };
  };

  const findByIdentity = (query: PlanIdentityPayload): DailyPlanRecord | null => {
    for (const plan of plans.values()) {
      if (
        plan.tradingDate === query.tradingDate &&
        plan.sessionName === query.sessionName &&
        plan.instrumentId === query.instrumentId &&
        plan.accountId === query.accountId
      ) {
        return plan;
      }
    }
    return null;
  };

  const preparation: PreparationBridge = {
    options: async (): Promise<PreparationOptions> => {
      const [accounts, instruments] = await Promise.all([
        reference.accounts.list(),
        reference.instruments.list(),
      ]);
      const activeAccounts = accounts.filter((account) => !account.isDemo && account.isActive);
      const activeInstruments = instruments.filter((instrument) => instrument.isActive);
      return {
        accounts,
        instruments,
        sessions,
        terms,
        defaults: {
          instrumentId: activeInstruments[0]?.id ?? '',
          sessionName:
            sessions.find((session) => session.name === 'New York Open')?.name ??
            sessions[0]?.name ??
            'New York Open',
          accountId: activeAccounts[0]?.id ?? null,
        },
      };
    },
    find: async (query) =>
      findByIdentity(parseOrThrow(planIdentitySchema, query, 'Invalid plan identity.')),
    get: async (id) => {
      const plan = plans.get(id);
      if (!plan) throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'Plan not found.' });
      return plan;
    },
    list: async (query: DailyPlanListQueryPayload) => {
      const parsed = parseOrThrow(dailyPlanListQuerySchema, query ?? {}, 'Invalid plan filter.');
      const limit = Math.min(Math.max(parsed.limit ?? 20, 1), 500);
      return [...plans.values()]
        .filter((plan) => (parsed.includeDemo ? true : !plan.isDemo))
        .filter((plan) => (parsed.fromDate ? plan.tradingDate >= parsed.fromDate : true))
        .filter((plan) => (parsed.toDate ? plan.tradingDate <= parsed.toDate : true))
        .filter((plan) => (parsed.instrumentId ? plan.instrumentId === parsed.instrumentId : true))
        .filter((plan) =>
          parsed.status && parsed.status !== 'all' ? plan.status === parsed.status : true,
        )
        .sort((left, right) => right.tradingDate.localeCompare(left.tradingDate))
        .slice(0, limit)
        .map<DailyPlanSummary>((plan) => ({
          id: plan.id,
          tradingDate: plan.tradingDate,
          sessionName: plan.sessionName,
          instrumentId: plan.instrumentId,
          instrumentSymbol: plan.instrumentSymbol,
          accountId: plan.accountId,
          accountAlias: plan.accountAlias,
          status: plan.status,
          marketBias: plan.marketBias,
          marketCondition: plan.marketCondition,
          updatedAtUtc: plan.updatedAtUtc,
          linkedTradeCount: plan.linkedTrades.filter((trade) => !trade.archived).length,
        }));
    },
    save: async (input) => {
      const payload = parseOrThrow(dailyPlanInputSchema, input, 'The daily plan is invalid.');
      const instruments = await reference.instruments.list();
      const accounts = await reference.accounts.list();
      const instrument = instruments.find((item) => item.id === payload.instrumentId);
      if (!instrument) {
        throw new TradeBridgeError({
          code: 'NOT_FOUND',
          message: 'The selected instrument was not found.',
        });
      }
      const account = payload.accountId
        ? (accounts.find((item) => item.id === payload.accountId) ?? null)
        : null;
      if (payload.accountId && !account) {
        throw new TradeBridgeError({
          code: 'NOT_FOUND',
          message: 'The selected account was not found.',
        });
      }
      const session = sessions.find((item) => item.name === payload.sessionName) ?? null;
      if (payload.id) {
        const existing = plans.get(payload.id);
        if (!existing) {
          throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'Plan not found.' });
        }
        if (
          existing.tradingDate !== payload.tradingDate ||
          existing.sessionName !== payload.sessionName ||
          existing.instrumentId !== payload.instrumentId ||
          existing.accountId !== payload.accountId
        ) {
          throw new TradeBridgeError({
            code: 'IMMUTABLE_FIELD',
            message: 'The plan identity cannot be changed. Create a new plan instead.',
          });
        }
        const updated = toRecord(
          payload,
          existing,
          instrument.symbol,
          instrument.displayName,
          account?.accountAlias ?? null,
          session?.id ?? null,
        );
        plans.set(updated.id, updated);
        return updated;
      }
      if (findByIdentity(payload)) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_DAY',
          message: 'A plan already exists for this identity.',
        });
      }
      const created = toRecord(
        payload,
        null,
        instrument.symbol,
        instrument.displayName,
        account?.accountAlias ?? null,
        session?.id ?? null,
      );
      plans.set(created.id, created);
      return created;
    },
  };

  const catalogue: CatalogueBridge = {
    terms: async () => [...terms],
    createTerm: async (input: CatalogTermInputPayload) => {
      const payload = parseOrThrow(catalogTermInputSchema, input, 'The catalogue term is invalid.');
      const code =
        payload.code ??
        payload.labelEn
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 60);
      if (terms.some((term) => term.catalogKey === payload.catalogKey && term.code === code)) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_CATALOG_TERM',
          message: 'This catalogue code already exists.',
        });
      }
      const created: CatalogTermRecord = {
        id: uuidv7(),
        catalogKey: payload.catalogKey,
        code,
        labelEn: payload.labelEn,
        labelFa: payload.labelFa,
        descriptionEn: payload.descriptionEn ?? null,
        descriptionFa: payload.descriptionFa ?? null,
        isSystem: false,
        isActive: true,
        sortOrder: terms.filter((term) => term.catalogKey === payload.catalogKey).length + 1,
      };
      terms = [...terms, created];
      return created;
    },
    archiveTerm: async (id) => {
      const term = terms.find((item) => item.id === id);
      if (!term) throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'Term not found.' });
      terms = terms.map((item) => (item.id === id ? { ...item, isActive: false } : item));
      return { ...term, isActive: false };
    },
    sessions: async () => [...sessions],
    createSession: async (input: SessionInputPayload) => {
      const payload = parseOrThrow(sessionInputSchema, input, 'The session is invalid.');
      if (sessions.some((session) => session.name === payload.name)) {
        throw new TradeBridgeError({
          code: 'DUPLICATE_SESSION',
          message: 'This session name already exists.',
        });
      }
      const created: SessionDefinitionRecord = {
        id: uuidv7(),
        name: payload.name,
        timezone: payload.timezone,
        startLocalTime: payload.startLocalTime ?? null,
        endLocalTime: payload.endLocalTime ?? null,
        isActive: true,
        sortOrder: sessions.length + 1,
      };
      sessions = [...sessions, created];
      return created;
    },
    archiveSession: async (id) => {
      const session = sessions.find((item) => item.id === id);
      if (!session)
        throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'Session not found.' });
      sessions = sessions.map((item) => (item.id === id ? { ...item, isActive: false } : item));
      return { ...session, isActive: false };
    },
  };

  return { preparation, catalogue };
}
