import { pickSpecAt } from '@domain/trading/spec-selection';
import { BEHAVIOUR_FLAGS, type BehaviourFlag } from '@domain/review/types';
import type { AnalyticsPosition, PsychologyFlagSummary } from '@domain/analytics/types';
import type {
  AnalyticsPsychologyRow,
  AnalyticsRow,
  AnalyticsSpecRow,
} from '../repositories/analytics-repository';

function toBoolean(value: number | null): boolean | null {
  if (value === null) return null;
  return value === 1;
}

export function aggregatePsychology(
  rows: readonly AnalyticsPsychologyRow[],
): PsychologyFlagSummary {
  const flags = {} as Record<BehaviourFlag, boolean | null>;
  for (const flag of BEHAVIOUR_FLAGS) {
    let value: boolean | null = null;
    for (const row of rows) {
      const raw = row[flag];
      if (raw === 1) {
        value = true;
        break;
      }
      if (raw === 0) value = false;
    }
    flags[flag] = value;
  }
  return { flags };
}

export function groupSpecsByInstrument(
  specs: readonly AnalyticsSpecRow[],
): Map<string, AnalyticsSpecRow[]> {
  const grouped = new Map<string, AnalyticsSpecRow[]>();
  for (const spec of specs) {
    const list = grouped.get(spec.instrument_id) ?? [];
    list.push(spec);
    grouped.set(spec.instrument_id, list);
  }
  return grouped;
}

export function groupPsychologyByPosition(
  rows: readonly AnalyticsPsychologyRow[],
): Map<string, AnalyticsPsychologyRow[]> {
  const grouped = new Map<string, AnalyticsPsychologyRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.position_id) ?? [];
    list.push(row);
    grouped.set(row.position_id, list);
  }
  return grouped;
}

export function toAnalyticsPosition(
  row: AnalyticsRow,
  specs: readonly AnalyticsSpecRow[],
  psychologyRows: readonly AnalyticsPsychologyRow[],
): AnalyticsPosition {
  const atUtc = row.opened_at_utc ?? row.closed_at_utc ?? `${row.trading_date}T00:00:00.000Z`;
  const spec = pickSpecAt(
    specs.map((item) => ({
      tickSizeMicros: item.tick_size_micros,
      tickValueMicros: item.tick_value_micros,
      validFromUtc: item.valid_from_utc,
      validToUtc: item.valid_to_utc,
    })),
    atUtc,
  );
  return {
    id: row.id,
    tradingDate: row.trading_date,
    openedAtUtc: row.opened_at_utc,
    closedAtUtc: row.closed_at_utc,
    accountId: row.account_id,
    accountAlias: row.account_alias,
    accountStartingBalanceMicros: row.account_starting_balance_micros,
    accountBaseCurrency: row.account_base_currency,
    instrumentId: row.instrument_id,
    instrumentSymbol: row.symbol,
    instrumentDisplayName: row.display_name,
    assetClass: row.asset_class,
    marketVenue: row.market_venue,
    currency: row.currency,
    sessionName: row.session_name ?? '',
    setupTypeId: row.setup_type_id,
    setupTypeNameEn: row.setup_type_name_en,
    setupTypeNameFa: row.setup_type_name_fa,
    entryLocation: row.entry_location,
    marketCondition: row.market_condition,
    contextQuality: row.context_quality,
    side: row.side,
    source: row.source,
    externalPositionId: row.external_position_id,
    grossPnlMicros: row.gross_pnl_micros,
    commissionMicros: row.commission_micros,
    feeMicros: row.fee_micros,
    swapMicros: row.swap_micros,
    netPnlMicros: row.net_pnl_micros,
    averageEntryPriceMicros: row.average_entry_price_micros,
    initialStopPriceMicros: row.initial_stop_price_micros,
    quantityOpenedMicros: row.quantity_opened_micros,
    quantityClosedMicros: row.quantity_closed_micros,
    storedInitialRiskMicros: row.initial_risk_micros,
    tickSizeMicros: spec?.tickSizeMicros ?? null,
    tickValueMicros: spec?.tickValueMicros ?? null,
    executionScore: row.execution_score,
    ruleAdherence: row.rule_adherence,
    qualityClass: row.quality_class,
    contextFlags: {
      absorption: toBoolean(row.absorption),
      dam_pressure: toBoolean(row.dam_pressure),
      big_trades: toBoolean(row.big_trades),
      dom_confirmation: toBoolean(row.dom_confirmation),
      footprint_confirmation: toBoolean(row.footprint_confirmation),
      price_reaction: toBoolean(row.price_reaction),
    },
    psychology: psychologyRows.length > 0 ? aggregatePsychology(psychologyRows) : null,
  };
}
