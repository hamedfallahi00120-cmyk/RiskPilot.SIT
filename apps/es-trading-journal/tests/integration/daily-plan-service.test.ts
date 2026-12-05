import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { AccountRepository } from '@data/repositories/account-repository';
import { ServiceError } from '@data/services/service-errors';
import type { DailyPlanInputPayload } from '@shared/preparation-schemas';
import type { TradeInputPayload } from '@shared/trade-schemas';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (contracts: number) => Math.round(contracts * 1_000_000);

let root: string;
let runtime: JournalRuntime;
let esId: string;

function planInput(overrides: Partial<DailyPlanInputPayload> = {}): DailyPlanInputPayload {
  return {
    tradingDate: '2026-12-02',
    sessionName: 'New York Open',
    accountId: null,
    instrumentId: esId,
    marketBias: 'bullish',
    dailyStructure: 'balanced',
    marketCondition: 'trend',
    p2P3Context: 'P3 overhead',
    dailyVwapContext: 'above',
    previousWeekVwapContext: 'testing',
    importantHighLow: [
      {
        id: '018f2000-0000-7000-8000-000000000071',
        label: 'ONH',
        priceMicros: price(5010),
        upperPriceMicros: null,
        note: null,
      },
    ],
    auctionLevels: [
      {
        id: '018f2000-0000-7000-8000-000000000072',
        label: 'Value area',
        priceMicros: price(4990),
        upperPriceMicros: price(5000),
        note: 'Acceptance zone',
      },
    ],
    newsRisk: 'high_impact',
    newsNotes: 'CPI at 08:30',
    scenarioNotes: 'Acceptance above ONH',
    invalidationNotes: 'Rejection back inside value',
    planNotes: 'Stand aside if unclear',
    dailyRiskLimitMicros: 300_000_000,
    maxPlannedTrades: 3,
    riskPerTradeMicros: 100_000_000,
    maxContractsMicros: 2_000_000,
    checklist: [],
    status: 'ready',
    ...overrides,
  };
}

function tradeInput(overrides: Partial<TradeInputPayload> = {}): TradeInputPayload {
  return {
    tradingDate: '2026-12-02',
    sessionName: 'New York Open',
    accountId: null,
    instrumentId: esId,
    side: 'long',
    setupTypeId: null,
    entryLocation: 'Daily VWAP',
    contextQuality: 'high',
    marketCondition: 'Trend',
    thesisText: 'Continuation above value',
    invalidationText: null,
    initialStopPriceMicros: null,
    plannedEntryPriceMicros: null,
    plannedStopPriceMicros: null,
    externalPositionId: null,
    commissionMicros: 0,
    feeMicros: 0,
    swapMicros: null,
    legs: [
      {
        executionType: 'entry',
        side: 'buy',
        quantityMicros: qty(1),
        priceMicros: price(5000),
        occurredAtUtc: '2026-12-02T14:30:00.000Z',
        commissionMicros: null,
        feeMicros: null,
        externalOrderId: null,
        externalDealId: null,
        notes: null,
      },
      {
        executionType: 'exit',
        side: 'sell',
        quantityMicros: qty(1),
        priceMicros: price(5002),
        occurredAtUtc: '2026-12-02T14:45:00.000Z',
        commissionMicros: null,
        feeMicros: null,
        externalOrderId: null,
        externalDealId: null,
        notes: null,
      },
    ],
    context: null,
    review: null,
    ...overrides,
  };
}

function expectServiceError(operation: () => unknown, code: string): void {
  try {
    operation();
    throw new Error('Expected a ServiceError.');
  } catch (error) {
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe(code);
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'es-journal-prep-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  esId = runtime.instruments.list().find((instrument) => instrument.symbol === 'ES')!.id;
});

