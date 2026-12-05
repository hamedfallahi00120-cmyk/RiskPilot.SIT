import type { PositionFact } from './facts';
import { sumKnownNetMicros } from './facts';
import type {
  AnalyticsDataIssue,
  EquitySeries,
  MetricId,
  MetricResult,
  QualityOutcomeMatrix,
} from './types';
import { METRIC_IDS } from './types';

const CURRENCY_BLOCKED_METRICS: ReadonlySet<MetricId> = new Set([
  'grossPnl',
  'costs',
  'netPnl',
  'netProfit',
  'netLoss',
  'profitFactor',
  'averageWin',
  'averageLoss',
  'averageWinLossRatio',
  'expectancyCurrency',
  'maxDrawdown',
  'maxDrawdownPercent',
]);

interface MetricInput {
  value: number | null;
  n: number;
  eligible: number;
  reason: string | null;
  complete?: boolean;
  extras?: Record<string, number>;
}

function makeMetric(id: MetricId, input: MetricInput, minSample: number): MetricResult {
  const coverage = input.eligible > 0 ? input.n / input.eligible : null;
  return {
    id,
    value: input.value,
    unit: metricUnit(id),
    n: input.n,
    eligible: input.eligible,
    coverage,
    complete: input.complete ?? input.n === input.eligible,
    smallSample: input.n > 0 && input.n < minSample,
    reason: input.reason,
    extras: input.extras,
  };
}

function metricUnit(id: MetricId): MetricResult['unit'] {
  switch (id) {
    case 'winRate':
    case 'ruleAdherence':
    case 'maxDrawdownPercent':
      return 'percent';
    case 'profitFactor':
    case 'averageWinLossRatio':
      return 'ratio';
    case 'expectancyR':
      return 'r';
    case 'averageExecutionScore':
      return 'score';
    case 'grossPnl':
    case 'costs':
    case 'netPnl':
    case 'netProfit':
    case 'netLoss':
    case 'averageWin':
    case 'averageLoss':
    case 'expectancyCurrency':
    case 'maxDrawdown':
      return 'currency';
    default:
      return 'count';
  }
}

function blockedForCurrency(result: MetricResult): MetricResult {
  if (!CURRENCY_BLOCKED_METRICS.has(result.id)) return result;
  return {
    ...result,
    value: null,
    reason: 'mixed_currency',
    complete: false,
  };
}

function sumGross(facts: readonly PositionFact[]): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const fact of facts) {
    if (fact.position.grossPnlMicros === null) continue;
    total += fact.position.grossPnlMicros;
    count += 1;
  }
  return { total, count };
}

function sumCosts(facts: readonly PositionFact[]): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const fact of facts) {
    const { commissionMicros, feeMicros, swapMicros } = fact.position;
    if (commissionMicros === null || feeMicros === null) continue;
    total += commissionMicros + feeMicros + (swapMicros ?? 0);
    count += 1;
  }
  return { total, count };
}

export interface CoreMetricsResult {
  metrics: Record<MetricId, MetricResult>;
  classification: {
    wins: number;
    losses: number;
    breakeven: number;
    unknown: number;
    knownNetPnl: number;
  };
  qualityOutcome: QualityOutcomeMatrix;
  dataIssues: AnalyticsDataIssue[];
}

