import type { FlatTradeRow } from './types';

export const FLAT_TRADE_COLUMNS = [
  'position_id',
  'trading_date',
  'session_name',
  'account_display_name',
  'instrument_symbol',
  'asset_class',
  'market_venue',
  'currency',
  'side',
  'status',
  'quantity_opened',
  'quantity_closed',
  'average_entry_price',
  'average_exit_price',
  'initial_stop_price',
  'initial_risk',
  'gross_pnl',
  'commission',
  'fee',
  'swap',
  'net_pnl',
  'setup_type',
  'entry_location',
  'context_quality',
  'market_condition',
  'rule_adherence',
  'execution_score',
  'quality_class',
  'source',
  'external_position_id',
  'is_demo',
  'opened_at_utc',
  'closed_at_utc',
] as const satisfies readonly (keyof FlatTradeRow)[];

const MICRO_SCALE = 6;
const MICRO_FACTOR = 10n ** BigInt(MICRO_SCALE);

export function microsToDecimalString(value: number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (!Number.isInteger(value)) return String(value);
  const negative = value < 0;
  const absolute = BigInt(Math.abs(value));
  const whole = absolute / MICRO_FACTOR;
  const fraction = (absolute % MICRO_FACTOR).toString().padStart(MICRO_SCALE, '0');
  const trimmed = fraction.replace(/0+$/, '');
  const sign = negative ? '-' : '';
  return trimmed.length > 0 ? `${sign}${whole}.${trimmed}` : `${sign}${whole}`;
}

export function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function rowsToCsv<T extends object>(
  columns: readonly string[],
  rows: readonly T[],
): string {
  const lines = [columns.map(escapeCsvValue).join(',')];
  for (const row of rows) {
    const record = row as Record<string, unknown>;
    lines.push(columns.map((column) => escapeCsvValue(record[column])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function flatTradeRowToRecord(row: FlatTradeRow): Record<string, unknown> {
  return { ...row };
}
