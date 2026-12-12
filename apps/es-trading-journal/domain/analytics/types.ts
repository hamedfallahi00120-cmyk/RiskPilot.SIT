import type {
  AssetClass,
  ContextQuality,
  PositionSide,
  QualityClass,
  RuleAdherence,
  TradeSource,
} from '@domain/trading/types';
import type { BehaviourFlag } from '@domain/review/types';

export const ANALYTICS_SCOPES = ['default', 'futures', 'index_cfd', 'all'] as const;
export type AnalyticsScope = (typeof ANALYTICS_SCOPES)[number];

export const ANALYTICS_DEMO_MODES = ['exclude', 'include', 'only'] as const;
export type AnalyticsDemoMode = (typeof ANALYTICS_DEMO_MODES)[number];

export const CONTEXT_EVIDENCE_FLAGS = [
  'absorption',
  'dam_pressure',
  'big_trades',
  'dom_confirmation',
  'footprint_confirmation',
  'price_reaction',
] as const;
export type ContextEvidenceFlag = (typeof CONTEXT_EVIDENCE_FLAGS)[number];

export const METRIC_IDS = [
  'grossPnl',
  'costs',
  'netPnl',
  'winRate',
  'netProfit',
  'netLoss',
  'profitFactor',
  'averageWin',
  'averageLoss',
  'averageWinLossRatio',
  'expectancyCurrency',
  'expectancyR',
  'maxDrawdown',
  'maxDrawdownPercent',
  'ruleAdherence',
  'averageExecutionScore',
] as const;
export type MetricId = (typeof METRIC_IDS)[number];

export const METRIC_UNITS = ['currency', 'percent', 'ratio', 'r', 'count', 'score'] as const;
export type MetricUnit = (typeof METRIC_UNITS)[number];

export const BREAKDOWN_DIMENSIONS = [
  'setup',
  'session',
  'marketCondition',
  'entryLocation',
  'contextQuality',
  'instrument',
  'account',
  'ruleAdherence',
  'executionScore',
  'evidenceCombination',
  'psychologyFlag',
] as const;
export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

export type BreakdownLabelKind =
  'text' | 'setup' | 'contextQuality' | 'adherence' | 'score' | 'psychFlag' | 'evidenceCombination';

export interface AnalyticsFilter {
  fromDate: string | null;
  toDate: string | null;
  accountId: string | null;
  instrumentId: string | null;
  scope: AnalyticsScope;
  source: TradeSource | null;
  sessionName: string | null;
  setupTypeId: string | null;
  entryLocation: string | null;
  marketCondition: string | null;
  contextQuality: ContextQuality | null;
  ruleAdherence: RuleAdherence | null;
  psychologyFlag: BehaviourFlag | null;
  demo: AnalyticsDemoMode;
  minSample: number;
}

export interface PsychologyFlagSummary {
  flags: Record<BehaviourFlag, boolean | null>;
}

export interface AnalyticsPosition {
  id: string;
  tradingDate: string;
  openedAtUtc: string | null;
  closedAtUtc: string | null;
  accountId: string | null;
  accountAlias: string | null;
  accountStartingBalanceMicros: number | null;
  accountBaseCurrency: string | null;
  instrumentId: string;
  instrumentSymbol: string;
  instrumentDisplayName: string;
  assetClass: AssetClass;
  marketVenue: string;
  currency: string;
  sessionName: string;
  setupTypeId: string | null;
  setupTypeNameEn: string | null;
  setupTypeNameFa: string | null;
  entryLocation: string | null;
  marketCondition: string | null;
  contextQuality: ContextQuality;
  side: PositionSide;
  source: TradeSource;
  externalPositionId: string | null;
  grossPnlMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  netPnlMicros: number | null;
  averageEntryPriceMicros: number | null;
  initialStopPriceMicros: number | null;
  quantityOpenedMicros: number;
  quantityClosedMicros: number;
  storedInitialRiskMicros: number | null;
  tickSizeMicros: number | null;
  tickValueMicros: number | null;
  executionScore: number | null;
  ruleAdherence: RuleAdherence;
  qualityClass: QualityClass;
  contextFlags: Record<ContextEvidenceFlag, boolean | null>;
  psychology: PsychologyFlagSummary | null;
}

export type RiskSource = 'computed' | 'stored' | 'none';
export type Outcome = 'win' | 'loss' | 'breakeven' | 'unknown';

export interface AnalyticsTraceRow {
  positionId: string;
  tradingDate: string;
  closedAtUtc: string | null;
  instrumentSymbol: string;
  assetClass: AssetClass;
  accountAlias: string | null;
  currency: string;
  source: TradeSource;
  externalPositionId: string | null;
  grossPnlMicros: number | null;
  netPnlMicros: number | null;
  initialRiskMicros: number | null;
  riskSource: RiskSource;
  realizedR: number | null;
  outcome: Outcome;
  ruleAdherence: RuleAdherence;
  executionScore: number | null;
  qualityClass: QualityClass;
  includedInEquity: boolean;
}

export interface MetricDefinition {
  id: MetricId;
  formula: string;
  unit: MetricUnit;
  requiredFields: readonly string[];
  missingTreatment: string;
  decisionRefs: readonly string[];
  countingUnit:
    'closed_position' | 'known_net_pnl' | 'defined_r' | 'reviewed_position' | 'scored_position';
}

