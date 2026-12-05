export const POSITION_SIDES = ['long', 'short'] as const;
export type PositionSide = (typeof POSITION_SIDES)[number];

export const EXECUTION_SIDES = ['buy', 'sell'] as const;
export type ExecutionSide = (typeof EXECUTION_SIDES)[number];

export const EXECUTION_TYPES = ['entry', 'exit', 'partial_exit', 'correction'] as const;
export type ExecutionType = (typeof EXECUTION_TYPES)[number];

export const POSITION_STATUSES = ['draft', 'open', 'partially_closed', 'closed', 'cancelled'] as const;
export type PositionStatus = (typeof POSITION_STATUSES)[number];

export const CONTEXT_QUALITIES = ['high', 'medium', 'low', 'not_recorded'] as const;
export type ContextQuality = (typeof CONTEXT_QUALITIES)[number];

export const DIRECTION_THESES = ['long', 'short', 'neutral', 'unclear'] as const;
export type DirectionThesis = (typeof DIRECTION_THESES)[number];

export const RULE_ADHERENCE_VALUES = ['unknown', 'followed', 'partial', 'violated'] as const;
export type RuleAdherence = (typeof RULE_ADHERENCE_VALUES)[number];

export const QUALITY_CLASSES = ['unclassified', 'good', 'bad'] as const;
export type QualityClass = (typeof QUALITY_CLASSES)[number];

export const TRADE_SOURCES = ['manual', 'csv_import', 'mt5_riskpilot', 'system', 'demo'] as const;
export type TradeSource = (typeof TRADE_SOURCES)[number];

export const ASSET_CLASSES = ['futures', 'index_cfd', 'forex', 'equity', 'other'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const ENVIRONMENTS = ['demo', 'live', 'prop', 'backtest', 'unknown'] as const;
export type TradingEnvironment = (typeof ENVIRONMENTS)[number];

export const QUANTITY_UNITS = ['contract', 'lot', 'share', 'unit'] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

export const TRADE_RESULTS = ['all', 'win', 'loss', 'breakeven', 'open', 'unknown'] as const;
export type TradeResultFilter = (typeof TRADE_RESULTS)[number];

export interface InstrumentSpec {
  tickSizeMicros: number;
  tickValueMicros: number;
  contractMultiplierMicros: number;
  minQuantityMicros?: number;
  quantityStepMicros?: number;
}

export interface AggregateExecution {
  id?: string;
  executionType: ExecutionType;
  side: ExecutionSide;
  quantityMicros: number;
  priceMicros: number;
  occurredAtUtc: string;
  commissionMicros?: number | null;
  feeMicros?: number | null;
  isCanonical?: boolean;
  deletedAtUtc?: string | null;
}

export interface AggregateInput {
  side: PositionSide;
  executions: readonly AggregateExecution[];
  positionCommissionMicros?: number | null;
  positionFeeMicros?: number | null;
  positionSwapMicros?: number | null;
  initialStopPriceMicros?: number | null;
  spec?: InstrumentSpec | null;
}

export type AggregateIssueCode =
  | 'NO_ENTRY'
  | 'OVER_CLOSED'
  | 'INVALID_LEG_SIDE'
  | 'INVALID_QUANTITY'
  | 'INVALID_PRICE'
  | 'INVALID_TIMESTAMP'
  | 'EXIT_BEFORE_ENTRY'
  | 'PRICE_OFF_TICK'
  | 'QUANTITY_BELOW_MINIMUM'
  | 'QUANTITY_OFF_STEP'
  | 'SPEC_MISSING'
  | 'STOP_EQUALS_ENTRY';

export interface AggregateIssue {
  code: AggregateIssueCode;
  message: string;
  executionId?: string;
}

export interface PositionAggregate {
  status: PositionStatus;
  quantityOpenedMicros: number;
  quantityClosedMicros: number;
  averageEntryPriceMicros: number | null;
  averageExitPriceMicros: number | null;
  grossPnlMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  netPnlMicros: number | null;
  costsComplete: boolean;
  initialRiskMicros: number | null;
  realizedR: number | null;
  openedAtUtc: string | null;
  closedAtUtc: string | null;
  warnings: AggregateIssue[];
  errors: AggregateIssue[];
}

export function openingSideFor(positionSide: PositionSide): ExecutionSide {
  return positionSide === 'long' ? 'buy' : 'sell';
}

export function closingSideFor(positionSide: PositionSide): ExecutionSide {
  return positionSide === 'long' ? 'sell' : 'buy';
}

/**
 * Phase 2 quality classification follows the approved open decision OD-24: it is derived
 * from recorded rule adherence only, never from profit or loss.
 */
export function qualityClassFromAdherence(adherence: RuleAdherence): QualityClass {
  if (adherence === 'followed') return 'good';
  if (adherence === 'violated') return 'bad';
  return 'unclassified';
}
