import type { AppPreferences } from '@domain/settings/preferences';
import type { EsJournalBridge } from '@shared/ipc';
import { createPreviewBridge } from './preview-bridge';

let previewBridge: EsJournalBridge | null = null;

export function getBridge(): EsJournalBridge {
  if (window.esJournal) return window.esJournal;
  if (!previewBridge) {
    previewBridge = createPreviewBridge(window.__ES_JOURNAL_PREVIEW_PREFS__);
  }
  return previewBridge;
}

export function resetPreviewBridgeForTests(initial?: Partial<AppPreferences>): EsJournalBridge {
  previewBridge = createPreviewBridge(initial);
  return previewBridge;
}

export function isElectronRuntime(): boolean {
  return Boolean(window.esJournal);
}
