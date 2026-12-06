export const LANGUAGES = ['system', 'en', 'fa'] as const;
export type LanguagePreference = (typeof LANGUAGES)[number];

export const RESOLVED_LANGUAGES = ['en', 'fa'] as const;
export type ResolvedLanguage = (typeof RESOLVED_LANGUAGES)[number];

export const THEMES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEMES)[number];

export const RESOLVED_THEMES = ['light', 'dark'] as const;
export type ResolvedTheme = (typeof RESOLVED_THEMES)[number];

export const CALENDARS = ['gregorian', 'jalali'] as const;
export type CalendarPreference = (typeof CALENDARS)[number];

export const BASE_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY'] as const;
export type BaseCurrency = (typeof BASE_CURRENCIES)[number];

export const SCREEN_IDS = [
  'dashboard',
  'preparation',
  'journal',
  'evidence',
  'psychology',
  'analytics',
  'integration',
  'data',
  'settings',
] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export const TIMEZONE_OPTIONS = [
  'system',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'Europe/London',
  'Asia/Tehran',
] as const;
export type TimezonePreference = (typeof TIMEZONE_OPTIONS)[number] | string;

export interface AppPreferences {
  language: LanguagePreference;
  theme: ThemePreference;
  timezone: TimezonePreference;
  calendar: CalendarPreference;
  baseCurrency: BaseCurrency;
  defaultInstrumentId: string;
  defaultSession: string;
  lastScreen: ScreenId;
}

export type PreferencesPatch = Partial<AppPreferences>;

export const DEFAULT_PREFERENCES: AppPreferences = {
  language: 'system',
  theme: 'system',
  timezone: 'system',
  calendar: 'gregorian',
  baseCurrency: 'USD',
  defaultInstrumentId: '',
  defaultSession: '',
  lastScreen: 'dashboard',
};

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function isCalendarPreference(value: unknown): value is CalendarPreference {
  return typeof value === 'string' && (CALENDARS as readonly string[]).includes(value);
}

export function isBaseCurrency(value: unknown): value is BaseCurrency {
  return typeof value === 'string' && (BASE_CURRENCIES as readonly string[]).includes(value);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isOptionalUuid(value: unknown): value is string {
  return value === '' || (typeof value === 'string' && UUID_PATTERN.test(value));
}

export function isOptionalText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120;
}

export function isScreenId(value: unknown): value is ScreenId {
  return typeof value === 'string' && (SCREEN_IDS as readonly string[]).includes(value);
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false;
  if (value === 'system') return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function resolveLanguage(
  preference: LanguagePreference,
  systemLanguages: readonly string[] = [],
): ResolvedLanguage {
  if (preference === 'en' || preference === 'fa') return preference;
  const firstSupported = systemLanguages.find((language) => /^(fa|en)(-|$)/i.test(language));
  return firstSupported?.toLowerCase().startsWith('fa') ? 'fa' : 'en';
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemPrefersDark ? 'dark' : 'light';
}

export function resolveTimeZone(preference: TimezonePreference): string {
  if (preference !== 'system') return preference;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function normalizePreferences(
  candidate: Partial<Record<keyof AppPreferences, unknown>> | null | undefined,
  fallback: AppPreferences = DEFAULT_PREFERENCES,
): AppPreferences {
  if (!candidate) return { ...fallback };
  return {
    language: isLanguagePreference(candidate.language) ? candidate.language : fallback.language,
    theme: isThemePreference(candidate.theme) ? candidate.theme : fallback.theme,
    timezone: isValidTimeZone(candidate.timezone) ? candidate.timezone : fallback.timezone,
    calendar: isCalendarPreference(candidate.calendar) ? candidate.calendar : fallback.calendar,
    baseCurrency: isBaseCurrency(candidate.baseCurrency)
      ? candidate.baseCurrency
      : fallback.baseCurrency,
    defaultInstrumentId: isOptionalUuid(candidate.defaultInstrumentId)
      ? candidate.defaultInstrumentId
      : fallback.defaultInstrumentId,
    defaultSession: isOptionalText(candidate.defaultSession)
      ? candidate.defaultSession
      : fallback.defaultSession,
    lastScreen: isScreenId(candidate.lastScreen) ? candidate.lastScreen : fallback.lastScreen,
  };
}

export function mergePreferences(current: AppPreferences, patch: PreferencesPatch): AppPreferences {
  return normalizePreferences({ ...current, ...patch }, current);
}
