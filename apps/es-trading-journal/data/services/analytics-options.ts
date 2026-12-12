import { CONTEXT_QUALITIES, TRADE_SOURCES, type AssetClass } from '@domain/trading/types';
import type { AnalyticsOptions } from '@domain/analytics/types';
import type { AnalyticsDistinctValues } from '../repositories/analytics-repository';

const ASSET_CLASS_ORDER: AssetClass[] = ['futures', 'index_cfd', 'forex', 'equity', 'other'];

export interface AnalyticsOptionSource {
  accounts: AnalyticsOptions['accounts'];
  instruments: AnalyticsOptions['instruments'];
  setupTypes: AnalyticsOptions['setupTypes'];
  sessions: readonly string[];
  distinct: AnalyticsDistinctValues;
}

export function buildAnalyticsOptions(source: AnalyticsOptionSource): AnalyticsOptions {
  const sessionNames = new Set([...source.sessions, ...source.distinct.sessions]);
  const currencies = new Set([
    ...source.distinct.currencies,
    ...source.instruments.map((instrument) => instrument.currency),
  ]);
  const assetClasses = new Set<AssetClass>([
    ...source.distinct.assetClasses,
    ...source.instruments.map((instrument) => instrument.assetClass),
  ]);
  return {
    accounts: source.accounts,
    instruments: source.instruments,
    setupTypes: source.setupTypes,
    sessions: [...sessionNames].sort(),
    entryLocations: source.distinct.entryLocations,
    marketConditions: source.distinct.marketConditions,
    contextQualities: [...CONTEXT_QUALITIES],
    sources: [...new Set([...TRADE_SOURCES, ...source.distinct.sources])],
    currencies: [...currencies].sort(),
    assetClasses: [...assetClasses].sort(
      (left, right) => ASSET_CLASS_ORDER.indexOf(left) - ASSET_CLASS_ORDER.indexOf(right),
    ),
  };
}
