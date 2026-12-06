import type { FlatTradeRow } from '@domain/data-management/types';
import { microsToDecimalString } from '@domain/data-management/csv';
import type { JournalDatabase } from '../db/connection';

export interface JournalTableSpec {
  name: string;
  primaryKey: string;
}

export const JOURNAL_TABLES: readonly JournalTableSpec[] = [
  { name: 'app_settings', primaryKey: 'key' },
  { name: 'trading_accounts', primaryKey: 'id' },
  { name: 'instruments', primaryKey: 'id' },
  { name: 'instrument_specs', primaryKey: 'id' },
  { name: 'session_definitions', primaryKey: 'id' },
  { name: 'setup_types', primaryKey: 'id' },
  { name: 'catalog_terms', primaryKey: 'id' },
  { name: 'integration_sources', primaryKey: 'id' },
  { name: 'ea_events', primaryKey: 'id' },
  { name: 'ea_event_processing', primaryKey: 'event_id' },
  { name: 'integration_account_maps', primaryKey: 'id' },
  { name: 'integration_instrument_maps', primaryKey: 'id' },
  { name: 'integration_outbox_files', primaryKey: 'id' },
  { name: 'integration_import_runs', primaryKey: 'id' },
  { name: 'import_batches', primaryKey: 'id' },
  { name: 'trading_days', primaryKey: 'id' },
  { name: 'setups', primaryKey: 'id' },
  { name: 'positions', primaryKey: 'id' },
  { name: 'orders', primaryKey: 'id' },
  { name: 'executions', primaryKey: 'id' },
  { name: 'deals', primaryKey: 'id' },
  { name: 'trade_contexts', primaryKey: 'id' },
  { name: 'trade_reviews', primaryKey: 'id' },
  { name: 'psychology_reviews', primaryKey: 'id' },
  { name: 'evidence_files', primaryKey: 'id' },
  { name: 'audit_log', primaryKey: 'id' },
  { name: 'custom_field_definitions', primaryKey: 'id' },
  { name: 'custom_field_values', primaryKey: 'id' },
];

const TABLE_NAMES = new Set(JOURNAL_TABLES.map((table) => table.name));

export function tableSpec(name: string): JournalTableSpec | null {
  return JOURNAL_TABLES.find((table) => table.name === name) ?? null;
}

export function isKnownTable(name: string): boolean {
  return TABLE_NAMES.has(name);
}

export function tableColumns(db: JournalDatabase, table: string): string[] {
  const rows = db.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as Array<{
    name: string;
  }>;
  return rows.map((row) => row.name);
}

export function readTableRows(db: JournalDatabase, table: string): Record<string, unknown>[] {
  return db.prepare(`SELECT * FROM ${quoteIdentifier(table)}`).all() as Record<string, unknown>[];
}

export function dumpExportTables(db: JournalDatabase): {
  tables: Record<string, Record<string, unknown>[]>;
  recordCounts: Record<string, number>;
} {
  const tables: Record<string, Record<string, unknown>[]> = {};
  const recordCounts: Record<string, number> = {};
  for (const spec of JOURNAL_TABLES) {
    const rows = readTableRows(db, spec.name);
    tables[spec.name] = rows;
    recordCounts[spec.name] = rows.length;
  }
  return { tables, recordCounts };
}

export interface ForeignKeySpec {
  from: string;
  table: string;
  to: string;
}

