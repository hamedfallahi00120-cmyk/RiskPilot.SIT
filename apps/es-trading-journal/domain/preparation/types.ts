export const PLAN_STATUSES = ['draft', 'ready', 'active', 'closed', 'archived'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const MARKET_BIASES = [
  'bullish',
  'bearish',
  'neutral',
  'two_sided',
  'not_recorded',
] as const;
export type MarketBias = (typeof MARKET_BIASES)[number];

/**
 * A checklist item is recorded owner input, not an automatic market signal.
 * `unknown` means the item was not evaluated; it is never treated as `no`.
 */
export const CHECKLIST_STATES = ['unknown', 'yes', 'no', 'not_applicable'] as const;
export type ChecklistState = (typeof CHECKLIST_STATES)[number];

export const CATALOG_KEYS = [
  'market_condition',
  'daily_structure',
  'vwap_context',
  'news_risk',
  'checklist',
] as const;
export type CatalogKey = (typeof CATALOG_KEYS)[number];

export interface PlanLevel {
  id: string;
  label: string;
  priceMicros: number | null;
  upperPriceMicros: number | null;
  note: string | null;
}

export interface PlanChecklistEntry {
  itemId: string | null;
  code: string;
  state: ChecklistState;
  note: string | null;
}
