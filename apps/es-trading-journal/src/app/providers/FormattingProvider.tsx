import { useMemo } from 'react';
import {
  formatDateOnly,
  formatDateTime,
  formatDecimal,
  formatInteger,
  formatMoneyMicros,
  formatPercent,
  formatPriceMicros,
  formatQuantityMicros,
  formatScore,
  formatTimeOnly,
  formatTradingDateOnly,
  formatTimezoneLabel,
  numberLocale,
  type FormatContext,
} from '@/i18n/formatters';
import { useLocalization } from './LocalizationProvider';
import { usePreferences } from './PreferencesProvider';

export interface FormattingApi extends FormatContext {
  numberLocale: string;
  integer: (value: number) => string;
  decimal: (value: number, maximumFractionDigits?: number) => string;
  moneyMicros: (micros: number, currency?: string) => string;
  priceMicros: (micros: number) => string;
  quantityMicros: (micros: number) => string;
  percent: (value: number) => string;
  score: (value: number) => string;
  dateTime: (value: Date | string, options?: Intl.DateTimeFormatOptions) => string;
  dateOnly: (value: Date | string, options?: Intl.DateTimeFormatOptions) => string;
  tradingDate: (value: string, options?: Intl.DateTimeFormatOptions) => string;
  timeOnly: (value: Date | string, options?: Intl.DateTimeFormatOptions) => string;
  timezoneLabel: (timeZone: string) => string;
}

export function useFormatting(): FormattingApi {
  const { resolvedLanguage } = useLocalization();
  const { preferences } = usePreferences();
  const { calendar, timezone, baseCurrency } = preferences;

  return useMemo(() => {
    const context: FormatContext = { language: resolvedLanguage, calendar, timezone };
    return {
      ...context,
      numberLocale: numberLocale(resolvedLanguage),
      integer: (value) => formatInteger(value, resolvedLanguage),
      decimal: (value, digits) => formatDecimal(value, resolvedLanguage, digits),
      moneyMicros: (micros, currency = baseCurrency) =>
        formatMoneyMicros(micros, currency, resolvedLanguage),
      priceMicros: (micros) => formatPriceMicros(micros, resolvedLanguage),
      quantityMicros: (micros) => formatQuantityMicros(micros, resolvedLanguage),
      percent: (value) => formatPercent(value, resolvedLanguage),
      score: (value) => formatScore(value, resolvedLanguage),
      dateTime: (value, options) => formatDateTime(value, context, options),
      dateOnly: (value, options) => formatDateOnly(value, context, options),
      tradingDate: (value, options) => formatTradingDateOnly(value, context, options),
      timeOnly: (value, options) => formatTimeOnly(value, context, options),
      timezoneLabel: formatTimezoneLabel,
    };
  }, [baseCurrency, calendar, resolvedLanguage, timezone]);
}
