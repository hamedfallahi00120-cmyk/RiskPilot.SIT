import type { MetricDefinition, MetricId } from './types';

/**
 * Metric definition catalogue, version 1.0.
 *
 * Every displayed value is calculated from this catalogue. A formula change requires a
 * new metric definition version, a migration note, and a documented recalculation.
 * Decision references point to docs/ES_Trading_Journal/phase-00/OPEN_DECISIONS.md.
 */
export const METRIC_DEFINITIONS: Record<MetricId, MetricDefinition> = {
  grossPnl: {
    id: 'grossPnl',
    formula: 'Σ gross_pnl_micros over closed positions',
    unit: 'currency',
    requiredFields: ['gross_pnl_micros', 'entry/exit legs', 'instrument contract spec'],
    missingTreatment:
      'A position without a computable gross P/L is excluded and reduces coverage. It is never treated as zero.',
    decisionRefs: ['ANALYTICS_SPEC §4.1', 'OD-23'],
    countingUnit: 'closed_position',
  },
  costs: {
    id: 'costs',
    formula: 'Σ (commission_micros + fee_micros + swap_micros) over closed positions',
    unit: 'currency',
    requiredFields: ['commission_micros', 'fee_micros', 'swap_micros'],
    missingTreatment:
      'A position with an unknown commission or fee is excluded and reduces coverage. A null swap is treated as zero, following the Phase 2 aggregate convention.',
    decisionRefs: ['ANALYTICS_SPEC §4.2', 'OD-23'],
    countingUnit: 'closed_position',
  },
  netPnl: {
    id: 'netPnl',
    formula: 'Σ net_pnl_micros over closed positions',
    unit: 'currency',
    requiredFields: ['gross_pnl_micros', 'commission_micros', 'fee_micros'],
    missingTreatment:
      'A position with an unknown cost has unknown net P/L and is excluded from the sum. Coverage shows how much of N is included.',
    decisionRefs: ['ANALYTICS_SPEC §4.3', 'OD-23'],
    countingUnit: 'closed_position',
  },
  winRate: {
    id: 'winRate',
    formula: 'wins ÷ (wins + losses + breakeven) × 100, classified on net P/L',
    unit: 'percent',
    requiredFields: ['net_pnl_micros'],
    missingTreatment:
      'Positions with unknown net P/L are excluded from the denominator. Breakeven is included by default and shown separately.',
    decisionRefs: ['ANALYTICS_SPEC §5', 'OD-03', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  netProfit: {
    id: 'netProfit',
    formula: 'Σ net_pnl_micros where net_pnl_micros > 0',
    unit: 'currency',
    requiredFields: ['net_pnl_micros'],
    missingTreatment: 'Positions with unknown net P/L are excluded and reduce coverage.',
    decisionRefs: ['ANALYTICS_SPEC §6', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  netLoss: {
    id: 'netLoss',
    formula: '|Σ net_pnl_micros where net_pnl_micros < 0|',
    unit: 'currency',
    requiredFields: ['net_pnl_micros'],
    missingTreatment: 'Positions with unknown net P/L are excluded and reduce coverage.',
    decisionRefs: ['ANALYTICS_SPEC §6', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  profitFactor: {
    id: 'profitFactor',
    formula: 'net_profit ÷ net_loss',
    unit: 'ratio',
    requiredFields: ['net_pnl_micros'],
    missingTreatment:
      'Undefined when net loss is zero or no closed position has known net P/L. Never displayed as infinity.',
    decisionRefs: ['ANALYTICS_SPEC §6', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  averageWin: {
    id: 'averageWin',
    formula: 'net_profit ÷ win_count',
    unit: 'currency',
    requiredFields: ['net_pnl_micros'],
    missingTreatment: 'Undefined when win_count is zero. Unknown net P/L is excluded.',
    decisionRefs: ['ANALYTICS_SPEC §7', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  averageLoss: {
    id: 'averageLoss',
    formula: 'net_loss ÷ loss_count, shown as a positive magnitude',
    unit: 'currency',
    requiredFields: ['net_pnl_micros'],
    missingTreatment: 'Undefined when loss_count is zero. Unknown net P/L is excluded.',
    decisionRefs: ['ANALYTICS_SPEC §7', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  averageWinLossRatio: {
    id: 'averageWinLossRatio',
    formula: 'average_win ÷ average_loss',
    unit: 'ratio',
    requiredFields: ['net_pnl_micros'],
    missingTreatment: 'Undefined when either average is undefined or average loss is zero.',
    decisionRefs: ['ANALYTICS_SPEC §7', 'OD-23'],
    countingUnit: 'known_net_pnl',
  },
  expectancyCurrency: {
    id: 'expectancyCurrency',
    formula: 'Σ net_pnl_micros ÷ closed_N',
    unit: 'currency',
    requiredFields: ['net_pnl_micros for every included closed position'],
    missingTreatment:
      'Undefined when any included position has unknown net P/L. It is a historical average, not a prediction.',
    decisionRefs: ['ANALYTICS_SPEC §9', 'OD-23'],
    countingUnit: 'closed_position',
  },
  expectancyR: {
    id: 'expectancyR',
    formula: 'Σ realized_R ÷ defined_R_count',
    unit: 'r',
    requiredFields: ['net_pnl_micros', 'positive initial_risk_micros'],
    missingTreatment:
      'Positions without a positive initial risk are excluded from R and reduce coverage. R is never inferred from the actual loss.',
    decisionRefs: ['ANALYTICS_SPEC §8.2, §9', 'OD-04'],
    countingUnit: 'defined_r',
  },
  maxDrawdown: {
    id: 'maxDrawdown',
    formula: 'max(peak_equity − equity_i) over the ordered equity series',
    unit: 'currency',
    requiredFields: ['net_pnl_micros', 'closed_at_utc', 'position id'],
    missingTreatment:
      'Closed positions with unknown net P/L are excluded and listed. Open positions are excluded. The starting balance is the account balance or zero by default.',
    decisionRefs: ['ANALYTICS_SPEC §10.2', 'OD-06'],
    countingUnit: 'closed_position',
  },
  maxDrawdownPercent: {
    id: 'maxDrawdownPercent',
    formula: 'max((peak_equity − equity_i) ÷ peak_equity × 100) where peak_equity > 0',
    unit: 'percent',
    requiredFields: ['net_pnl_micros', 'closed_at_utc', 'positive peak equity'],
    missingTreatment: 'Undefined when no peak equity is positive. Absolute drawdown remains available.',
    decisionRefs: ['ANALYTICS_SPEC §10.2', 'OD-06'],
    countingUnit: 'closed_position',
  },
  ruleAdherence: {
    id: 'ruleAdherence',
    formula: 'followed_count ÷ reviewed_count × 100',
    unit: 'percent',
    requiredFields: ['rule_adherence in followed, partial, or violated'],
    missingTreatment:
      'Unknown adherence is excluded from the denominator. Partial adherence is excluded from the numerator and reported separately.',
    decisionRefs: ['ANALYTICS_SPEC §12.1', 'OD-05', 'OD-24'],
    countingUnit: 'reviewed_position',
  },
  averageExecutionScore: {
    id: 'averageExecutionScore',
    formula: 'Σ execution_score ÷ scored_count',
    unit: 'score',
    requiredFields: ['execution_score between 1 and 10'],
    missingTreatment: 'Unscored positions are excluded and reduce coverage. The score is owner-recorded.',
    decisionRefs: ['ANALYTICS_SPEC §12.2', 'OD-24'],
    countingUnit: 'scored_position',
  },
};

export const METRIC_DEFINITION_LIST: MetricDefinition[] = Object.values(METRIC_DEFINITIONS);
