import type { CatalogKey } from '@domain/preparation/types';

export interface CatalogTermSeed {
  catalogKey: CatalogKey;
  code: string;
  labelEn: string;
  labelFa: string;
  sortOrder: number;
}

/**
 * Neutral reference catalogue terms. They are editable labels, not trading rules.
 * The owner can add or archive terms; an empty selection stays "not recorded".
 */
export const CATALOG_TERM_SEEDS: CatalogTermSeed[] = [
  {
    catalogKey: 'market_condition',
    code: 'trend',
    labelEn: 'Trend',
    labelFa: 'روند',
    sortOrder: 1,
  },
  { catalogKey: 'market_condition', code: 'range', labelEn: 'Range', labelFa: 'رنج', sortOrder: 2 },
  {
    catalogKey: 'market_condition',
    code: 'transition',
    labelEn: 'Transition',
    labelFa: 'گذار',
    sortOrder: 3,
  },
  {
    catalogKey: 'market_condition',
    code: 'unclear_wait',
    labelEn: 'Unclear / Wait',
    labelFa: 'نامشخص / انتظار',
    sortOrder: 4,
  },
  {
    catalogKey: 'daily_structure',
    code: 'developing',
    labelEn: 'Developing',
    labelFa: 'در حال شکل‌گیری',
    sortOrder: 1,
  },
  {
    catalogKey: 'daily_structure',
    code: 'balanced',
    labelEn: 'Balanced',
    labelFa: 'متعادل',
    sortOrder: 2,
  },
  {
    catalogKey: 'daily_structure',
    code: 'directional',
    labelEn: 'Directional',
    labelFa: 'جهت‌دار',
    sortOrder: 3,
  },
  {
    catalogKey: 'daily_structure',
    code: 'opening_drive',
    labelEn: 'Opening Drive',
    labelFa: 'حرکت بازگشایی',
    sortOrder: 4,
  },
  {
    catalogKey: 'daily_structure',
    code: 'not_classified',
    labelEn: 'Not classified',
    labelFa: 'طبقه‌بندی‌نشده',
    sortOrder: 5,
  },
  {
    catalogKey: 'vwap_context',
    code: 'above',
    labelEn: 'Price above',
    labelFa: 'قیمت بالاتر',
    sortOrder: 1,
  },
  {
    catalogKey: 'vwap_context',
    code: 'below',
    labelEn: 'Price below',
    labelFa: 'قیمت پایین‌تر',
    sortOrder: 2,
  },
  {
    catalogKey: 'vwap_context',
    code: 'testing',
    labelEn: 'Testing VWAP',
    labelFa: 'تست VWAP',
    sortOrder: 3,
  },
  {
    catalogKey: 'vwap_context',
    code: 'chopping_around',
    labelEn: 'Chopping around',
    labelFa: 'نوسان حول VWAP',
    sortOrder: 4,
  },
  {
    catalogKey: 'vwap_context',
    code: 'not_relevant',
    labelEn: 'Not relevant',
    labelFa: 'مرتبط نیست',
    sortOrder: 5,
  },
  {
    catalogKey: 'news_risk',
    code: 'no_major_event',
    labelEn: 'No major event noted',
    labelFa: 'رویداد مهمی یادداشت نشده',
    sortOrder: 1,
  },
  {
    catalogKey: 'news_risk',
    code: 'high_impact',
    labelEn: 'High-impact news',
    labelFa: 'خبر با اثر بالا',
    sortOrder: 2,
  },
  {
    catalogKey: 'news_risk',
    code: 'fed_macro',
    labelEn: 'Fed / Macro event',
    labelFa: 'رویداد فدرال / کلان',
    sortOrder: 3,
  },
  {
    catalogKey: 'news_risk',
    code: 'uncertain_event_risk',
    labelEn: 'Uncertain event risk',
    labelFa: 'ریسک خبری نامشخص',
    sortOrder: 4,
  },
  {
    catalogKey: 'checklist',
    code: 'location_structure',
    labelEn: 'Price location relative to the daily structure is identified.',
    labelFa: 'موقعیت قیمت نسبت به ساختار روزانه مشخص است.',
    sortOrder: 1,
  },
  {
    catalogKey: 'checklist',
    code: 'key_levels',
    labelEn: 'Important levels and auction levels are reviewed.',
    labelFa: 'سطوح مهم و Auction Levels بررسی شده‌اند.',
    sortOrder: 2,
  },
  {
    catalogKey: 'checklist',
    code: 'condition_assessed',
    labelEn: 'Trend / Range / Transition condition is assessed.',
    labelFa: 'شرایط Trend / Range / Transition ارزیابی شده است.',
    sortOrder: 3,
  },
  {
    catalogKey: 'checklist',
    code: 'news_checked',
    labelEn: 'Important news and event risk are checked.',
    labelFa: 'رویداد خبری مهم بررسی شده است.',
    sortOrder: 4,
  },
  {
    catalogKey: 'checklist',
    code: 'scenario_invalidation',
    labelEn: 'Entry scenario and invalidation conditions are defined.',
    labelFa: 'سناریوی ورود و شرایط ابطال مشخص‌اند.',
    sortOrder: 5,
  },
  {
    catalogKey: 'checklist',
    code: 'risk_limits',
    labelEn: 'Risk and the daily plan limits are clear.',
    labelFa: 'ریسک و محدودیت روزانه روشن است.',
    sortOrder: 6,
  },
  {
    catalogKey: 'checklist',
    code: 'mental_state',
    labelEn: 'Mental state is suitable for decision making.',
    labelFa: 'وضعیت ذهنی برای تصمیم‌گیری مناسب است.',
    sortOrder: 7,
  },
];

export const CATALOG_KEY_ORDER: CatalogKey[] = [
  'market_condition',
  'daily_structure',
  'vwap_context',
  'news_risk',
  'checklist',
];
