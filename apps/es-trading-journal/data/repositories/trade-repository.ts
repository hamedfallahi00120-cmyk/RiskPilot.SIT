import type {
  DealRecord,
  ExecutionRecord,
  TradeContextInput,
  TradeContextRecord,
  TradeDetail,
  TradeListFilter,
  TradeListResult,
  TradeListRow,
  TradeReviewInput,
  TradeReviewRecord,
  TradeSort,
} from '@shared/trade-types';
import type {
  ContextQuality,
  DirectionThesis,
  ExecutionSide,
  ExecutionType,
  PositionSide,
  PositionStatus,
  QualityClass,
  RuleAdherence,
  TradeSource,
} from '@domain/trading/types';
import { qualityClassFromAdherence } from '@domain/trading/types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

const LIST_LIMIT = 500;

const ROW_COLUMNS = `
  p.id, p.setup_id, s.trading_day_id, p.trading_date, td.session_name,
  p.opened_at_utc, p.closed_at_utc, p.instrument_id, i.symbol, i.display_name,
  i.asset_class, i.market_venue, p.account_id, a.account_alias, p.side, s.setup_type_id,
  st.name_en AS setup_type_name_en, st.name_fa AS setup_type_name_fa,
  s.entry_location, s.market_condition, p.quantity_opened_micros, p.quantity_closed_micros,
  p.average_entry_price_micros, p.average_exit_price_micros, p.initial_stop_price_micros,
  p.initial_risk_micros, p.gross_pnl_micros, p.commission_micros, p.fee_micros,
  p.net_pnl_micros, p.currency, p.status, p.is_demo, p.deleted_at_utc,
  p.source, p.external_position_id,
  p.updated_at_utc, r.execution_score,
  COALESCE(r.rule_adherence, 'unknown') AS rule_adherence,
  EXISTS(SELECT 1 FROM trade_contexts c WHERE c.position_id = p.id AND c.deleted_at_utc IS NULL) AS has_context,
  EXISTS(SELECT 1 FROM trade_reviews rv WHERE rv.position_id = p.id AND rv.deleted_at_utc IS NULL) AS has_review`;

const FROM_CLAUSE = `
  FROM positions p
  JOIN setups s ON s.id = p.setup_id
  JOIN instruments i ON i.id = p.instrument_id
  LEFT JOIN trading_days td ON td.id = s.trading_day_id
  LEFT JOIN trading_accounts a ON a.id = p.account_id
  LEFT JOIN setup_types st ON st.id = s.setup_type_id
  LEFT JOIN trade_reviews r ON r.position_id = p.id AND r.deleted_at_utc IS NULL`;

interface TradeRow {
  id: string;
  setup_id: string;
  trading_day_id: string;
  trading_date: string;
  session_name: string | null;
  opened_at_utc: string | null;
  closed_at_utc: string | null;
  instrument_id: string;
  symbol: string;
  display_name: string;
  asset_class: TradeListRow['assetClass'];
  market_venue: string;
  account_id: string | null;
  account_alias: string | null;
  side: PositionSide;
  setup_type_id: string | null;
  setup_type_name_en: string | null;
  setup_type_name_fa: string | null;
  entry_location: string | null;
  market_condition: string | null;
  quantity_opened_micros: number;
  quantity_closed_micros: number;
  average_entry_price_micros: number | null;
  average_exit_price_micros: number | null;
  initial_stop_price_micros: number | null;
  initial_risk_micros: number | null;
  gross_pnl_micros: number | null;
  commission_micros: number | null;
  fee_micros: number | null;
  net_pnl_micros: number | null;
  currency: string;
  status: PositionStatus;
  is_demo: number;
  deleted_at_utc: string | null;
  source: TradeSource;
  external_position_id: string | null;
  updated_at_utc: string;
  execution_score: number | null;
  rule_adherence: RuleAdherence;
  has_context: number;
  has_review: number;
}

interface SetupRow {
  id: string;
  setup_type_id: string | null;
  direction_thesis: DirectionThesis;
  entry_location: string | null;
  context_quality: ContextQuality;
  market_condition: string | null;
  thesis_text: string | null;
  invalidation_text: string | null;
  planned_entry_price_micros: number | null;
  planned_stop_price_micros: number | null;
  planned_risk_micros: number | null;
  status: string;
}

