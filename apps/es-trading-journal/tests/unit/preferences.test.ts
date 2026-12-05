import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  isScreenId,
  isThemePreference,
  isValidTimeZone,
  mergePreferences,
  normalizePreferences,
  resolveLanguage,
  resolveTheme,
  resolveTimeZone,
} from '@domain/settings/preferences';
import { preferencesPatchSchema, preferencesSchema } from '@shared/preferences-schema';

describe('preference defaults and normalization', () => {
  it('defaults to system language, system theme, and dashboard', () => {
    expect(DEFAULT_PREFERENCES).toMatchObject({
      language: 'system',
      theme: 'system',
      timezone: 'system',
      calendar: 'gregorian',
      baseCurrency: 'USD',
      defaultInstrumentId: '',
      defaultSession: '',
      lastScreen: 'dashboard',
    });
  });

  it('rejects invalid stored values without inventing replacements', () => {
    const normalized = normalizePreferences({
      language: 'de',
      theme: 'sepia',
      timezone: 'Not/AZone',
      calendar: 'lunar',
      baseCurrency: 'BTC',
      defaultInstrumentId: 'not-a-uuid',
      defaultSession: 42,
      lastScreen: 'orders',
    });
    expect(normalized).toEqual(DEFAULT_PREFERENCES);
  });

  it('merges a valid patch and ignores invalid patch fields', () => {
    const next = mergePreferences(DEFAULT_PREFERENCES, {
      language: 'fa',
      theme: 'dark',
      timezone: 'Asia/Tehran',
      calendar: 'jalali',
      baseCurrency: 'EUR',
      defaultInstrumentId: '018f1f7e-7b3a-7c4d-8e2f-1234567890ab',
      defaultSession: 'ny-open',
      lastScreen: 'journal',
    });
    expect(next).toMatchObject({
      language: 'fa',
      theme: 'dark',
      timezone: 'Asia/Tehran',
      calendar: 'jalali',
      baseCurrency: 'EUR',
      defaultInstrumentId: '018f1f7e-7b3a-7c4d-8e2f-1234567890ab',
      defaultSession: 'ny-open',
      lastScreen: 'journal',
    });

    const guarded = mergePreferences(next, { theme: 'sepia' as never });
    expect(guarded.theme).toBe('dark');
  });
});

describe('system resolution', () => {
  it('resolves the language from the first system language', () => {
    expect(resolveLanguage('system', ['fa-IR', 'en-US'])).toBe('fa');
    expect(resolveLanguage('system', ['en-GB'])).toBe('en');
    expect(resolveLanguage('system', ['de-DE', 'fa-IR'])).toBe('fa');
    expect(resolveLanguage('system', ['de-DE'])).toBe('en');
    expect(resolveLanguage('en', ['fa-IR'])).toBe('en');
    expect(resolveLanguage('fa', ['en-US'])).toBe('fa');
  });

  it('resolves the theme from the OS preference only when set to system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('resolves the display timezone without changing the stored preference', () => {
    expect(resolveTimeZone('UTC')).toBe('UTC');
    expect(resolveTimeZone('Asia/Tehran')).toBe('Asia/Tehran');
    expect(resolveTimeZone('system')).toBeTruthy();
  });
});

describe('preference validation', () => {
  it('accepts the canonical default payload', () => {
    expect(preferencesSchema.safeParse(DEFAULT_PREFERENCES).success).toBe(true);
  });

  it('rejects unknown keys and invalid enum values', () => {
    expect(preferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, extra: true }).success).toBe(
      false,
    );
    expect(preferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, theme: 'blue' }).success).toBe(
      false,
    );
    expect(
      preferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, defaultInstrumentId: 'not-a-uuid' })
        .success,
    ).toBe(false);
    expect(
      preferencesSchema.safeParse({ ...DEFAULT_PREFERENCES, defaultSession: 'x'.repeat(121) })
        .success,
    ).toBe(false);
    expect(preferencesPatchSchema.safeParse({ theme: 'dark' }).success).toBe(true);
    expect(preferencesPatchSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
  });

  it('validates timezones and screen identifiers', () => {
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('system')).toBe(true);
    expect(isValidTimeZone('')).toBe(false);
    expect(isScreenId('settings')).toBe(true);
    expect(isScreenId('orders')).toBe(false);
    expect(isThemePreference('system')).toBe(true);
  });
});
