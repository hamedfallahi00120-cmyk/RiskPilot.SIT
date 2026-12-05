import { levelZoneError, serializeChecklist, serializeLevels } from '@domain/preparation/plan';
import type { DailyPlanInputPayload, DailyPlanListQueryPayload } from '@shared/preparation-schemas';
import {
  dailyPlanInputSchema,
  dailyPlanListQuerySchema,
  formatZodIssues,
  planIdentitySchema,
} from '@shared/preparation-schemas';
import type {
  DailyPlanRecord,
  DailyPlanSummary,
  PreparationOptions,
} from '@shared/preparation-types';
import type { JournalDatabase } from '../db/connection';
import type { AccountRepository } from '../repositories/account-repository';
import type { AuditRepository } from '../repositories/audit-repository';
import type { CatalogTermRepository } from '../repositories/catalog-term-repository';
import type { DailyPlanRepository, PlanWriteFields } from '../repositories/daily-plan-repository';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import type { SessionRepository } from '../repositories/session-repository';
import { ServiceError, mapConstraintError } from './service-errors';

export interface DailyPlanServiceDeps {
  db: JournalDatabase;
  plans: DailyPlanRepository;
  instruments: InstrumentRepository;
  accounts: AccountRepository;
  sessions: SessionRepository;
  terms: CatalogTermRepository;
  audit: AuditRepository;
}