interface ExecutionRow {
  id: string;
  position_id: string;
  execution_type: ExecutionType;
  side: ExecutionSide;
  quantity_micros: number;
  price_micros: number;
  occurred_at_utc: string;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  external_order_id: string | null;
  external_deal_id: string | null;
  notes: string | null;
  is_canonical: number;
  source: TradeSource;
}

interface DealRow {
  id: string;
  position_id: string | null;
  execution_id: string | null;
  external_deal_id: string;
  external_order_id: string | null;
  side: ExecutionSide;
  quantity_micros: number;
  price_micros: number;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  realized_pnl_micros: number | null;
  occurred_at_utc: string;
  reconciliation_status: DealRecord['reconciliationStatus'];
}

interface ContextRow {
  id: string;
  setup_id: string;
  position_id: string | null;
  absorption: number | null;
  dam_pressure: number | null;
  big_trades: number | null;
  dom_confirmation: number | null;
  footprint_confirmation: number | null;
  price_reaction: number | null;
  volume_profile_context: string | null;
  vwap_context: string | null;
  auction_context: string | null;
  notes: string | null;
}

interface ReviewRow {
  id: string;
  setup_id: string;
  position_id: string | null;
  reviewed_at_utc: string | null;
  execution_score: number | null;
  rule_adherence: RuleAdherence;
  setup_quality_score: number | null;
  context_accuracy_score: number | null;
  exit_reason: string | null;
  decisive_evidence: string | null;
  what_happened: string | null;
  lesson_learned: string | null;
  quality_class: QualityClass;
  review_notes: string | null;
  what_went_well: string | null;
  what_to_improve: string | null;
}

function toBoolean(value: number | null): boolean | null {
  if (value === null) return null;
  return value === 1;
}

function mapRow(row: TradeRow): TradeListRow {
  const realizedR =
    row.net_pnl_micros !== null && row.initial_risk_micros !== null && row.initial_risk_micros > 0
      ? row.net_pnl_micros / row.initial_risk_micros
      : null;
  return {
    id: row.id,
    tradingDayId: row.trading_day_id,
    setupId: row.setup_id,
    tradingDate: row.trading_date,
    sessionName: row.session_name ?? '',
    openedAtUtc: row.opened_at_utc,
    closedAtUtc: row.closed_at_utc,
    instrumentId: row.instrument_id,
    instrumentSymbol: row.symbol,
    instrumentDisplayName: row.display_name,
    assetClass: row.asset_class,
    marketVenue: row.market_venue,
    accountId: row.account_id,
    accountAlias: row.account_alias,
    side: row.side,
    setupTypeId: row.setup_type_id,
    setupTypeNameEn: row.setup_type_name_en,
    setupTypeNameFa: row.setup_type_name_fa,
    entryLocation: row.entry_location,
    marketCondition: row.market_condition,
    quantityOpenedMicros: row.quantity_opened_micros,
    quantityClosedMicros: row.quantity_closed_micros,
    averageEntryPriceMicros: row.average_entry_price_micros,
    averageExitPriceMicros: row.average_exit_price_micros,
    initialStopPriceMicros: row.initial_stop_price_micros,
    initialRiskMicros: row.initial_risk_micros,
    grossPnlMicros: row.gross_pnl_micros,
    commissionMicros: row.commission_micros,
    feeMicros: row.fee_micros,
    netPnlMicros: row.net_pnl_micros,
    realizedR,
    currency: row.currency,
    status: row.status,
    isDemo: row.is_demo === 1,
    archived: row.deleted_at_utc !== null,
    source: row.source,
    externalPositionId: row.external_position_id,
    executionScore: row.execution_score,
    ruleAdherence: row.rule_adherence,
    hasContext: row.has_context === 1,
    hasReview: row.has_review === 1,
    updatedAtUtc: row.updated_at_utc,
  };
}

