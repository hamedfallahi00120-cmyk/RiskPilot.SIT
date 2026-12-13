import type {
  AssetClass,
  ContextQuality,
  DirectionThesis,
  ExecutionSide,
  ExecutionType,
  PositionSide,
  PositionStatus,
  QualityClass,
  QuantityUnit,
  RuleAdherence,
  TradeResultFilter,
  TradeSource,
  TradingEnvironment,
} from '@domain/trading/types';

export interface AccountRecord {
  id: string;
  displayName: string;
  broker: string | null;
  server: string | null;
  platform: string;
  environment: TradingEnvironment;
  accountAlias: string;
  baseCurrency: string;
  startingBalanceMicros: number;
  isActive: boolean;
  isDemo: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface AccountInput {
  displayName: string;
  accountAlias: string;
  broker?: string | null;
  server?: string | null;
  platform?: string;
  environment?: TradingEnvironment;
  baseCurrency: string;
  startingBalanceMicros?: number;
  isActive?: boolean;
  /** Explicit demo designation. Never inferred from environment, alias, or broker fields. */
  isDemo?: boolean;
}

export interface InstrumentSpecRecord {
  id: string;
  tickSizeMicros: number;
  tickValueMicros: number;
  pointValueMicros: number;
  contractMultiplierMicros: number;
  minQuantityMicros: number;
  quantityStepMicros: number;
  maxQuantityMicros: number | null;
  validFromUtc: string;
  validToUtc: string | null;
  source: string;
  notes: string | null;
}

export interface InstrumentRecord {
  id: string;
  symbol: string;
  displayName: string;
  assetClass: AssetClass;
  marketVenue: string;
  currency: string;
  quantityUnit: QuantityUnit;
  isActive: boolean;
  spec: InstrumentSpecRecord | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface InstrumentSpecInput {
  tickSizeMicros: number;
  tickValueMicros: number;
  pointValueMicros?: number | null;
  contractMultiplierMicros: number;
  minQuantityMicros?: number;
  quantityStepMicros?: number;
  maxQuantityMicros?: number | null;
  notes?: string | null;
}

export interface InstrumentInput {
  symbol: string;
  displayName: string;
  assetClass: AssetClass;
  marketVenue: string;
  currency: string;
  quantityUnit?: QuantityUnit;
  spec: InstrumentSpecInput;
}

export interface SetupTypeRecord {
  id: string;
  nameEn: string;
  nameFa: string;
  descriptionEn: string | null;
  descriptionFa: string | null;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface SessionDefinitionRecord {
  id: string;
  name: string;
  timezone: string;
  startLocalTime: string | null;
  endLocalTime: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface TradeLegInput {
  id?: string;
  executionType: ExecutionType;
  side: ExecutionSide;
  quantityMicros: number;
  priceMicros: number;
  occurredAtUtc: string;
  commissionMicros?: number | null;
  feeMicros?: number | null;
  externalOrderId?: string | null;
  externalDealId?: string | null;
  notes?: string | null;
}

export interface TradeContextInput {
  absorption: boolean | null;
  damPressure: boolean | null;
  bigTrades: boolean | null;
  domConfirmation: boolean | null;
  footprintConfirmation: boolean | null;
  priceReaction: boolean | null;
  volumeProfileContext: string | null;
  vwapContext: string | null;
  auctionContext: string | null;
  notes: string | null;
}

export interface TradeReviewInput {
  executionScore: number | null;
  ruleAdherence: RuleAdherence;
  setupQualityScore: number | null;
  contextAccuracyScore: number | null;
  exitReason: string | null;
  decisiveEvidence: string | null;
  whatHappened: string | null;
  lessonLearned: string | null;
  reviewNotes: string | null;
  whatWentWell: string | null;
  whatToImprove: string | null;
}

export interface TradeInput {
  tradingDate: string;
  sessionName: string;
  accountId: string | null;
  instrumentId: string;
  side: PositionSide;
  setupTypeId: string | null;
  entryLocation: string | null;
  contextQuality: ContextQuality;
  marketCondition: string | null;
  thesisText: string | null;
  invalidationText: string | null;
  initialStopPriceMicros: number | null;
  plannedEntryPriceMicros: number | null;
  plannedStopPriceMicros: number | null;
  externalPositionId: string | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  legs: TradeLegInput[];
  context: TradeContextInput | null;
  review: TradeReviewInput | null;
}

export interface ExecutionRecord {
  id: string;
  positionId: string;
  executionType: ExecutionType;
  side: ExecutionSide;
  quantityMicros: number;
  priceMicros: number;
  occurredAtUtc: string;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  externalOrderId: string | null;
  externalDealId: string | null;
  notes: string | null;
  isCanonical: boolean;
  source: TradeSource;
}

export interface DealRecord {
  id: string;
  positionId: string | null;
  executionId: string | null;
  externalDealId: string;
  externalOrderId: string | null;
  side: ExecutionSide;
  quantityMicros: number;
  priceMicros: number;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  realizedPnlMicros: number | null;
  occurredAtUtc: string;
  reconciliationStatus: 'unmatched' | 'matched' | 'ignored' | 'error';
}

export interface TradeContextRecord {
  id: string;
  setupId: string;
  positionId: string | null;
  absorption: boolean | null;
  damPressure: boolean | null;
  bigTrades: boolean | null;
  domConfirmation: boolean | null;
  footprintConfirmation: boolean | null;
  priceReaction: boolean | null;
  volumeProfileContext: string | null;
  vwapContext: string | null;
  auctionContext: string | null;
  notes: string | null;
}

export interface TradeReviewRecord {
  id: string;
  setupId: string;
  positionId: string | null;
  reviewedAtUtc: string | null;
  executionScore: number | null;
  ruleAdherence: RuleAdherence;
  setupQualityScore: number | null;
  contextAccuracyScore: number | null;
  exitReason: string | null;
  decisiveEvidence: string | null;
  whatHappened: string | null;
  lessonLearned: string | null;
  qualityClass: QualityClass;
  reviewNotes: string | null;
  whatWentWell: string | null;
  whatToImprove: string | null;
}

export interface TradeListRow {
  id: string;
  tradingDayId: string;
  setupId: string;
  tradingDate: string;
  sessionName: string;
  openedAtUtc: string | null;
  closedAtUtc: string | null;
  instrumentId: string;
  instrumentSymbol: string;
  instrumentDisplayName: string;
  assetClass: AssetClass;
  marketVenue: string;
  accountId: string | null;
  accountAlias: string | null;
  side: PositionSide;
  setupTypeId: string | null;
  setupTypeNameEn: string | null;
  setupTypeNameFa: string | null;
  entryLocation: string | null;
  marketCondition: string | null;
  quantityOpenedMicros: number;
  quantityClosedMicros: number;
  averageEntryPriceMicros: number | null;
  averageExitPriceMicros: number | null;
  initialStopPriceMicros: number | null;
  initialRiskMicros: number | null;
  grossPnlMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  netPnlMicros: number | null;
  realizedR: number | null;
  currency: string;
  status: PositionStatus;
  isDemo: boolean;
  archived: boolean;
  source: TradeSource;
  externalPositionId: string | null;
  executionScore: number | null;
  ruleAdherence: RuleAdherence;
  hasContext: boolean;
  hasReview: boolean;
  updatedAtUtc: string;
}

export interface TradeDetail extends TradeListRow {
  setup: {
    id: string;
    setupTypeId: string | null;
    directionThesis: DirectionThesis;
    entryLocation: string | null;
    contextQuality: ContextQuality;
    marketCondition: string | null;
    thesisText: string | null;
    invalidationText: string | null;
    plannedEntryPriceMicros: number | null;
    plannedStopPriceMicros: number | null;
    plannedRiskMicros: number | null;
    status: string;
  };
  executions: ExecutionRecord[];
  deals: DealRecord[];
  context: TradeContextRecord | null;
  review: TradeReviewRecord | null;
  createdAtUtc: string;
}

export interface TradeListFilter {
  search?: string;
  result?: TradeResultFilter;
  status?: 'all' | 'open' | 'closed' | 'partially_closed' | 'draft';
  accountId?: string | null;
  instrumentId?: string | null;
  assetClass?: AssetClass | null;
  source?: TradeSource | null;
  setupTypeId?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  demo?: 'exclude' | 'include' | 'only';
  archived?: 'exclude' | 'include' | 'only';
}

export interface TradeSort {
  field: 'tradingDate' | 'openedAt' | 'netPnl' | 'instrument' | 'status' | 'updatedAt';
  direction: 'asc' | 'desc';
}

export interface TradeListResult {
  rows: TradeListRow[];
  total: number;
  demoCount: number;
  limit: number;
}

export interface TradeOptions {
  accounts: AccountRecord[];
  instruments: InstrumentRecord[];
  setupTypes: SetupTypeRecord[];
  sessions: SessionDefinitionRecord[];
  currencies: string[];
}

export interface DemoStatus {
  demoPositions: number;
  demoAccountAlias: string | null;
  canRemove: boolean;
}

export interface TradeCatalogSnapshot {
  options: TradeOptions;
  demo: DemoStatus;
}