function parsePlanInput(input: unknown): DailyPlanInputPayload {
  const parsed = dailyPlanInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The daily plan is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function parseIdentity(input: unknown): {
  tradingDate: string;
  sessionName: string;
  accountId: string | null;
  instrumentId: string;
} {
  const parsed = planIdentitySchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The plan identity is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function parseListQuery(input: unknown): DailyPlanListQueryPayload {
  const parsed = dailyPlanListQuerySchema.safeParse(input ?? {});
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The plan filter is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function auditSnapshot(plan: DailyPlanRecord): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { ...plan };
  delete snapshot.linkedTrades;
  return snapshot;
}

export class DailyPlanService {
  constructor(private readonly deps: DailyPlanServiceDeps) {}

  options(): PreparationOptions {
    const accounts = this.deps.accounts.list({ includeDemo: true, includeInactive: true });
    const instruments = this.deps.instruments.list({ includeInactive: true });
    const sessions = this.deps.sessions.list();
    const terms = this.deps.terms.list({ includeInactive: true });
    const activeAccounts = accounts.filter((account) => account.isActive && !account.isDemo);
    const activeInstruments = instruments.filter((instrument) => instrument.isActive);
    const preferredSession =
      sessions.find((session) => session.name === 'New York Open') ?? sessions[0] ?? null;
    return {
      accounts,
      instruments,
      sessions,
      terms,
      defaults: {
        instrumentId: activeInstruments[0]?.id ?? '',
        sessionName: preferredSession?.name ?? 'New York Open',
        accountId: activeAccounts[0]?.id ?? null,
      },
    };
  }

  find(query: unknown): DailyPlanRecord | null {
    return this.deps.plans.findByIdentity(parseIdentity(query));
  }

  get(id: string): DailyPlanRecord {
    const plan = this.deps.plans.getById(id);
    if (!plan) throw new ServiceError('NOT_FOUND', 'The daily plan was not found.');
    return plan;
  }

  list(query: unknown): DailyPlanSummary[] {
    return this.deps.plans.list(parseListQuery(query));
  }

  save(input: unknown): DailyPlanRecord {
    const payload = parsePlanInput(input);
    const zoneError =
      levelZoneError(payload.importantHighLow) ?? levelZoneError(payload.auctionLevels);
    if (zoneError) {
      throw new ServiceError('VALIDATION_FAILED', zoneError, {
        importantHighLow: zoneError,
      });
    }
    const existingPlan = payload.id ? this.deps.plans.getById(payload.id) : null;
    if (payload.id && !existingPlan) {
      throw new ServiceError('NOT_FOUND', 'The daily plan was not found.');
    }
    const keepsInstrument = existingPlan?.instrumentId === payload.instrumentId;
    const instrument = this.deps.instruments.get(payload.instrumentId);
    if (!instrument && !keepsInstrument) {
      throw new ServiceError('NOT_FOUND', 'The selected instrument was not found.', {
        instrumentId: 'Select an active instrument.',
      });
    }
    if (payload.accountId) {
      const account = this.deps.accounts.get(payload.accountId);
      const keepsAccount = existingPlan?.accountId === payload.accountId;
      if (!account && !keepsAccount) {
        throw new ServiceError('NOT_FOUND', 'The selected account was not found.', {
          accountId: 'Select an active account.',
        });
      }
      if (account?.isDemo && !keepsAccount) {
        throw new ServiceError('VALIDATION_FAILED', 'Select a non-demo account.', {
          accountId: 'Demo accounts cannot be used for a real daily plan.',
        });
      }
    }
    const session = this.deps.sessions.findByName(payload.sessionName);
    const writeFields: PlanWriteFields = {
      tradingDate: payload.tradingDate,
      sessionName: payload.sessionName,
      sessionDefinitionId: session?.id ?? null,
      accountId: payload.accountId,
      instrumentId: payload.instrumentId,
      marketBias: payload.marketBias,
      dailyStructure: payload.dailyStructure,
      marketCondition: payload.marketCondition,
      p2P3Context: payload.p2P3Context,
      dailyVwapContext: payload.dailyVwapContext,
      previousWeekVwapContext: payload.previousWeekVwapContext,
      importantHighLowJson: serializeLevels(payload.importantHighLow),
      auctionLevelsJson: serializeLevels(payload.auctionLevels),
      newsRisk: payload.newsRisk,
      newsNotes: payload.newsNotes,
      scenarioNotes: payload.scenarioNotes,
      invalidationNotes: payload.invalidationNotes,
      planNotes: payload.planNotes,
      dailyRiskLimitMicros: payload.dailyRiskLimitMicros,
      maxPlannedTrades: payload.maxPlannedTrades,
      riskPerTradeMicros: payload.riskPerTradeMicros,
      maxContractsMicros: payload.maxContractsMicros,
      checklistJson: serializeChecklist(payload.checklist),
      status: payload.status,
    };

    const transaction = this.deps.db.transaction(() => {
      if (payload.id) {
        const existing = this.deps.plans.getById(payload.id);
        if (!existing) throw new ServiceError('NOT_FOUND', 'The daily plan was not found.');
        const identityChanged =
          existing.tradingDate !== payload.tradingDate ||
          existing.sessionName !== payload.sessionName ||
          existing.instrumentId !== payload.instrumentId ||
          existing.accountId !== payload.accountId;
        if (identityChanged) {
          throw new ServiceError(
            'IMMUTABLE_FIELD',
            'The date, session, instrument, and account of an existing plan cannot be changed.',
            { tradingDate: 'Create a new plan instead of changing the plan identity.' },
          );
        }
        this.deps.plans.update(payload.id, writeFields);
        const updated = this.deps.plans.getById(payload.id);
        if (!updated) throw new ServiceError('DATABASE_ERROR', 'The plan could not be read.');
        this.deps.audit.record({
          action: 'daily_plan.update',
          entityType: 'trading_day',
          entityId: payload.id,
          before: auditSnapshot(existing),
          after: auditSnapshot(updated),
        });
        return updated;
      }

      const existing = this.deps.plans.findByIdentity({
        tradingDate: payload.tradingDate,
        sessionName: payload.sessionName,
        accountId: payload.accountId,
        instrumentId: payload.instrumentId,
      });
      if (existing) {
        throw new ServiceError(
          'DUPLICATE_DAY',
          'A plan already exists for this date, session, instrument, and account.',
          { tradingDate: 'Open the existing plan to edit it.' },
        );
      }
      const id = this.deps.plans.insert(writeFields);
      const created = this.deps.plans.getById(id);
      if (!created) throw new ServiceError('DATABASE_ERROR', 'The plan could not be read.');
      this.deps.audit.record({
        action: 'daily_plan.create',
        entityType: 'trading_day',
        entityId: id,
        after: auditSnapshot(created),
      });
      return created;
    });

    try {
      return transaction();
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      throw mapConstraintError(error);
    }
  }
}
