import type {
  AssetClass,
  ContextQuality,
  PositionSide,
  QualityClass,
  RuleAdherence,
  TradeSource,
} from '@domain/trading/types';
import type { AnalyticsFilter } from '@domain/analytics/types';
import type { JournalDatabase } from '../db/connection';

export interface AnalyticsRow {
  id: string;
  trading_date: string;
  opened_at_utc: string | null;
  closed_at_utc: string | null;
  account_id: string | null;
  account_alias: string | null;
  account_starting_balance_micros: number | null;
  account_base_currency: string | null;
  instrument_id: string;
  symbol: string;
  display_name: string;
  asset_class: AssetClass;
  market_venue: string;
  currency: string;
  session_name: string | null;
  setup_type_id: string | null;
  setup_type_name_en: string | null;
  setup_type_name_fa: string | null;
  entry_location: string | null;
  market_condition: string | null;
  context_quality: ContextQuality;
  side: PositionSide;
  source: TradeSource;
  external_position_id: string | null;
  gross_pnl_micros: number | null;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  net_pnl_micros: number | null;
  average_entry_price_micros: number | null;
  initial_stop_price_micros: number | null;
  initial_risk_micros: number | null;
  quantity_opened_micros: number;
  quantity_closed_micros: number;
  execution_score: number | null;
  rule_adherence: RuleAdherence;
  quality_class: QualityClass;
  absorption: number | null;
  dam_pressure: number | null;
  big_trades: number | null;
  dom_confirmation: number | null;
  footprint_confirmation: number | null;
  price_reaction: number | null;
}

export interface AnalyticsSpecRow {
  instrument_id: string;
  tick_size_micros: number;
  tick_value_micros: number;
  valid_from_utc: string;
  valid_to_utc: string | null;
}

export interface AnalyticsPsychologyRow {
  position_id: string;
  fomo: number | null;
  hesitation: number | null;
  revenge_trading: number | null;
  early_exit: number | null;
  late_entry: number | null;
  overtrading: number | null;
  rule_violation: number | null;
  size_increase: number | null;
}

export interface AnalyticsDistinctValues {
  sessions: string[];
  entryLocations: string[];
  marketConditions: string[];
  sources: TradeSource[];
  assetClasses: AssetClass[];
  currencies: string[];
}

export interface AnalyticsStatusCounts {
  open: number;
  partiallyClosed: number;
}

const SELECT_COLUMNS = `
  p.id, p.trading_date, p.opened_at_utc, p.closed_at_utc, p.account_id, a.account_alias,
  a.starting_balance_micros AS account_starting_balance_micros,
  a.base_currency AS account_base_currency,
  p.instrument_id, i.symbol, i.display_name, i.asset_class, i.market_venue, i.currency,
  td.session_name, s.setup_type_id, st.name_en AS setup_type_name_en,
  st.name_fa AS setup_type_name_fa, s.entry_location, s.market_condition, s.context_quality,
  p.side, p.source, p.external_position_id, p.gross_pnl_micros, p.commission_micros,
  p.fee_micros, p.swap_micros, p.net_pnl_micros, p.average_entry_price_micros,
  p.initial_stop_price_micros, p.initial_risk_micros, p.quantity_opened_micros,
  p.quantity_closed_micros, r.execution_score, COALESCE(r.rule_adherence, 'unknown') AS rule_adherence,
  COALESCE(r.quality_class, 'unclassified') AS quality_class,
  c.absorption, c.dam_pressure, c.big_trades, c.dom_confirmation,
  c.footprint_confirmation, c.price_reaction`;

const FROM_CLAUSE = `
  FROM positions p
  JOIN setups s ON s.id = p.setup_id
  JOIN instruments i ON i.id = p.instrument_id
  LEFT JOIN trading_days td ON td.id = s.trading_day_id
  LEFT JOIN trading_accounts a ON a.id = p.account_id
  LEFT JOIN setup_types st ON st.id = s.setup_type_id
  LEFT JOIN trade_reviews r ON r.position_id = p.id AND r.deleted_at_utc IS NULL
  LEFT JOIN trade_contexts c ON c.position_id = p.id AND c.deleted_at_utc IS NULL`;

export class AnalyticsRepository {
  constructor(private readonly db: JournalDatabase) {}

  listClosedPositions(filter: AnalyticsFilter): AnalyticsRow[] {
    const { where, params } = this.buildFilter(filter);
    where.push(
      "p.status = 'closed'",
      'p.quantity_opened_micros > 0',
      'p.quantity_closed_micros = p.quantity_opened_micros',
      'p.closed_at_utc IS NOT NULL',
    );
    return this.db
      .prepare(
        `SELECT ${SELECT_COLUMNS} ${FROM_CLAUSE} WHERE ${where.join(' AND ')}
         ORDER BY p.closed_at_utc ASC, p.id ASC`,
      )
      .all(...params) as AnalyticsRow[];
  }

  countOpenPositions(filter: AnalyticsFilter): AnalyticsStatusCounts {
    const { where, params } = this.buildFilter(filter);
    where.push("p.status IN ('open','partially_closed')");
    const row = this.db
      .prepare(
        `SELECT
           SUM(CASE WHEN p.status = 'open' THEN 1 ELSE 0 END) AS open_count,
           SUM(CASE WHEN p.status = 'partially_closed' THEN 1 ELSE 0 END) AS partial_count
         ${FROM_CLAUSE} WHERE ${where.join(' AND ')}`,
      )
      .get(...params) as { open_count: number | null; partial_count: number | null };
    return { open: row.open_count ?? 0, partiallyClosed: row.partial_count ?? 0 };
  }

