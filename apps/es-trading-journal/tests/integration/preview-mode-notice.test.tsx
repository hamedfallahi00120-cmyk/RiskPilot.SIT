import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import type { AppInfo, EsJournalBridge } from '@shared/ipc';
import { installMatchMedia } from '../helpers/match-media';
import { renderApp } from '../helpers/render-app';

function withRuntime(bridge: EsJournalBridge, runtime: AppInfo['runtime']): EsJournalBridge {
  const apply = (snapshot: Awaited<ReturnType<EsJournalBridge['preferences']['get']>>) => ({
    ...snapshot,
    appInfo: { ...snapshot.appInfo, runtime },
  });
  return {
    ...bridge,
    preferences: {
      get: async () => apply(await bridge.preferences.get()),
      update: async (patch) => apply(await bridge.preferences.update(patch)),
    },
    app: {
      info: async () => ({ ...(await bridge.app.info()), runtime }),
    },
  };
}

function electronBridge(): EsJournalBridge {
  return withRuntime(createPreviewBridge({ language: 'en', theme: 'light' }), 'electron');
}

async function openJournal(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Trade Journal' }));
  await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });
}

describe('Browser Preview persistence warning', () => {
  it('shows a clear temporary-data warning in English LTR', async () => {
    installMatchMedia(false);
    renderApp({ language: 'en', theme: 'light' });

    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    expect(document.documentElement.dir).toBe('ltr');

    const banner = screen.getByTestId('preview-mode-banner');
    expect(banner).toBeVisible();
    expect(within(banner).getByText('Browser Preview')).toBeInTheDocument();
    expect(within(banner).getByText('Preview data is temporary')).toBeInTheDocument();
    expect(within(banner).getByText(/not the Electron desktop app/)).toBeInTheDocument();
    expect(within(banner).getByText(/reload the page or close the preview/)).toBeInTheDocument();
    expect(within(banner).getByText(/production SQLite database/)).toBeInTheDocument();
  });

  it('does not show the warning in the Electron desktop runtime', async () => {
    installMatchMedia(false);
    renderApp(undefined, electronBridge());

    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    expect(screen.queryByTestId('preview-mode-banner')).not.toBeInTheDocument();
    expect(screen.queryByText('Preview data is temporary')).not.toBeInTheDocument();
  });

  it('warns inside the trade form before a record can be saved', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openJournal(user);

    const banner = screen.getByTestId('preview-mode-banner');
    const logButton = screen.getByTestId('log-trade');
    expect(
      banner.compareDocumentPosition(logButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await waitFor(() => expect(logButton).not.toBeDisabled());
    await user.click(logButton);

    const dialog = await screen.findByRole('dialog');
    const warning = within(dialog).getByTestId('preview-mode-trade-form');
    expect(warning).toBeVisible();
    expect(warning).toHaveTextContent(/this record is temporary/);
    expect(warning).toHaveTextContent(/lost after a page reload/);

    const save = within(dialog).getByRole('button', { name: 'Save trade' });
    expect(warning.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not show the trade form warning in the Electron desktop runtime', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp(undefined, electronBridge());
    await openJournal(user);

    const logButton = screen.getByTestId('log-trade');
    await waitFor(() => expect(logButton).not.toBeDisabled());
    await user.click(logButton);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByTestId('preview-mode-trade-form')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/this record is temporary/)).not.toBeInTheDocument();
  });

  it('localizes and keeps the warning readable in Persian RTL', async () => {
    installMatchMedia(false);
    renderApp({ language: 'fa', theme: 'light' });

    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('fa');

    const banner = screen.getByTestId('preview-mode-banner');
    expect(banner).toBeVisible();
    expect(banner).toHaveTextContent(/موقتی/);
    expect(banner).toHaveTextContent(/الکترون/);
    expect(banner).toHaveTextContent('SQLite');
  });
});
