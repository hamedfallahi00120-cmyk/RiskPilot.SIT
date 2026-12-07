import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

async function openJournal() {
  const user = userEvent.setup();
  const app = renderApp({ language: 'en', theme: 'light' });
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Trade Journal' }));
  await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });
  return { ...app, user };
}

async function openCreateDialog(user: ReturnType<typeof userEvent.setup>) {
  const log = screen.getByRole('button', { name: /Log trade/ });
  await waitFor(() => expect(log).not.toBeDisabled());
  await user.click(log);
  const dialog = await screen.findByRole('dialog');
  return within(dialog).getByLabelText('Setup type');
}

describe('setup type catalogue synchronization', () => {
  it('shows a setup type created in Settings in both the journal filter and create form', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: /Settings & Data/ }));
    await screen.findByRole('heading', { name: 'Settings & Data Management' });

    const card = screen.getByText('Setup type catalogue').closest('section')!;
    await user.type(within(card).getByLabelText('English name'), 'Custom Liquidity Sweep');
    await user.type(within(card).getByLabelText('Persian name'), 'جاروی نقدینگی');
    await user.click(within(card).getByRole('button', { name: 'Add setup type' }));
    await screen.findByText('Setup type saved.');

    await user.click(screen.getByRole('button', { name: 'Trade Journal' }));
    await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });

    const filter = screen.getByLabelText('Setup type');
    await waitFor(() =>
      expect(
        within(filter).getByRole('option', { name: 'Custom Liquidity Sweep' }),
      ).toBeInTheDocument(),
    );

    const setupSelect = await openCreateDialog(user);
    expect(
      within(setupSelect).getByRole('option', { name: 'Custom Liquidity Sweep' }),
    ).toBeInTheDocument();
  });

  it('refreshes the catalogue when the create form opens after an external catalogue change', async () => {
    installMatchMedia(false);
    const { user, bridge } = await openJournal();

    const created = await bridge.setupTypes.create({
      nameEn: 'Late Added Setup',
      nameFa: 'ستاپ افزوده',
      descriptionEn: null,
      descriptionFa: null,
    });
    expect(created.isActive).toBe(true);

    const setupSelect = await openCreateDialog(user);
    expect(
      within(setupSelect).getByRole('option', { name: 'Late Added Setup' }),
    ).toBeInTheDocument();

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const filter = screen.getByLabelText('Setup type');
    expect(
      within(filter).getByRole('option', { name: 'Late Added Setup' }),
    ).toBeInTheDocument();
  });

  it('keeps the preview analytics catalogue in sync with created setup types', async () => {
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const created = await bridge.setupTypes.create({
      nameEn: 'Analytics Setup',
      nameFa: 'ستاپ تحلیلی',
      descriptionEn: null,
      descriptionFa: null,
    });

    const report = await bridge.analytics.report({});
    expect(report.options.setupTypes.map((setupType) => setupType.id)).toContain(created.id);
  });
});
