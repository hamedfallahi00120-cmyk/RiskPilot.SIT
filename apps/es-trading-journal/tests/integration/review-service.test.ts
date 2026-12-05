import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import type { PsychologyInputPayload } from '@shared/review-schemas';
import type { TradeInputPayload } from '@shared/trade-schemas';
import type { TradeDetail, TradeLegInput, TradeReviewInput } from '@shared/trade-types';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (contracts: number) => Math.round(contracts * 1_000_000);
const at = (minute: number) => `2026-12-02T14:${String(minute).padStart(2, '0')}:00.000Z`;

let root: string;
let runtime: JournalRuntime;
let esId: string;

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
    ...overrides,
  };
}

function reviewInput(overrides: Partial<TradeReviewInput> = {}): TradeReviewInput {
  return {
    executionScore: 8,
    ruleAdherence: 'followed',
    setupQualityScore: 7,
    contextAccuracyScore: 8,
    exitReason: 'Target reached',
    decisiveEvidence: 'Absorption at the daily VWAP',
    whatHappened: 'Price held the level and expanded',
    lessonLearned: 'Wait for the second test before sizing up',
    reviewNotes: null,
    whatWentWell: null,
    whatToImprove: null,
    ...overrides,
  };
}

function psychologyInput(
  positionId: string,
  overrides: Partial<PsychologyInputPayload> = {},
): PsychologyInputPayload {
  return {
    positionId,
    phase: 'pre_trade',
    mentalState: 'calm_focused',
    postTradeEmotion: null,
    confidenceScore: 7,
    patienceScore: 8,
    pressureScore: null,
    focusScore: 9,
    fomo: null,
    hesitation: false,
    revengeTrading: null,
    earlyExit: null,
    lateEntry: null,
    overtrading: null,
    ruleViolation: null,
    sizeIncrease: null,
    thoughtNotes: 'Waited for the second test.',
    reviewNotes: null,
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
  root = mkdtempSync(join(tmpdir(), 'es-journal-review-'));
  runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  esId = runtime.instruments.list().find((instrument) => instrument.symbol === 'ES')!.id;
});

