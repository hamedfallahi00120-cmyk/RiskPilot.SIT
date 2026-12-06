import { deriveInitialRisk, outcomeFor, realizedRFor } from './risk';
import type { AnalyticsPosition, Outcome, RiskSource } from './types';

export interface PositionFact {
  position: AnalyticsPosition;
  riskMicros: number | null;
  riskSource: RiskSource;
  realizedR: number | null;
  outcome: Outcome;
}

export function buildFacts(positions: readonly AnalyticsPosition[]): PositionFact[] {
  return positions.map((position) => {
    const risk = deriveInitialRisk(position);
    return {
      position,
      riskMicros: risk.micros,
      riskSource: risk.source,
      realizedR: realizedRFor(position.netPnlMicros, risk.micros),
      outcome: outcomeFor(position.netPnlMicros),
    };
  });
}

export function currenciesOf(positions: readonly AnalyticsPosition[]): string[] {
  const currencies = new Set<string>();
  for (const position of positions) {
    currencies.add(position.currency);
    // Without an account base currency the comparison cannot be verified, so the
    // dataset is treated as unsafe for money aggregation rather than assumed equal.
    currencies.add(position.accountBaseCurrency ?? 'UNKNOWN');
  }
  return [...currencies].sort();
}

export function sumKnownNetMicros(facts: readonly PositionFact[]): {
  total: number;
  count: number;
} {
  let total = 0;
  let count = 0;
  for (const fact of facts) {
    if (fact.position.netPnlMicros === null) continue;
    total += fact.position.netPnlMicros;
    count += 1;
  }
  return { total, count };
}
