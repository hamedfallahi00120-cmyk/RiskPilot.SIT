import type { MarketBias, PlanStatus } from '@domain/preparation/types';
import { parseChecklistJson, parseLevelsJson } from '@domain/preparation/plan';
import { uuidv7 } from '@domain/trading/uuid';
import type {
  DailyPlanLinkedTrade,
  DailyPlanRecord,
  DailyPlanSummary,
} from '@shared/preparation-types';
import type { JournalDatabase } from '../db/connection';

interface PlanRow {
  id: string;
  trading_date: string;
  session_name: string;
  session_definition_id: string | null;
  account_id: string | null;
  account_alias: string | null;
  instrument_id: string;
  instrument_symbol: string;
  instrument_display_name: string;
  market_bias: MarketBias;
  daily_structure: string | null;
  market_condition: string | null;
  p2_p3_context: string | null;
  daily_vwap_context: string | null;
  previous_week_vwap_context: string | null;
  important_high_low_json: string | null;
  auction_levels_json: string | null;
  news_risk: string | null;
  news_notes: string | null;
  scenario_notes: string | null;
  invalidation_notes: string | null;
  plan_notes: string | null;
  daily_risk_limit_micros: number | null;
  max_planned_trades: number | null;
  risk_per_trade_micros: number | null;
  max_contracts_micros: number | null;
  checklist_json: string | null;
  status: PlanStatus;
  is_demo: number;
  created_at_utc: string;
  updated_at_utc: string;
}

interface SummaryRow {
  id: string;
  trading_date: string;
  session_name: string;
  instrument_id: string;
  instrument_symbol: string;
  account_id: string | null;
  account_alias: string | null;
  status: PlanStatus;
  market_bias: MarketBias;
  market_condition: string | null;
  updated_at_utc: string;
  linked_trade_count: number;
}

interface LinkedTradeRow {
  position_id: string;
  setup_id: string;
  setup_type_id: string | null;
  setup_type_name_en: string | null;
  setup_type_name_fa: string | null;
  side: 'long' | 'short';
  status: string;
  quantity_opened_micros: number;
  net_pnl_micros: number | null;
  opened_at_utc: string | null;
  is_demo: number;
  deleted_at_utc: string | null;
}

const PLAN_SELECT = `
  SELECT d.id, d.trading_date, d.session_name, d.session_definition_id, d.account_id,
  a.account_alias, d.instrument_id, i.symbol AS instrument_symbol,
  i.display_name AS instrument_display_name, d.market_bias, d.daily_structure,
  d.market_condition, d.p2_p3_context, d.daily_vwap_context,
  d.previous_week_vwap_context, d.important_high_low_json, d.auction_levels_json,
  d.news_risk, d.news_notes, d.scenario_notes, d.invalidation_notes, d.plan_notes,
  d.daily_risk_limit_micros, d.max_planned_trades, d.risk_per_trade_micros,
  d.max_contracts_micros, d.checklist_json, d.status, d.is_demo,
  d.created_at_utc, d.updated_at_utc
  FROM trading_days d
  JOIN instruments i ON i.id = d.instrument_id
  LEFT JOIN trading_accounts a ON a.id = d.account_id`;

function mapPlan(row: PlanRow, linkedTrades: DailyPlanLinkedTrade[]): DailyPlanRecord {
  return {
    id: row.id,
    tradingDate: row.trading_date,
    sessionName: row.session_name,
    sessionDefinitionId: row.session_definition_id,
    accountId: row.account_id,
    accountAlias: row.account_alias,
    instrumentId: row.instrument_id,
    instrumentSymbol: row.instrument_symbol,
    instrumentDisplayName: row.instrument_display_name,
    marketBias: row.market_bias,
    dailyStructure: row.daily_structure,
    marketCondition: row.market_condition,
    p2P3Context: row.p2_p3_context,
    dailyVwapContext: row.daily_vwap_context,
    previousWeekVwapContext: row.previous_week_vwap_context,
    importantHighLow: parseLevelsJson(row.important_high_low_json),
    auctionLevels: parseLevelsJson(row.auction_levels_json),
    newsRisk: row.news_risk,
    newsNotes: row.news_notes,
    scenarioNotes: row.scenario_notes,
    invalidationNotes: row.invalidation_notes,
    planNotes: row.plan_notes,
    dailyRiskLimitMicros: row.daily_risk_limit_micros,
    maxPlannedTrades: row.max_planned_trades,
    riskPerTradeMicros: row.risk_per_trade_micros,
    maxContractsMicros: row.max_contracts_micros,
    checklist: parseChecklistJson(row.checklist_json),
    status: row.status,
    isDemo: row.is_demo === 1,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
    linkedTrades,
  };
}

