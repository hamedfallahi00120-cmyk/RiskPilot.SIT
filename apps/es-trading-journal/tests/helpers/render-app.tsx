import { render } from '@testing-library/react';
import { App } from '@/app/App';
import { createPreviewBridge } from '@/services/preview-bridge';
import type { AppPreferences } from '@domain/settings/preferences';
import type { EsJournalBridge } from '@shared/ipc';

export function renderApp(
  initial?: Partial<AppPreferences>,
  bridge: EsJournalBridge = createPreviewBridge(initial),
) {
  const result = render(<App bridge={bridge} />);
  return { ...result, bridge };
}