function mapExecution(row: ExecutionRow): ExecutionRecord {
  return {
    id: row.id,
    positionId: row.position_id,
    executionType: row.execution_type,
    side: row.side,
    quantityMicros: row.quantity_micros,
    priceMicros: row.price_micros,
    occurredAtUtc: row.occurred_at_utc,
    commissionMicros: row.commission_micros,
    feeMicros: row.fee_micros,
    swapMicros: row.swap_micros,
    externalOrderId: row.external_order_id,
    externalDealId: row.external_deal_id,
    notes: row.notes,
    isCanonical: row.is_canonical === 1,
    source: row.source,
  };
}

function mapDeal(row: DealRow): DealRecord {
  return {
    id: row.id,
    positionId: row.position_id,
    executionId: row.execution_id,
    externalDealId: row.external_deal_id,
    externalOrderId: row.external_order_id,
    side: row.side,
    quantityMicros: row.quantity_micros,
    priceMicros: row.price_micros,
    commissionMicros: row.commission_micros,
    feeMicros: row.fee_micros,
    swapMicros: row.swap_micros,
    realizedPnlMicros: row.realized_pnl_micros,
    occurredAtUtc: row.occurred_at_utc,
    reconciliationStatus: row.reconciliation_status,
  };
}

function mapContext(row: ContextRow): TradeContextRecord {
  return {
    id: row.id,
    setupId: row.setup_id,
    positionId: row.position_id,
    absorption: toBoolean(row.absorption),
    damPressure: toBoolean(row.dam_pressure),
    bigTrades: toBoolean(row.big_trades),
    domConfirmation: toBoolean(row.dom_confirmation),
    footprintConfirmation: toBoolean(row.footprint_confirmation),
    priceReaction: toBoolean(row.price_reaction),
    volumeProfileContext: row.volume_profile_context,
    vwapContext: row.vwap_context,
    auctionContext: row.auction_context,
    notes: row.notes,
  };
}

function mapReview(row: ReviewRow): TradeReviewRecord {
  return {
    id: row.id,
    setupId: row.setup_id,
    positionId: row.position_id,
    reviewedAtUtc: row.reviewed_at_utc,
    executionScore: row.execution_score,
    ruleAdherence: row.rule_adherence,
    setupQualityScore: row.setup_quality_score,
    contextAccuracyScore: row.context_accuracy_score,
    exitReason: row.exit_reason,
    decisiveEvidence: row.decisive_evidence,
    whatHappened: row.what_happened,
    lessonLearned: row.lesson_learned,
    qualityClass: row.quality_class,
    reviewNotes: row.review_notes,
    whatWentWell: row.what_went_well,
    whatToImprove: row.what_to_improve,
  };
}

function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function booleanToDb(value: boolean | null): number | null {
  if (value === null) return null;
  return value ? 1 : 0;
}

export interface SetupWriteFields {
  tradingDayId: string;
  instrumentId: string;
  accountId: string | null;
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
  source: TradeSource;
  isDemo: boolean;
}

export interface PositionWriteFields {
  id: string;
  setupId: string;
  accountId: string | null;
  instrumentId: string;
  externalPositionId: string | null;
  side: PositionSide;
  tradingDate: string;
  openedAtUtc: string | null;
  closedAtUtc: string | null;
  quantityOpenedMicros: number;
  quantityClosedMicros: number;
  averageEntryPriceMicros: number | null;
  averageExitPriceMicros: number | null;
  initialStopPriceMicros: number | null;
  initialRiskMicros: number | null;
  grossPnlMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  netPnlMicros: number | null;
  currency: string;
  status: PositionStatus;
  source: TradeSource;
  isDemo: boolean;
}

export interface ExecutionWriteFields {
  id?: string;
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
  source: TradeSource;
}

export class TradeRepository {
  constructor(private readonly db: JournalDatabase) {}

  insertSetup(fields: SetupWriteFields): string {
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO setups
          (id, trading_day_id, instrument_id, account_id, setup_type_id, direction_thesis,
           entry_location, context_quality, market_condition, thesis_text, invalidation_text,
           planned_entry_price_micros, planned_stop_price_micros, planned_risk_micros,
           status, source, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        fields.tradingDayId,
        fields.instrumentId,
        fields.accountId,
        fields.setupTypeId,
        fields.directionThesis,
        fields.entryLocation,
        fields.contextQuality,
        fields.marketCondition,
        fields.thesisText,
        fields.invalidationText,
        fields.plannedEntryPriceMicros,
        fields.plannedStopPriceMicros,
        fields.plannedRiskMicros,
        fields.status,
        fields.source,
        fields.isDemo ? 1 : 0,
      );
    return id;
  }

