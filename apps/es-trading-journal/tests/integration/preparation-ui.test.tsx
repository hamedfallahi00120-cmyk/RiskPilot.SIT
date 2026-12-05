import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/render-app';

async function openPreparation() {
  const user = userEvent.setup();
  const app = renderApp({ language: 'en', theme: 'light' });
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Daily Preparation' }));
  await screen.findByRole('heading', { level: 1, name: 'Daily Preparation' });
  await screen.findByTestId('plan-p2p3');
  return { ...app, user };
}

describe('daily preparation UI', () => {
  it('creates a plan, reopens it, and keeps values across language and theme switches', async () => {
    const { user } = await openPreparation();

    await user.type(screen.getByTestId('plan-p2p3'), 'P3 overhead');
    await user.selectOptions(screen.getByLabelText('Market condition / regime'), 'trend');
    await user.selectOptions(screen.getByLabelText('Daily structure'), 'balanced');
    await user.selectOptions(screen.getByLabelText('News / event risk'), 'high_impact');
    await user.selectOptions(screen.getByLabelText('Previous week VWAP'), 'not_relevant');
    await user.type(screen.getByTestId('plan-scenarios'), 'Acceptance above ONH');

    await user.click(screen.getAllByRole('button', { name: /Add level/ })[0]!);
    await user.type(screen.getByLabelText('Important highs / lows Label 1'), 'ONH');
    await user.type(screen.getByLabelText('Important highs / lows Price 1'), '5010');

    await user.selectOptions(screen.getByTestId('checklist-state-key_levels'), 'yes');
    await user.type(screen.getByTestId('checklist-note-key_levels'), 'Levels marked');
    await user.selectOptions(screen.getByTestId('checklist-state-news_checked'), 'not_applicable');

    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByText('Daily plan saved.');
    await screen.findByText(/Updated /);

    await user.click(screen.getByRole('button', { name: 'Dashboard' }));
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: 'Daily Preparation' }));
    await screen.findByTestId('plan-p2p3');

    await waitFor(() => expect(screen.getByTestId('plan-p2p3')).toHaveValue('P3 overhead'));
    expect(screen.getByLabelText('Market condition / regime')).toHaveValue('trend');
    expect(screen.getByLabelText('Daily structure')).toHaveValue('balanced');
    expect(screen.getByLabelText('Previous week VWAP')).toHaveValue('not_relevant');
    expect(screen.getByLabelText('Important highs / lows Label 1')).toHaveValue('ONH');
    expect(screen.getByLabelText('Important highs / lows Price 1')).toHaveValue('5010');
    expect(screen.getByTestId('checklist-state-key_levels')).toHaveValue('yes');
    expect(screen.getByTestId('checklist-note-key_levels')).toHaveValue('Levels marked');
    expect(screen.getByTestId('checklist-state-news_checked')).toHaveValue('not_applicable');

    await user.selectOptions(screen.getByTestId('language-select'), 'fa');
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('آماده‌سازی روز');
    expect(screen.getByTestId('plan-p2p3')).toHaveValue('P3 overhead');
    expect(screen.getByTestId('checklist-state-key_levels')).toHaveValue('yes');

    await user.selectOptions(screen.getByTestId('theme-select'), 'dark');
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    expect(screen.getByTestId('plan-p2p3')).toHaveValue('P3 overhead');
    expect(screen.getByTestId('plan-scenarios')).toHaveValue('Acceptance above ONH');
  });

  it('keeps an untouched checklist item unknown rather than No', async () => {
    const { user } = await openPreparation();

    expect(screen.getByTestId('checklist-state-key_levels')).toHaveValue('unknown');
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByText('Daily plan saved.');
    await screen.findByText(/Updated /);

    await user.click(screen.getByRole('button', { name: 'Dashboard' }));
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: 'Daily Preparation' }));
    await screen.findByTestId('plan-p2p3');

    await waitFor(() =>
      expect(screen.getByTestId('checklist-state-key_levels')).toHaveValue('unknown'),
    );
    expect(screen.getByTestId('checklist-state-key_levels')).not.toHaveValue('no');
    expect(screen.getByText('No setups linked yet')).toBeInTheDocument();
  });

  it('shows localized Persian labels and keeps technical values LTR', async () => {
    renderApp({ language: 'fa', theme: 'light' });
    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    expect(document.documentElement.dir).toBe('rtl');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'آماده‌سازی روز' }));
    await screen.findByRole('heading', { level: 1, name: 'آماده‌سازی روز' });
    const p2p3 = await screen.findByTestId('plan-p2p3');
    await user.type(p2p3, 'P3 بالای قیمت');
    expect(p2p3).toHaveValue('P3 بالای قیمت');

    await user.click(screen.getAllByRole('button', { name: /افزودن سطح/ })[0]!);
    const price = screen.getByLabelText('سقف / کف‌های مهم قیمت 1');
    expect(price).toHaveAttribute('dir', 'ltr');
  });
});
