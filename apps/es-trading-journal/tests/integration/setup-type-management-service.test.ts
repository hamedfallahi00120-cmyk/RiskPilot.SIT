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

function auditActions(entityId: string): string[] {
  const rows = runtime.db
    .prepare('SELECT action FROM audit_log WHERE entity_id = ? ORDER BY occurred_at_utc, rowid')
    .all(entityId) as Array<{ action: string }>;
  return rows.map((row) => row.action);
}

function customSetupType(nameEn: string) {
  return runtime.setupTypes.create({
    nameEn,
    nameFa: `${nameEn} FA`,
    descriptionEn: null,
    descriptionFa: null,
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'setup-management-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('setup type management service', () => {
  it('edits a custom setup type and records an audit entry', () => {
    const created = customSetupType('Original Setup');

    const updated = runtime.setupTypes.update(created.id, {
      nameEn: 'Renamed Setup',
      nameFa: 'ستاپ تغییرنام',
      descriptionEn: null,
      descriptionFa: null,
    });

    expect(updated.id).toBe(created.id);
    expect(updated.nameEn).toBe('Renamed Setup');
    expect(updated.nameFa).toBe('ستاپ تغییرنام');
    expect(updated.isSystem).toBe(false);
    expect(updated.isActive).toBe(true);

    const listed = runtime.setupTypes.list({ includeInactive: true });
    expect(listed.find((setupType) => setupType.id === created.id)?.nameEn).toBe('Renamed Setup');
    expect(auditActions(created.id)).toContain('setup_type.update');
  });

  it('archives a custom setup type and removes it from new trade options', () => {
    const created = customSetupType('Archive Me');

    const archived = runtime.setupTypes.archive(created.id);

    expect(archived.id).toBe(created.id);
    expect(archived.isActive).toBe(false);
    expect(
      runtime.setupTypes
        .list({ includeInactive: true })
        .find((setupType) => setupType.id === created.id)?.isActive,
    ).toBe(false);
    expect(runtime.trades.options().options.setupTypes.map((item) => item.id)).not.toContain(
      created.id,
    );
    expect(auditActions(created.id)).toContain('setup_type.archive');
  });

  it('preserves historical trade references after the setup type is archived', () => {
    const created = customSetupType('Historical Setup');
    const instrumentId = runtime.instruments.list()[0]!.id;
    const trade = runtime.trades.create(tradeInput(created.id, instrumentId));

    runtime.setupTypes.archive(created.id);

    const stored = runtime.trades.get(trade.id);
    expect(stored.setupTypeId).toBe(created.id);
    expect(stored.setupTypeNameEn).toBe('Historical Setup');
    expect(stored.setupTypeNameFa).toBe('Historical Setup FA');

    const updated = runtime.trades.update(trade.id, tradeInput(created.id, instrumentId));
    expect(updated.setupTypeId).toBe(created.id);
    expect(updated.setupTypeNameEn).toBe('Historical Setup');
  });

  it('rejects an archived setup type when creating a new trade', () => {
    const created = customSetupType('Archived Selection');
    const instrumentId = runtime.instruments.list()[0]!.id;
    runtime.setupTypes.archive(created.id);

    expect(() => runtime.trades.create(tradeInput(created.id, instrumentId))).toThrowError(
      /archived/i,
    );
  });

  it('protects system setup types from edit and archive', () => {
    const system = runtime.setupTypes
      .list({ includeInactive: true })
      .find((setupType) => setupType.isSystem);
    expect(system).toBeDefined();

    expect(() =>
      runtime.setupTypes.update(system!.id, {
        nameEn: 'Tampered System Setup',
        nameFa: 'ستاپ سیستمی دستکاری‌شده',
        descriptionEn: null,
        descriptionFa: null,
      }),
    ).toThrowError(/protected/i);
    expect(() => runtime.setupTypes.archive(system!.id)).toThrowError(/protected/i);

    const stored = runtime.setupTypes
      .list({ includeInactive: true })
      .find((setupType) => setupType.id === system!.id);
    expect(stored?.nameEn).toBe(system!.nameEn);
    expect(stored?.isActive).toBe(true);
  });
});
