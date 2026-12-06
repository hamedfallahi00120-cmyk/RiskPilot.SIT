import type {
  AnalyticsPosition,
  ContextEvidenceFlag,
  PsychologyFlagSummary,
} from '@domain/analytics/types';

const ALL_FLAGS_NULL: Record<ContextEvidenceFlag, boolean | null> = {
  absorption: null,
  dam_pressure: null,
  big_trades: null,
  dom_confirmation: null,
  footprint_confirmation: null,
  price_reaction: null,
};

const BASE: AnalyticsPosition = {
  id: 'position-0000-0000-0000-000000000000',
  tradingDate: '2026-11-01',
  openedAtUtc: '2026-11-01T14:55:00.000Z',
  closedAtUtc: '2026-11-01T15:00:00.000Z',
  accountId: 'account-0000-0000-0000-000000000001',
  accountAlias: 'Fixture account',
  accountStartingBalanceMicros: 10_000_000_000,
  accountBaseCurrency: 'USD',
  instrumentId: 'instrument-0000-0000-0000-000000000001',
  instrumentSymbol: 'ES',
  instrumentDisplayName: 'E-mini S&P 500 Futures',
  assetClass: 'futures',
  marketVenue: 'CME',
  currency: 'USD',
  sessionName: 'New York Open',
  setupTypeId: 'setup-0000-0000-0000-000000000001',
  setupTypeNameEn: 'Absorption Reversal',
  setupTypeNameFa: 'بازگشت جذب',
  entryLocation: 'Daily VWAP',
  marketCondition: 'Trend',
  contextQuality: 'high',
  side: 'long',
  source: 'manual',
  externalPositionId: null,
  grossPnlMicros: 0,
  commissionMicros: 0,
  feeMicros: 0,
  swapMicros: 0,
  netPnlMicros: 0,
  averageEntryPriceMicros: 6_000_000_000,
  initialStopPriceMicros: 5_998_000_000,
  quantityOpenedMicros: 1_000_000,
  quantityClosedMicros: 1_000_000,
  storedInitialRiskMicros: null,
  tickSizeMicros: 250_000,
  tickValueMicros: 12_500_000,
  executionScore: null,
  ruleAdherence: 'unknown',
  qualityClass: 'unclassified',
  contextFlags: { ...ALL_FLAGS_NULL },
  psychology: null,
};

type PositionOverrides = Omit<Partial<AnalyticsPosition>, 'contextFlags'> & {
  contextFlags?: Partial<Record<ContextEvidenceFlag, boolean | null>>;
};

export function makePosition(overrides: PositionOverrides): AnalyticsPosition {
  return {
    ...BASE,
    ...overrides,
    contextFlags: { ...ALL_FLAGS_NULL, ...(overrides.contextFlags ?? {}) },
  };
}

export function psych(
  flags: Partial<Record<keyof PsychologyFlagSummary['flags'], boolean | null>>,
): PsychologyFlagSummary {
  return {
    flags: {
      fomo: flags.fomo ?? null,
      hesitation: flags.hesitation ?? null,
      revenge_trading: flags.revenge_trading ?? null,
      early_exit: flags.early_exit ?? null,
      late_entry: flags.late_entry ?? null,
      overtrading: flags.overtrading ?? null,
      rule_violation: flags.rule_violation ?? null,
      size_increase: flags.size_increase ?? null,
    },
  };
}

const SETUP_B = 'setup-0000-0000-0000-000000000002';
const SETUP_C = 'setup-0000-0000-0000-000000000003';

export const W1 = makePosition({
  id: 'w1-0000-0000-0000-000000000001',
  closedAtUtc: '2026-11-01T15:00:00.000Z',
  tradingDate: '2026-11-01',
  grossPnlMicros: 610_000_000,
  commissionMicros: 10_000_000,
  netPnlMicros: 600_000_000,
  initialStopPriceMicros: 5_992_000_000,
  executionScore: 8,
  ruleAdherence: 'followed',
  qualityClass: 'good',
  contextFlags: { absorption: true, dom_confirmation: true },
  psychology: psych({ fomo: true }),
});

