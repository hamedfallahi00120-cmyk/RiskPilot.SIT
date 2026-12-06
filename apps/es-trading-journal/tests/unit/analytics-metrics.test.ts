import { describe, expect, it } from 'vitest';
import { computeAnalyticsDataset } from '@domain/analytics/dataset';
import { buildEquitySeries } from '@domain/analytics/equity';
import { deriveInitialRisk, realizedRFor } from '@domain/analytics/risk';
import type { AnalyticsPosition } from '@domain/analytics/types';
import {
  B1,
  EXPECTED,
  F1,
  FIXTURE_POSITIONS,
  G1,
  L1,
  L2,
  M1,
  MIXED_CURRENCY_POSITIONS,
  REFERENCE_POSITIONS,
  S1,
  W1,
  W2,
  X1,
  makePosition,
} from '../fixtures/analytics-fixtures';

const START = 10_000_000_000;

function dataset(
  positions: AnalyticsPosition[],
  options: { startingBalanceMicros?: number; minSample?: number } = {},
) {
  return computeAnalyticsDataset(positions, {
    assetClass: 'futures',
    startingBalanceMicros: options.startingBalanceMicros ?? START,
    minSample: options.minSample ?? 5,
  });
}

describe('analytics core metrics', () => {
  it('matches the deterministic fixture values', () => {
    const result = dataset(FIXTURE_POSITIONS);
    expect(result.n).toBe(EXPECTED.n);
    expect(result.classification).toEqual(EXPECTED.classification);
    expect(result.metrics.grossPnl.value).toBe(EXPECTED.grossPnlMicros);
    expect(result.metrics.costs.value).toBe(EXPECTED.costsMicros);
    expect(result.metrics.netPnl.value).toBe(EXPECTED.netPnlMicros);
    expect(result.metrics.netProfit.value).toBe(EXPECTED.netProfitMicros);
    expect(result.metrics.netLoss.value).toBe(EXPECTED.netLossMicros);
    expect(result.metrics.profitFactor.value).toBeCloseTo(EXPECTED.profitFactor, 12);
    expect(result.metrics.winRate.value).toBeCloseTo(EXPECTED.winRate, 12);
    expect(result.metrics.averageWin.value).toBe(EXPECTED.averageWinMicros);
    expect(result.metrics.averageLoss.value).toBeCloseTo(EXPECTED.averageLossMicros, 6);
    expect(result.metrics.averageWinLossRatio.value).toBeCloseTo(EXPECTED.averageWinLossRatio, 12);
    expect(result.metrics.expectancyCurrency.value).toBeNull();
    expect(result.metrics.expectancyCurrency.reason).toBe('incomplete_net_pnl');
    expect(result.metrics.expectancyR.value).toBeCloseTo(EXPECTED.expectancyR, 12);
    expect(result.metrics.expectancyR.n).toBe(EXPECTED.definedRCount);
    expect(result.metrics.ruleAdherence.value).toBeCloseTo(EXPECTED.ruleAdherence, 12);
    expect(result.metrics.averageExecutionScore.value).toBeCloseTo(
      EXPECTED.averageExecutionScore,
      12,
    );
    expect(result.metrics.maxDrawdown.value).toBe(EXPECTED.maxDrawdownMicros);
    expect(result.metrics.maxDrawdownPercent.value).toBeCloseTo(EXPECTED.maxDrawdownPercent, 12);
    expect(result.qualityOutcome).toMatchObject(EXPECTED.qualityOutcome);
    expect(result.psychology.reviewedPositions).toBe(EXPECTED.psychology.reviewedPositions);
    expect(result.psychology.anyFlagCount).toBe(EXPECTED.psychology.anyFlagCount);
    expect(result.psychology.anyFlagRate).toBeCloseTo(EXPECTED.psychology.anyFlagRate, 12);
    expect(result.psychology.overlapCount).toBe(EXPECTED.psychology.overlapCount);
  });

  it('shows N, coverage, and small-sample state instead of filling gaps', () => {
    const result = dataset(FIXTURE_POSITIONS, { minSample: 10 });
    expect(result.metrics.netPnl.n).toBe(9);
    expect(result.metrics.netPnl.eligible).toBe(10);
    expect(result.metrics.netPnl.coverage).toBeCloseTo(0.9, 12);
    expect(result.metrics.netPnl.complete).toBe(false);
    expect(result.metrics.netPnl.smallSample).toBe(true);
    expect(result.metrics.expectancyR.n).toBe(7);
    expect(result.metrics.expectancyR.coverage).toBeCloseTo(0.7, 12);
    expect(result.metrics.ruleAdherence.n).toBe(9);
    expect(result.metrics.ruleAdherence.coverage).toBeCloseTo(0.9, 12);
    expect(result.metrics.averageExecutionScore.n).toBe(9);
    expect(result.metrics.maxDrawdown.n).toBe(9);
    expect(result.metrics.maxDrawdown.complete).toBe(false);
    expect(result.dataIssues.some((issue) => issue.code === 'NET_PNL_UNKNOWN')).toBe(true);
    expect(result.dataIssues.some((issue) => issue.code === 'INITIAL_RISK_MISSING')).toBe(true);
    expect(result.dataIssues.some((issue) => issue.code === 'INITIAL_RISK_ZERO')).toBe(true);
  });

  it('reproduces the Phase 0 reference dataset', () => {
    const result = dataset(REFERENCE_POSITIONS, { minSample: 10 });
    expect(result.n).toBe(3);
    expect(result.metrics.grossPnl.value).toBe(400_000_000);
    expect(result.metrics.costs.value).toBe(10_000_000);
    expect(result.metrics.netPnl.value).toBe(390_000_000);
    expect(result.classification).toEqual({
      wins: 1,
      losses: 2,
      breakeven: 0,
      unknown: 0,
      knownNetPnl: 3,
    });
    expect(result.metrics.winRate.value).toBeCloseTo(1 / 3, 12);
    expect(result.metrics.netProfit.value).toBe(594_000_000);
    expect(result.metrics.netLoss.value).toBe(204_000_000);
    expect(result.metrics.profitFactor.value).toBeCloseTo(594 / 204, 12);
    expect(result.metrics.averageWin.value).toBe(594_000_000);
    expect(result.metrics.averageLoss.value).toBe(102_000_000);
    expect(result.metrics.averageWinLossRatio.value).toBeCloseTo(594 / 102, 12);
    expect(result.metrics.expectancyCurrency.value).toBe(130_000_000);
    expect(result.metrics.expectancyR.value).toBeCloseTo(0.155, 6);
    expect(result.metrics.maxDrawdown.value).toBe(204_000_000);
    expect(result.metrics.maxDrawdownPercent.value).toBeCloseTo(204 / 10594, 12);
    expect(result.metrics.ruleAdherence.value).toBe(1);
    expect(result.qualityOutcome).toMatchObject({
      goodPositive: 1,
      goodNegative: 2,
      badPositive: 0,
      badNegative: 0,
      classified: 3,
    });
  });

  it('returns n/a rather than zero for an empty dataset', () => {
    const result = dataset([]);
    expect(result.n).toBe(0);
    expect(result.metrics.netPnl.value).toBeNull();
    expect(result.metrics.netPnl.reason).toBe('no_known_net_pnl');
    expect(result.metrics.winRate.value).toBeNull();
    expect(result.metrics.profitFactor.value).toBeNull();
    expect(result.metrics.averageWin.value).toBeNull();
    expect(result.metrics.averageLoss.value).toBeNull();
    expect(result.metrics.expectancyR.value).toBeNull();
    expect(result.metrics.maxDrawdown.value).toBeNull();
    expect(result.metrics.ruleAdherence.value).toBeNull();
    expect(result.metrics.averageExecutionScore.value).toBeNull();
    expect(result.equity.points).toHaveLength(1);
    expect(result.breakdowns.setup).toEqual([]);
  });

  it('handles only wins without inventing a profit factor or average loss', () => {
    const result = dataset([W1, W2, F1, S1, X1]);
    expect(result.classification.wins).toBe(5);
    expect(result.classification.losses).toBe(0);
    expect(result.metrics.winRate.value).toBe(1);
    expect(result.metrics.netProfit.value).toBe(1_300_000_000);
    expect(result.metrics.netLoss.value).toBe(0);
    expect(result.metrics.profitFactor.value).toBeNull();
    expect(result.metrics.profitFactor.reason).toBe('no_losing_trades');
    expect(result.metrics.averageLoss.value).toBeNull();
    expect(result.metrics.averageWinLossRatio.value).toBeNull();
    expect(result.metrics.expectancyCurrency.value).toBe(260_000_000);
    expect(result.metrics.expectancyR.value).toBeCloseTo(1.375, 12);
  });

  it('handles only losses with a zero profit factor and no average win', () => {
    const result = dataset([L1, L2, M1]);
    expect(result.classification.losses).toBe(3);
    expect(result.metrics.winRate.value).toBe(0);
    expect(result.metrics.netProfit.value).toBe(0);
    expect(result.metrics.netLoss.value).toBe(350_000_000);
    expect(result.metrics.profitFactor.value).toBe(0);
    expect(result.metrics.averageWin.value).toBeNull();
    expect(result.metrics.averageLoss.value).toBeCloseTo(350_000_000 / 3, 6);
    expect(result.metrics.expectancyR.value).toBeCloseTo(-1, 12);
    expect(result.metrics.expectancyR.n).toBe(2);
  });

  it('treats a net breakeven as breakeven, not a win', () => {
    const result = dataset([B1]);
    expect(result.classification).toEqual({
      wins: 0,
      losses: 0,
      breakeven: 1,
      unknown: 0,
      knownNetPnl: 1,
    });
    expect(result.metrics.winRate.value).toBe(0);
    expect(result.metrics.netPnl.value).toBe(0);
    expect(result.metrics.profitFactor.value).toBeNull();
    expect(result.metrics.profitFactor.reason).toBe('no_losing_trades');
    expect(result.metrics.averageWin.value).toBeNull();
    expect(result.metrics.averageLoss.value).toBeNull();
  });

  it('counts a multi-fill position once and uses the weighted entry for risk', () => {
    const result = dataset([REFERENCE_POSITIONS[0]!]);
    expect(result.n).toBe(1);
    expect(result.metrics.netPnl.n).toBe(1);
    const risk = deriveInitialRisk(REFERENCE_POSITIONS[0]!);
    expect(risk.source).toBe('computed');
    expect(risk.micros).toBe(400_000_050);
    expect(realizedRFor(594_000_000, risk.micros)).toBeCloseTo(1.485, 6);
  });

  it('includes fees in costs and net P/L coverage', () => {
    const withFee = makePosition({
      id: 'fee-position',
      closedAtUtc: '2026-12-01T15:00:00.000Z',
      grossPnlMicros: 100_000_000,
      commissionMicros: 3_000_000,
      feeMicros: 7_000_000,
      netPnlMicros: 90_000_000,
    });
    const result = dataset([withFee]);
    expect(result.metrics.costs.value).toBe(10_000_000);
    expect(result.metrics.netPnl.value).toBe(90_000_000);
    expect(result.metrics.costs.coverage).toBe(1);
  });

  it('keeps missing initial risk out of R without changing currency P/L', () => {
    const result = dataset([W1, M1, F1]);
    expect(result.metrics.netPnl.value).toBe(600_000_000 - 50_000_000 + 100_000_000);
    expect(result.metrics.expectancyR.n).toBe(1);
    expect(result.metrics.expectancyR.coverage).toBeCloseTo(1 / 3, 12);
    expect(result.metrics.expectancyR.value).toBeCloseTo(1.5, 12);
    expect(result.dataIssues.filter((issue) => issue.code === 'INITIAL_RISK_MISSING')).toHaveLength(
      1,
    );
    expect(result.dataIssues.filter((issue) => issue.code === 'INITIAL_RISK_ZERO')).toHaveLength(1);
  });

  it('blocks money metrics when currencies are mixed but keeps win rate and R', () => {
    const result = dataset(MIXED_CURRENCY_POSITIONS);
    expect(result.currencyLocked).toBe(true);
    expect(result.currency).toBeNull();
    expect(result.metrics.netPnl.value).toBeNull();
    expect(result.metrics.netPnl.reason).toBe('mixed_currency');
    expect(result.metrics.profitFactor.value).toBeNull();
    expect(result.metrics.maxDrawdown.value).toBeNull();
    expect(result.equity.blockedReason).toBe('mixed_currency');
    expect(result.equity.includedCount).toBe(0);
    expect(result.equity.points).toHaveLength(1);
    expect(result.metrics.winRate.value).toBe(1);
    expect(result.metrics.expectancyR.value).toBeCloseTo(1.25, 12);
  });

  it('groups unclassified and not-recorded categories without inventing labels', () => {
    const unclassified = makePosition({
      id: 'unclassified-position',
      closedAtUtc: '2026-12-02T15:00:00.000Z',
      setupTypeId: null,
      setupTypeNameEn: null,
      entryLocation: null,
      marketCondition: null,
      contextQuality: 'not_recorded',
    });
    const result = dataset([unclassified]);
    expect(result.breakdowns.setup[0]).toMatchObject({
      key: 'unclassified',
      labelKind: 'setup',
      n: 1,
    });
    expect(result.breakdowns.entryLocation[0]?.key).toBe('not_recorded');
    expect(result.breakdowns.marketCondition[0]?.key).toBe('not_recorded');
    expect(result.breakdowns.contextQuality[0]?.key).toBe('not_recorded');
    expect(result.breakdowns.psychologyFlag).toEqual([]);
    expect(result.psychology.reviewedPositions).toBe(0);
    expect(result.psychology.coverage).toBe(0);
  });

  it('applies filtered subsets deterministically', () => {
    const setupA = FIXTURE_POSITIONS.filter(
      (position) => position.setupTypeId === 'setup-0000-0000-0000-000000000001',
    );
    const result = dataset(setupA);
    expect(result.n).toBe(5);
    expect(result.metrics.netPnl.value).toBe(550_000_000);
    expect(result.metrics.winRate.value).toBe(0.75);
    expect(result.metrics.expectancyCurrency.value).toBeNull();
    expect(result.metrics.expectancyR.value).toBeCloseTo(0.5, 12);
  });

  it('orders the equity curve by close time and then position id', () => {
    const first = makePosition({
      id: 'b-position',
      closedAtUtc: '2026-12-01T15:00:00.000Z',
      netPnlMicros: 100_000_000,
    });
    const second = makePosition({
      id: 'a-position',
      closedAtUtc: '2026-12-01T15:00:00.000Z',
      netPnlMicros: -40_000_000,
    });
    const equity = buildEquitySeries([first, second], 1_000_000_000);
    expect(equity.points.map((point) => point.positionId)).toEqual([
      null,
      'a-position',
      'b-position',
    ]);
    expect(equity.points[1]?.equityMicros).toBe(960_000_000);
    expect(equity.points[2]?.equityMicros).toBe(1_060_000_000);
    expect(equity.maxDrawdownMicros).toBe(40_000_000);
  });

  it('does not treat an unknown net P/L as zero in the equity curve', () => {
    const equity = buildEquitySeries([G1], 0);
    expect(equity.includedCount).toBe(0);
    expect(equity.excludedPositionIds).toEqual([G1.id]);
    expect(equity.maxDrawdownMicros).toBeNull();
    expect(equity.complete).toBe(false);
  });
});