  listSpecs(instrumentIds: readonly string[]): AnalyticsSpecRow[] {
    if (instrumentIds.length === 0) return [];
    const placeholders = instrumentIds.map(() => '?').join(', ');
    return this.db
      .prepare(
        `SELECT instrument_id, tick_size_micros, tick_value_micros, valid_from_utc, valid_to_utc
         FROM instrument_specs WHERE instrument_id IN (${placeholders})
         ORDER BY instrument_id, valid_from_utc DESC`,
      )
      .all(...instrumentIds) as AnalyticsSpecRow[];
  }

  listPsychology(positionIds: readonly string[]): AnalyticsPsychologyRow[] {
    if (positionIds.length === 0) return [];
    const rows: AnalyticsPsychologyRow[] = [];
    for (let index = 0; index < positionIds.length; index += 400) {
      const chunk = positionIds.slice(index, index + 400);
      const placeholders = chunk.map(() => '?').join(', ');
      rows.push(
        ...(this.db
          .prepare(
            `SELECT position_id, fomo, hesitation, revenge_trading, early_exit, late_entry,
                    overtrading, rule_violation, size_increase
             FROM psychology_reviews
             WHERE deleted_at_utc IS NULL AND position_id IN (${placeholders})`,
          )
          .all(...chunk) as AnalyticsPsychologyRow[]),
      );
    }
    return rows;
  }

  listDistinctValues(): AnalyticsDistinctValues {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT td.session_name, s.entry_location, s.market_condition, p.source,
                i.asset_class, i.currency
         ${FROM_CLAUSE}
         WHERE p.deleted_at_utc IS NULL AND s.deleted_at_utc IS NULL
           AND p.status = 'closed'`,
      )
      .all() as Array<{
      session_name: string | null;
      entry_location: string | null;
      market_condition: string | null;
      source: TradeSource;
      asset_class: AssetClass;
      currency: string;
    }>;
    const sessions = new Set<string>();
    const entryLocations = new Set<string>();
    const marketConditions = new Set<string>();
    const sources = new Set<TradeSource>();
    const assetClasses = new Set<AssetClass>();
    const currencies = new Set<string>();
    for (const row of rows) {
      if (row.session_name) sessions.add(row.session_name);
      if (row.entry_location) entryLocations.add(row.entry_location);
      if (row.market_condition) marketConditions.add(row.market_condition);
      sources.add(row.source);
      assetClasses.add(row.asset_class);
      currencies.add(row.currency);
    }
    return {
      sessions: [...sessions].sort(),
      entryLocations: [...entryLocations].sort(),
      marketConditions: [...marketConditions].sort(),
      sources: [...sources].sort(),
      assetClasses: [...assetClasses].sort(),
      currencies: [...currencies].sort(),
    };
  }

  private buildFilter(filter: AnalyticsFilter): { where: string[]; params: unknown[] } {
    const where: string[] = ['p.deleted_at_utc IS NULL', 's.deleted_at_utc IS NULL'];
    const params: unknown[] = [];

    if (filter.demo === 'only') {
      where.push('p.is_demo = 1');
    } else if (filter.demo !== 'include') {
      where.push('p.is_demo = 0');
    }
    if (filter.fromDate) {
      where.push('p.trading_date >= ?');
      params.push(filter.fromDate);
    }
    if (filter.toDate) {
      where.push('p.trading_date <= ?');
      params.push(filter.toDate);
    }
    if (filter.accountId) {
      where.push('p.account_id = ?');
      params.push(filter.accountId);
    }
    if (filter.instrumentId) {
      where.push('p.instrument_id = ?');
      params.push(filter.instrumentId);
    }
    if (filter.source) {
      where.push('p.source = ?');
      params.push(filter.source);
    }
    if (filter.sessionName) {
      where.push('td.session_name = ?');
      params.push(filter.sessionName);
    }
    if (filter.setupTypeId) {
      where.push('s.setup_type_id = ?');
      params.push(filter.setupTypeId);
    }
    if (filter.entryLocation) {
      where.push('s.entry_location = ?');
      params.push(filter.entryLocation);
    }
    if (filter.marketCondition) {
      where.push('s.market_condition = ?');
      params.push(filter.marketCondition);
    }
    if (filter.contextQuality) {
      where.push('s.context_quality = ?');
      params.push(filter.contextQuality);
    }
    if (filter.ruleAdherence) {
      where.push("COALESCE(r.rule_adherence, 'unknown') = ?");
      params.push(filter.ruleAdherence);
    }
    if (filter.psychologyFlag) {
      where.push(
        `EXISTS (SELECT 1 FROM psychology_reviews pr WHERE pr.position_id = p.id
         AND pr.deleted_at_utc IS NULL AND pr.${filter.psychologyFlag} = 1)`,
      );
    }
    if (filter.scope === 'futures' || filter.scope === 'index_cfd') {
      where.push('i.asset_class = ?');
      params.push(filter.scope);
    }

    return { where, params };
  }
}