export interface MetricResult {
  id: MetricId;
  value: number | null;
  unit: MetricUnit;
  n: number;
  eligible: number;
  coverage: number | null;
  complete: boolean;
  smallSample: boolean;
  reason: string | null;
  extras?: Record<string, number>;
}

export interface EquityPoint {
  sequence: number;
  positionId: string | null;
  closedAtUtc: string | null;
  netPnlMicros: number | null;
  equityMicros: number;
  peakMicros: number;
  drawdownMicros: number;
  drawdownPercent: number | null;
}

export type EquityBlockedReason = 'mixed_currency';

/**
 * Percentage drawdown needs a positive, explicitly configured starting equity. It is not
 * derived from account balances because those may be unknown or differently denominated.
 */
export type EquityPercentageBlockedReason = 'missing_combined_starting_equity';

export interface EquitySeries {
  startingBalanceMicros: number;
  points: EquityPoint[];
  maxDrawdownMicros: number | null;
  maxDrawdownPercent: number | null;
  includedCount: number;
  excludedPositionIds: string[];
  complete: boolean;
  blockedReason: EquityBlockedReason | null;
  percentageBlockedReason: EquityPercentageBlockedReason | null;
}

export interface BreakdownGroup {
  key: string;
  label: string;
  labelKind: BreakdownLabelKind;
  n: number;
  netPnlMicros: number | null;
  netPnlCoverage: number | null;
  winRate: number | null;
  winRateN: number;
  averageR: number | null;
  averageRN: number;
  rCoverage: number | null;
  smallSample: boolean;
  positionIds: string[];
}

export interface QualityOutcomeMatrix {
  goodPositive: number;
  goodNegative: number;
  badPositive: number;
  badNegative: number;
  unclassified: number;
  classified: number;
  coverage: number | null;
}

export interface PsychologyFlagFrequency {
  flag: BehaviourFlag;
  yesCount: number;
  noCount: number;
  unknownCount: number;
  rate: number | null;
  positionIdsYes: string[];
}

export interface PsychologyFrequency {
  reviewedPositions: number;
  coverage: number | null;
  anyFlagCount: number;
  anyFlagRate: number | null;
  overlapCount: number;
  flags: PsychologyFlagFrequency[];
}

export interface AnalyticsDataIssue {
  code: string;
  positionId: string | null;
  message: string;
}

export interface AnalyticsDataset {
  assetClass: AssetClass | 'all';
  label: string;
  currencies: string[];
  currency: string | null;
  currencyLocked: boolean;
  n: number;
  metrics: Record<MetricId, MetricResult>;
  classification: {
    wins: number;
    losses: number;
    breakeven: number;
    unknown: number;
    knownNetPnl: number;
  };
  equity: EquitySeries;
  breakdowns: Record<BreakdownDimension, BreakdownGroup[]>;
  qualityOutcome: QualityOutcomeMatrix;
  psychology: PsychologyFrequency;
  trace: AnalyticsTraceRow[];
  dataIssues: AnalyticsDataIssue[];
  dateRange: { from: string | null; to: string | null };
}

export interface AnalyticsAccountOption {
  id: string;
  alias: string;
  currency: string;
  isDemo: boolean;
}

export interface AnalyticsInstrumentOption {
  id: string;
  symbol: string;
  displayName: string;
  assetClass: AssetClass;
  currency: string;
}

export interface AnalyticsSetupTypeOption {
  id: string;
  nameEn: string;
  nameFa: string;
}

export interface AnalyticsOptions {
  accounts: AnalyticsAccountOption[];
  instruments: AnalyticsInstrumentOption[];
  setupTypes: AnalyticsSetupTypeOption[];
  sessions: string[];
  entryLocations: string[];
  marketConditions: string[];
  contextQualities: ContextQuality[];
  sources: TradeSource[];
  currencies: string[];
  assetClasses: AssetClass[];
}

export const ANALYTICS_NOTE_CODES = [
  'separate_series',
  'mixed_currency',
  'demo_included',
  'open_excluded',
  'default_scope',
  'psychology_filter',
  'missing_combined_starting_equity',
] as const;

export type AnalyticsNoteCode = (typeof ANALYTICS_NOTE_CODES)[number];

export interface AnalyticsReport {
  filters: AnalyticsFilter;
  resolvedScope: Exclude<AnalyticsScope, 'default'>;
  scopeDefaulted: boolean;
  generatedAtUtc: string;
  metricDefinitionVersion: string;
  datasets: AnalyticsDataset[];
  options: AnalyticsOptions;
  openPositions: number;
  partiallyClosedPositions: number;
  demoIncluded: boolean;
  notes: string[];
  noteCodes: AnalyticsNoteCode[];
}

export interface AnalyticsQueryPayload {
  filter?: Partial<AnalyticsFilter>;
}

export interface AnalyticsReportInput {
  filters: AnalyticsFilter;
  resolvedScope: Exclude<AnalyticsScope, 'default'>;
  scopeDefaulted: boolean;
  positions: readonly AnalyticsPosition[];
  startingBalanceMicros: number;
  openPositions: number;
  partiallyClosedPositions: number;
  demoIncluded: boolean;
  options: AnalyticsOptions;
  metricDefinitionVersion: string;
  generatedAtUtc: string;
  notes?: readonly string[];
  /** Set when percentage drawdown must stay blocked for an all-account report. */
  equityPercentageBlockedReason?: EquityPercentageBlockedReason | null;
}
