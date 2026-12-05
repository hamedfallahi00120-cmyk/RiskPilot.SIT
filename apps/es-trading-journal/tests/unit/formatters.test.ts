import { describe, expect, it } from 'vitest';
import {
  canonicalIsoTimestamp,
  formatDateOnly,
  formatDateTime,
  formatInteger,
  formatMoneyMicros,
  formatPercent,
  formatPriceMicros,
  formatQuantityMicros,
  formatTimeOnly,
  formatTimezoneLabel,
  formatTradingDateOnly,
  numberLocale,
} from '@/i18n/formatters';

const UTC_EN = { language: 'en' as const, calendar: 'gregorian' as const, timezone: 'UTC' };
const UTC_FA = { language: 'fa' as const, calendar: 'jalali' as const, timezone: 'UTC' };

describe('locale-aware formatting', () => {
  it('uses Latin digits for numeric fields in both languages', () => {
    expect(numberLocale('en')).toBe('en-US');
    expect(numberLocale('fa')).toBe('fa-IR-u-nu-latn');
    expect(formatInteger(1250, 'en')).toBe('1,250');
    expect(formatInteger(1250, 'fa')).toBe('1,250');
  });

  it('formats money and technical values without changing canonical inputs', () => {
    expect(formatMoneyMicros(12_345_678, 'USD', 'en')).toContain('12.35');
    expect(formatMoneyMicros(12_345_678, 'JPY', 'en')).toContain('12');
    expect(formatPriceMicros(5_432_100, 'en')).toBe('5.4321');
    expect(formatQuantityMicros(2_500_000, 'fa')).toBe('2.5');
    expect(formatPercent(0.825, 'en')).toBe('82.5%');
  });

  it('formats dates in the selected timezone and calendar', () => {
    const value = '2026-12-05T08:30:00Z';
    expect(formatDateTime(value, UTC_EN)).toContain('Dec 5, 2026');
    expect(formatDateTime(value, UTC_EN)).toContain('8:30');
    expect(formatDateTime(value, UTC_FA)).toContain('1405');
    expect(formatDateOnly(value, UTC_FA)).toContain('۱۴۰۵');
    expect(formatDateOnly(value, UTC_EN)).toContain('2026');
    expect(formatTimeOnly(value, UTC_EN)).toContain('8:30');
  });

  it('keeps trading calendar dates stable across display timezones', () => {
    const context = {
      language: 'en' as const,
      calendar: 'gregorian' as const,
      timezone: 'Pacific/Kiritimati' as const,
    };
    expect(formatTradingDateOnly('2026-12-01', context)).toBe('Dec 1, 2026');
  });

  it('keeps ISO timestamps canonical and independent from display settings', () => {
    const value = new Date('2026-12-05T08:30:00.000Z');
    expect(canonicalIsoTimestamp(value)).toBe('2026-12-05T08:30:00.000Z');
    expect(canonicalIsoTimestamp('2026-12-05T08:30:00Z')).toBe('2026-12-05T08:30:00.000Z');
  });

  it('returns an empty string for invalid dates instead of a fabricated value', () => {
    expect(formatDateTime('not-a-date', UTC_EN)).toBe('');
  });

  it('renders timezone labels for display only', () => {
    expect(formatTimezoneLabel('America/New_York')).toBe('America/New York');
  });
});
