import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import type { TradeInputPayload } from '@shared/trade-schemas';
import type { TradeLegInput } from '@shared/trade-types';
import type { AnalyticsFilter, AnalyticsReport } from '@domain/analytics/types';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (units: number) => Math.round(units * 1_000_000);
const at = (minute: number, hour = 14) =>
  `2026-12-01T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;

let root: string;
let runtime: JournalRuntime;
let esId: string;
let mesId: string;
let cfdUsdId: string;
let cfdEurId: string;
let accountId: string;
let setupA: string;
let setupB: string;

function leg(
  side: 'buy' | 'sell',
  units: number,
  dollars: number,
  minute: number,
  executionType: TradeLegInput['executionType'] = 'entry',
  hour = 14,
): TradeLegInput {
  return {
    executionType,
    side,
    quantityMicros: qty(units),
    priceMicros: price(dollars),
    occurredAtUtc: at(minute, hour),
    commissionMicros: null,
    feeMicros: null,
    externalOrderId: null,
    externalDealId: null,
    notes: null,
  };
}

function tradeInput(overrides: Partial<TradeInputPayload> = {}): TradeInputPayload {
  return {
    tradingDate: '2026-12-01',
    sessionName: 'New York Open',
    accountId,
    instrumentId: esId,
    side: 'long',
    setupTypeId: setupA,
    entryLocation: 'Daily VWAP',
    contextQuality: 'high',
    marketCondition: 'Trend',
    thesisText: null,
    invalidationText: null,
    initialStopPriceMicros: price(4998),
    plannedEntryPriceMicros: null,
    plannedStopPriceMicros: null,
    externalPositionId: null,
    commissionMicros: 2_500_000,
    feeMicros: 0,
    swapMicros: null,
    legs: [leg('buy', 1, 5000, 10), leg('sell', 1, 5001, 20, 'exit')],
    context: {
      absorption: true,
      damPressure: false,
      bigTrades: false,
      domConfirmation: false,
      footprintConfirmation: false,
      priceReaction: false,
      volumeProfileContext: null,
      vwapContext: null,
      auctionContext: null,
      notes: null,
    },
    review: {
      executionScore: 8,
      ruleAdherence: 'followed',
      setupQualityScore: null,
      contextAccuracyScore: null,
      exitReason: null,
      decisiveEvidence: null,
      whatHappened: null,
      lessonLearned: null,
      reviewNotes: null,
      whatWentWell: null,
      whatToImprove: null,
    },
    ...overrides,
  };
}

function report(filter: Partial<AnalyticsFilter> = {}): AnalyticsReport {
  return runtime.analytics.report({ filter });
}

function createEsWinner() {
  return runtime.trades.create(tradeInput());
}

function createEsLoser() {
  return runtime.trades.create(
    tradeInput({
      tradingDate: '2026-12-02',
      sessionName: 'London',
      setupTypeId: setupB,
      side: 'short',
      entryLocation: 'P3',
      marketCondition: 'Range',
      contextQuality: 'low',
      initialStopPriceMicros: price(5002),
      legs: [leg('sell', 1, 5000, 10), leg('buy', 1, 5001, 20, 'exit')],
      context: {
        absorption: false,
        damPressure: false,
        bigTrades: false,
        domConfirmation: false,
        footprintConfirmation: false,
        priceReaction: false,
        volumeProfileContext: null,
        vwapContext: null,
        auctionContext: null,
        notes: null,
      },
      review: {
        executionScore: 4,
        ruleAdherence: 'violated',
        setupQualityScore: null,
        contextAccuracyScore: null,
        exitReason: null,
        decisiveEvidence: null,
        whatHappened: null,
        lessonLearned: null,
        reviewNotes: null,
        whatWentWell: null,
        whatToImprove: null,
      },
    }),
  );
}

function createCfd(instrumentId: string, tradingDate: string) {
  return runtime.trades.create(
    tradeInput({
      tradingDate,
      instrumentId,
      setupTypeId: setupA,
      entryLocation: 'Daily VWAP',
      marketCondition: 'Trend',
      contextQuality: 'medium',
      initialStopPriceMicros: price(4998),
      legs: [leg('buy', 100, 5000, 10), leg('sell', 100, 5001, 20, 'exit')],
      commissionMicros: 2_000_000,
      context: {
        absorption: false,
        damPressure: false,
        bigTrades: false,
        domConfirmation: false,
        footprintConfirmation: true,
        priceReaction: false,
        volumeProfileContext: null,
        vwapContext: null,
        auctionContext: null,
        notes: null,
      },
      review: {
        executionScore: 9,
        ruleAdherence: 'followed',
        setupQualityScore: null,
        contextAccuracyScore: null,
        exitReason: null,
        decisiveEvidence: null,
        whatHappened: null,
        lessonLearned: null,
        reviewNotes: null,
        whatWentWell: null,
        whatToImprove: null,
      },
    }),
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'es-journal-analytics-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  const instruments = runtime.instruments.list();
  esId = instruments.find((instrument) => instrument.symbol === 'ES')!.id;
  mesId = instruments.find((instrument) => instrument.symbol === 'MES')!.id;
  cfdUsdId = runtime.instruments.create({
    symbol: 'US500',
    displayName: 'S&P 500 Index CFD',
    assetClass: 'index_cfd',
    marketVenue: 'CFD Broker',
    currency: 'USD',
    quantityUnit: 'unit',
    spec: {
      tickSizeMicros: 1_000_000,
      tickValueMicros: 1_000_000,
      pointValueMicros: 1_000_000,
      contractMultiplierMicros: 1_000_000,
      minQuantityMicros: qty(1),
      quantityStepMicros: qty(1),
      maxQuantityMicros: null,
      notes: null,
    },
  }).id;
  cfdEurId = runtime.instruments.create({
    symbol: 'DE40',
    displayName: 'DAX Index CFD',
    assetClass: 'index_cfd',
    marketVenue: 'CFD Broker',
    currency: 'EUR',
    quantityUnit: 'unit',
    spec: {
      tickSizeMicros: 1_000_000,
      tickValueMicros: 1_000_000,
      pointValueMicros: 1_000_000,
      contractMultiplierMicros: 1_000_000,
      minQuantityMicros: qty(1),
      quantityStepMicros: qty(1),
      maxQuantityMicros: null,
      notes: null,
    },
  }).id;
  accountId = runtime.accounts.create({
    displayName: 'Analytics test account',
    accountAlias: 'analytics-test',
    broker: null,
    server: null,
    platform: 'manual',
    environment: 'live',
    baseCurrency: 'USD',
    startingBalanceMicros: 10_000_000_000,
  }).id;
  const setups = runtime.setupTypes.list();
  setupA = setups[0]!.id;
  setupB = setups[1]!.id;
});

afterEach(() => {
  runtime.db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('analytics service', () => {
  it('keeps futures and index CFDs separate and computes from stored positions', () => {
    createEsWinner();
    createEsLoser();
    createCfd(cfdUsdId, '2026-12-03');

    const futures = report({ accountId, scope: 'default' });
    expect(futures.resolvedScope).toBe('futures');
    expect(futures.datasets).toHaveLength(1);
    const es = futures.datasets[0]!;
    expect(es.n).toBe(2);
    expect(es.currency).toBe('USD');
    expect(es.metrics.netPnl.value).toBe(-5_000_000);
    expect(es.metrics.winRate.value).toBe(0.5);
    expect(es.metrics.profitFactor.value).toBeCloseTo(47.5 / 52.5, 12);
    expect(es.metrics.expectancyCurrency.value).toBe(-2_500_000);
    expect(es.metrics.expectancyR.value).toBeCloseTo(-0.025, 12);
    expect(es.metrics.maxDrawdown.value).toBe(52_500_000);
    expect(es.metrics.maxDrawdownPercent.value).toBeCloseTo(52.5 / 10047.5, 12);
    expect(es.equity.points.map((point) => point.equityMicros)).toEqual([
      10_000_000_000, 10_047_500_000, 9_995_000_000,
    ]);

    const cfds = report({ accountId, scope: 'index_cfd' });
    expect(cfds.resolvedScope).toBe('index_cfd');
    expect(cfds.datasets).toHaveLength(1);
    expect(cfds.datasets[0]!.n).toBe(1);
    expect(cfds.datasets[0]!.metrics.netPnl.value).toBe(98_000_000);
    expect(cfds.datasets[0]!.metrics.winRate.value).toBe(1);
    expect(cfds.datasets[0]!.metrics.profitFactor.value).toBeNull();

    const all = report({ accountId, scope: 'all' });
    expect(all.datasets.map((dataset) => dataset.assetClass)).toEqual(['futures', 'index_cfd']);
    expect(all.datasets.map((dataset) => dataset.n)).toEqual([2, 1]);
    expect(all.notes.join(' ')).toContain('separate series');
  });

  it('counts open and partially closed positions separately from closed trades', () => {
    createEsWinner();
    const open = runtime.trades.create(
      tradeInput({
        tradingDate: '2026-12-04',
        legs: [leg('buy', 1, 5000, 10)],
      }),
    );
    expect(open.status).toBe('open');
    const partial = runtime.trades.create(
      tradeInput({
        tradingDate: '2026-12-05',
        legs: [
          leg('buy', 1, 5000, 10),
          leg('buy', 1, 5000, 11),
          leg('sell', 1, 5001, 20, 'partial_exit'),
        ],
      }),
    );
    expect(partial.status).toBe('partially_closed');
    const openCfd = runtime.trades.create(
      tradeInput({
        tradingDate: '2026-12-06',
        instrumentId: cfdUsdId,
        legs: [leg('buy', 1, 5000, 10)],
      }),
    );
    expect(openCfd.status).toBe('open');

    const result = report({ accountId });
    expect(result.datasets[0]!.n).toBe(1);
    expect(result.openPositions).toBe(1);
    expect(result.partiallyClosedPositions).toBe(1);
    expect(result.notes.join(' ')).toContain('excluded from realized');
    expect(report({ accountId, scope: 'index_cfd' }).openPositions).toBe(1);
  });

  it('applies date, session, setup, adherence, and psychology filters', () => {
    const winner = createEsWinner();
    createEsLoser();
    runtime.psychology.save({
      positionId: winner.id,
      phase: 'post_trade',
      mentalState: null,
      postTradeEmotion: null,
      confidenceScore: null,
      patienceScore: null,
      pressureScore: null,
      focusScore: null,
      fomo: true,
      hesitation: null,
      revengeTrading: null,
      earlyExit: null,
      lateEntry: null,
      overtrading: null,
      ruleViolation: null,
      sizeIncrease: null,
      thoughtNotes: null,
      reviewNotes: null,
    });

    expect(report({ accountId, sessionName: 'London' }).datasets[0]!.n).toBe(1);
    expect(report({ accountId, setupTypeId: setupA }).datasets[0]!.n).toBe(1);
    expect(report({ accountId, ruleAdherence: 'followed' }).datasets[0]!.n).toBe(1);
    expect(report({ accountId, psychologyFlag: 'fomo' }).datasets[0]!.n).toBe(1);
    expect(report({ accountId, fromDate: '2026-12-02' }).datasets[0]!.n).toBe(1);
    expect(report({ accountId, toDate: '2026-12-01' }).datasets[0]!.n).toBe(1);
    expect(report({ accountId, sessionName: 'Asia' }).datasets[0]!.n).toBe(0);
  });

  it('excludes demo records by default and never mixes them silently', () => {
    createEsWinner();
    runtime.trades.seedDemo();

    const excluded = report();
    expect(excluded.datasets[0]!.n).toBe(1);
    expect(excluded.demoIncluded).toBe(false);

    const only = report({ demo: 'only' });
    expect(only.datasets[0]!.n).toBeGreaterThan(0);
    expect(only.demoIncluded).toBe(true);

    const included = report({ demo: 'include' });
    expect(included.datasets[0]!.n).toBeGreaterThan(excluded.datasets[0]!.n);
    expect(included.notes.join(' ')).toContain('Demo records');
  });

  it('blocks a position whose currency differs from the account base currency', () => {
    createCfd(cfdEurId, '2026-12-04');

    const result = report({ accountId, scope: 'index_cfd' });
    const dataset = result.datasets[0]!;
    expect(dataset.n).toBe(1);
    expect(dataset.currencies).toEqual(['EUR', 'USD']);
    expect(dataset.currency).toBeNull();
    expect(dataset.currencyLocked).toBe(true);
    expect(dataset.metrics.netPnl.value).toBeNull();
    expect(dataset.metrics.netPnl.reason).toBe('mixed_currency');
    expect(dataset.equity.blockedReason).toBe('mixed_currency');
  });

  it('blocks money metrics for mixed currencies inside one asset class', () => {
    createCfd(cfdUsdId, '2026-12-03');
    createCfd(cfdEurId, '2026-12-04');

    const result = report({ accountId, scope: 'index_cfd' });
    const dataset = result.datasets[0]!;
    expect(dataset.n).toBe(2);
    expect(dataset.currencies).toEqual(['EUR', 'USD']);
    expect(dataset.currencyLocked).toBe(true);
    expect(dataset.metrics.netPnl.value).toBeNull();
    expect(dataset.metrics.netPnl.reason).toBe('mixed_currency');
    expect(dataset.metrics.profitFactor.value).toBeNull();
    expect(dataset.metrics.maxDrawdown.value).toBeNull();
    expect(dataset.equity.blockedReason).toBe('mixed_currency');
    expect(dataset.equity.includedCount).toBe(0);
    expect(dataset.metrics.winRate.value).toBe(1);
    expect(dataset.metrics.expectancyR.value).toBeCloseTo(0.49, 12);
    expect(result.notes.join(' ')).toContain('Multiple currencies');
  });

  it('keeps an unknown net P/L unknown and reports coverage', () => {
    runtime.trades.create(
      tradeInput({
        commissionMicros: null,
        feeMicros: null,
      }),
    );
    createEsLoser();

    const result = report({ accountId });
    const dataset = result.datasets[0]!;
    expect(dataset.n).toBe(2);
    expect(dataset.metrics.netPnl.n).toBe(1);
    expect(dataset.metrics.netPnl.coverage).toBe(0.5);
    expect(dataset.metrics.netPnl.value).toBe(-52_500_000);
    expect(dataset.metrics.expectancyCurrency.value).toBeNull();
    expect(dataset.metrics.expectancyCurrency.reason).toBe('incomplete_net_pnl');
    expect(dataset.metrics.winRate.value).toBe(0);
    expect(dataset.dataIssues.some((issue) => issue.code === 'NET_PNL_UNKNOWN')).toBe(true);
  });

  it('rejects invalid filters without changing stored data', () => {
    createEsWinner();
    const before = runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as {
      count: number;
    };
    expect(() => report({ fromDate: 'not-a-date' })).toThrow(ServiceError);
    expect(() => report({ minSample: 0 })).toThrow(ServiceError);
    expect(() => report({ unknownField: true } as never)).toThrow(ServiceError);
    const after = runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as {
      count: number;
    };
    expect(after.count).toBe(before.count);
  });

  it('does not use MES data to infer ES futures order flow', () => {
    runtime.trades.create(
      tradeInput({
        instrumentId: mesId,
        initialStopPriceMicros: price(4999),
        legs: [leg('buy', 2, 5000, 10), leg('sell', 2, 5001, 20, 'exit')],
        commissionMicros: 1_000_000,
      }),
    );
    const result = report({ accountId });
    expect(result.datasets[0]!.n).toBe(1);
    expect(result.datasets[0]!.metrics.netPnl.value).toBe(9_000_000);
    expect(result.datasets[0]!.breakdowns.instrument.map((group) => group.key)).toEqual([mesId]);
  });
});