export function foreignKeys(db: JournalDatabase, table: string): ForeignKeySpec[] {
  const rows = db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`).all() as Array<{
    from: string;
    table: string;
    to: string;
  }>;
  return rows
    .filter((row) => isKnownTable(row.table))
    .map((row) => ({ from: row.from, table: row.table, to: row.to || 'id' }));
}

export function orderTablesForImport(db: JournalDatabase, tables: readonly string[]): string[] {
  const remaining = new Set(tables);
  const ordered: string[] = [];
  while (remaining.size > 0) {
    let progressed = false;
    for (const table of [...remaining]) {
      const dependencies = foreignKeys(db, table).filter(
        (key) => key.table !== table && remaining.has(key.table),
      );
      if (dependencies.length === 0) {
        ordered.push(table);
        remaining.delete(table);
        progressed = true;
      }
    }
    if (!progressed) {
      ordered.push(...remaining);
      break;
    }
  }
  return ordered;
}

export function readFlatTradeRows(db: JournalDatabase): FlatTradeRow[] {
  const rows = db
    .prepare(
      `SELECT
         p.id AS position_id,
         p.trading_date,
         td.session_name,
         COALESCE(a.display_name, '') AS account_display_name,
         i.symbol AS instrument_symbol,
         i.asset_class,
         i.market_venue,
         p.currency,
         p.side,
         p.status,
         p.quantity_opened_micros,
         p.quantity_closed_micros,
         p.average_entry_price_micros,
         p.average_exit_price_micros,
         p.initial_stop_price_micros,
         p.initial_risk_micros,
         p.gross_pnl_micros,
         p.commission_micros,
         p.fee_micros,
         p.swap_micros,
         p.net_pnl_micros,
         COALESCE(st.name_en, '') AS setup_type,
         COALESCE(s.entry_location, '') AS entry_location,
         COALESCE(s.context_quality, '') AS context_quality,
         COALESCE(s.market_condition, '') AS market_condition,
         COALESCE(r.rule_adherence, '') AS rule_adherence,
         r.execution_score,
         COALESCE(r.quality_class, '') AS quality_class,
         p.source,
         COALESCE(p.external_position_id, '') AS external_position_id,
         p.is_demo,
         COALESCE(p.opened_at_utc, '') AS opened_at_utc,
         COALESCE(p.closed_at_utc, '') AS closed_at_utc
       FROM positions p
       JOIN setups s ON s.id = p.setup_id
       JOIN trading_days td ON td.id = s.trading_day_id
       JOIN instruments i ON i.id = p.instrument_id
       LEFT JOIN trading_accounts a ON a.id = p.account_id
       LEFT JOIN setup_types st ON st.id = s.setup_type_id
       LEFT JOIN trade_reviews r ON r.position_id = p.id AND r.deleted_at_utc IS NULL
       ORDER BY p.trading_date ASC, p.created_at_utc ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    position_id: String(row.position_id),
    trading_date: String(row.trading_date),
    session_name: String(row.session_name),
    account_display_name: String(row.account_display_name),
    instrument_symbol: String(row.instrument_symbol),
    asset_class: String(row.asset_class),
    market_venue: String(row.market_venue),
    currency: String(row.currency),
    side: String(row.side),
    status: String(row.status),
    quantity_opened: microsToDecimalString(row.quantity_opened_micros as number),
    quantity_closed: microsToDecimalString(row.quantity_closed_micros as number),
    average_entry_price: microsToDecimalString(row.average_entry_price_micros as number | null),
    average_exit_price: microsToDecimalString(row.average_exit_price_micros as number | null),
    initial_stop_price: microsToDecimalString(row.initial_stop_price_micros as number | null),
    initial_risk: microsToDecimalString(row.initial_risk_micros as number | null),
    gross_pnl: microsToDecimalString(row.gross_pnl_micros as number | null),
    commission: microsToDecimalString(row.commission_micros as number | null),
    fee: microsToDecimalString(row.fee_micros as number | null),
    swap: microsToDecimalString(row.swap_micros as number | null),
    net_pnl: microsToDecimalString(row.net_pnl_micros as number | null),
    setup_type: String(row.setup_type),
    entry_location: String(row.entry_location),
    context_quality: String(row.context_quality),
    market_condition: String(row.market_condition),
    rule_adherence: String(row.rule_adherence),
    execution_score: row.execution_score === null ? '' : String(row.execution_score),
    quality_class: String(row.quality_class),
    source: String(row.source),
    external_position_id: String(row.external_position_id),
    is_demo: row.is_demo === 1 ? 'true' : 'false',
    opened_at_utc: String(row.opened_at_utc),
    closed_at_utc: String(row.closed_at_utc),
  }));
}

export function quoteIdentifier(identifier: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(identifier)) {
    throw new Error('Unsafe SQL identifier.');
  }
  return `"${identifier}"`;
}