export const W2 = makePosition({
  id: 'w2-0000-0000-0000-000000000002',
  closedAtUtc: '2026-11-02T15:00:00.000Z',
  tradingDate: '2026-11-02',
  setupTypeId: SETUP_B,
  setupTypeNameEn: 'Initiative Breakout',
  entryLocation: 'P3',
  marketCondition: 'Range',
  contextQuality: 'medium',
  grossPnlMicros: 305_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: 300_000_000,
  initialStopPriceMicros: 5_997_000_000,
  executionScore: 6,
  ruleAdherence: 'followed',
  qualityClass: 'good',
  contextFlags: { footprint_confirmation: true },
  psychology: psych({ fomo: false }),
});

export const L1 = makePosition({
  id: 'l1-0000-0000-0000-000000000003',
  closedAtUtc: '2026-11-03T15:00:00.000Z',
  tradingDate: '2026-11-03',
  sessionName: 'London',
  contextQuality: 'low',
  grossPnlMicros: -195_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: -200_000_000,
  initialStopPriceMicros: 5_996_000_000,
  executionScore: 4,
  ruleAdherence: 'violated',
  qualityClass: 'bad',
  psychology: psych({ revenge_trading: true }),
});

export const L2 = makePosition({
  id: 'l2-0000-0000-0000-000000000004',
  closedAtUtc: '2026-11-04T15:00:00.000Z',
  tradingDate: '2026-11-04',
  setupTypeId: SETUP_C,
  setupTypeNameEn: 'Failed Auction',
  entryLocation: 'Mid-range / Other',
  marketCondition: 'Range',
  contextQuality: 'medium',
  grossPnlMicros: -95_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: -100_000_000,
  initialStopPriceMicros: 5_998_000_000,
  executionScore: 7,
  ruleAdherence: 'partial',
  qualityClass: 'unclassified',
  contextFlags: { price_reaction: true },
  psychology: psych({ revenge_trading: false }),
});

export const B1 = makePosition({
  id: 'b1-0000-0000-0000-000000000005',
  closedAtUtc: '2026-11-05T15:00:00.000Z',
  tradingDate: '2026-11-05',
  setupTypeId: SETUP_B,
  setupTypeNameEn: 'Initiative Breakout',
  entryLocation: 'P3',
  marketCondition: 'Range',
  grossPnlMicros: 10_000_000,
  commissionMicros: 10_000_000,
  netPnlMicros: 0,
  initialStopPriceMicros: 5_998_000_000,
  executionScore: 5,
  ruleAdherence: 'followed',
  qualityClass: 'good',
});

export const M1 = makePosition({
  id: 'm1-0000-0000-0000-000000000006',
  closedAtUtc: '2026-11-06T15:00:00.000Z',
  tradingDate: '2026-11-06',
  setupTypeId: SETUP_C,
  setupTypeNameEn: 'Failed Auction',
  sessionName: 'London',
  entryLocation: 'Mid-range / Other',
  contextQuality: 'not_recorded',
  grossPnlMicros: -45_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: -50_000_000,
  initialStopPriceMicros: null,
  executionScore: null,
  ruleAdherence: 'unknown',
  qualityClass: 'unclassified',
  psychology: psych({ fomo: true, revenge_trading: true }),
});

export const G1 = makePosition({
  id: 'g1-0000-0000-0000-000000000007',
  closedAtUtc: '2026-11-07T15:00:00.000Z',
  tradingDate: '2026-11-07',
  grossPnlMicros: 50_000_000,
  commissionMicros: null,
  feeMicros: null,
  swapMicros: null,
  netPnlMicros: null,
  initialStopPriceMicros: 5_998_000_000,
  executionScore: 9,
  ruleAdherence: 'followed',
  qualityClass: 'good',
  contextFlags: { absorption: true },
});

export const F1 = makePosition({
  id: 'f1-0000-0000-0000-000000000008',
  closedAtUtc: '2026-11-08T15:00:00.000Z',
  tradingDate: '2026-11-08',
  grossPnlMicros: 105_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: 100_000_000,
  initialStopPriceMicros: 6_000_000_000,
  executionScore: 10,
  ruleAdherence: 'followed',
  qualityClass: 'good',
  contextFlags: { dom_confirmation: true },
});

