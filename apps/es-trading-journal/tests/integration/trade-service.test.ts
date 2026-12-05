import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import type { TradeInputPayload } from '@shared/trade-schemas';
import type { TradeDetail, TradeLegInput } from '@shared/trade-types';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (contracts: number) => Math.round(contracts * 1_000_000);
const at = (minute: number) => `2026-12-01T14:${String(minute).padStart(2, '0')}:00.000Z`;

let root: string;
let runtime: JournalRuntime;
let esId: string;
let mesId: string;

function leg(
  side: 'buy' | 'sell',
  contracts: number,
  dollars: number,
  minute: number,
  executionType: TradeLegInput['executionType'] = 'entry',
): TradeLegInput {
  return {
    executionType,
    side,
    quantityMicros: qty(contracts),
    priceMicros: price(dollars),
    occurredAtUtc: at(minute),
    commissionMicros: null,
    feeMicros: null,
    externalOrderId: null,
    externalDealId: null,
    notes: null,
  };
}

function input(overrides: Partial<TradeInputPayload> = {}): TradeInputPayload {
  return {
    tradingDate: '2026-12-01',
    sessionName: 'New York Open',
    accountId: null,
    instrumentId: esId,
    side: 'long',
    setupTypeId: null,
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
    context: null,
    review: null,
    ...overrides,
  };
}

