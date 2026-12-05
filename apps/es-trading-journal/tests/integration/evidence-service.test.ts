import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import { MAX_EVIDENCE_BYTES, isSafeRelativePath } from '@domain/evidence/files';
import type { EvidenceAttachMetaPayload } from '@shared/review-schemas';
import type { PsychologyInputPayload } from '@shared/review-schemas';
import type { TradeInputPayload } from '@shared/trade-schemas';
import type { TradeLegInput } from '@shared/trade-types';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lz8cAAAAAElFTkSuQmCC',
  'base64',
);
const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (contracts: number) => Math.round(contracts * 1_000_000);
const at = (minute: number) => `2026-12-03T14:${String(minute).padStart(2, '0')}:00.000Z`;

let root: string;
let runtime: JournalRuntime;
let esId: string;
let filesDir: string;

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

function tradeInput(): TradeInputPayload {
  return {
    tradingDate: '2026-12-03',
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
    commissionMicros: 0,
    feeMicros: 0,
    swapMicros: null,
    legs: [leg('buy', 1, 5000, 10), leg('sell', 1, 5001, 20, 'exit')],
    context: null,
    review: null,
  };
}

function meta(positionId: string, overrides: Partial<EvidenceAttachMetaPayload> = {}) {
  return {
    positionId,
    evidenceType: 'chart_context' as const,
    capturedAtUtc: null,
    notes: null,
    ...overrides,
  };
}

