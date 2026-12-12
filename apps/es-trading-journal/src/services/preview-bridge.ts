import {
  DEFAULT_PREFERENCES,
  mergePreferences,
  normalizePreferences,
  type AppPreferences,
  type PreferencesPatch,
} from '@domain/settings/preferences';
import {
  APP_VERSION,
  DB_SCHEMA_VERSION,
  EA_ADAPTER_VERSION,
  EXPORT_VERSION,
  METRIC_DEFINITION_VERSION,
} from '@shared/constants';
import type { AppInfo, EsJournalBridge, PreferencesSnapshot } from '@shared/ipc';
import { preferencesPatchSchema } from '@shared/preferences-schema';
import { createPreviewTradeStore } from './preview-trades';
import { createPreviewPreparationStore } from './preview-preparation';
import { createPreviewReviewStore } from './preview-review';
import { createPreviewAnalyticsStore, type PreviewAnalyticsOptions } from './preview-analytics';
import { createPreviewDataManagement } from './preview-data-management';
import { createPreviewIntegration } from './preview-integration';
import { createPreviewAccountStorage } from './preview-account-storage';

const PREVIEW_APP_INFO: AppInfo = {
  appVersion: APP_VERSION,
  dbSchemaVersion: DB_SCHEMA_VERSION,
  exportVersion: EXPORT_VERSION,
  metricDefinitionVersion: METRIC_DEFINITION_VERSION,
  eaAdapterVersion: EA_ADAPTER_VERSION,
  dataRoot: 'preview://in-memory (not persisted)',
  runtime: 'preview',
};

export function createPreviewBridge(
  initial?: Partial<AppPreferences>,
  options: PreviewAnalyticsOptions = {},
): EsJournalBridge {
  let preferences = normalizePreferences(
    { ...DEFAULT_PREFERENCES, ...initial },
    DEFAULT_PREFERENCES,
  );

  const snapshot = (invalidKeys?: string[]): PreferencesSnapshot => ({
    preferences: { ...preferences },
    appInfo: { ...PREVIEW_APP_INFO },
    invalidKeys,
  });

  const tradeStore = createPreviewTradeStore();
  const reviewStore = createPreviewReviewStore(tradeStore);
  const preparationStore = createPreviewPreparationStore({
    accounts: tradeStore.accounts,
    instruments: tradeStore.instruments,
  });
  const analyticsStore = createPreviewAnalyticsStore(tradeStore, reviewStore, options);
  const dataManagement = createPreviewDataManagement();
  const integration = createPreviewIntegration();
  const accountStorage = createPreviewAccountStorage(tradeStore.accountRecords);

  return {
    trades: tradeStore.trades,
    accounts: tradeStore.accounts,
    instruments: tradeStore.instruments,
    setupTypes: tradeStore.setupTypes,
    preparation: preparationStore.preparation,
    catalogue: preparationStore.catalogue,
    review: reviewStore.review,
    psychology: reviewStore.psychology,
    evidence: reviewStore.evidence,
    analytics: analyticsStore,
    dataManagement,
    integration,
    accountStorage,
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