function mapSummary(row: SummaryRow): DailyPlanSummary {
  return {
    id: row.id,
    tradingDate: row.trading_date,
    sessionName: row.session_name,
    instrumentId: row.instrument_id,
    instrumentSymbol: row.instrument_symbol,
    accountId: row.account_id,
    accountAlias: row.account_alias,
    status: row.status,
    marketBias: row.market_bias,
    marketCondition: row.market_condition,
    updatedAtUtc: row.updated_at_utc,
    linkedTradeCount: row.linked_trade_count,
  };
}

function mapLinkedTrade(row: LinkedTradeRow): DailyPlanLinkedTrade {
  return {
    positionId: row.position_id,
    setupId: row.setup_id,
    setupTypeId: row.setup_type_id,
    setupTypeNameEn: row.setup_type_name_en,
    setupTypeNameFa: row.setup_type_name_fa,
    side: row.side,
    status: row.status,
    quantityOpenedMicros: row.quantity_opened_micros,
    netPnlMicros: row.net_pnl_micros,
    openedAtUtc: row.opened_at_utc,
    isDemo: row.is_demo === 1,
    archived: row.deleted_at_utc !== null,
  };
}

export interface PlanWriteFields {
  tradingDate: string;
  sessionName: string;
  sessionDefinitionId: string | null;
  accountId: string | null;
  instrumentId: string;
  marketBias: MarketBias;
  dailyStructure: string | null;
  marketCondition: string | null;
  p2P3Context: string | null;
  dailyVwapContext: string | null;
  previousWeekVwapContext: string | null;
  importantHighLowJson: string | null;
  auctionLevelsJson: string | null;
  newsRisk: string | null;
  newsNotes: string | null;
  scenarioNotes: string | null;
  invalidationNotes: string | null;
  planNotes: string | null;
  dailyRiskLimitMicros: number | null;
  maxPlannedTrades: number | null;
  riskPerTradeMicros: number | null;
  maxContractsMicros: number | null;
  checklistJson: string | null;
  status: PlanStatus;
}

export interface PlanListFilter {
  fromDate?: string | null;
  toDate?: string | null;
  instrumentId?: string | null;
  status?: PlanStatus | 'all' | null;
  includeDemo?: boolean;
  limit?: number;
}

export class DailyPlanRepository {
  constructor(private readonly db: JournalDatabase) {}

  findByIdentity(query: {
    tradingDate: string;
    sessionName: string;
    accountId: string | null;
    instrumentId: string;
  }): DailyPlanRecord | null {
    const row = this.db
      .prepare(
        `${PLAN_SELECT}
         WHERE d.trading_date = ? AND d.session_name = ? AND d.instrument_id = ?
           AND d.account_id IS ? AND d.deleted_at_utc IS NULL`,
      )
      .get(query.tradingDate, query.sessionName, query.instrumentId, query.accountId) as
      | PlanRow
      | undefined;
    if (!row) return null;
    return mapPlan(row, this.linkedTrades(row.id));
  }

  getById(id: string): DailyPlanRecord | null {
    const row = this.db
      .prepare(`${PLAN_SELECT} WHERE d.id = ? AND d.deleted_at_utc IS NULL`)
      .get(id) as PlanRow | undefined;
    if (!row) return null;
    return mapPlan(row, this.linkedTrades(row.id));
  }