export function computeCoreMetrics(
  facts: readonly PositionFact[],
  equity: EquitySeries,
  minSample: number,
  currencyLocked: boolean,
): CoreMetricsResult {
  const n = facts.length;
  const knownNet = facts.filter((fact) => fact.position.netPnlMicros !== null);
  const wins = facts.filter((fact) => fact.outcome === 'win');
  const losses = facts.filter((fact) => fact.outcome === 'loss');
  const breakeven = facts.filter((fact) => fact.outcome === 'breakeven');
  const unknown = facts.filter((fact) => fact.outcome === 'unknown');
  const net = sumKnownNetMicros(facts);
  const gross = sumGross(facts);
  const costs = sumCosts(facts);
  const netProfit = knownNet.reduce(
    (total, fact) => total + Math.max(fact.position.netPnlMicros ?? 0, 0),
    0,
  );
  const netLoss = knownNet.reduce(
    (total, fact) => total + Math.max(-(fact.position.netPnlMicros ?? 0), 0),
    0,
  );
  const winRate = knownNet.length > 0 ? wins.length / knownNet.length : null;
  const averageWin = wins.length > 0 ? netProfit / wins.length : null;
  const averageLoss = losses.length > 0 ? netLoss / losses.length : null;
  const averageWinLossRatio =
    averageWin !== null && averageLoss !== null && averageLoss > 0 ? averageWin / averageLoss : null;
  const profitFactor =
    netLoss > 0 ? netProfit / netLoss : netProfit > 0 ? null : knownNet.length > 0 ? null : null;
  const profitFactorReason =
    knownNet.length === 0
      ? 'no_known_net_pnl'
      : netLoss === 0
        ? 'no_losing_trades'
        : null;
  const expectancyCurrency =
    n > 0 && knownNet.length === n ? net.total / n : null;
  const definedR = facts.filter((fact) => fact.realizedR !== null);
  const expectancyR =
    definedR.length > 0
      ? definedR.reduce((total, fact) => total + (fact.realizedR ?? 0), 0) / definedR.length
      : null;
  const reviewed = facts.filter((fact) =>
    ['followed', 'partial', 'violated'].includes(fact.position.ruleAdherence),
  );
  const followed = reviewed.filter((fact) => fact.position.ruleAdherence === 'followed');
  const partial = reviewed.filter((fact) => fact.position.ruleAdherence === 'partial');
  const violated = reviewed.filter((fact) => fact.position.ruleAdherence === 'violated');
  const scored = facts.filter(
    (fact) =>
      fact.position.executionScore !== null &&
      fact.position.executionScore >= 1 &&
      fact.position.executionScore <= 10,
  );
  const averageExecutionScore =
    scored.length > 0
      ? scored.reduce((total, fact) => total + (fact.position.executionScore ?? 0), 0) / scored.length
      : null;

  const metrics: Record<MetricId, MetricResult> = {
    grossPnl: makeMetric(
      'grossPnl',
      {
        value: gross.count > 0 ? gross.total : null,
        n: gross.count,
        eligible: n,
        reason: gross.count === 0 ? 'no_computable_gross_pnl' : null,
      },
      minSample,
    ),
    costs: makeMetric(
      'costs',
      {
        value: costs.count > 0 ? costs.total : null,
        n: costs.count,
        eligible: n,
        reason: costs.count === 0 ? 'no_complete_costs' : null,
      },
      minSample,
    ),
    netPnl: makeMetric(
      'netPnl',
      {
        value: net.count > 0 ? net.total : null,
        n: net.count,
        eligible: n,
        reason: net.count === 0 ? 'no_known_net_pnl' : null,
      },
      minSample,
    ),
    winRate: makeMetric(
      'winRate',
      {
        value: winRate,
        n: knownNet.length,
        eligible: n,
        reason: knownNet.length === 0 ? 'no_known_net_pnl' : null,
        extras: {
          wins: wins.length,
          losses: losses.length,
          breakeven: breakeven.length,
          unknown: unknown.length,
        },
      },
      minSample,
    ),
    netProfit: makeMetric(
      'netProfit',
      {
        value: knownNet.length > 0 ? netProfit : null,
        n: knownNet.length,
        eligible: n,
        reason: knownNet.length === 0 ? 'no_known_net_pnl' : null,
      },
      minSample,
    ),
    netLoss: makeMetric(
      'netLoss',
      {
        value: knownNet.length > 0 ? netLoss : null,
        n: knownNet.length,
        eligible: n,
        reason: knownNet.length === 0 ? 'no_known_net_pnl' : null,
      },
      minSample,
    ),
    profitFactor: makeMetric(
      'profitFactor',
      {
        value: profitFactor,
        n: knownNet.length,
        eligible: n,
        reason: profitFactorReason,
      },
      minSample,
    ),
    averageWin: makeMetric(
      'averageWin',
      {
        value: averageWin,
        n: wins.length,
        eligible: n,
        reason: wins.length === 0 ? 'no_winning_trades' : null,
      },
      minSample,
    ),
    averageLoss: makeMetric(
      'averageLoss',
      {
        value: averageLoss,
        n: losses.length,
        eligible: n,
        reason: losses.length === 0 ? 'no_losing_trades' : null,
      },
      minSample,
    ),
    averageWinLossRatio: makeMetric(
      'averageWinLossRatio',
      {
        value: averageWinLossRatio,
        n: wins.length + losses.length,
        eligible: n,
        reason:
          averageWin === null || averageLoss === null || averageLoss === 0
            ? 'ratio_undefined'
            : null,
      },
      minSample,
    ),
    expectancyCurrency: makeMetric(
      'expectancyCurrency',
      {
        value: expectancyCurrency,
        n: knownNet.length,
        eligible: n,
        reason:
          n === 0
            ? 'no_closed_positions'
            : knownNet.length !== n
              ? 'incomplete_net_pnl'
              : null,
      },
      minSample,
    ),
    expectancyR: makeMetric(
      'expectancyR',
      {
        value: expectancyR,
        n: definedR.length,
        eligible: n,
        reason: definedR.length === 0 ? 'no_defined_r' : null,
      },
      minSample,
    ),
    maxDrawdown: makeMetric(
      'maxDrawdown',
      {
        value: equity.includedCount > 0 ? equity.maxDrawdownMicros : null,
        n: equity.includedCount,
        eligible: n,
        reason: equity.includedCount === 0 ? 'no_drawdown_data' : null,
        complete: equity.complete,
      },
      minSample,
    ),
    maxDrawdownPercent: makeMetric(
      'maxDrawdownPercent',
      {
        value:
          equity.includedCount > 0 && equity.maxDrawdownPercent !== null
            ? equity.maxDrawdownPercent / 100
            : null,
        n: equity.includedCount,
        eligible: n,
        reason:
          equity.includedCount === 0
            ? 'no_drawdown_data'
            : equity.maxDrawdownPercent === null
              ? 'no_positive_peak'
              : null,
        complete: equity.complete,
      },
      minSample,
    ),
    ruleAdherence: makeMetric(
      'ruleAdherence',
      {
        value: reviewed.length > 0 ? followed.length / reviewed.length : null,
        n: reviewed.length,
        eligible: n,
        reason: reviewed.length === 0 ? 'no_reviewed_positions' : null,
        extras: {
          followed: followed.length,
          partial: partial.length,
          violated: violated.length,
          unknown: n - reviewed.length,
        },
      },
      minSample,
    ),
    averageExecutionScore: makeMetric(
      'averageExecutionScore',
      {
        value: averageExecutionScore,
        n: scored.length,
        eligible: n,
        reason: scored.length === 0 ? 'no_scored_positions' : null,
      },
      minSample,
    ),
  };

  const finalMetrics = {} as Record<MetricId, MetricResult>;
  for (const id of METRIC_IDS) {
    finalMetrics[id] = currencyLocked ? blockedForCurrency(metrics[id]) : metrics[id];
  }

  const qualityOutcome = computeQualityOutcome(facts);
  return {
    metrics: finalMetrics,
    classification: {
      wins: wins.length,
      losses: losses.length,
      breakeven: breakeven.length,
      unknown: unknown.length,
      knownNetPnl: knownNet.length,
    },
    qualityOutcome,
    dataIssues: buildDataIssues(facts),
  };
}

