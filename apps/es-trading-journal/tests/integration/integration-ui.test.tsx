import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

async function openIntegration(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Architecture & EA Integration' }));
  await screen.findByRole('heading', { level: 1, name: 'Architecture & EA Integration' });
}

describe('Integration screen', () => {
  it('enables the local outbox, scans, maps an account and instrument, and retries rejected events', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openIntegration(user);

    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByTestId('integration-scan')).toBeDisabled();
    expect(screen.getByTestId('integration-refresh')).toBeInTheDocument();

    await user.click(screen.getByTestId('integration-enabled'));
    await user.click(screen.getByTestId('integration-save-config'));
    await screen.findByText('Integration configuration saved.');
    expect(screen.getByTestId('integration-scan')).toBeEnabled();

    await user.click(screen.getByTestId('integration-scan'));
    await screen.findByText('The operation completed with warnings. Review rejected events.');
    expect(screen.getByTestId('integration-last-run')).toHaveTextContent('1 read');
    expect(await screen.findByTestId('integration-unmapped-accounts')).toBeInTheDocument();

    const accountTable = screen.getByTestId('integration-unmapped-accounts');
    const accountSelect = within(accountTable).getByRole('combobox');
    await user.selectOptions(
      accountSelect,
      within(accountTable).getByRole('option', { name: /Preview manual account/ }),
    );
    await user.click(within(accountTable).getByRole('button', { name: 'Map' }));
    await screen.findByTestId('integration-account-mappings');

    const instrumentTable = screen.getByTestId('integration-unmapped-instruments');
    const instrumentSelect = within(instrumentTable).getByRole('combobox');
    await user.selectOptions(
      instrumentSelect,
      within(instrumentTable).getByRole('option', { name: /US500\.i/ }),
    );
    await user.click(within(instrumentTable).getByRole('button', { name: 'Map' }));
    await screen.findByTestId('integration-instrument-mappings');
    await waitFor(() => expect(screen.getByTestId('integration-scan')).toBeEnabled());

    await user.click(screen.getByTestId('integration-retry'));
    await screen.findByText('Rejected events were retried.');
    await waitFor(() =>
      expect(screen.getByTestId('integration-total-events')).toHaveTextContent('1'),
    );
    expect(screen.getByTestId('integration-events')).toHaveTextContent('Reconciled');

    await user.click(screen.getByTestId('integration-backfill'));
    await screen.findByText('Outbox backfill completed.');
    await waitFor(() =>
      expect(screen.getByTestId('integration-total-events')).toHaveTextContent('2'),
    );
    expect(screen.getByTestId('integration-runs')).toHaveTextContent('backfill');
  });

  it('renders the read-only boundary in Persian RTL', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'fa', theme: 'light' });
    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    await user.click(screen.getByRole('button', { name: 'معماری و اتصال EA' }));
    await screen.findByRole('heading', { level: 1, name: 'معماری و اتصال EA' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByTestId('integration-save-config')).toBeEnabled();
    expect(screen.getByTestId('integration-scan')).toBeDisabled();
    expect(
      screen.getByText(
        'فقط‌خواندنی: ژورنال هرگز سفارش نمی‌فرستد، SL/TP را تغییر نمی‌دهد، تنظیمات ریسک را عوض نمی‌کند یا معامله زنده را کنترل نمی‌کند.',
      ),
    ).toBeInTheDocument();
  });
});
