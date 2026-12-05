import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

describe('application shell localization', () => {
  it('switches between English and Persian at runtime with correct direction', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const { bridge, unmount } = renderApp({ language: 'en', theme: 'light' });

    expect(
      await screen.findByRole('heading', {
        name: 'Welcome to your trading analysis workspace',
      }),
    ).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
    await waitFor(() => expect(document.title).toContain('Dashboard'));

    const languageSelect = screen.getByLabelText('Interface language');
    await user.selectOptions(languageSelect, 'fa');

    expect(
      await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' }),
    ).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('fa');
    await waitFor(() => expect(document.title).toContain('داشبورد'));
    expect(screen.getByRole('button', { name: /داشبورد/ })).toHaveAttribute('aria-current', 'page');

    const dateChip = document.querySelector('.date-chip .ltr');
    expect(dateChip).toHaveAttribute('dir', 'ltr');
    const closedMetric = screen.getByTestId('metric-closed-trades');
    expect(closedMetric.querySelector('.ltr')).toHaveTextContent('0');

    await waitFor(async () => {
      const snapshot = await bridge.preferences.get();
      expect(snapshot.preferences.language).toBe('fa');
    });

    unmount();
    renderApp(undefined, bridge);
    expect(
      await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' }),
    ).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('applies light, dark, and system themes and reacts to OS changes', async () => {
    const media = installMatchMedia(false);
    const user = userEvent.setup();
    const { bridge, unmount } = renderApp({ language: 'en', theme: 'system' });

    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));

    act(() => media.setDark(true));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));

    const themeSelect = screen.getByLabelText('Interface theme');
    await user.selectOptions(themeSelect, 'light');
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));

    act(() => media.setDark(false));
    expect(document.documentElement.dataset.theme).toBe('light');

    unmount();
    renderApp(undefined, bridge);
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    expect(screen.getByLabelText('Interface theme')).toHaveValue('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect((await bridge.preferences.get()).preferences.theme).toBe('light');
  });

  it('persists explicit theme overrides across a remount', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const { bridge, unmount } = renderApp({ language: 'en', theme: 'system' });
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });

    await user.selectOptions(screen.getByLabelText('Interface theme'), 'dark');
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect((await bridge.preferences.get()).preferences.theme).toBe('dark');

    unmount();
    renderApp(undefined, bridge);
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('restores the last screen after a remount', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const { bridge, unmount } = renderApp({ language: 'en', theme: 'light' });
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });

    await user.click(screen.getByRole('button', { name: /Trade Journal/ }));
    await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });
    await waitFor(async () => {
      expect((await bridge.preferences.get()).preferences.lastScreen).toBe('journal');
    });

    unmount();
    renderApp(undefined, bridge);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Trade Journal' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trade Journal/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('settings and data management', () => {
  it('saves preferences through the settings form and resets with confirmation', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const { bridge } = renderApp({ language: 'en', theme: 'light' });

    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: /Settings & Data/ }));
    await screen.findByRole('heading', { name: 'Settings & Data Management' });

    const form = screen.getByRole('form', { name: 'Application preferences' });
    expect(within(form).getByLabelText('Default instrument')).toBeDisabled();
    expect(within(form).getByLabelText('Default session')).toBeDisabled();
    expect(within(form).getByLabelText('Default instrument')).toHaveValue('');
    expect(within(form).getByLabelText('Default session')).toHaveValue('');
    await user.selectOptions(within(form).getByLabelText('Language'), 'fa');
    await user.selectOptions(within(form).getByLabelText('Theme'), 'dark');
    await user.selectOptions(within(form).getByLabelText('Calendar'), 'jalali');
    await user.click(within(form).getByRole('button', { name: 'Save preferences' }));

    await screen.findByText('ترجیحات ذخیره شد.');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await waitFor(async () => {
      const snapshot = await bridge.preferences.get();
      expect(snapshot.preferences).toMatchObject({
        language: 'fa',
        theme: 'dark',
        calendar: 'jalali',
      });
    });

    await user.click(screen.getByRole('button', { name: 'بازنشانی به پیش‌فرض' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('ترجیحات بازنشانی شوند؟')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'انصراف' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'بازنشانی به پیش‌فرض' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'بازنشانی به پیش‌فرض' }));
    const reopened = await screen.findByRole('dialog');
    await user.click(within(reopened).getByRole('button', { name: 'بازنشانی ترجیحات' }));

    await waitFor(async () => {
      const snapshot = await bridge.preferences.get();
      expect(snapshot.preferences).toMatchObject({
        language: 'system',
        theme: 'system',
        calendar: 'gregorian',
      });
    });
    await waitFor(() => expect(document.documentElement.dir).toBe('ltr'));
  });

  it('keeps Phase 2 journal filters disabled instead of simulating trade data', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: /Trade Journal/ }));
    await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });

    expect(screen.getByRole('searchbox')).toBeDisabled();
    for (const name of ['Result', 'Instrument', 'Account', 'Source']) {
      expect(screen.getByLabelText(name)).toBeDisabled();
    }
    expect(screen.getByText(/disabled until Phase 2 records exist/)).toBeInTheDocument();
  });

  it('keeps destructive data actions disabled and clearly labelled', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: /Settings & Data/ }));
    await screen.findByRole('heading', { name: 'Settings & Data Management' });

    for (const name of [
      'Export JSON',
      'Export CSV',
      'Import JSON',
      'Backup',
      'Restore',
      'Remove demo data',
      'Delete all data',
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });
});