afterEach(() => {
  runtime.db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('trade review', () => {
  it('saves a review linked to the position and marks the setup reviewed', () => {
    const trade = runtime.trades.create(tradeInput());
    expect(trade.status).toBe('closed');

    const bundle = runtime.review.saveReview(trade.id, reviewInput());
    expect(bundle.positionId).toBe(trade.id);
    expect(bundle.detail.review).toMatchObject({
      positionId: trade.id,
      setupId: trade.setupId,
      executionScore: 8,
      ruleAdherence: 'followed',
      qualityClass: 'good',
      decisiveEvidence: 'Absorption at the daily VWAP',
      whatHappened: 'Price held the level and expanded',
      lessonLearned: 'Wait for the second test before sizing up',
    });
    expect(bundle.detail.setup.status).toBe('reviewed');
    expect(bundle.detail.hasReview).toBe(true);

    const stored = runtime.review.bundle(trade.id).detail.review;
    expect(stored?.qualityClass).toBe('good');
  });

  it('keeps process quality separate from a losing outcome', () => {
    const losing = runtime.trades.create(
      tradeInput({ legs: [leg('buy', 1, 5000, 10), leg('sell', 1, 4998, 20, 'exit')] }),
    );
    expect(losing.netPnlMicros).toBeLessThan(0);
    const bundle = runtime.review.saveReview(losing.id, reviewInput({ ruleAdherence: 'followed' }));
    expect(bundle.detail.review?.qualityClass).toBe('good');
  });

  it('keeps process quality separate from a winning outcome', () => {
    const winning = runtime.trades.create(tradeInput());
    expect(winning.netPnlMicros).toBeGreaterThan(0);
    const bundle = runtime.review.saveReview(
      winning.id,
      reviewInput({ ruleAdherence: 'violated' }),
    );
    expect(bundle.detail.review?.qualityClass).toBe('bad');
  });

  it('preserves unknown values instead of inventing them', () => {
    const trade = runtime.trades.create(tradeInput());
    const bundle = runtime.review.saveReview(
      trade.id,
      reviewInput({
        executionScore: null,
        ruleAdherence: 'unknown',
        setupQualityScore: null,
        contextAccuracyScore: null,
        decisiveEvidence: null,
        whatHappened: null,
        lessonLearned: null,
      }),
    );
    expect(bundle.detail.review?.executionScore).toBeNull();
    expect(bundle.detail.review?.qualityClass).toBe('unclassified');
    expect(bundle.detail.review?.decisiveEvidence).toBeNull();
  });

  it('rejects an invalid score and a review for an archived trade', () => {
    const trade = runtime.trades.create(tradeInput());
    expectServiceError(
      () => runtime.review.saveReview(trade.id, reviewInput({ executionScore: 11 })),
      'VALIDATION_FAILED',
    );
    runtime.trades.archive(trade.id);
    expectServiceError(
      () => runtime.review.saveReview(trade.id, reviewInput()),
      'POSITION_ARCHIVED',
    );
  });

  it('requires the trade to be closed before a post-trade review', () => {
    const open = runtime.trades.create(tradeInput({ legs: [leg('buy', 1, 5000, 10)] }));
    expect(open.status).toBe('open');
    expectServiceError(() => runtime.review.saveReview(open.id, reviewInput()), 'POSITION_OPEN');
  });
});

describe('psychology check-ins', () => {
  it('stores phase-specific self-reported state and preserves unknown flags', () => {
    const trade = runtime.trades.create(tradeInput());
    const bundle = runtime.psychology.save(psychologyInput(trade.id));
    expect(bundle.records).toHaveLength(1);
    expect(bundle.records[0]).toMatchObject({
      phase: 'pre_trade',
      mentalState: 'calm_focused',
      confidenceScore: 7,
      patienceScore: 8,
      pressureScore: null,
      focusScore: 9,
      hesitation: false,
      fomo: null,
      revengeTrading: null,
    });
    expect(bundle.summary.flagYesCounts.fomo).toBe(0);
    expect(bundle.summary.flagUnknownCounts.fomo).toBe(1);
  });

  it('records a post-trade emotion and rejects the wrong phase fields', () => {
    const trade = runtime.trades.create(tradeInput());
    const bundle = runtime.psychology.save(
      psychologyInput(trade.id, {
        phase: 'post_trade',
        mentalState: null,
        postTradeEmotion: 'calm_acceptance',
      }),
    );
    expect(bundle.records[0]?.postTradeEmotion).toBe('calm_acceptance');
    expectServiceError(
      () =>
        runtime.psychology.save(
          psychologyInput(trade.id, {
            phase: 'post_trade',
            mentalState: 'calm_focused',
            postTradeEmotion: 'relief',
          }),
        ),
      'VALIDATION_FAILED',
    );
    expectServiceError(
      () =>
        runtime.psychology.save(
          psychologyInput(trade.id, {
            phase: 'pre_trade',
            mentalState: 'calm_focused',
            postTradeEmotion: 'relief',
          }),
        ),
      'VALIDATION_FAILED',
    );
  });

  it('soft-deletes a check-in and excludes it from the summary', () => {
    const trade = runtime.trades.create(tradeInput());
    runtime.psychology.save(psychologyInput(trade.id));
    expect(runtime.psychology.summary().positions).toBe(1);
    runtime.psychology.remove(trade.id, 'pre_trade');
    expect(runtime.psychology.get(trade.id).records).toHaveLength(0);
    expect(runtime.psychology.summary().positions).toBe(0);
  });

  it('rejects psychology changes on an archived trade', () => {
    const trade = runtime.trades.create(tradeInput());
    runtime.psychology.save(psychologyInput(trade.id));
    runtime.trades.archive(trade.id);
    expectServiceError(() => runtime.psychology.remove(trade.id, 'pre_trade'), 'POSITION_ARCHIVED');
  });

  it('does not infer mental state from the financial result', () => {
    const losing = runtime.trades.create(
      tradeInput({ legs: [leg('buy', 1, 5000, 10), leg('sell', 1, 4998, 20, 'exit')] }),
    );
    const bundle = runtime.psychology.save(
      psychologyInput(losing.id, {
        mentalState: 'calm_focused',
        confidenceScore: 9,
        fomo: null,
        revengeTrading: null,
      }),
    );
    expect(bundle.records[0]?.mentalState).toBe('calm_focused');
    expect(bundle.records[0]?.fomo).toBeNull();
    expect(bundle.records[0]?.revengeTrading).toBeNull();
  });
});

describe('review bundle linkage', () => {
  it('returns the trade, psychology records, and evidence together', () => {
    const trade: TradeDetail = runtime.trades.create(tradeInput());
    runtime.review.saveReview(trade.id, reviewInput());
    runtime.psychology.save(psychologyInput(trade.id));
    const bundle = runtime.review.bundle(trade.id);
    expect(bundle.detail.id).toBe(trade.id);
    expect(bundle.psychology).toHaveLength(1);
    expect(bundle.evidence).toEqual([]);
    expect(bundle.psychologySummary.positions).toBe(1);
  });

  it('returns NOT_FOUND for an unknown position', () => {
    expectServiceError(
      () => runtime.review.bundle('018f1f7e-7b3a-7c4d-8e2f-1234567890ab'),
      'NOT_FOUND',
    );
  });
});