afterEach(() => {
  runtime.db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('daily preparation service', () => {
  it('creates and reopens a plan by date, session, instrument, and account', () => {
    const created = runtime.preparation.save(planInput());

    expect(created.tradingDate).toBe('2026-12-02');
    expect(created.sessionName).toBe('New York Open');
    expect(created.instrumentSymbol).toBe('ES');
    expect(created.sessionDefinitionId).not.toBeNull();
    expect(created.marketBias).toBe('bullish');
    expect(created.importantHighLow[0]?.label).toBe('ONH');
    expect(created.auctionLevels[0]?.upperPriceMicros).toBe(price(5000));
    expect(created.dailyRiskLimitMicros).toBe(300_000_000);
    expect(created.status).toBe('ready');

    const reopened = runtime.preparation.find({
      tradingDate: '2026-12-02',
      sessionName: 'New York Open',
      accountId: null,
      instrumentId: esId,
    });
    expect(reopened).not.toBeNull();
    expect(reopened!.id).toBe(created.id);
    expect(reopened!.p2P3Context).toBe('P3 overhead');
    expect(reopened!.newsRisk).toBe('high_impact');
    expect(reopened!.maxPlannedTrades).toBe(3);

    const mesId = runtime.instruments.list().find((instrument) => instrument.symbol === 'MES')!.id;
    const mesPlan = runtime.preparation.save(planInput({ instrumentId: mesId }));
    expect(mesPlan.id).not.toBe(created.id);
    expect(
      runtime.preparation.find({
        tradingDate: '2026-12-02',
        sessionName: 'New York Open',
        accountId: null,
        instrumentId: mesId,
      })!.id,
    ).toBe(mesPlan.id);

    const londonPlan = runtime.preparation.save(planInput({ sessionName: 'London' }));
    expect(londonPlan.id).not.toBe(created.id);
    expect(
      runtime.preparation.find({
        tradingDate: '2026-12-02',
        sessionName: 'London',
        accountId: null,
        instrumentId: esId,
      })!.id,
    ).toBe(londonPlan.id);
  });

  it('keeps one trading-day record and links multiple setups/positions without duplicating context', () => {
    runtime.trades.create(tradeInput());
    runtime.trades.create(
      tradeInput({
        side: 'short',
        legs: [
          {
            executionType: 'entry',
            side: 'sell',
            quantityMicros: qty(1),
            priceMicros: price(5010),
            occurredAtUtc: '2026-12-02T15:30:00.000Z',
            commissionMicros: null,
            feeMicros: null,
            externalOrderId: null,
            externalDealId: null,
            notes: null,
          },
          {
            executionType: 'exit',
            side: 'buy',
            quantityMicros: qty(1),
            priceMicros: price(5008),
            occurredAtUtc: '2026-12-02T15:45:00.000Z',
            commissionMicros: null,
            feeMicros: null,
            externalOrderId: null,
            externalDealId: null,
            notes: null,
          },
        ],
      }),
    );

    const linked = runtime.preparation.find({
      tradingDate: '2026-12-02',
      sessionName: 'New York Open',
      accountId: null,
      instrumentId: esId,
    });
    expect(linked).not.toBeNull();
    expect(linked!.linkedTrades).toHaveLength(2);
    expect(linked!.linkedTrades.map((trade) => trade.side).sort()).toEqual(['long', 'short']);
    expect(linked!.linkedTrades[0]?.status).toBe('closed');

    const saved = runtime.preparation.save(planInput({ id: linked!.id }));
    expect(saved.id).toBe(linked!.id);
    expect(saved.linkedTrades).toHaveLength(2);

    const dayCount = runtime.db.prepare('SELECT COUNT(*) AS count FROM trading_days').get() as {
      count: number;
    };
    expect(dayCount.count).toBe(1);
  });

  it('preserves exact values and writes an audited before/after history on update', () => {
    const created = runtime.preparation.save(planInput());
    const first = runtime.preparation.get(created.id);

    const updated = runtime.preparation.save(
      planInput({
        id: created.id,
        scenarioNotes: 'Acceptance above ONH, then hold',
        checklist: [
          {
            itemId: null,
            code: 'key_levels',
            state: 'yes',
            note: 'Levels marked',
          },
        ],
      }),
    );

    expect(updated.id).toBe(created.id);
    expect(updated.createdAtUtc).toBe(first.createdAtUtc);
    expect(Date.parse(updated.updatedAtUtc)).toBeGreaterThanOrEqual(
      Date.parse(updated.createdAtUtc),
    );
    expect(updated.scenarioNotes).toBe('Acceptance above ONH, then hold');
    expect(updated.checklist).toEqual([
      { itemId: null, code: 'key_levels', state: 'yes', note: 'Levels marked' },
    ]);

    const audit = runtime.db
      .prepare(
        `SELECT action, before_json, after_json FROM audit_log
         WHERE entity_id = ? ORDER BY rowid`,
      )
      .all(created.id) as { action: string; before_json: string | null; after_json: string }[];
    expect(audit.map((row) => row.action)).toEqual(['daily_plan.create', 'daily_plan.update']);
    expect(audit[1]?.before_json).toContain('Acceptance above ONH');
    expect(audit[1]?.after_json).toContain('Acceptance above ONH, then hold');
  });

  it('rejects a duplicate identity and an identity change on update', () => {
    const created = runtime.preparation.save(planInput());

    expectServiceError(() => runtime.preparation.save(planInput()), 'DUPLICATE_DAY');
    expectServiceError(
      () => runtime.preparation.save(planInput({ id: created.id, tradingDate: '2026-12-05' })),
      'IMMUTABLE_FIELD',
    );
  });

  it('keeps blank and unknown values distinct from false or zero', () => {
    const created = runtime.preparation.save(
      planInput({
        tradingDate: '2026-12-03',
        marketBias: 'not_recorded',
        dailyStructure: null,
        marketCondition: null,
        p2P3Context: null,
        dailyVwapContext: null,
        previousWeekVwapContext: null,
        importantHighLow: [],
        auctionLevels: [],
        newsRisk: null,
        newsNotes: null,
        scenarioNotes: null,
        invalidationNotes: null,
        planNotes: null,
        dailyRiskLimitMicros: null,
        maxPlannedTrades: null,
        riskPerTradeMicros: null,
        maxContractsMicros: null,
        checklist: [{ itemId: null, code: 'key_levels', state: 'unknown', note: 'Not evaluated' }],
        status: 'draft',
      }),
    );

    const reopened = runtime.preparation.get(created.id);
    expect(reopened.marketBias).toBe('not_recorded');
    expect(reopened.dailyStructure).toBeNull();
    expect(reopened.dailyRiskLimitMicros).toBeNull();
    expect(reopened.maxPlannedTrades).toBeNull();
    expect(reopened.importantHighLow).toEqual([]);
    expect(reopened.checklist).toEqual([
      { itemId: null, code: 'key_levels', state: 'unknown', note: 'Not evaluated' },
    ]);
    expect(reopened.checklist.some((entry) => entry.state === 'no')).toBe(false);
  });

  it('validates identity, levels, and the plan payload', () => {
    expectServiceError(
      () => runtime.preparation.save(planInput({ sessionName: '   ' })),
      'VALIDATION_FAILED',
    );
    expectServiceError(
      () =>
        runtime.preparation.save(
          planInput({
            auctionLevels: [
              {
                id: '018f2000-0000-7000-8000-000000000073',
                label: 'Bad zone',
                priceMicros: price(5010),
                upperPriceMicros: price(5000),
                note: null,
              },
            ],
          }),
        ),
      'VALIDATION_FAILED',
    );
    expectServiceError(
      () =>
        runtime.preparation.find({
          tradingDate: '2026-12-02',
          sessionName: 'New York Open',
          accountId: null,
          instrumentId: 'not-a-uuid',
        }),
      'VALIDATION_FAILED',
    );
  });

  it('supports configurable market-context catalogues and sessions', () => {
    const term = runtime.catalogue.createTerm({
      catalogKey: 'market_condition',
      labelEn: 'Volatile',
      labelFa: 'پرنوسان',
    });
    expect(term.code).toBe('volatile');
    expect(term.isSystem).toBe(false);

    const session = runtime.catalogue.createSession({
      name: 'Asia',
      timezone: 'Asia/Tokyo',
    });

    const plan = runtime.preparation.save(
      planInput({
        tradingDate: '2026-12-04',
        marketCondition: term.code,
        sessionName: session.name,
      }),
    );
    expect(plan.marketCondition).toBe('volatile');
    expect(plan.sessionDefinitionId).toBe(session.id);

    runtime.catalogue.archiveTerm(term.id);
    runtime.catalogue.archiveSession(session.id);

    const reopened = runtime.preparation.get(plan.id);
    expect(reopened.marketCondition).toBe('volatile');
    const options = runtime.preparation.options();
    expect(options.terms).toContainEqual(expect.objectContaining({ id: term.id, isActive: false }));
    expect(options.sessions.some((item) => item.id === session.id)).toBe(false);
    expect(runtime.catalogue.sessions()).toContainEqual(
      expect.objectContaining({ id: session.id, isActive: false }),
    );
    expect(runtime.catalogue.terms({ includeInactive: true })).toContainEqual(
      expect.objectContaining({ catalogKey: 'vwap_context', code: 'not_relevant' }),
    );

    const archivedAccount = runtime.accounts.create({
      displayName: 'Archived Account',
      accountAlias: 'ARCH-01',
      baseCurrency: 'USD',
    });
    const accountPlan = runtime.preparation.save(
      planInput({ tradingDate: '2026-12-07', accountId: archivedAccount.id }),
    );
    runtime.accounts.archive(archivedAccount.id);
    const reopenedAccountPlan = runtime.preparation.get(accountPlan.id);
    expect(reopenedAccountPlan.accountId).toBe(archivedAccount.id);
    expect(reopenedAccountPlan.accountAlias).toBe('ARCH-01');
    const updatedAccountPlan = runtime.preparation.save(
      planInput({
        id: accountPlan.id,
        tradingDate: '2026-12-07',
        accountId: archivedAccount.id,
        planNotes: 'Edited after account archive',
      }),
    );
    expect(updatedAccountPlan.accountId).toBe(archivedAccount.id);
    expect(updatedAccountPlan.planNotes).toBe('Edited after account archive');

    const mes = runtime.instruments.list().find((instrument) => instrument.symbol === 'MES');
    expect(mes).toBeDefined();
    const mesPlan = runtime.preparation.save(
      planInput({ tradingDate: '2026-12-08', instrumentId: mes!.id }),
    );
    runtime.instruments.archive(mes!.id);
    const reopenedMesPlan = runtime.preparation.get(mesPlan.id);
    expect(reopenedMesPlan.instrumentSymbol).toBe('MES');
    const updatedMesPlan = runtime.preparation.save(
      planInput({
        id: mesPlan.id,
        tradingDate: '2026-12-08',
        instrumentId: mes!.id,
        planNotes: 'Edited after instrument archive',
      }),
    );
    expect(updatedMesPlan.instrumentId).toBe(mes!.id);
  });

  it('lists plans by date and keeps demo-flagged days out by default', () => {
    runtime.preparation.save(planInput());
    runtime.db
      .prepare(
        `INSERT INTO trading_days (id, trading_date, session_name, instrument_id, status, is_demo)
         VALUES (?, ?, ?, ?, 'active', 1)`,
      )
      .run('018f2000-0000-7000-8000-000000000090', '2026-12-06', 'New York Open', esId);

    const visible = runtime.preparation.list({ fromDate: '2026-12-01', toDate: '2026-12-31' });
    expect(visible.map((summary) => summary.tradingDate)).toEqual(['2026-12-02']);

    const withDemo = runtime.preparation.list({
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      includeDemo: true,
    });
    expect(withDemo.map((summary) => summary.tradingDate)).toEqual(['2026-12-06', '2026-12-02']);

    const demoPlan = runtime.preparation.find({
      tradingDate: '2026-12-06',
      sessionName: 'New York Open',
      accountId: null,
      instrumentId: esId,
    });
    expect(demoPlan?.isDemo).toBe(true);

    const demoAccount = new AccountRepository(runtime.db).insert(
      { displayName: 'Demo account', accountAlias: 'DEMO-01', baseCurrency: 'USD' },
      { isDemo: true },
    );
    expect(() =>
      runtime.preparation.save(planInput({ tradingDate: '2026-12-09', accountId: demoAccount.id })),
    ).toThrowError('Select a non-demo account.');
  });
});
