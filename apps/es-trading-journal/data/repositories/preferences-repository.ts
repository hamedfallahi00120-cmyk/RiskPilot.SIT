import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  type AppPreferences,
  type PreferencesPatch,
} from '@domain/settings/preferences';
import type { JournalDatabase } from '../db/connection';

const PREFERENCE_KEYS = {
  language: 'language',
  theme: 'theme',
  timezone: 'timezone',
  calendar: 'calendar',
  baseCurrency: 'base_currency',
  defaultInstrumentId: 'default_instrument_id',
  defaultSession: 'default_session',
  lastScreen: 'last_screen',
} as const;

type PreferenceKey = keyof typeof PREFERENCE_KEYS;
type StoredKey = (typeof PREFERENCE_KEYS)[PreferenceKey];

interface SettingsRow {
  key: StoredKey;
  value_json: string;
}

export interface LoadedPreferences {
  preferences: AppPreferences;
  invalidKeys: StoredKey[];
}

export interface StoredPreferenceEntry {
  key: string;
  valueJson: string;
}

export class PreferencesRepository {
  constructor(private readonly db: JournalDatabase) {}

  exportAll(): StoredPreferenceEntry[] {
    const rows = this.db
      .prepare('SELECT key, value_json FROM app_settings ORDER BY key')
      .all() as { key: string; value_json: string }[];
    return rows.map((row) => ({ key: row.key, valueJson: row.value_json }));
  }

  load(): LoadedPreferences {
    const rows = this.db
      .prepare(
        `SELECT key, value_json FROM app_settings
         WHERE key IN (${Object.values(PREFERENCE_KEYS)
           .map(() => '?')
           .join(', ')})`,
      )
      .all(...Object.values(PREFERENCE_KEYS)) as SettingsRow[];
    const candidate: Partial<Record<PreferenceKey, unknown>> = {};
    const invalidKeys: StoredKey[] = [];
    const stored = new Map(rows.map((row) => [row.key, row.value_json]));
    for (const [preferenceKey, storedKey] of Object.entries(PREFERENCE_KEYS) as [
      PreferenceKey,
      StoredKey,
    ][]) {
      const raw = stored.get(storedKey);
      if (raw === undefined) continue;
      try {
        candidate[preferenceKey] = JSON.parse(raw);
      } catch {
        invalidKeys.push(storedKey);
      }
    }
    const preferences = normalizePreferences(candidate, DEFAULT_PREFERENCES);
    for (const [preferenceKey, storedKey] of Object.entries(PREFERENCE_KEYS) as [
      PreferenceKey,
      StoredKey,
    ][]) {
      const value = candidate[preferenceKey];
      if (value !== undefined && preferences[preferenceKey] !== value) {
        invalidKeys.push(storedKey);
      }
    }
    return { preferences, invalidKeys: [...new Set(invalidKeys)] };
  }

  saveAll(preferences: AppPreferences): void {
    const upsert = this.db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at_utc)
       VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at_utc = excluded.updated_at_utc`,
    );
    const transaction = this.db.transaction((next: AppPreferences) => {
      for (const [preferenceKey, storedKey] of Object.entries(PREFERENCE_KEYS) as [
        PreferenceKey,
        StoredKey,
      ][]) {
        upsert.run(storedKey, JSON.stringify(next[preferenceKey]));
      }
    });
    transaction(preferences);
  }

  savePatch(patch: PreferencesPatch): AppPreferences {
    const current = this.load().preferences;
    const next = normalizePreferences({ ...current, ...patch }, current);
    this.saveAll(next);
    return next;
  }
}