function writeImage(name: string, bytes: Buffer = PNG): string {
  const path = join(filesDir, name);
  writeFileSync(path, bytes);
  return path;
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
  root = mkdtempSync(join(tmpdir(), 'es-journal-evidence-'));
  filesDir = mkdtempSync(join(tmpdir(), 'es-journal-evidence-source-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  esId = runtime.instruments.list().find((instrument) => instrument.symbol === 'ES')!.id;
});

afterEach(() => {
  runtime.db.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
});

describe('managed evidence storage', () => {
  it('copies an image into managed storage and stores metadata with a relative path', () => {
    const trade = runtime.trades.create(tradeInput());
    const source = writeImage('context.png');
    const record = runtime.evidence.attachOne(meta(trade.id), source);

    expect(record.status).toBe('active');
    expect(record.integrity).toBe('ok');
    expect(record.relativePath.startsWith('evidence/')).toBe(true);
    expect(record.relativePath).not.toContain('..');
    expect(record.mimeType).toBe('image/png');
    expect(record.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(existsSync(join(root, record.relativePath))).toBe(true);
    expect(existsSync(source)).toBe(true);

    const preview = runtime.evidence.preview(record.id);
    expect(preview.mimeType).toBe('image/png');
    expect(preview.base64).toBe(PNG.toString('base64'));

    const listed = runtime.evidence.list({ positionId: trade.id });
    expect(listed.records).toHaveLength(1);
    expect(listed.counts.chart_context).toBe(1);
  });

  it('rejects unsupported, oversized, empty, and duplicate files', () => {
    const trade = runtime.trades.create(tradeInput());
    const text = join(filesDir, 'note.txt');
    writeFileSync(text, 'not an image');
    expectServiceError(
      () => runtime.evidence.attachOne(meta(trade.id), text),
      'UNSUPPORTED_EVIDENCE_TYPE',
    );

    const empty = join(filesDir, 'empty.png');
    writeFileSync(empty, Buffer.alloc(0));
    expectServiceError(
      () => runtime.evidence.attachOne(meta(trade.id), empty),
      'VALIDATION_FAILED',
    );

    const large = join(filesDir, 'large.png');
    writeFileSync(large, Buffer.concat([PNG, Buffer.alloc(MAX_EVIDENCE_BYTES)]));
    expectServiceError(
      () => runtime.evidence.attachOne(meta(trade.id), large),
      'EVIDENCE_TOO_LARGE',
    );

    const source = writeImage('duplicate.png');
    runtime.evidence.attachOne(meta(trade.id), source);
    expectServiceError(
      () => runtime.evidence.attachOne(meta(trade.id), source),
      'DUPLICATE_EVIDENCE',
    );
    const allowed = runtime.evidence.attachOne(meta(trade.id, { allowDuplicate: true }), source);
    expect(allowed.id).toBeTruthy();
  });

  it('reports a missing file without crashing and refuses to preview it', () => {
    const trade = runtime.trades.create(tradeInput());
    const record = runtime.evidence.attachOne(meta(trade.id), writeImage('missing.png'));
    rmSync(join(root, record.relativePath));

    const listed = runtime.evidence.list({ positionId: trade.id });
    expect(listed.records[0]?.integrity).toBe('missing');
    expect(runtime.evidence.check(record.id).integrity).toBe('missing');
    expectServiceError(() => runtime.evidence.preview(record.id), 'EVIDENCE_MISSING');
  });

  it('detects hash and size mismatches during integrity checks', () => {
    const trade = runtime.trades.create(tradeInput());
    const record = runtime.evidence.attachOne(meta(trade.id), writeImage('integrity.png'));
    const target = join(root, record.relativePath);

    const tampered = Buffer.from(PNG);
    tampered[tampered.length - 2] = tampered[tampered.length - 2]! ^ 0xff;
    writeFileSync(target, tampered);
    expect(runtime.evidence.check(record.id).integrity).toBe('hash_mismatch');

    writeFileSync(target, Buffer.concat([PNG, Buffer.from([0])]));
    expect(runtime.evidence.check(record.id).integrity).toBe('size_mismatch');
    expect(runtime.evidence.list({ positionId: trade.id }).records[0]?.integrity).toBe(
      'size_mismatch',
    );
  });

  it('archives without deleting the file, restores it, and purges only with confirmation', () => {
    const trade = runtime.trades.create(tradeInput());
    const record = runtime.evidence.attachOne(meta(trade.id), writeImage('archive.png'));
    const target = join(root, record.relativePath);

    const archived = runtime.evidence.archive(record.id);
    expect(archived.status).toBe('archived');
    expect(existsSync(target)).toBe(true);
    expect(runtime.evidence.list({ positionId: trade.id }).records).toHaveLength(0);
    expect(
      runtime.evidence.list({ positionId: trade.id, includeArchived: true }).records,
    ).toHaveLength(1);

    const restored = runtime.evidence.restore(record.id);
    expect(restored.status).toBe('active');
    expect(runtime.evidence.list({ positionId: trade.id }).records).toHaveLength(1);

    const purged = runtime.evidence.purge(record.id);
    expect(purged.status).toBe('purged');
    expect(existsSync(target)).toBe(false);
    const afterPurge = runtime.evidence.list({
      positionId: trade.id,
      includeArchived: true,
    });
    expect(afterPurge.records).toHaveLength(0);
    expectServiceError(() => runtime.evidence.preview(record.id), 'EVIDENCE_MISSING');
  });

  it('never deletes files when a trade is archived', () => {
    const trade = runtime.trades.create(tradeInput());
    const record = runtime.evidence.attachOne(meta(trade.id), writeImage('trade-archive.png'));
    runtime.trades.archive(trade.id);
    expect(existsSync(join(root, record.relativePath))).toBe(true);
    expect(runtime.db.prepare('SELECT COUNT(*) AS count FROM evidence_files').get()).toEqual({
      count: 1,
    });
  });

  it('deletes demo evidence files when demo data is removed', () => {
    runtime.trades.seedDemo();
    const demo = runtime.trades.list({ filter: { demo: 'only' } }).rows[0]!;
    const record = runtime.evidence.attachOne(meta(demo.id), writeImage('demo.png'));
    const target = join(root, record.relativePath);
    expect(existsSync(target)).toBe(true);

    runtime.trades.removeDemo();
    expect(existsSync(target)).toBe(false);
    expect(runtime.db.prepare('SELECT COUNT(*) AS count FROM evidence_files').get()).toEqual({
      count: 0,
    });
  });

  it('validates relative paths and rejects traversal', () => {
    expect(isSafeRelativePath('evidence/2026/context.png')).toBe(true);
    expect(isSafeRelativePath('evidence/../escape.png')).toBe(false);
    expect(isSafeRelativePath('/etc/passwd')).toBe(false);
    expect(isSafeRelativePath('evidence\\..\\escape.png')).toBe(false);
  });

  it('survives an app restart with review, psychology, and evidence intact', () => {
    const trade = runtime.trades.create(tradeInput());
    runtime.review.saveReview(trade.id, {
      executionScore: 8,
      ruleAdherence: 'followed',
      setupQualityScore: null,
      contextAccuracyScore: null,
      exitReason: null,
      decisiveEvidence: 'Absorption at the daily VWAP',
      whatHappened: 'Price held the level and expanded',
      lessonLearned: 'Wait for the second test',
      reviewNotes: null,
      whatWentWell: null,
      whatToImprove: null,
    });
    const psychology: PsychologyInputPayload = {
      positionId: trade.id,
      phase: 'pre_trade',
      mentalState: 'calm_focused',
      postTradeEmotion: null,
      confidenceScore: 7,
      patienceScore: 8,
      pressureScore: null,
      focusScore: 9,
      fomo: null,
      hesitation: null,
      revengeTrading: null,
      earlyExit: null,
      lateEntry: null,
      overtrading: null,
      ruleViolation: null,
      sizeIncrease: null,
      thoughtNotes: 'Waited for the second test.',
      reviewNotes: null,
    };
    runtime.psychology.save(psychology);
    const record = runtime.evidence.attachOne(meta(trade.id), writeImage('restart.png'));

    runtime.db.close();
    runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });

    const bundle = runtime.review.bundle(trade.id);
    expect(bundle.detail.review?.lessonLearned).toBe('Wait for the second test');
    expect(bundle.psychology).toHaveLength(1);
    expect(bundle.psychology[0]?.confidenceScore).toBe(7);
    expect(bundle.evidence).toHaveLength(1);
    expect(runtime.evidence.list({ positionId: trade.id }).records[0]?.integrity).toBe('ok');
    expect(runtime.evidence.preview(record.id).base64).toBe(PNG.toString('base64'));
  });

  it('rejects attaching evidence to an archived trade', () => {
    const trade = runtime.trades.create(tradeInput());
    runtime.trades.archive(trade.id);
    expectServiceError(
      () => runtime.evidence.attachOne(meta(trade.id), writeImage('archived.png')),
      'POSITION_ARCHIVED',
    );
  });
});