function computeQualityOutcome(facts: readonly PositionFact[]): QualityOutcomeMatrix {
  let goodPositive = 0;
  let goodNegative = 0;
  let badPositive = 0;
  let badNegative = 0;
  let unclassified = 0;
  for (const fact of facts) {
    const net = fact.position.netPnlMicros;
    const quality = fact.position.qualityClass;
    if (net === null || (quality !== 'good' && quality !== 'bad')) {
      unclassified += 1;
      continue;
    }
    if (quality === 'good') {
      if (net >= 0) goodPositive += 1;
      else goodNegative += 1;
    } else if (net >= 0) {
      badPositive += 1;
    } else {
      badNegative += 1;
    }
  }
  const classified = goodPositive + goodNegative + badPositive + badNegative;
  return {
    goodPositive,
    goodNegative,
    badPositive,
    badNegative,
    unclassified,
    classified,
    coverage: facts.length > 0 ? classified / facts.length : null,
  };
}

function buildDataIssues(facts: readonly PositionFact[]): AnalyticsDataIssue[] {
  const issues: AnalyticsDataIssue[] = [];
  for (const fact of facts) {
    const position = fact.position;
    if (position.netPnlMicros === null) {
      issues.push({
        code: 'NET_PNL_UNKNOWN',
        positionId: position.id,
        message: 'Net P/L is unknown because a cost or price field is missing.',
      });
    }
    if (position.grossPnlMicros === null) {
      issues.push({
        code: 'GROSS_PNL_UNKNOWN',
        positionId: position.id,
        message: 'Gross P/L is unknown because a price or contract specification is missing.',
      });
    }
    if (fact.riskMicros === null) {
      issues.push({
        code: 'INITIAL_RISK_MISSING',
        positionId: position.id,
        message: 'Initial risk is missing, so realized R is undefined for this position.',
      });
    } else if (fact.riskMicros === 0) {
      issues.push({
        code: 'INITIAL_RISK_ZERO',
        positionId: position.id,
        message: 'Initial risk is zero, so realized R is undefined for this position.',
      });
    }
    if (!position.closedAtUtc) {
      issues.push({
        code: 'CLOSED_AT_MISSING',
        positionId: position.id,
        message: 'The position has no close timestamp and cannot join the equity curve.',
      });
    }
  }
  return issues;
}
