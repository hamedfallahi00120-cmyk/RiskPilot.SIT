import type {
  AccountRecord,
  DemoStatus,
  InstrumentRecord,
  InstrumentSpecRecord,
  TradeCatalogSnapshot,
  TradeDetail,
  TradeLegInput,
  TradeListResult,
  TradeOptions,
} from '@shared/trade-types';
import type { TradeInputPayload, TradeListQueryPayload } from '@shared/trade-schemas';
import { buildDemoTrades } from '@shared/demo-fixtures';
import { formatZodIssues, tradeInputSchema, tradeListQuerySchema } from '@shared/trade-schemas';
import { computePositionAggregate } from '@domain/trading/aggregate';
import type {
  AggregateExecution,
  InstrumentSpec,
  PositionAggregate,
  TradeSource,
} from '@domain/trading/types';
import { divRoundHalfUp } from '@domain/trading/units';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';
import type { AccountRepository } from '../repositories/account-repository';
import type { AuditRepository } from '../repositories/audit-repository';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import type { SessionRepository } from '../repositories/session-repository';
import type { SetupTypeRepository } from '../repositories/setup-type-repository';
import type { TradeRepository } from '../repositories/trade-repository';
import type { TradingDayRepository } from '../repositories/trading-day-repository';
import { ensureDemoInstrument } from './catalog-bootstrap';
import type { EvidenceService } from './evidence-service';
import { ServiceError, mapConstraintError } from './service-errors';

export interface TradeServiceDeps {
  db: JournalDatabase;
  accounts: AccountRepository;
  instruments: InstrumentRepository;
  setupTypes: SetupTypeRepository;
  sessions: SessionRepository;
  tradingDays: TradingDayRepository;
  trades: TradeRepository;
  audit: AuditRepository;
  evidence: EvidenceService;
}

interface CreateOptions {
  isDemo?: boolean;
  source?: TradeSource;
}

