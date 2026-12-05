import type {
  CalendarPreference,
  ResolvedLanguage,
  TimezonePreference,
} from '@domain/settings/preferences';
import { resolveTimeZone } from '@domain/settings/preferences';

const NUMBER_LOCALES: Record<ResolvedLanguage, string> = {
  en: 'en-US',
  fa: 'fa-IR-u-nu-latn',
};

const DATE_LOCALES: Record<ResolvedLanguage, Record<CalendarPreference, string>> = {
  en: {
    gregorian: 'en-US-u-ca-gregory',
    jalali: 'en-US-u-ca-persian',
  },
  fa: {
    gregorian: 'fa-IR-u-ca-gregory',
    jalali: 'fa-IR-u-ca-persian',
  },
};

// Timestamps are technical values: localize the calendar, but keep Latin digits.
const TIMESTAMP_LOCALES: Record<ResolvedLanguage, Record<CalendarPreference, string>> = {
  en: {
    gregorian: 'en-US-u-ca-gregory-nu-latn',
    jalali: 'en-US-u-ca-persian-nu-latn',
  },
  fa: {
    gregorian: 'fa-IR-u-ca-gregory-nu-latn',
    jalali: 'fa-IR-u-ca-persian-nu-latn',
  },
};

export interface FormatContext {
  language: ResolvedLanguage;
  calendar: CalendarPreference;
  timezone: TimezonePreference;
}

export function numberLocale(language: ResolvedLanguage): string {
  return NUMBER_LOCALES[language];
}

export function dateLocale(language: ResolvedLanguage, calendar: CalendarPreference): string {
  return DATE_LOCALES[language][calendar];
}

export function formatInteger(value: number, language: ResolvedLanguage): string {
  return new Intl.NumberFormat(numberLocale(language), { maximumFractionDigits: 0 }).format(value);
}

export function formatDecimal(
  value: number,
  language: ResolvedLanguage,
  maximumFractionDigits = 2,
): string {
  return new Intl.NumberFormat(numberLocale(language), {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  }).format(value);
}

export function formatMoneyMicros(
  micros: number,
  currency: string,
  language: ResolvedLanguage,
): string {
  return new Intl.NumberFormat(numberLocale(language), {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).format(micros / 1_000_000);
}

export function formatPriceMicros(micros: number, language: ResolvedLanguage): string {
  return formatDecimal(micros / 1_000_000, language, 4);
}

export function formatQuantityMicros(micros: number, language: ResolvedLanguage): string {
  return formatDecimal(micros / 1_000_000, language, 4);
}

export function formatPercent(value: number, language: ResolvedLanguage): string {
  return new Intl.NumberFormat(numberLocale(language), {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatScore(value: number, language: ResolvedLanguage): string {
  return formatDecimal(value, language, 1);
}

function formatWithLocale(
  value: Date | string,
  locale: string,
  context: FormatContext,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: resolveTimeZone(context.timezone),
  }).format(date);
}

export function formatDateTime(
  value: Date | string,
  context: FormatContext,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return formatWithLocale(
    value,
    TIMESTAMP_LOCALES[context.language][context.calendar],
    context,
    options,
  );
}

export function formatDateOnly(
  value: Date | string,
  context: FormatContext,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  return formatWithLocale(value, dateLocale(context.language, context.calendar), context, options);
}

export function formatTradingDateOnly(
  value: string,
  context: FormatContext,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(dateLocale(context.language, context.calendar), {
    ...options,
    timeZone: 'UTC',
  }).format(date);
}

export function formatTimeOnly(
  value: Date | string,
  context: FormatContext,
  options: Intl.DateTimeFormatOptions = { timeStyle: 'short' },
): string {
  return formatWithLocale(
    value,
    TIMESTAMP_LOCALES[context.language][context.calendar],
    context,
    options,
  );
}

export function formatTimezoneLabel(timeZone: string): string {
  return timeZone.replaceAll('_', ' ');
}

export function canonicalIsoTimestamp(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return date.toISOString();
}
