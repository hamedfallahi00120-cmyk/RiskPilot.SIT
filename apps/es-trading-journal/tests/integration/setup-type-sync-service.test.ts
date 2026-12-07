import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import type { TradeInputPayload } from '@shared/trade-schemas';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const price = (dollars: number) => Math.round(dollars * 1_000_000);

let root: string;
let runtime: JournalRuntime;

function tradeInput(setupTypeId: string, instrumentId: string): TradeInputPayload {
  return {
    tradingDate: '2026-12-01',
    sessionName: 'New York Open',
    accountId: null,
    instrumentId,
    side: 'long',
    setupTypeId,
    entryLocation: 'Daily VWAP',
    contextQuality: 'high',
    marketCondition: 'Trend',
    thesisText: null,
    invalidationText: null,
    initialStopPriceMicros: price(4998),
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
        quantityMicros: 1_000_000,
        priceMicros: price(5000),
        occurredAtUtc: '2026-12-01T14:10:00.000Z',
        commissionMicros: null,
        feeMicros: null,
        externalOrderId: null,
        externalDealId: null,
        notes: null,
      },
      {
        executionType: 'exit',
        side: 'sell',
        quantityMicros: 1_000_000,
        priceMicros: price(5001),
        occurredAtUtc: '2026-12-01T14:20:00.000Z',
        commissionMicros: null,
        feeMicros: null,
        externalOrderId: null,
        externalDealId: null,
        notes: null,
      },
    ],
    context: null,
    review: null,
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'setup-sync-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('setup type catalogue service synchronization', () => {
  it('includes a newly created active setup type in trade options', () => {
    const created = runtime.setupTypes.create({
      nameEn: 'Custom Liquidity Sweep',
      nameFa: 'جاروی نقدینگی',
      descriptionEn: null,
      descriptionFa: null,
    });

    const options = runtime.trades.options();
    expect(options.options.setupTypes.map((item) => item.id)).toContain(created.id);
  });

  it('does not offer an inactive setup type for new trades', () => {
    const created = runtime.setupTypes.create({
      nameEn: 'Deactivated Setup',
      nameFa: 'ستاپ غیرفعال',
      descriptionEn: null,
      descriptionFa: null,
    });
    runtime.db.prepare('UPDATE setup_types SET is_active = 0 WHERE id = ?').run(created.id);

    const options = runtime.trades.options();
    expect(options.options.setupTypes.map((item) => item.id)).not.toContain(created.id);
  });

  it('preserves an existing trade reference when its setup type becomes inactive', () => {
    const created = runtime.setupTypes.create({
      nameEn: 'Historical Setup',
      nameFa: 'ستاپ تاریخی',
      descriptionEn: null,
      descriptionFa: null,
    });
    const instrumentId = runtime.instruments.list()[0]!.id;
    const trade = runtime.trades.create(tradeInput(created.id, instrumentId));

    runtime.db.prepare('UPDATE setup_types SET is_active = 0 WHERE id = ?').run(created.id);

    expect(runtime.trades.get(trade.id).setupTypeId).toBe(created.id);
    expect(runtime.trades.options().options.setupTypes.map((item) => item.id)).not.toContain(
      created.id,
    );
  });
});
