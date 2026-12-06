import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const TRADE_COUNT = 2_000;
const price = (dollars: number) => Math.round(dollars * 1_000_000);
const quantity = (units: number) => Math.round(units * 1_000_000);
const SESSION_NAMES = ['New York Open', 'London'];

function isoMinute(index: number, minuteOffset = 0): string {
  const day = String((index % 28) + 1).padStart(2, '0');
  const minute = String(10 + minuteOffset).padStart(2, '0');
  return `2026-11-${day}T14:${minute}:00.000Z`;
}

function tradePayload(
  index: number,
  accountId: string,
  instrumentId: string,
  setupTypeId: string,
  sessionName: string,
) {
  const entry = 5000 + (index % 100);
  const exit = entry + (index % 2 === 0 ? 2 : -1);
  return {
    tradingDate: `2026-11-${String((index % 28) + 1).padStart(2, '0')}`,
    sessionName,
    accountId,
    instrumentId,
    side: 'long' as const,
    setupTypeId,
    entryLocation: index % 3 === 0 ? 'Daily VWAP' : 'P3',
    contextQuality: index % 2 === 0 ? 'high' : 'medium',
    marketCondition: index % 2 === 0 ? 'Trend' : 'Range',
    thesisText: null,
    invalidationText: null,
    initialStopPriceMicros: price(entry - 4),
    plannedEntryPriceMicros: null,
    plannedStopPriceMicros: null,
    externalPositionId: null,
    commissionMicros: price(2.5),
    feeMicros: 0,
    swapMicros: null,
    legs: [
      {
        executionType: 'entry' as const,
        side: 'buy' as const,
        quantityMicros: quantity(1),
        priceMicros: price(entry),
        occurredAtUtc: isoMinute(index),
        commissionMicros: null,
        feeMicros: null,
        externalOrderId: null,
        externalDealId: null,
        notes: null,
      },
      {
        executionType: 'exit' as const,
        side: 'sell' as const,
        quantityMicros: quantity(1),
        priceMicros: price(exit),
        occurredAtUtc: isoMinute(index, 10),
        commissionMicros: null,
        feeMicros: null,
        externalOrderId: null,
        externalDealId: null,
        notes: null,
      },
    ],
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
      executionScore: 7,
      ruleAdherence: index % 4 === 0 ? ('violated' as const) : ('followed' as const),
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
  };
}

describe('release performance benchmark', () => {
  it('handles a documented 2000-trade dataset within release budgets', () => {
    const root = mkdtempSync(join(tmpdir(), 'es-journal-perf-'));
    let runtime: JournalRuntime | null = null;
    try {
      const startupStarted = performance.now();
      runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'perf' });
      const startupMs = performance.now() - startupStarted;

      const es = runtime.instruments.list().find((instrument) => instrument.symbol === 'ES')!;
      const account = runtime.accounts.create({
        displayName: 'Performance account',
        accountAlias: 'perf-account',
        broker: null,
        server: null,
        platform: 'manual',
        environment: 'live',
        baseCurrency: 'USD',
        startingBalanceMicros: 100_000_000_000,
      });
      const setups = runtime.setupTypes.list();

      const seedStarted = performance.now();
      for (let index = 0; index < TRADE_COUNT; index += 1) {
        runtime.trades.create(
          tradePayload(
            index,
            account.id,
            es.id,
            setups[index % setups.length]!.id,
            SESSION_NAMES[index % SESSION_NAMES.length]!,
          ),
        );
      }
      const seedMs = performance.now() - seedStarted;

      const listStarted = performance.now();
      const list = runtime.trades.list({
        filter: {},
        sort: { field: 'tradingDate', direction: 'desc' },
      });
      const listMs = performance.now() - listStarted;

      const reportStarted = performance.now();
      const report = runtime.analytics.report({ filter: {} });
      const reportMs = performance.now() - reportStarted;

      const csvPath = join(root, 'performance-export.csv');
      const csvStarted = performance.now();
      const csv = runtime.data.exportCsv(csvPath);
      const csvMs = performance.now() - csvStarted;

      const backupStarted = performance.now();
      const backup = runtime.data.createBackup();
      const backupMs = performance.now() - backupStarted;

      const results = {
        measuredAtUtc: new Date().toISOString(),
        environment: {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          cpuCount: cpus().length,
          totalMemoryMb: Math.round(totalmem() / 1024 / 1024),
        },
        tradeCount: TRADE_COUNT,
        startupMs: Math.round(startupMs),
        seedMs: Math.round(seedMs),
        listMs: Math.round(listMs),
        analyticsReportMs: Math.round(reportMs),
        csvExportMs: Math.round(csvMs),
        backupMs: Math.round(backupMs),
        listRows: list.rows.length,
        analyticsN: report.datasets[0]?.n ?? 0,
        csvBytes: csv.bytes,
        backupBytes: backup.bytes,
        databaseBytes: statSync(join(root, 'journal.db')).size,
      };
      const outputDirectory = join(process.cwd(), 'docs', 'phase-08');
      mkdirSync(outputDirectory, { recursive: true });
      writeFileSync(
        join(outputDirectory, 'performance-results.json'),
        `${JSON.stringify(results, null, 2)}\n`,
        'utf8',
      );
      console.log(`PERF_RESULTS ${JSON.stringify(results)}`);

      expect(list.total).toBe(TRADE_COUNT);
      expect(report.datasets[0]?.n).toBe(TRADE_COUNT);
      expect(csv.rows).toBe(TRADE_COUNT);
      expect(backup.manifest.recordCounts.positions).toBe(TRADE_COUNT);
      expect(startupMs).toBeLessThan(5_000);
      expect(seedMs).toBeLessThan(120_000);
      expect(listMs).toBeLessThan(3_000);
      expect(reportMs).toBeLessThan(10_000);
      expect(csvMs).toBeLessThan(5_000);
      expect(backupMs).toBeLessThan(20_000);
    } finally {
      runtime?.db.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 300_000);
});
