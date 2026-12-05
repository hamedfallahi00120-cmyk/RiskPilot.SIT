import {
  DEFAULT_PREFERENCES,
  mergePreferences,
  normalizePreferences,
  type AppPreferences,
  type PreferencesPatch,
} from '@domain/settings/preferences';
import {
  APP_VERSION,
  EA_ADAPTER_VERSION,
  EXPORT_VERSION,
  METRIC_DEFINITION_VERSION,
} from '@shared/constants';
import type { AppInfo, EsJournalBridge, PreferencesSnapshot } from '@shared/ipc';
import { preferencesPatchSchema } from '@shared/preferences-schema';

const PREVIEW_APP_INFO: AppInfo = {
  appVersion: APP_VERSION,
  dbSchemaVersion: 1,
  exportVersion: EXPORT_VERSION,
  metricDefinitionVersion: METRIC_DEFINITION_VERSION,
  eaAdapterVersion: EA_ADAPTER_VERSION,
  dataRoot: 'preview://in-memory (not persisted)',
  runtime: 'preview',
};

export function createPreviewBridge(initial?: Partial<AppPreferences>): EsJournalBridge {
  let preferences = normalizePreferences(
    { ...DEFAULT_PREFERENCES, ...initial },
    DEFAULT_PREFERENCES,
  );

  const snapshot = (invalidKeys?: string[]): PreferencesSnapshot => ({
    preferences: { ...preferences },
    appInfo: { ...PREVIEW_APP_INFO },
    invalidKeys,
  });

  return {
    preferences: {
      get: async () => snapshot(),
      update: async (patch: PreferencesPatch) => {
        const parsed = preferencesPatchSchema.safeParse(patch);
        if (!parsed.success) {
          throw new Error('The preferences payload is invalid.');
        }
        preferences = mergePreferences(preferences, parsed.data);
        return snapshot();
      },
    },
    app: {
      info: async () => ({ ...PREVIEW_APP_INFO }),
    },
    ping: async () => ({ ok: true as const, atUtc: new Date().toISOString() }),
  };
}