function legsOf(detail: TradeDetail): TradeLegInput[] {
  return detail.executions.map((execution) => ({
    id: execution.id,
    executionType: execution.executionType,
    side: execution.side,
    quantityMicros: execution.quantityMicros,
    priceMicros: execution.priceMicros,
    occurredAtUtc: execution.occurredAtUtc,
    commissionMicros: execution.commissionMicros,
    feeMicros: execution.feeMicros,
    externalOrderId: execution.externalOrderId,
    externalDealId: execution.externalDealId,
    notes: execution.notes,
  }));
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
  root = mkdtempSync(join(tmpdir(), 'es-journal-trade-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  const instruments = runtime.instruments.list();
  esId = instruments.find((instrument) => instrument.symbol === 'ES')!.id;
  mesId = instruments.find((instrument) => instrument.symbol === 'MES')!.id;
});

afterEach(() => {
  runtime.db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('manual trade lifecycle', () => {
  it('creates one logical position from multiple fills and persists it exactly once', () => {
    const detail = runtime.trades.create(
      input({
        legs: [
          leg('buy', 1, 5000, 10),
          leg('buy', 1, 5002, 11),
          leg('sell', 1, 5004, 20, 'partial_exit'),
          leg('sell', 1, 5006, 21, 'exit'),
        ],
        commissionMicros: 5_000_000,
      }),
    );

    expect(detail.status).toBe('closed');
    expect(detail.quantityOpenedMicros).toBe(qty(2));
    expect(detail.quantityClosedMicros).toBe(qty(2));
    expect(detail.averageEntryPriceMicros).toBe(price(5001));
    expect(detail.averageExitPriceMicros).toBe(price(5005));
    expect(detail.grossPnlMicros).toBe(400_000_000);
    expect(detail.netPnlMicros).toBe(395_000_000);
    expect(detail.executions).toHaveLength(4);

    const positions = runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as {
      count: number;
    };
    const executions = runtime.db.prepare('SELECT COUNT(*) AS count FROM executions').get() as {
      count: number;
    };
    expect(positions.count).toBe(1);
    expect(executions.count).toBe(4);

    const listed = runtime.trades.list({ filter: {} });
    expect(listed.total).toBe(1);
    expect(listed.rows[0]?.id).toBe(detail.id);
  });

  it('keeps a partial exit open and closes it only when the remaining quantity reaches zero', () => {
    const created = runtime.trades.create(
      input({
        legs: [
          leg('buy', 1, 5000, 10),
          leg('buy', 1, 5000, 11),
          leg('sell', 1, 5001, 20, 'partial_exit'),
        ],
      }),
    );
    expect(created.status).toBe('partially_closed');
    expect(created.closedAtUtc).toBeNull();

    const updated = runtime.trades.update(
      created.id,
      input({
        legs: [...legsOf(created), leg('sell', 1, 5002, 21, 'exit')],
      }),
    );

    expect(updated.status).toBe('closed');
    expect(updated.quantityClosedMicros).toBe(qty(2));
    expect(updated.closedAtUtc).toBe(at(21));
    expect(runtime.trades.list({ filter: {} }).total).toBe(1);
  });

  it('keeps net P/L unknown when costs are not recorded', () => {
    const detail = runtime.trades.create(input({ commissionMicros: null, feeMicros: null }));

    expect(detail.grossPnlMicros).toBe(50_000_000);
    expect(detail.commissionMicros).toBeNull();
    expect(detail.feeMicros).toBeNull();
    expect(detail.netPnlMicros).toBeNull();

    const stored = runtime.db
      .prepare('SELECT commission_micros, fee_micros, net_pnl_micros FROM positions WHERE id = ?')
      .get(detail.id) as {
      commission_micros: number | null;
      fee_micros: number | null;
      net_pnl_micros: number | null;
    };
    expect(stored.commission_micros).toBeNull();
    expect(stored.fee_micros).toBeNull();
    expect(stored.net_pnl_micros).toBeNull();
  });

  it('rejects duplicate external position identifiers without creating a second position', () => {
    runtime.trades.create(input({ externalPositionId: 'ext-100' }));
    expectServiceError(
      () => runtime.trades.create(input({ externalPositionId: 'ext-100' })),
      'DUPLICATE_EXTERNAL_ID',
    );
    expect(runtime.trades.list({ filter: {} }).total).toBe(1);
  });

  it('uses the contract specification that was effective at the trade time', () => {
    const oldTrade = runtime.trades.create(input());
    expect(oldTrade.initialRiskMicros).toBe(100_000_000);

    const instrument = runtime.instruments.list().find((item) => item.id === esId);
    expect(instrument?.spec).not.toBeNull();
    runtime.instruments.versionSpec(esId, {
      tickSizeMicros: instrument!.spec!.tickSizeMicros,
      tickValueMicros: 25_000_000,
      pointValueMicros: 100_000_000,
      contractMultiplierMicros: instrument!.spec!.contractMultiplierMicros,
      minQuantityMicros: instrument!.spec!.minQuantityMicros,
      quantityStepMicros: instrument!.spec!.quantityStepMicros,
      maxQuantityMicros: instrument!.spec!.maxQuantityMicros,
      notes: 'Test contract specification revision.',
    });

    const futureLeg = (side: 'buy' | 'sell', dollars: number, executionType: 'entry' | 'exit') => ({
      ...leg(side, 1, dollars, 10, executionType),
      occurredAtUtc: '2027-01-04T14:10:00.000Z',
    });
    const revisedTrade = runtime.trades.create(
      input({
        tradingDate: '2027-01-04',
        legs: [futureLeg('buy', 5000, 'entry'), futureLeg('sell', 5001, 'exit')],
      }),
    );
    expect(revisedTrade.initialRiskMicros).toBe(200_000_000);
    expect(runtime.trades.get(oldTrade.id).initialRiskMicros).toBe(100_000_000);
  });

  it('keeps external order and deal identifiers separate and rejects duplicate deal IDs', () => {
    const firstLeg = leg('buy', 1, 5000, 10);
    const detail = runtime.trades.create(
      input({
        legs: [
          { ...firstLeg, externalOrderId: 'order-1', externalDealId: 'deal-1' },
          leg('sell', 1, 5001, 20, 'exit'),
        ],
      }),
    );
    expect(detail.executions[0]).toMatchObject({
      externalOrderId: 'order-1',
      externalDealId: 'deal-1',
    });

    expectServiceError(
      () =>
        runtime.trades.create(
          input({
            legs: [
              { ...leg('buy', 1, 5000, 10), externalDealId: 'deal-1' },
              leg('sell', 1, 5001, 20, 'exit'),
            ],
          }),
        ),
      'DUPLICATE_EXTERNAL_ID',
    );
    expect(runtime.trades.list({ filter: {} }).total).toBe(1);
  });

  it('rejects an over-closed trade and leaves the original position unchanged', () => {
    const created = runtime.trades.create(input());
    expectServiceError(
      () =>
        runtime.trades.update(
          created.id,
          input({
            legs: [leg('buy', 1, 5000, 10), leg('sell', 2, 5001, 20, 'exit')],
          }),
        ),
      'VALIDATION_FAILED',
    );

    const reloaded = runtime.trades.get(created.id);
    expect(reloaded.quantityClosedMicros).toBe(qty(1));
    expect(reloaded.netPnlMicros).toBe(47_500_000);
  });

  it('treats instrument and side as immutable on an existing position', () => {
    const created = runtime.trades.create(input());
    expectServiceError(
      () => runtime.trades.update(created.id, input({ instrumentId: mesId })),
      'IMMUTABLE_FIELD',
    );
    expectServiceError(
      () => runtime.trades.update(created.id, input({ side: 'short' })),
      'IMMUTABLE_FIELD',
    );
  });

  it('archives and restores a trade without deleting its executions', () => {
    const created = runtime.trades.create(input());
    const archived = runtime.trades.archive(created.id);
    expect(archived.archived).toBe(true);
    const setupRow = runtime.db
      .prepare('SELECT deleted_at_utc FROM setups WHERE id = ?')
      .get(created.setupId) as { deleted_at_utc: string | null } | undefined;
    expect(setupRow?.deleted_at_utc).toBeNull();

    expect(runtime.trades.list({ filter: {} }).total).toBe(0);
    const archivedOnly = runtime.trades.list({ filter: { archived: 'only' } });
    expect(archivedOnly.total).toBe(1);
    expect(archivedOnly.rows[0]?.archived).toBe(true);

    expectServiceError(() => runtime.trades.update(created.id, input()), 'POSITION_ARCHIVED');

    const restored = runtime.trades.restore(created.id);
    expect(restored.archived).toBe(false);
    expect(runtime.trades.list({ filter: {} }).total).toBe(1);
    expect(restored.executions).toHaveLength(2);
  });

  it('filters by result, source, account, instrument, dates, and free-text search', () => {
    const account = runtime.accounts.create({
      displayName: 'Manual test account',
      accountAlias: 'manual-test',
      broker: null,
      server: null,
      platform: 'manual',
      environment: 'live',
      baseCurrency: 'USD',
      startingBalanceMicros: 0,
    });
    const winner = runtime.trades.create(
      input({
        accountId: account.id,
        externalPositionId: 'search-me-123',
        tradingDate: '2026-12-01',
      }),
    );
    const loser = runtime.trades.create(
      input({
        tradingDate: '2026-11-20',
        legs: [leg('buy', 1, 5000, 10), leg('sell', 1, 4999, 20, 'exit')],
      }),
    );
    runtime.trades.create(
      input({
        instrumentId: mesId,
        side: 'short',
        tradingDate: '2026-12-03',
        legs: [leg('sell', 1, 5000, 10), leg('buy', 1, 5001, 20, 'exit')],
        externalPositionId: 'mes-short',
      }),
    );

    expect(runtime.trades.list({ filter: { result: 'win' } }).rows.map((row) => row.id)).toEqual([
      winner.id,
    ]);
    const lossIds = runtime.trades.list({ filter: { result: 'loss' } }).rows.map((row) => row.id);
    expect(lossIds).toContain(loser.id);
    expect(lossIds).not.toContain(winner.id);
    expect(runtime.trades.list({ filter: { accountId: account.id } }).total).toBe(1);
    expect(runtime.trades.list({ filter: { instrumentId: mesId } }).total).toBe(1);
    expect(runtime.trades.list({ filter: { assetClass: 'futures' } }).total).toBe(3);
    expect(runtime.trades.list({ filter: { source: 'manual' } }).total).toBe(3);
    expect(runtime.trades.list({ filter: { fromDate: '2026-12-01' } }).total).toBe(2);
    expect(runtime.trades.list({ filter: { toDate: '2026-11-30' } }).total).toBe(1);
    expect(runtime.trades.list({ filter: { search: 'search-me' } }).rows[0]?.id).toBe(winner.id);
    expect(runtime.trades.list({ filter: { search: 'does-not-exist' } }).total).toBe(0);
  });

  it('seeds demo records separately and removes only demo data', () => {
    const real = runtime.trades.create(input({ externalPositionId: 'real-1' }));
    const seeded = runtime.trades.seedDemo();
    expect(seeded.demoPositions).toBeGreaterThan(0);
    expect(seeded.canRemove).toBe(true);

    const defaultList = runtime.trades.list({ filter: {} });
    expect(defaultList.total).toBe(1);
    expect(defaultList.demoCount).toBe(seeded.demoPositions);
    expect(defaultList.rows[0]?.id).toBe(real.id);

    const demoOnly = runtime.trades.list({ filter: { demo: 'only' } });
    expect(demoOnly.total).toBe(seeded.demoPositions);
    expect(demoOnly.rows.every((row) => row.isDemo)).toBe(true);
    expect(demoOnly.rows.every((row) => row.source === 'demo')).toBe(true);

    const removed = runtime.trades.removeDemo();
    expect(removed.demoPositions).toBe(0);
    expect(runtime.trades.list({ filter: {} }).total).toBe(1);
    expect(runtime.trades.list({ filter: { demo: 'only' } }).total).toBe(0);
    expect(runtime.trades.get(real.id).executions).toHaveLength(2);
  });

  it('stores UTC timestamps and returns them unchanged', () => {
    const detail = runtime.trades.create(input());
    const stored = runtime.db
      .prepare('SELECT opened_at_utc FROM positions WHERE id = ?')
      .get(detail.id) as { opened_at_utc: string };
    expect(stored.opened_at_utc).toBe(at(10));
    expect(new Date(stored.opened_at_utc).toISOString()).toBe(at(10));
  });
});