export const S1 = makePosition({
  id: 's1-0000-0000-0000-000000000009',
  closedAtUtc: '2026-11-09T15:00:00.000Z',
  tradingDate: '2026-11-09',
  setupTypeId: SETUP_B,
  setupTypeNameEn: 'Initiative Breakout',
  sessionName: 'London',
  entryLocation: 'High / Low',
  side: 'short',
  grossPnlMicros: 255_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: 250_000_000,
  initialStopPriceMicros: 6_005_000_000,
  executionScore: 9,
  ruleAdherence: 'followed',
  qualityClass: 'good',
  contextFlags: { absorption: true, footprint_confirmation: true },
  psychology: psych({ early_exit: false }),
});

export const X1 = makePosition({
  id: 'x1-0000-0000-0000-000000000010',
  closedAtUtc: '2026-11-10T15:00:00.000Z',
  tradingDate: '2026-11-10',
  marketCondition: 'Range',
  contextQuality: 'medium',
  grossPnlMicros: 55_000_000,
  commissionMicros: 5_000_000,
  netPnlMicros: 50_000_000,
  initialStopPriceMicros: 5_999_000_000,
  executionScore: 8,
  ruleAdherence: 'followed',
  qualityClass: 'good',
  contextFlags: { dam_pressure: true },
});

export const FIXTURE_POSITIONS: AnalyticsPosition[] = [W1, W2, L1, L2, B1, M1, G1, F1, S1, X1];

export const REFERENCE_POSITIONS: AnalyticsPosition[] = [
  makePosition({
    id: 'ref-a',
    tradingDate: '2026-11-01',
    closedAtUtc: '2026-11-01T15:00:00.000Z',
    grossPnlMicros: 600_000_000,
    commissionMicros: 6_000_000,
    netPnlMicros: 594_000_000,
    averageEntryPriceMicros: 6_000_666_667,
    initialStopPriceMicros: 5_998_000_000,
    quantityOpenedMicros: 3_000_000,
    quantityClosedMicros: 3_000_000,
    executionScore: 8,
    ruleAdherence: 'followed',
    qualityClass: 'good',
  }),
  makePosition({
    id: 'ref-b',
    tradingDate: '2026-11-02',
    closedAtUtc: '2026-11-02T15:00:00.000Z',
    averageEntryPriceMicros: 6_010_000_000,
    initialStopPriceMicros: 6_006_000_000,
    grossPnlMicros: -200_000_000,
    commissionMicros: 2_000_000,
    netPnlMicros: -202_000_000,
    executionScore: 6,
    ruleAdherence: 'followed',
    qualityClass: 'good',
  }),
  makePosition({
    id: 'ref-c',
    tradingDate: '2026-11-03',
    closedAtUtc: '2026-11-03T15:00:00.000Z',
    averageEntryPriceMicros: 6_020_000_000,
    initialStopPriceMicros: 6_016_000_000,
    grossPnlMicros: 0,
    commissionMicros: 2_000_000,
    netPnlMicros: -2_000_000,
    executionScore: 7,
    ruleAdherence: 'followed',
    qualityClass: 'good',
  }),
];

export const MIXED_CURRENCY_POSITIONS: AnalyticsPosition[] = [
  W1,
  { ...S1, currency: 'EUR', accountStartingBalanceMicros: 10_000_000_000 },
];

export const EXPECTED = {
  n: 10,
  classification: { wins: 5, losses: 3, breakeven: 1, unknown: 1, knownNetPnl: 9 },
  grossPnlMicros: 1_055_000_000,
  costsMicros: 55_000_000,
  netPnlMicros: 950_000_000,
  netProfitMicros: 1_300_000_000,
  netLossMicros: 350_000_000,
  profitFactor: 1300 / 350,
  winRate: 5 / 9,
  averageWinMicros: 260_000_000,
  averageLossMicros: 350_000_000 / 3,
  averageWinLossRatio: 260 / (350 / 3),
  expectancyCurrency: null,
  expectancyR: 0.5,
  definedRCount: 7,
  ruleAdherence: 7 / 9,
  averageExecutionScore: 66 / 9,
  maxDrawdownMicros: 350_000_000,
  maxDrawdownPercent: 350 / 10900,
  qualityOutcome: {
    goodPositive: 6,
    goodNegative: 0,
    badPositive: 0,
    badNegative: 1,
    unclassified: 3,
    classified: 7,
  },
  psychology: {
    reviewedPositions: 6,
    anyFlagCount: 3,
    anyFlagRate: 3 / 6,
    overlapCount: 1,
    fomoYes: 2,
    revengeYes: 2,
  },
};
