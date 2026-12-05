import type { TradeContextInput, TradeInput, TradeReviewInput } from './trade-types';
import type { RuleAdherence } from '@domain/trading/types';

function localDateOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function demoTimestamp(days: number, hourUtc: number, minuteUtc: number): string {
  const base = new Date();
  base.setDate(base.getDate() - days);
  return new Date(
    Date.UTC(base.getFullYear(), base.getMonth(), base.getDate(), hourUtc, minuteUtc, 0, 0),
  ).toISOString();
}

function demoReview(
  executionScore: number | null,
  ruleAdherence: RuleAdherence,
  exitReason: string | null,
): TradeReviewInput {
  return {
    executionScore,
    ruleAdherence,
    setupQualityScore: null,
    contextAccuracyScore: null,
    exitReason,
    decisiveEvidence: null,
    whatHappened: null,
    lessonLearned: null,
    reviewNotes: 'Synthetic demo record. Not real trading history.',
    whatWentWell: null,
    whatToImprove: null,
  };
}

function demoContext(
  values: Partial<
    Pick<
      TradeContextInput,
      | 'absorption'
      | 'damPressure'
      | 'bigTrades'
      | 'domConfirmation'
      | 'footprintConfirmation'
      | 'priceReaction'
    >
  >,
): TradeContextInput {
  return {
    absorption: values.absorption ?? null,
    damPressure: values.damPressure ?? null,
    bigTrades: values.bigTrades ?? null,
    domConfirmation: values.domConfirmation ?? null,
    footprintConfirmation: values.footprintConfirmation ?? null,
    priceReaction: values.priceReaction ?? null,
    volumeProfileContext: null,
    vwapContext: null,
    auctionContext: null,
    notes: 'Synthetic demo record.',
  };
}

/**
 * Clearly labelled synthetic records used only by the removable demo dataset. Prices are
 * aligned to the ES 0.25 tick and the text starts with DEMO so the records can never be
 * mistaken for the owner's real trading history.
 */
export function buildDemoTrades(accountId: string, instrumentId: string): TradeInput[] {
  const base = {
    accountId,
    instrumentId,
    sessionName: 'New York Open',
    contextQuality: 'high' as const,
    setupTypeId: null,
    plannedEntryPriceMicros: null,
    plannedStopPriceMicros: null,
    externalPositionId: null,
    swapMicros: null,
  };

  return [
    {
      ...base,
      tradingDate: localDateOffset(1),
      side: 'long',
      entryLocation: 'Daily VWAP',
      marketCondition: 'Trend',
      thesisText: 'DEMO — Absorption reversal at Daily VWAP with DOM confirmation.',
      invalidationText: 'DEMO — Invalidated below the absorption low.',
      initialStopPriceMicros: 4_998_000_000,
      commissionMicros: 2_500_000,
      feeMicros: 0,
      legs: [
        {
          executionType: 'entry',
          side: 'buy',
          quantityMicros: 1_000_000,
          priceMicros: 5_000_000_000,
          occurredAtUtc: demoTimestamp(1, 14, 35),
        },
        {
          executionType: 'exit',
          side: 'sell',
          quantityMicros: 1_000_000,
          priceMicros: 4_998_500_000,
          occurredAtUtc: demoTimestamp(1, 14, 52),
        },
      ],
      context: demoContext({
        absorption: true,
        domConfirmation: true,
        footprintConfirmation: true,
        priceReaction: true,
      }),
      review: demoReview(8, 'followed', 'Stop Loss'),
    },
    {
      ...base,
      tradingDate: localDateOffset(2),
      side: 'long',
      entryLocation: 'Mid-range / Other',
      marketCondition: 'Transition',
      thesisText: 'DEMO — Late entry without a valid location; plan violation.',
      invalidationText: null,
      initialStopPriceMicros: 5_003_500_000,
      commissionMicros: 5_000_000,
      feeMicros: 0,
      legs: [
        {
          executionType: 'entry',
          side: 'buy',
          quantityMicros: 2_000_000,
          priceMicros: 5_005_000_000,
          occurredAtUtc: demoTimestamp(2, 15, 5),
        },
        {
          executionType: 'exit',
          side: 'sell',
          quantityMicros: 2_000_000,
          priceMicros: 5_006_500_000,
          occurredAtUtc: demoTimestamp(2, 15, 18),
        },
      ],
      context: demoContext({ bigTrades: true }),
      review: demoReview(4, 'violated', 'Manual / Early Exit'),
    },
    {
      ...base,
      tradingDate: localDateOffset(3),
      side: 'long',
      entryLocation: 'P3',
      marketCondition: 'Range',
      thesisText: 'DEMO — Scale-in at P3 with one partial exit.',
      invalidationText: null,
      initialStopPriceMicros: 4_993_000_000,
      commissionMicros: 5_000_000,
      feeMicros: 0,
      legs: [
        {
          executionType: 'entry',
          side: 'buy',
          quantityMicros: 1_000_000,
          priceMicros: 4_995_000_000,
          occurredAtUtc: demoTimestamp(3, 14, 40),
        },
        {
          executionType: 'entry',
          side: 'buy',
          quantityMicros: 1_000_000,
          priceMicros: 4_995_000_000,
          occurredAtUtc: demoTimestamp(3, 14, 44),
        },
        {
          executionType: 'partial_exit',
          side: 'sell',
          quantityMicros: 1_000_000,
          priceMicros: 4_999_000_000,
          occurredAtUtc: demoTimestamp(3, 15, 2),
        },
      ],
      context: demoContext({ damPressure: true, footprintConfirmation: true }),
      review: demoReview(6, 'partial', 'Target / Planned Exit'),
    },
    {
      ...base,
      tradingDate: localDateOffset(4),
      side: 'long',
      entryLocation: 'Previous Week VWAP',
      marketCondition: 'Trend',
      thesisText: 'DEMO — Open position awaiting a later exit.',
      invalidationText: null,
      initialStopPriceMicros: 4_999_000_000,
      commissionMicros: 0,
      feeMicros: 0,
      legs: [
        {
          executionType: 'entry',
          side: 'buy',
          quantityMicros: 1_000_000,
          priceMicros: 5_001_000_000,
          occurredAtUtc: demoTimestamp(4, 14, 45),
        },
      ],
      context: demoContext({ absorption: true }),
      review: demoReview(null, 'unknown', null),
    },
    {
      ...base,
      tradingDate: localDateOffset(5),
      side: 'short',
      entryLocation: 'High / Low',
      marketCondition: 'Range',
      thesisText: 'DEMO — Short responsive rejection at a key high.',
      invalidationText: null,
      initialStopPriceMicros: 5_011_500_000,
      commissionMicros: 2_500_000,
      feeMicros: 0,
      legs: [
        {
          executionType: 'entry',
          side: 'sell',
          quantityMicros: 1_000_000,
          priceMicros: 5_010_000_000,
          occurredAtUtc: demoTimestamp(5, 14, 38),
        },
        {
          executionType: 'exit',
          side: 'buy',
          quantityMicros: 1_000_000,
          priceMicros: 5_008_500_000,
          occurredAtUtc: demoTimestamp(5, 14, 59),
        },
      ],
      context: demoContext({
        absorption: false,
        domConfirmation: true,
        priceReaction: true,
      }),
      review: demoReview(7, 'followed', 'Order Flow Reversal'),
    },
  ];
}
