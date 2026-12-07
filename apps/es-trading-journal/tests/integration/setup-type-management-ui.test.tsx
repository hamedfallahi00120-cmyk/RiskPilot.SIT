import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/render-app';

async function openSettings() {
  const user = userEvent.setup();
  renderApp({ language: 'en', theme: 'light' });
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: /Settings & Data/ }));
  await screen.findByRole('heading', { name: 'Settings & Data Management' });
  return { user, card: screen.getByText('Setup type catalogue').closest('section')! };
}

async function createCustomSetupType(
  user: ReturnType<typeof userEvent.setup>,
  card: HTMLElement,
  nameEn: string,
  nameFa: string,
) {
  await user.type(within(card).getByLabelText('English name'), nameEn);
  await user.type(within(card).getByLabelText('Persian name'), nameFa);
  await user.click(within(card).getByRole('button', { name: 'Add setup type' }));
  await screen.findByText('Setup type saved.');
}

function setupTypeRow(card: HTMLElement, nameEn: string): HTMLElement {
  return within(card).getByText(new RegExp(nameEn)).closest('.catalog-term-row') as HTMLElement;
}

describe('setup type management', () => {
  it('edits a custom setup type from Settings', async () => {
    const { user, card } = await openSettings();
    await createCustomSetupType(user, card, 'Custom Liquidity Sweep', 'جاروی نقدینگی');

    await user.click(
      within(setupTypeRow(card, 'Custom Liquidity Sweep')).getByRole('button', { name: 'Edit' }),
    );
    const dialog = await screen.findByRole('dialog');
    const nameEn = within(dialog).getByLabelText('English name');
    await user.clear(nameEn);
    await user.type(nameEn, 'Edited Liquidity Sweep');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await screen.findByText('Setup type updated.');
    expect(within(card).getByText(/Edited Liquidity Sweep/)).toBeInTheDocument();
  });

  it('archives a custom setup type with confirmation and hides it from new trades', async () => {
    const { user, card } = await openSettings();
    await createCustomSetupType(user, card, 'Archive Candidate', 'ستاپ بایگانی');

    await user.click(
      within(setupTypeRow(card, 'Archive Candidate')).getByRole('button', { name: 'Archive' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Archive this setup type?')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await screen.findByText('Setup type archived.');
    const archivedRow = setupTypeRow(card, 'Archive Candidate');
    expect(within(archivedRow).getByText('Archived')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Trade Journal' }));
    await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });

    const filter = screen.getByLabelText('Setup type');
    expect(
      within(filter).queryByRole('option', { name: 'Archive Candidate' }),
    ).not.toBeInTheDocument();

    const log = screen.getByRole('button', { name: /Log trade/ });
    await waitFor(() => expect(log).not.toBeDisabled());
    await user.click(log);
    const createDialog = await screen.findByRole('dialog');
    const setupSelect = within(createDialog).getByLabelText('Setup type');
    expect(
      within(setupSelect).queryByRole('option', { name: 'Archive Candidate' }),
    ).not.toBeInTheDocument();
  });

  it('protects system setup types from edit and archive actions', async () => {
    const { card } = await openSettings();
    const systemRow = setupTypeRow(card, 'Absorption Reversal');

    expect(within(systemRow).getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(within(systemRow).getByRole('button', { name: 'Archive' })).toBeDisabled();
    expect(within(systemRow).getByText('System')).toBeInTheDocument();
  });
});