function parseTradeInput(input: unknown): TradeInputPayload {
  const parsed = tradeInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The trade details are invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function parseListQuery(input: unknown): TradeListQueryPayload {
  const parsed = tradeListQuerySchema.safeParse(input ?? {});
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The trade filter is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function toInstrumentSpec(spec: InstrumentSpecRecord | null): InstrumentSpec | null {
  if (!spec) return null;
  return {
    tickSizeMicros: spec.tickSizeMicros,
    tickValueMicros: spec.tickValueMicros,
    contractMultiplierMicros: spec.contractMultiplierMicros,
    minQuantityMicros: spec.minQuantityMicros,
    quantityStepMicros: spec.quantityStepMicros,
  };
}

function aggregateExecutions(legs: TradeLegInput[]): AggregateExecution[] {
  return legs.map((leg) => ({
    id: leg.id,
    executionType: leg.executionType,
    side: leg.side,
    quantityMicros: leg.quantityMicros,
    priceMicros: leg.priceMicros,
    occurredAtUtc: leg.occurredAtUtc,
    commissionMicros: leg.commissionMicros ?? null,
    feeMicros: leg.feeMicros ?? null,
    isCanonical: true,
  }));
}

function auditSummary(detail: TradeDetail): Record<string, unknown> {
  return {
    tradingDate: detail.tradingDate,
    instrumentId: detail.instrumentId,
    side: detail.side,
    status: detail.status,
    quantityOpenedMicros: detail.quantityOpenedMicros,
    quantityClosedMicros: detail.quantityClosedMicros,
    averageEntryPriceMicros: detail.averageEntryPriceMicros,
    averageExitPriceMicros: detail.averageExitPriceMicros,
    initialStopPriceMicros: detail.initialStopPriceMicros,
    initialRiskMicros: detail.initialRiskMicros,
    grossPnlMicros: detail.grossPnlMicros,
    commissionMicros: detail.commissionMicros,
    feeMicros: detail.feeMicros,
    netPnlMicros: detail.netPnlMicros,
    isDemo: detail.isDemo,
  };
}

export class TradeService {
  constructor(private readonly deps: TradeServiceDeps) {}

  list(query: unknown): TradeListResult {
    const payload = parseListQuery(query);
    return this.deps.trades.listTrades(payload.filter ?? {}, payload.sort);
  }

  get(id: string): TradeDetail {
    const detail = this.deps.trades.getTradeDetail(id);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    return detail;
  }

  options(): TradeCatalogSnapshot {
    const accounts = this.deps.accounts.list({ includeDemo: false });
    const instruments = this.deps.instruments.list({ includeInactive: false });
    const setupTypes = this.deps.setupTypes.list();
    const sessions = this.deps.sessions.list();
    const currencies = new Set<string>(['USD']);
    for (const account of accounts) currencies.add(account.baseCurrency);
    for (const instrument of instruments) currencies.add(instrument.currency);
    const options: TradeOptions = {
      accounts,
      instruments,
      setupTypes,
      sessions,
      currencies: [...currencies].sort(),
    };
    return { options, demo: this.demoStatus() };
  }

  create(input: unknown): TradeDetail {
    const payload = parseTradeInput(input);
    return this.createInternal(payload, { source: 'manual' });
  }

  update(id: string, input: unknown): TradeDetail {
    const payload = parseTradeInput(input);
    return this.updateInternal(id, payload);
  }

  archive(id: string): TradeDetail {
    const detail = this.get(id);
    if (detail && this.deps.trades.isArchived(id)) return detail;
    const transaction = this.deps.db.transaction(() => {
      this.deps.trades.softDeletePosition(id);
      this.deps.audit.record({
        action: 'trade.archive',
        entityType: 'position',
        entityId: id,
        before: auditSummary(detail),
      });
    });
    transaction();
    return this.get(id);
  }

  restore(id: string): TradeDetail {
    const detail = this.get(id);
    if (!this.deps.trades.isArchived(id)) return detail;
    const transaction = this.deps.db.transaction(() => {
      this.deps.trades.restorePosition(id);
      this.deps.audit.record({
        action: 'trade.restore',
        entityType: 'position',
        entityId: id,
        after: auditSummary(detail),
      });
    });
    transaction();
    return this.get(id);
  }

  demoStatus(): DemoStatus {
    const positionRow = this.deps.db
      .prepare('SELECT COUNT(*) AS count FROM positions WHERE is_demo = 1')
      .get() as { count: number };
    const accountRow = this.deps.db
      .prepare(
        `SELECT account_alias FROM trading_accounts
         WHERE is_demo = 1 AND deleted_at_utc IS NULL ORDER BY created_at_utc LIMIT 1`,
      )
      .get() as { account_alias: string } | undefined;
    return {
      demoPositions: positionRow.count,
      demoAccountAlias: accountRow?.account_alias ?? null,
      canRemove: positionRow.count > 0,
    };
  }

  seedDemo(): DemoStatus {
    if (this.demoStatus().demoPositions > 0) return this.demoStatus();
    const transaction = this.deps.db.transaction(() => {
      const account = this.ensureDemoAccount();
      const instrumentId = ensureDemoInstrument(this.deps.instruments);
      for (const demo of buildDemoTrades(account.id, instrumentId)) {
        this.createInternal(demo, { isDemo: true, source: 'demo' });
      }
    });
    transaction();
    return this.demoStatus();
  }

  removeDemo(): DemoStatus {
    const transaction = this.deps.db.transaction(() => {
      const demoPositions = 'SELECT id FROM positions WHERE is_demo = 1';
      const demoSetups = 'SELECT id FROM setups WHERE is_demo = 1';
      this.deps.evidence.purgeDemoEvidence();
      this.deps.db
        .prepare(
          `DELETE FROM psychology_reviews WHERE position_id IN (${demoPositions}) OR setup_id IN (${demoSetups})`,
        )
        .run();
      this.deps.db
        .prepare(
          `DELETE FROM trade_reviews WHERE position_id IN (${demoPositions}) OR setup_id IN (${demoSetups})`,
        )
        .run();
      this.deps.db
        .prepare(
          `DELETE FROM trade_contexts WHERE position_id IN (${demoPositions}) OR setup_id IN (${demoSetups})`,
        )
        .run();
      this.deps.db
        .prepare(
          `DELETE FROM deals WHERE position_id IN (${demoPositions})
             OR execution_id IN (SELECT id FROM executions WHERE position_id IN (${demoPositions}))`,
        )
        .run();
      this.deps.db.prepare(`DELETE FROM executions WHERE position_id IN (${demoPositions})`).run();
      const positions = this.deps.db.prepare('DELETE FROM positions WHERE is_demo = 1').run();
      this.deps.db.prepare('DELETE FROM setups WHERE is_demo = 1').run();
      this.deps.db.prepare('DELETE FROM trading_days WHERE is_demo = 1').run();
      this.deps.db.prepare('DELETE FROM trading_accounts WHERE is_demo = 1').run();
      this.deps.audit.record({
        action: 'demo.remove',
        entityType: 'demo_dataset',
        details: { positionsRemoved: positions.changes },
      });
    });
    transaction();
    return this.demoStatus();
  }

  private createInternal(payload: TradeInputPayload, options: CreateOptions): TradeDetail {
    const instrument = this.resolveInstrument(payload.instrumentId);
    this.resolveAccount(payload.accountId);
    this.resolveSetupType(payload.setupTypeId);
    const spec = this.resolveSpec(instrument, payload);
    const aggregate = this.aggregate(payload, spec);
    this.assertAggregate(payload, aggregate, spec);

    let positionId = '';
    const transaction = this.deps.db.transaction(() => {
      const tradingDay = this.deps.tradingDays.ensure({
        tradingDate: payload.tradingDate,
        sessionName: payload.sessionName,
        accountId: payload.accountId,
        instrumentId: payload.instrumentId,
        sessionDefinitionId: this.deps.sessions.findByName(payload.sessionName)?.id ?? null,
        isDemo: options.isDemo,
      });
      const setupId = this.deps.trades.insertSetup({
        tradingDayId: tradingDay.id,
        instrumentId: payload.instrumentId,
        accountId: payload.accountId,
        setupTypeId: payload.setupTypeId,
        directionThesis: payload.side,
        entryLocation: payload.entryLocation,
        contextQuality: payload.contextQuality,
        marketCondition: payload.marketCondition,
        thesisText: payload.thesisText,
        invalidationText: payload.invalidationText,
        plannedEntryPriceMicros: payload.plannedEntryPriceMicros,
        plannedStopPriceMicros: payload.plannedStopPriceMicros,
        plannedRiskMicros: this.plannedRisk(payload, spec),
        status: aggregate.status === 'closed' && payload.review ? 'reviewed' : 'active',
        source: options.source ?? 'manual',
        isDemo: Boolean(options.isDemo),
      });
      positionId = uuidv7();
      this.deps.trades.insertPosition({
        id: positionId,
        setupId,
        accountId: payload.accountId,
        instrumentId: payload.instrumentId,
        externalPositionId: payload.externalPositionId,
        side: payload.side,
        tradingDate: payload.tradingDate,
        openedAtUtc: aggregate.openedAtUtc,
        closedAtUtc: aggregate.closedAtUtc,
        quantityOpenedMicros: aggregate.quantityOpenedMicros,
        quantityClosedMicros: aggregate.quantityClosedMicros,
        averageEntryPriceMicros: aggregate.averageEntryPriceMicros,
        averageExitPriceMicros: aggregate.averageExitPriceMicros,
        initialStopPriceMicros: payload.initialStopPriceMicros,
        initialRiskMicros: aggregate.initialRiskMicros,
        grossPnlMicros: aggregate.grossPnlMicros,
        commissionMicros: aggregate.commissionMicros,
        feeMicros: aggregate.feeMicros,
        swapMicros: aggregate.swapMicros,
        netPnlMicros: aggregate.netPnlMicros,
        currency: instrument.currency,
        status: aggregate.status,
        source: options.source ?? 'manual',
        isDemo: Boolean(options.isDemo),
      });
      for (const leg of payload.legs) {
        this.deps.trades.insertExecution({
          positionId,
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
          source: options.source ?? 'manual',
        });
      }
      if (payload.context) {
        this.deps.trades.upsertContext(setupId, positionId, payload.context);
      }
      if (payload.review) {
        this.deps.trades.upsertReview(setupId, positionId, payload.review);
      }
      const detail = this.deps.trades.getTradeDetail(positionId);
      if (!detail)
        throw new ServiceError('DATABASE_ERROR', 'The trade could not be read after saving.');
      this.deps.audit.record({
        action: options.isDemo ? 'trade.create.demo' : 'trade.create',
        entityType: 'position',
        entityId: positionId,
        after: auditSummary(detail),
      });
    });

    try {
      transaction();
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      throw mapConstraintError(error);
    }
    if (!positionId) {
      throw new ServiceError('DATABASE_ERROR', 'The saved trade could not be found.');
    }
    return this.get(positionId);
  }

  private updateInternal(id: string, payload: TradeInputPayload): TradeDetail {
    const detail = this.get(id);
    if (this.deps.trades.isArchived(id)) {
      throw new ServiceError('POSITION_ARCHIVED', 'Restore this archived trade before editing it.');
    }
    if (payload.instrumentId !== detail.instrumentId) {
      throw new ServiceError(
        'IMMUTABLE_FIELD',
        'The instrument of an existing position cannot be changed.',
        { instrumentId: 'Create a new trade instead of changing the instrument.' },
      );
    }
    if (payload.side !== detail.side) {
      throw new ServiceError(
        'IMMUTABLE_FIELD',
        'The side of an existing position cannot be changed.',
        { side: 'Create a new trade instead of changing the direction.' },
      );
    }
    const instrument = this.resolveInstrument(payload.instrumentId);
    this.resolveAccount(payload.accountId);
    this.resolveSetupType(payload.setupTypeId, { allowInactiveId: detail.setupTypeId });
    const spec = toInstrumentSpec(instrument.spec);
    const existingExecutions = this.deps.trades.listExecutions(id);
    const existingIds = new Set(existingExecutions.map((execution) => execution.id));
    for (const leg of payload.legs) {
      if (leg.id && !existingIds.has(leg.id)) {
        throw new ServiceError(
          'VALIDATION_FAILED',
          'An execution in this update does not belong to the position.',
          { legs: 'Reload the trade and try again.' },
        );
      }
    }
    const aggregate = this.aggregate(payload, spec);
    this.assertAggregate(payload, aggregate, spec);

    const transaction = this.deps.db.transaction(() => {
      const tradingDay = this.deps.tradingDays.ensure({
        tradingDate: payload.tradingDate,
        sessionName: payload.sessionName,
        accountId: payload.accountId,
        instrumentId: payload.instrumentId,
        sessionDefinitionId: this.deps.sessions.findByName(payload.sessionName)?.id ?? null,
        isDemo: detail.isDemo,
      });
      this.deps.trades.updateSetup(detail.setupId, {
        tradingDayId: tradingDay.id,
        instrumentId: payload.instrumentId,
        accountId: payload.accountId,
        setupTypeId: payload.setupTypeId,
        directionThesis: payload.side,
        entryLocation: payload.entryLocation,
        contextQuality: payload.contextQuality,
        marketCondition: payload.marketCondition,
        thesisText: payload.thesisText,
        invalidationText: payload.invalidationText,
        plannedEntryPriceMicros: payload.plannedEntryPriceMicros,
        plannedStopPriceMicros: payload.plannedStopPriceMicros,
        plannedRiskMicros: this.plannedRisk(payload, spec),
        status: aggregate.status === 'closed' ? (payload.review ? 'reviewed' : 'active') : 'active',
        source: detail.source,
        isDemo: detail.isDemo,
      });
      this.deps.trades.updatePosition({
        id,
        setupId: detail.setupId,
        accountId: payload.accountId,
        instrumentId: payload.instrumentId,
        externalPositionId: payload.externalPositionId,
        side: payload.side,
        tradingDate: payload.tradingDate,
        openedAtUtc: aggregate.openedAtUtc,
        closedAtUtc: aggregate.closedAtUtc,
        quantityOpenedMicros: aggregate.quantityOpenedMicros,
        quantityClosedMicros: aggregate.quantityClosedMicros,
        averageEntryPriceMicros: aggregate.averageEntryPriceMicros,
        averageExitPriceMicros: aggregate.averageExitPriceMicros,
        initialStopPriceMicros: payload.initialStopPriceMicros,
        initialRiskMicros: aggregate.initialRiskMicros,
        grossPnlMicros: aggregate.grossPnlMicros,
        commissionMicros: aggregate.commissionMicros,
        feeMicros: aggregate.feeMicros,
        swapMicros: aggregate.swapMicros,
        netPnlMicros: aggregate.netPnlMicros,
        currency: instrument.currency,
        status: aggregate.status,
        source: detail.source,
        isDemo: detail.isDemo,
      });
      this.syncExecutions(id, payload.legs, detail.source);
      if (payload.context) {
        this.deps.trades.upsertContext(detail.setupId, id, payload.context);
      } else {
        this.deps.trades.softDeleteContext(id);
      }
      if (payload.review) {
        this.deps.trades.upsertReview(detail.setupId, id, payload.review);
      } else {
        this.deps.trades.softDeleteReview(id);
      }
      const updated = this.deps.trades.getTradeDetail(id);
      if (!updated)
        throw new ServiceError('DATABASE_ERROR', 'The trade could not be read after saving.');
      this.deps.audit.record({
        action: 'trade.update',
        entityType: 'position',
        entityId: id,
        before: auditSummary(detail),
        after: auditSummary(updated),
      });
    });

    try {
      transaction();
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      throw mapConstraintError(error);
    }
    return this.get(id);
  }

  private syncExecutions(positionId: string, legs: TradeLegInput[], source: TradeSource): void {
    const existing = this.deps.trades.listExecutions(positionId);
    const kept = new Set<string>();
    for (const leg of legs) {
      if (leg.id) {
        this.deps.trades.updateExecution({
          id: leg.id,
          positionId,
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
          source,
        });
        kept.add(leg.id);
      } else {
        const createdId = this.deps.trades.insertExecution({
          positionId,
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
          source,
        });
        kept.add(createdId);
      }
    }
    for (const execution of existing) {
      if (!kept.has(execution.id)) this.deps.trades.softDeleteExecution(execution.id);
    }
  }

  private aggregate(payload: TradeInputPayload, spec: InstrumentSpec | null): PositionAggregate {
    return computePositionAggregate({
      side: payload.side,
      executions: aggregateExecutions(payload.legs),
      positionCommissionMicros: payload.commissionMicros,
      positionFeeMicros: payload.feeMicros,
      positionSwapMicros: payload.swapMicros,
      initialStopPriceMicros: payload.initialStopPriceMicros,
      spec,
    });
  }

  private assertAggregate(
    payload: TradeInputPayload,
    aggregate: PositionAggregate,
    spec: InstrumentSpec | null,
  ): void {
    const fieldErrors: Record<string, string> = {};
    if (aggregate.errors.length > 0) {
      for (const issue of aggregate.errors) {
        fieldErrors.legs = issue.message;
      }
      throw new ServiceError('VALIDATION_FAILED', aggregate.errors[0]!.message, fieldErrors);
    }
    if (
      spec &&
      payload.initialStopPriceMicros !== null &&
      payload.initialStopPriceMicros % spec.tickSizeMicros !== 0
    ) {
      fieldErrors.initialStopPriceMicros = 'Stop price is not aligned to the instrument tick size.';
    }
    if (
      spec &&
      payload.plannedEntryPriceMicros !== null &&
      payload.plannedEntryPriceMicros % spec.tickSizeMicros !== 0
    ) {
      fieldErrors.plannedEntryPriceMicros =
        'Planned entry price is not aligned to the instrument tick size.';
    }
    if (
      spec &&
      payload.plannedStopPriceMicros !== null &&
      payload.plannedStopPriceMicros % spec.tickSizeMicros !== 0
    ) {
      fieldErrors.plannedStopPriceMicros =
        'Planned stop price is not aligned to the instrument tick size.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        Object.values(fieldErrors)[0] ?? 'The trade details are invalid.',
        fieldErrors,
      );
    }
  }

  private plannedRisk(payload: TradeInputPayload, spec: InstrumentSpec | null): number | null {
    if (
      !spec ||
      payload.plannedEntryPriceMicros === null ||
      payload.plannedStopPriceMicros === null
    ) {
      return null;
    }
    const distance = Math.abs(payload.plannedEntryPriceMicros - payload.plannedStopPriceMicros);
    if (distance === 0) return null;
    const quantity = payload.legs
      .filter((leg) => leg.executionType === 'entry')
      .reduce((total, leg) => total + leg.quantityMicros, 0);
    if (quantity <= 0) return null;
    const risk = Number(
      divRoundHalfUp(
        BigInt(distance) * BigInt(spec.tickValueMicros) * BigInt(quantity),
        BigInt(spec.tickSizeMicros) * 1_000_000n,
      ),
    );
    return risk > 0 ? risk : null;
  }

  private resolveSpec(
    instrument: InstrumentRecord,
    payload: TradeInputPayload,
  ): InstrumentSpec | null {
    const firstLeg = [...payload.legs].sort(
      (left, right) => Date.parse(left.occurredAtUtc) - Date.parse(right.occurredAtUtc),
    )[0];
    const atUtc = firstLeg?.occurredAtUtc ?? new Date().toISOString();
    const historical = this.deps.instruments.getSpecAt(instrument.id, atUtc);
    return toInstrumentSpec(historical ?? instrument.spec);
  }

  private resolveInstrument(id: string): InstrumentRecord {
    const instrument = this.deps.instruments.get(id);
    if (!instrument) {
      throw new ServiceError('NOT_FOUND', 'The selected instrument was not found.', {
        instrumentId: 'Select an active instrument.',
      });
    }
    return instrument;
  }

  private resolveAccount(id: string | null): AccountRecord | null {
    if (!id) return null;
    const account = this.deps.accounts.get(id);
    if (!account) {
      throw new ServiceError('NOT_FOUND', 'The selected account was not found.', {
        accountId: 'Select an active account.',
      });
    }
    return account;
  }

  private resolveSetupType(
    id: string | null,
    options: { allowInactiveId?: string | null } = {},
  ): void {
    if (!id) return;
    const setupType = this.deps.setupTypes.get(id);
    if (!setupType) {
      throw new ServiceError('NOT_FOUND', 'The selected setup type was not found.', {
        setupTypeId: 'Select an active setup type.',
      });
    }
    if (!setupType.isActive && setupType.id !== options.allowInactiveId) {
      throw new ServiceError('VALIDATION_FAILED', 'The selected setup type is archived.', {
        setupTypeId: 'Select an active setup type.',
      });
    }
  }

  private ensureDemoAccount(): AccountRecord {
    const existing = this.deps.accounts.findByAlias('demo-seed');
    if (existing) return existing;
    return this.deps.accounts.insert(
      {
        displayName: 'Demo account (synthetic)',
        accountAlias: 'demo-seed',
        broker: null,
        server: null,
        platform: 'manual',
        environment: 'demo',
        baseCurrency: 'USD',
        startingBalanceMicros: 0,
      },
      { isDemo: true },
    );
  }
}
