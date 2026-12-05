import { divRoundHalfUp } from '@domain/trading/units';
import type { AnalyticsPosition, AnalyticsTraceRow, Outcome, RiskSource } from './types';

const MICROS_PER_UNIT = 1_000_000n;

export interface DerivedRisk {
  micros: number | null;
  source: RiskSource;
}

/**
 * Initial risk follows the Phase 0 definition: price distance from the weighted average
 * entry to the initial stop, converted with the contract specification and multiplied by
 * the opened quantity. A stored risk amount is used only when the preferred inputs are
 * absent; it is never inferred from the actual loss.
 */
export function deriveInitialRisk(position: AnalyticsPosition): DerivedRisk {
  const {
    averageEntryPriceMicros,
    initialStopPriceMicros,
    quantityOpenedMicros,
    tickSizeMicros,
    tickValueMicros,
    storedInitialRiskMicros,
  } = position;

  const canCompute =
    averageEntryPriceMicros !== null &&
    initialStopPriceMicros !== null &&
    quantityOpenedMicros > 0 &&
    tickSizeMicros !== null &&
    tickSizeMicros > 0 &&
    tickValueMicros !== null &&
    tickValueMicros > 0;

  if (canCompute) {
    const priceDistance = Math.abs(averageEntryPriceMicros - initialStopPriceMicros);
    if (priceDistance === 0) return { micros: 0, source: 'computed' };
    const micros = Number(
      divRoundHalfUp(
        BigInt(priceDistance) * BigInt(tickValueMicros) * BigInt(quantityOpenedMicros),
        BigInt(tickSizeMicros) * MICROS_PER_UNIT,
      ),
    );
    return { micros, source: 'computed' };
  }

  if (storedInitialRiskMicros !== null && storedInitialRiskMicros > 0) {
    return { micros: storedInitialRiskMicros, source: 'stored' };
  }
  return { micros: null, source: 'none' };
}

export function outcomeFor(netPnlMicros: number | null): Outcome {
  if (netPnlMicros === null) return 'unknown';
  if (netPnlMicros > 0) return 'win';
  if (netPnlMicros < 0) return 'loss';
  return 'breakeven';
}

export function realizedRFor(netPnlMicros: number | null, initialRiskMicros: number | null): number | null {
  if (netPnlMicros === null || initialRiskMicros === null || initialRiskMicros <= 0) return null;
  return netPnlMicros / initialRiskMicros;
}

export function toTraceRow(position: AnalyticsPosition, includedInEquity: boolean): AnalyticsTraceRow {
  const risk = deriveInitialRisk(position);
  return {
    positionId: position.id,
    tradingDate: position.tradingDate,
    closedAtUtc: position.closedAtUtc,
    instrumentSymbol: position.instrumentSymbol,
    assetClass: position.assetClass,
    accountAlias: position.accountAlias,
    currency: position.currency,
    source: position.source,
    externalPositionId: position.externalPositionId,
    grossPnlMicros: position.grossPnlMicros,
    netPnlMicros: position.netPnlMicros,
    initialRiskMicros: risk.micros,
    riskSource: risk.source,
    realizedR: realizedRFor(position.netPnlMicros, risk.micros),
    outcome: outcomeFor(position.netPnlMicros),
    ruleAdherence: position.ruleAdherence,
    executionScore: position.executionScore,
    qualityClass: position.qualityClass,
    includedInEquity,
  };
}
