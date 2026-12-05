import { z } from 'zod';
import {
  BASE_CURRENCIES,
  CALENDARS,
  LANGUAGES,
  SCREEN_IDS,
  THEMES,
  isValidTimeZone,
  isOptionalUuid,
} from '@domain/settings/preferences';

export const languagePreferenceSchema = z.enum(LANGUAGES);
export const themePreferenceSchema = z.enum(THEMES);
export const calendarPreferenceSchema = z.enum(CALENDARS);
export const baseCurrencySchema = z.enum(BASE_CURRENCIES);
export const screenIdSchema = z.enum(SCREEN_IDS);
export const timezonePreferenceSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => isValidTimeZone(value), 'Invalid IANA time zone');

export const defaultInstrumentIdSchema = z
  .string()
  .max(64)
  .refine((value) => isOptionalUuid(value), 'Default instrument must be blank or a UUID');
export const defaultSessionSchema = z.string().max(120);

export const preferencesSchema = z
  .object({
    language: languagePreferenceSchema,
    theme: themePreferenceSchema,
    timezone: timezonePreferenceSchema,
    calendar: calendarPreferenceSchema,
    baseCurrency: baseCurrencySchema,
    defaultInstrumentId: defaultInstrumentIdSchema,
    defaultSession: defaultSessionSchema,
    lastScreen: screenIdSchema,
  })
  .strict();

export const preferencesPatchSchema = preferencesSchema.partial().strict();

export type PreferencesPayload = z.infer<typeof preferencesSchema>;
export type PreferencesPatchPayload = z.infer<typeof preferencesPatchSchema>;