  updateSetup(id: string, fields: SetupWriteFields): void {
    this.db
      .prepare(
        `UPDATE setups SET
           trading_day_id = ?, instrument_id = ?, account_id = ?, setup_type_id = ?,
           direction_thesis = ?, entry_location = ?, context_quality = ?, market_condition = ?,
           thesis_text = ?, invalidation_text = ?, planned_entry_price_micros = ?,
           planned_stop_price_micros = ?, planned_risk_micros = ?, status = ?,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(
        fields.tradingDayId,
        fields.instrumentId,
        fields.accountId,
        fields.setupTypeId,
        fields.directionThesis,
        fields.entryLocation,
        fields.contextQuality,
        fields.marketCondition,
        fields.thesisText,
        fields.invalidationText,
        fields.plannedEntryPriceMicros,
        fields.plannedStopPriceMicros,
        fields.plannedRiskMicros,
        fields.status,
        id,
      );
  }

  softDeleteSetup(id: string): void {
    this.db
      .prepare(
        `UPDATE setups SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  restoreSetup(id: string): void {
    this.db
      .prepare(
        `UPDATE setups SET deleted_at_utc = NULL,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(id);
  }

  insertPosition(fields: PositionWriteFields): void {
    this.db
      .prepare(
        `INSERT INTO positions
          (id, setup_id, account_id, instrument_id, external_position_id, side, trading_date,
           opened_at_utc, closed_at_utc, quantity_opened_micros, quantity_closed_micros,
           average_entry_price_micros, average_exit_price_micros, initial_stop_price_micros,
           initial_risk_micros, gross_pnl_micros, commission_micros, fee_micros, swap_micros,
           net_pnl_micros, currency, status, source, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        fields.id,
        fields.setupId,
        fields.accountId,
        fields.instrumentId,
        fields.externalPositionId,
        fields.side,
        fields.tradingDate,
        fields.openedAtUtc,
        fields.closedAtUtc,
        fields.quantityOpenedMicros,
        fields.quantityClosedMicros,
        fields.averageEntryPriceMicros,
        fields.averageExitPriceMicros,
        fields.initialStopPriceMicros,
        fields.initialRiskMicros,
        fields.grossPnlMicros,
        fields.commissionMicros,
        fields.feeMicros,
        fields.swapMicros,
        fields.netPnlMicros,
        fields.currency,
        fields.status,
        fields.source,
        fields.isDemo ? 1 : 0,
      );
  }

  updatePosition(fields: PositionWriteFields): void {
    this.db
      .prepare(
        `UPDATE positions SET
           setup_id = ?, account_id = ?, external_position_id = ?, trading_date = ?,
           opened_at_utc = ?, closed_at_utc = ?, quantity_opened_micros = ?,
           quantity_closed_micros = ?, average_entry_price_micros = ?,
           average_exit_price_micros = ?, initial_stop_price_micros = ?, initial_risk_micros = ?,
           gross_pnl_micros = ?, commission_micros = ?, fee_micros = ?, swap_micros = ?,
           net_pnl_micros = ?, status = ?,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(
        fields.setupId,
        fields.accountId,
        fields.externalPositionId,
        fields.tradingDate,
        fields.openedAtUtc,
        fields.closedAtUtc,
        fields.quantityOpenedMicros,
        fields.quantityClosedMicros,
        fields.averageEntryPriceMicros,
        fields.averageExitPriceMicros,
        fields.initialStopPriceMicros,
        fields.initialRiskMicros,
        fields.grossPnlMicros,
        fields.commissionMicros,
        fields.feeMicros,
        fields.swapMicros,
        fields.netPnlMicros,
        fields.status,
        fields.id,
      );
  }

  softDeletePosition(id: string): void {
    this.db
      .prepare(
        `UPDATE positions SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  restorePosition(id: string): void {
    this.db
      .prepare(
        `UPDATE positions SET deleted_at_utc = NULL,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(id);
  }

  insertExecution(fields: ExecutionWriteFields): string {
    const id = fields.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO executions
          (id, position_id, execution_type, side, quantity_micros, price_micros, occurred_at_utc,
           commission_micros, fee_micros, swap_micros, external_order_id, external_deal_id,
           notes, source, is_canonical)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(
        id,
        fields.positionId,
        fields.executionType,
        fields.side,
        fields.quantityMicros,
        fields.priceMicros,
        fields.occurredAtUtc,
        fields.commissionMicros,
        fields.feeMicros,
        fields.swapMicros,
        fields.externalOrderId,
        fields.externalDealId,
        fields.notes,
        fields.source,
      );
    return id;
  }

  updateExecution(fields: ExecutionWriteFields & { id: string }): void {
    this.db
      .prepare(
        `UPDATE executions SET
           execution_type = ?, side = ?, quantity_micros = ?, price_micros = ?,
           occurred_at_utc = ?, commission_micros = ?, fee_micros = ?, swap_micros = ?,
           external_order_id = ?, external_deal_id = ?, notes = ?
         WHERE id = ? AND position_id = ? AND deleted_at_utc IS NULL`,
      )
      .run(
        fields.executionType,
        fields.side,
        fields.quantityMicros,
        fields.priceMicros,
        fields.occurredAtUtc,
        fields.commissionMicros,
        fields.feeMicros,
        fields.swapMicros,
        fields.externalOrderId,
        fields.externalDealId,
        fields.notes,
        fields.id,
        fields.positionId,
      );
  }

  softDeleteExecution(id: string): void {
    this.db
      .prepare(
        `UPDATE executions SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  listExecutions(positionId: string, options: { includeDeleted?: boolean } = {}): ExecutionRecord[] {
    const where = ['position_id = ?'];
    if (!options.includeDeleted) where.push('deleted_at_utc IS NULL');
    const rows = this.db
      .prepare(
        `SELECT id, position_id, execution_type, side, quantity_micros, price_micros,
                occurred_at_utc, commission_micros, fee_micros, swap_micros, external_order_id,
                external_deal_id, notes, is_canonical, source
         FROM executions WHERE ${where.join(' AND ')}
         ORDER BY occurred_at_utc, created_at_utc`,
      )
      .all(positionId) as ExecutionRow[];
    return rows.map(mapExecution);
  }

  insertDeal(fields: {
    positionId: string | null;
    executionId: string | null;
    externalDealId: string;
    externalOrderId?: string | null;
    side: ExecutionSide;
    quantityMicros: number;
    priceMicros: number;
    commissionMicros?: number | null;
    feeMicros?: number | null;
    swapMicros?: number | null;
    realizedPnlMicros?: number | null;
    occurredAtUtc: string;
    source?: TradeSource;
    reconciliationStatus?: DealRecord['reconciliationStatus'];
    rawPayloadJson?: string | null;
  }): string {
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO deals
          (id, position_id, execution_id, external_deal_id, external_order_id, side,
           quantity_micros, price_micros, commission_micros, fee_micros, swap_micros,
           realized_pnl_micros, occurred_at_utc, source, reconciliation_status, raw_payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        fields.positionId,
        fields.executionId,
        fields.externalDealId,
        fields.externalOrderId ?? null,
        fields.side,
        fields.quantityMicros,
        fields.priceMicros,
        fields.commissionMicros ?? null,
        fields.feeMicros ?? null,
        fields.swapMicros ?? null,
        fields.realizedPnlMicros ?? null,
        fields.occurredAtUtc,
        fields.source ?? 'manual',
        fields.reconciliationStatus ?? 'unmatched',
        fields.rawPayloadJson ?? null,
      );
    return id;
  }

  listDeals(positionId: string): DealRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, position_id, execution_id, external_deal_id, external_order_id, side,
                quantity_micros, price_micros, commission_micros, fee_micros, swap_micros,
                realized_pnl_micros, occurred_at_utc, reconciliation_status
         FROM deals WHERE position_id = ? AND deleted_at_utc IS NULL
         ORDER BY occurred_at_utc`,
      )
      .all(positionId) as DealRow[];
    return rows.map(mapDeal);
  }

  getContext(positionId: string): TradeContextRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, setup_id, position_id, absorption, dam_pressure, big_trades,
                dom_confirmation, footprint_confirmation, price_reaction,
                volume_profile_context, vwap_context, auction_context, notes
         FROM trade_contexts WHERE position_id = ? AND deleted_at_utc IS NULL`,
      )
      .get(positionId) as ContextRow | undefined;
    return row ? mapContext(row) : null;
  }

  upsertContext(setupId: string, positionId: string, input: TradeContextInput): void {
    const existing = this.db
      .prepare(
        'SELECT id FROM trade_contexts WHERE position_id = ? AND deleted_at_utc IS NULL',
      )
      .get(positionId) as { id: string } | undefined;
    if (existing) {
      this.db
        .prepare(
          `UPDATE trade_contexts SET
             absorption = ?, dam_pressure = ?, big_trades = ?, dom_confirmation = ?,
             footprint_confirmation = ?, price_reaction = ?, volume_profile_context = ?,
             vwap_context = ?, auction_context = ?, notes = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(
          booleanToDb(input.absorption),
          booleanToDb(input.damPressure),
          booleanToDb(input.bigTrades),
          booleanToDb(input.domConfirmation),
          booleanToDb(input.footprintConfirmation),
          booleanToDb(input.priceReaction),
          input.volumeProfileContext,
          input.vwapContext,
          input.auctionContext,
          input.notes,
          existing.id,
        );
      return;
    }
    this.db
      .prepare(
        `INSERT INTO trade_contexts
          (id, setup_id, position_id, absorption, dam_pressure, big_trades, dom_confirmation,
           footprint_confirmation, price_reaction, volume_profile_context, vwap_context,
           auction_context, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uuidv7(),
        setupId,
        positionId,
        booleanToDb(input.absorption),
        booleanToDb(input.damPressure),
        booleanToDb(input.bigTrades),
        booleanToDb(input.domConfirmation),
        booleanToDb(input.footprintConfirmation),
        booleanToDb(input.priceReaction),
        input.volumeProfileContext,
        input.vwapContext,
        input.auctionContext,
        input.notes,
      );
  }

  softDeleteContext(positionId: string): void {
    this.db
      .prepare(
        `UPDATE trade_contexts SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE position_id = ? AND deleted_at_utc IS NULL`,
      )
      .run(positionId);
  }

  getReview(positionId: string): TradeReviewRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, setup_id, position_id, reviewed_at_utc, execution_score, rule_adherence,
                setup_quality_score, context_accuracy_score, exit_reason, decisive_evidence,
                what_happened, lesson_learned, quality_class, review_notes, what_went_well,
                what_to_improve
         FROM trade_reviews WHERE position_id = ? AND deleted_at_utc IS NULL`,
      )
      .get(positionId) as ReviewRow | undefined;
    return row ? mapReview(row) : null;
  }

  upsertReview(setupId: string, positionId: string, input: TradeReviewInput): void {
    const qualityClass = qualityClassFromAdherence(input.ruleAdherence);
    const existing = this.db
      .prepare('SELECT id FROM trade_reviews WHERE position_id = ? AND deleted_at_utc IS NULL')
      .get(positionId) as { id: string } | undefined;
    if (existing) {
      this.db
        .prepare(
          `UPDATE trade_reviews SET
             reviewed_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'), execution_score = ?,
             rule_adherence = ?, setup_quality_score = ?, context_accuracy_score = ?,
             exit_reason = ?, decisive_evidence = ?, what_happened = ?, lesson_learned = ?,
             quality_class = ?, review_notes = ?, what_went_well = ?,
             what_to_improve = ?, updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(
          input.executionScore,
          input.ruleAdherence,
          input.setupQualityScore,
          input.contextAccuracyScore,
          input.exitReason,
          input.decisiveEvidence,
          input.whatHappened,
          input.lessonLearned,
          qualityClass,
          input.reviewNotes,
          input.whatWentWell,
          input.whatToImprove,
          existing.id,
        );
      return;
    }
    this.db
      .prepare(
        `INSERT INTO trade_reviews
          (id, setup_id, position_id, reviewed_at_utc, execution_score, rule_adherence,
           setup_quality_score, context_accuracy_score, exit_reason, decisive_evidence,
           what_happened, lesson_learned, quality_class, review_notes, what_went_well,
           what_to_improve)
         VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uuidv7(),
        setupId,
        positionId,
        input.executionScore,
        input.ruleAdherence,
        input.setupQualityScore,
        input.contextAccuracyScore,
        input.exitReason,
        input.decisiveEvidence,
        input.whatHappened,
        input.lessonLearned,
        qualityClass,
        input.reviewNotes,
        input.whatWentWell,
        input.whatToImprove,
      );
  }

  softDeleteReview(positionId: string): void {
    this.db
      .prepare(
        `UPDATE trade_reviews SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE position_id = ? AND deleted_at_utc IS NULL`,
      )
      .run(positionId);
  }

  markSetupReviewed(setupId: string): void {
    this.db
      .prepare(
        `UPDATE setups SET status = 'reviewed',
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND status IN ('planned','active')`,
      )
      .run(setupId);
  }

  markSetupActive(setupId: string): void {
    this.db
      .prepare(
        `UPDATE setups SET status = 'active',
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND status = 'reviewed'`,
      )
      .run(setupId);
  }

  listTrades(filter: TradeListFilter = {}, sort: TradeSort = { field: 'openedAt', direction: 'desc' }): TradeListResult {
    const { where, params } = this.buildFilter(filter);
    const whereClause = where.join(' AND ');
    const order = this.buildOrder(sort);

    const rows = this.db
      .prepare(
        `SELECT ${ROW_COLUMNS} ${FROM_CLAUSE} WHERE ${whereClause} ${order} LIMIT ${LIST_LIMIT}`,
      )
      .all(...params) as TradeRow[];
    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS count ${FROM_CLAUSE} WHERE ${whereClause}`)
      .get(...params) as { count: number };
    const demoRow = this.db
      .prepare(
        'SELECT COUNT(*) AS count FROM positions p WHERE p.deleted_at_utc IS NULL AND p.is_demo = 1',
      )
      .get() as { count: number };

    return {
      rows: rows.map(mapRow),
      total: totalRow.count,
      demoCount: demoRow.count,
      limit: LIST_LIMIT,
    };
  }

  getTradeDetail(id: string): TradeDetail | null {
    const row = this.db
      .prepare(`SELECT ${ROW_COLUMNS} ${FROM_CLAUSE} WHERE p.id = ?`)
      .get(id) as TradeRow | undefined;
    if (!row) return null;
    const setup = this.db
      .prepare(
        `SELECT id, setup_type_id, direction_thesis, entry_location, context_quality,
                market_condition, thesis_text, invalidation_text, planned_entry_price_micros,
                planned_stop_price_micros, planned_risk_micros, status
         FROM setups WHERE id = ?`,
      )
      .get(row.setup_id) as SetupRow | undefined;
    if (!setup) return null;
    const createdRow = this.db
      .prepare('SELECT created_at_utc FROM positions WHERE id = ?')
      .get(id) as { created_at_utc: string } | undefined;

    return {
      ...mapRow(row),
      setup: {
        id: setup.id,
        setupTypeId: setup.setup_type_id,
        directionThesis: setup.direction_thesis,
        entryLocation: setup.entry_location,
        contextQuality: setup.context_quality,
        marketCondition: setup.market_condition,
        thesisText: setup.thesis_text,
        invalidationText: setup.invalidation_text,
        plannedEntryPriceMicros: setup.planned_entry_price_micros,
        plannedStopPriceMicros: setup.planned_stop_price_micros,
        plannedRiskMicros: setup.planned_risk_micros,
        status: setup.status,
      },
      executions: this.listExecutions(id),
      deals: this.listDeals(id),
      context: this.getContext(id),
      review: this.getReview(id),
      createdAtUtc: createdRow?.created_at_utc ?? row.updated_at_utc,
    };
  }

  isArchived(id: string): boolean {
    const row = this.db
      .prepare('SELECT deleted_at_utc FROM positions WHERE id = ?')
      .get(id) as { deleted_at_utc: string | null } | undefined;
    return Boolean(row?.deleted_at_utc);
  }

  exists(id: string): boolean {
    const row = this.db.prepare('SELECT 1 AS present FROM positions WHERE id = ?').get(id) as
      | { present: number }
      | undefined;
    return Boolean(row);
  }

  private buildFilter(filter: TradeListFilter): { where: string[]; params: unknown[] } {
    const where: string[] = [];
    const params: unknown[] = [];

    if (filter.archived === 'only') {
      where.push('p.deleted_at_utc IS NOT NULL');
    } else if (filter.archived !== 'include') {
      where.push('p.deleted_at_utc IS NULL', 's.deleted_at_utc IS NULL');
    }

    if (filter.demo === 'only') {
      where.push('p.is_demo = 1');
    } else if (filter.demo !== 'include') {
      where.push('p.is_demo = 0');
    }

    if (filter.search) {
      const like = `%${escapeLike(filter.search)}%`;
      where.push(`(
        i.symbol LIKE ? ESCAPE '\\' OR i.display_name LIKE ? ESCAPE '\\'
        OR COALESCE(a.account_alias, '') LIKE ? ESCAPE '\\'
        OR COALESCE(st.name_en, '') LIKE ? ESCAPE '\\'
        OR COALESCE(st.name_fa, '') LIKE ? ESCAPE '\\'
        OR COALESCE(s.entry_location, '') LIKE ? ESCAPE '\\'
        OR COALESCE(s.market_condition, '') LIKE ? ESCAPE '\\'
        OR COALESCE(r.review_notes, '') LIKE ? ESCAPE '\\'
        OR COALESCE(p.external_position_id, '') LIKE ? ESCAPE '\\'
        OR p.id LIKE ? ESCAPE '\\'
      )`);
      params.push(like, like, like, like, like, like, like, like, like, like);
    }

    if (filter.result === 'win') {
      where.push("p.status = 'closed' AND p.net_pnl_micros > 0");
    } else if (filter.result === 'loss') {
      where.push("p.status = 'closed' AND p.net_pnl_micros < 0");
    } else if (filter.result === 'breakeven') {
      where.push("p.status = 'closed' AND p.net_pnl_micros = 0");
    } else if (filter.result === 'open') {
      where.push("p.status IN ('open', 'partially_closed')");
    } else if (filter.result === 'unknown') {
      where.push("p.status = 'closed' AND p.net_pnl_micros IS NULL");
    }

    if (filter.status === 'open') {
      where.push("p.status IN ('open', 'partially_closed')");
    } else if (filter.status && filter.status !== 'all') {
      where.push('p.status = ?');
      params.push(filter.status);
    }

    if (filter.accountId) {
      where.push('p.account_id = ?');
      params.push(filter.accountId);
    }
    if (filter.instrumentId) {
      where.push('p.instrument_id = ?');
      params.push(filter.instrumentId);
    }
    if (filter.assetClass) {
      where.push('i.asset_class = ?');
      params.push(filter.assetClass);
    }
    if (filter.source) {
      where.push('p.source = ?');
      params.push(filter.source);
    }
    if (filter.setupTypeId) {
      where.push('s.setup_type_id = ?');
      params.push(filter.setupTypeId);
    }
    if (filter.fromDate) {
      where.push('p.trading_date >= ?');
      params.push(filter.fromDate);
    }
    if (filter.toDate) {
      where.push('p.trading_date <= ?');
      params.push(filter.toDate);
    }

    return { where, params };
  }

  private buildOrder(sort: TradeSort): string {
    const columns: Record<TradeSort['field'], string> = {
      tradingDate: 'p.trading_date',
      openedAt: 'p.opened_at_utc',
      netPnl: 'p.net_pnl_micros',
      instrument: 'i.symbol',
      status: 'p.status',
      updatedAt: 'p.updated_at_utc',
    };
    const column = columns[sort.field];
    const direction = sort.direction === 'asc' ? 'ASC' : 'DESC';
    return `ORDER BY (${column} IS NULL) ASC, ${column} ${direction}, p.id DESC`;
  }
}
