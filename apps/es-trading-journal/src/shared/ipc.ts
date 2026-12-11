import type { AppPreferences, PreferencesPatch } from '@domain/settings/preferences';
import type { AccountBridge, InstrumentBridge, SetupTypeBridge, TradeBridge } from './trade-ipc';
import type { CatalogueBridge, PreparationBridge } from './preparation-ipc';
import type { EvidenceBridge, PsychologyBridge, ReviewBridge } from './review-ipc';
import type { AnalyticsBridge } from './analytics-ipc';
import type { DataManagementBridge } from './data-management-types';
import type { IntegrationBridge } from './integration-types';
import type { AccountStorageBridge } from './account-storage-types';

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
  trades: TradeBridge;
  accounts: AccountBridge;
  instruments: InstrumentBridge;
  setupTypes: SetupTypeBridge;
  preparation: PreparationBridge;
  catalogue: CatalogueBridge;
  review: ReviewBridge;
  psychology: PsychologyBridge;
  evidence: EvidenceBridge;
  analytics: AnalyticsBridge;
  dataManagement: DataManagementBridge;
  integration: IntegrationBridge;
  accountStorage: AccountStorageBridge;
  ping(): Promise<{ ok: true; atUtc: string }>;
}

declare global {
  interface Window {
    esJournal?: EsJournalBridge;
    __ES_JOURNAL_PREVIEW_PREFS__?: Partial<AppPreferences>;
  }
}

export {};
