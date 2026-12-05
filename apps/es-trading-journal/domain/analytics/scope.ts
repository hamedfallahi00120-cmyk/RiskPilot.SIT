import type { AnalyticsPosition, AnalyticsScope } from './types';

export type ResolvedAnalyticsScope = Exclude<AnalyticsScope, 'default'>;

/**
 * Resolves the requested scope. The default keeps Futures first so ES futures and index
 * CFDs are never pooled by accident. An explicit "all" is allowed but the report builder
 * still renders each asset class as its own series.
 */
export function resolveAnalyticsScope(
  requested: AnalyticsScope,
  positions: readonly AnalyticsPosition[],
): ResolvedAnalyticsScope {
  if (requested === 'futures' || requested === 'index_cfd' || requested === 'all') {
    return requested;
  }
  const assetClasses = new Set(positions.map((position) => position.assetClass));
  if (assetClasses.has('futures')) return 'futures';
  if (assetClasses.size === 1) {
    const [only] = [...assetClasses];
    if (only === 'index_cfd') return 'index_cfd';
  }
  return 'all';
}
