import type { AppPreferences, PreferencesPatch } from '@domain/settings/preferences';

export interface AppInfo {
  appVersion: string;
  dbSchemaVersion: number;
  exportVersion: string;
  metricDefinitionVersion: string;
  eaAdapterVersion: string | null;
  dataRoot: string;
  runtime: 'electron' | 'preview';
}

export interface PreferencesSnapshot {
  preferences: AppPreferences;
  appInfo: AppInfo;
  invalidKeys?: string[];
}

export interface EsJournalBridge {
  preferences: {
    get(): Promise<PreferencesSnapshot>;
    update(patch: PreferencesPatch): Promise<PreferencesSnapshot>;
  };
  app: {
    info(): Promise<AppInfo>;
  };
  ping(): Promise<{ ok: true; atUtc: string }>;
}

declare global {
  interface Window {
    esJournal?: EsJournalBridge;
    __ES_JOURNAL_PREVIEW_PREFS__?: Partial<AppPreferences>;
  }
}

export {};