  list(filter: PlanListFilter = {}): DailyPlanSummary[] {
    const where = ['d.deleted_at_utc IS NULL'];
    const params: unknown[] = [];
    if (!filter.includeDemo) where.push('d.is_demo = 0');
    if (filter.fromDate) {
      where.push('d.trading_date >= ?');
      params.push(filter.fromDate);
    }
    if (filter.toDate) {
      where.push('d.trading_date <= ?');
      params.push(filter.toDate);
    }
    if (filter.instrumentId) {
      where.push('d.instrument_id = ?');
      params.push(filter.instrumentId);
    }
    if (filter.status && filter.status !== 'all') {
      where.push('d.status = ?');
      params.push(filter.status);
    }
    const limit = Math.min(Math.max(filter.limit ?? 20, 1), 500);
    const rows = this.db
      .prepare(
        `SELECT d.id, d.trading_date, d.session_name, d.instrument_id,
                i.symbol AS instrument_symbol, d.account_id, a.account_alias, d.status,
                d.market_bias, d.market_condition, d.updated_at_utc,
                (SELECT COUNT(*) FROM positions p
                   JOIN setups s ON s.id = p.setup_id
                  WHERE s.trading_day_id = d.id AND p.deleted_at_utc IS NULL) AS linked_trade_count
         FROM trading_days d
         JOIN instruments i ON i.id = d.instrument_id
         LEFT JOIN trading_accounts a ON a.id = d.account_id
         WHERE ${where.join(' AND ')}
         ORDER BY d.trading_date DESC, d.session_name, i.symbol
         LIMIT ${limit}`,
      )
      .all(...params) as SummaryRow[];
    return rows.map(mapSummary);
  }

  linkedTrades(tradingDayId: string): DailyPlanLinkedTrade[] {
    const rows = this.db
      .prepare(
        `SELECT p.id AS position_id, p.setup_id, s.setup_type_id,
                st.name_en AS setup_type_name_en, st.name_fa AS setup_type_name_fa,
                p.side, p.status, p.quantity_opened_micros, p.net_pnl_micros,
                p.opened_at_utc, p.is_demo, p.deleted_at_utc
         FROM positions p
         JOIN setups s ON s.id = p.setup_id
         LEFT JOIN setup_types st ON st.id = s.setup_type_id
         WHERE s.trading_day_id = ?
         ORDER BY (p.opened_at_utc IS NULL), p.opened_at_utc, p.created_at_utc`,
      )
      .all(tradingDayId) as LinkedTradeRow[];
    return rows.map(mapLinkedTrade);
  }

  insert(fields: PlanWriteFields): string {
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO trading_days
          (id, trading_date, session_name, session_definition_id, account_id, instrument_id,
           market_bias, daily_structure, market_condition, p2_p3_context, daily_vwap_context,
           previous_week_vwap_context, important_high_low_json, auction_levels_json,
           news_risk, news_notes, scenario_notes, invalidation_notes, plan_notes,
           daily_risk_limit_micros, max_planned_trades, risk_per_trade_micros,
           max_contracts_micros, checklist_json, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        fields.tradingDate,
        fields.sessionName,
        fields.sessionDefinitionId,
        fields.accountId,
        fields.instrumentId,
        fields.marketBias,
        fields.dailyStructure,
        fields.marketCondition,
        fields.p2P3Context,
        fields.dailyVwapContext,
        fields.previousWeekVwapContext,
        fields.importantHighLowJson,
        fields.auctionLevelsJson,
        fields.newsRisk,
        fields.newsNotes,
        fields.scenarioNotes,
        fields.invalidationNotes,
        fields.planNotes,
        fields.dailyRiskLimitMicros,
        fields.maxPlannedTrades,
        fields.riskPerTradeMicros,
        fields.maxContractsMicros,
        fields.checklistJson,
        fields.status,
      );
    return id;
  }

  update(id: string, fields: PlanWriteFields): void {
    this.db
      .prepare(
        `UPDATE trading_days SET
           market_bias = ?, daily_structure = ?, market_condition = ?, p2_p3_context = ?,
           daily_vwap_context = ?, previous_week_vwap_context = ?, important_high_low_json = ?,
           auction_levels_json = ?, news_risk = ?, news_notes = ?, scenario_notes = ?,
           invalidation_notes = ?, plan_notes = ?, daily_risk_limit_micros = ?,
           max_planned_trades = ?, risk_per_trade_micros = ?, max_contracts_micros = ?,
           checklist_json = ?, status = ?,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(
        fields.marketBias,
        fields.dailyStructure,
        fields.marketCondition,
        fields.p2P3Context,
        fields.dailyVwapContext,
        fields.previousWeekVwapContext,
        fields.importantHighLowJson,
        fields.auctionLevelsJson,
        fields.newsRisk,
        fields.newsNotes,
        fields.scenarioNotes,
        fields.invalidationNotes,
        fields.planNotes,
        fields.dailyRiskLimitMicros,
        fields.maxPlannedTrades,
        fields.riskPerTradeMicros,
        fields.maxContractsMicros,
        fields.checklistJson,
        fields.status,
        id,
      );
  }
}
