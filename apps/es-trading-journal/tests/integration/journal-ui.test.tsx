import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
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

async function logClosedLong() {
  const user = userEvent.setup();
  const logButton = await screen.findByRole('button', { name: /Log trade/ });
  await waitFor(() => expect(logButton).not.toBeDisabled());
  await user.click(logButton);

  const dialog = await screen.findByRole('dialog');
  const price = within(dialog).getByLabelText('Price');
  await user.clear(price);
  await user.type(price, '5000');
  await user.clear(within(dialog).getByLabelText('Initial stop'));
  await user.type(within(dialog).getByLabelText('Initial stop'), '4998');
  await user.clear(within(dialog).getByLabelText('Commission'));
  await user.type(within(dialog).getByLabelText('Commission'), '2.5');
  await user.clear(within(dialog).getByLabelText('Fees'));
  await user.type(within(dialog).getByLabelText('Fees'), '0');

  await user.click(within(dialog).getByRole('button', { name: /Add exit/ }));
  const exitPrice = within(dialog).getAllByLabelText('Price')[1]!;
  await user.type(exitPrice, '5001');

  await user.click(within(dialog).getByRole('button', { name: 'Save trade' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  return user;
}

describe('manual trade journal UI', () => {
  it('creates a trade, shows the aggregate, edits it, and archives/restores it', async () => {
    installMatchMedia(false);
    const { user } = await openJournal();
    await logClosedLong();

    const table = screen.getByTestId('trade-table');
    await waitFor(() => expect(within(table).getByText('ES')).toBeInTheDocument());
    expect(within(table).getByText('$47.50')).toBeInTheDocument();
    expect(within(table).getByText('Closed')).toBeInTheDocument();

    const row = within(table).getAllByRole('row')[1]!;
    await user.click(within(row).getByRole('button', { name: 'View' }));
    const detailCard = await screen.findByTestId('trade-detail');
    expect(within(detailCard).getByText('Trade detail')).toBeInTheDocument();
    expect(screen.getAllByText('$47.50').length).toBeGreaterThanOrEqual(1);
    expect(within(detailCard).getByText('Executions')).toBeInTheDocument();

    await user.click(within(detailCard).getByRole('button', { name: 'Edit' }));
    const editDialog = await screen.findByRole('dialog');
    const commission = within(editDialog).getByLabelText('Commission');
    expect(commission).toHaveValue('2.5');
    await user.clear(commission);
    await user.type(commission, '5');
    await user.click(within(editDialog).getByRole('button', { name: 'Save trade' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(within(screen.getByTestId('trade-table')).getByText('$45.00')).toBeInTheDocument(),
    );

    await user.click(within(row).getByRole('button', { name: 'Archive' }));
    const archiveDialog = await screen.findByRole('dialog');
    expect(within(archiveDialog).getByText('Archive this trade?')).toBeInTheDocument();
    await user.click(within(archiveDialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(within(table).queryByText('ES')).not.toBeInTheDocument());

    await user.selectOptions(screen.getByLabelText('Archived'), 'only');
    await waitFor(() =>
      expect(within(screen.getByTestId('trade-table')).getByText('ES')).toBeInTheDocument(),
    );
    expect(within(screen.getByTestId('trade-table')).getByText('Archived')).toBeInTheDocument();

    const archivedRow = within(screen.getByTestId('trade-table')).getAllByRole('row')[1]!;
    await user.click(within(archivedRow).getByRole('button', { name: 'Restore' }));
    await waitFor(() =>
      expect(within(screen.getByTestId('trade-table')).queryByText('ES')).not.toBeInTheDocument(),
    );
  });

  it('keeps missing fees unknown instead of assuming zero', async () => {
    installMatchMedia(false);
    const { user } = await openJournal();
    const logButton = await screen.findByRole('button', { name: /Log trade/ });
    await waitFor(() => expect(logButton).not.toBeDisabled());
    await user.click(logButton);
    const dialog = await screen.findByRole('dialog');

    const price = within(dialog).getByLabelText('Price');
    await user.clear(price);
    await user.type(price, '5000');
    await user.clear(within(dialog).getByLabelText('Commission'));
    await user.clear(within(dialog).getByLabelText('Fees'));
    await user.click(within(dialog).getByRole('button', { name: /Add exit/ }));
    await user.type(within(dialog).getAllByLabelText('Price')[1]!, '5001');
    await user.click(within(dialog).getByRole('button', { name: 'Save trade' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const table = screen.getByTestId('trade-table');
    await waitFor(() => expect(within(table).getAllByText('n/a').length).toBeGreaterThan(0));
  });

  it('rejects an invalid starting balance instead of silently saving zero', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await user.click(screen.getByRole('button', { name: /Settings & Data/ }));
    await screen.findByRole('heading', { name: 'Settings & Data Management' });

    const accountCard = screen.getByText('Trading accounts').closest('section');
    if (!accountCard) throw new Error('Account card not found');
    await user.type(within(accountCard).getByLabelText('Display name'), 'Invalid balance');
    await user.type(within(accountCard).getByLabelText('Account alias'), 'INVALID-1');
    const balance = within(accountCard).getByLabelText('Starting balance');
    await user.clear(balance);
    await user.type(balance, 'not-a-number');
    await user.click(within(accountCard).getByRole('button', { name: 'Add account' }));

    expect(
      (await screen.findAllByText('Enter a valid non-negative amount.')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText('Invalid balance')).not.toBeInTheDocument();
  });

  it('seeds, shows, and removes clearly labelled demo data', async () => {
    installMatchMedia(false);
    const { user } = await openJournal();

    await user.click(screen.getByRole('button', { name: /Settings & Data/ }));
    await screen.findByRole('heading', { name: 'Settings & Data Management' });
    const seed = await screen.findByRole('button', { name: 'Add demo data' });
    await waitFor(() => expect(seed).not.toBeDisabled());
    await user.click(seed);
    await screen.findByText('Demo data added.');

    await user.click(screen.getByRole('button', { name: 'Trade Journal' }));
    await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });
    expect(await screen.findByText(/synthetic demo records are hidden/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show demo records' }));

    const table = screen.getByTestId('trade-table');
    await waitFor(() => expect(within(table).getAllByText('Demo').length).toBeGreaterThan(0));

    await user.click(screen.getByRole('button', { name: 'Remove demo data' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove all demo data?')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remove demo data' }));
    await waitFor(() => expect(within(table).queryByText('Demo')).not.toBeInTheDocument());
  });
});

describe('Phase 4 review, psychology, and evidence UI', () => {
  it('records a post-trade review without grading the trader by P/L', async () => {
    installMatchMedia(false);
    const { user } = await openJournal();
    await logClosedLong();

    const table = screen.getByTestId('trade-table');
    await waitFor(() => expect(within(table).getByText('ES')).toBeInTheDocument());
    const row = within(table).getAllByRole('row')[1]!;
    await user.click(within(row).getByRole('button', { name: 'View' }));
    const detail = await screen.findByTestId('trade-detail');
    await user.click(within(detail).getByRole('button', { name: 'Start review' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('review-process-summary')).toBeInTheDocument();
    expect(within(dialog).getByTestId('review-thesis')).toHaveTextContent('Thesis');
    await user.clear(within(dialog).getByLabelText('Execution score (1–10)'));
    await user.type(within(dialog).getByLabelText('Execution score (1–10)'), '8');
    await user.selectOptions(within(dialog).getByLabelText('Rule adherence'), 'followed');
    await user.type(
      within(dialog).getByLabelText('One lesson for next time'),
      'Wait for the second test.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save review' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const updated = await screen.findByTestId('trade-detail');
    expect(within(updated).getByText('Good process')).toBeInTheDocument();
    expect(within(updated).getByText('Wait for the second test.')).toBeInTheDocument();
    expect(within(updated).getByText('8 / 10')).toBeInTheDocument();
  });

  it('records a psychology check-in and keeps unknown flags distinct', async () => {
    installMatchMedia(false);
    const { user } = await openJournal();
    await logClosedLong();

    await user.click(screen.getByRole('button', { name: 'Psychology' }));
    await screen.findByRole('heading', { level: 1, name: 'Psychology & Discipline' });
    await screen.findByTestId('psychology-trade-select');

    await user.selectOptions(screen.getByLabelText('Mental state'), 'calm_focused');
    await user.type(screen.getByLabelText('Confidence (1–10)'), '7');
    await user.type(screen.getByLabelText('Patience (1–10)'), '8');
    await user.click(screen.getByRole('button', { name: 'Save check-in' }));

    await screen.findByText('Check-in saved.');
    expect(screen.getAllByText('Recorded').length).toBeGreaterThan(0);
    expect(screen.getByText('Trades with check-ins')).toBeInTheDocument();
    expect(screen.getByText('Flags marked yes / no / unknown')).toBeInTheDocument();
    expect(screen.getAllByText(/^0 \/ 0 \/ 1$/).length).toBeGreaterThan(0);
  });

  it('attaches, previews, checks, archives, and restores evidence', async () => {
    installMatchMedia(false);
    const { user } = await openJournal();
    await logClosedLong();

    await user.click(screen.getByRole('button', { name: 'Chart Evidence' }));
    await screen.findByRole('heading', { level: 1, name: 'Chart Evidence' });
    expect(await screen.findByTestId('evidence-trade-select')).toBeInTheDocument();
    expect(screen.getByText('No evidence attached')).toBeInTheDocument();

    await user.click(screen.getByTestId('attach-evidence'));
    await screen.findByTestId('evidence-grid');
    expect(screen.getByText('Present')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = await screen.findByRole('dialog');
    expect(within(preview).getByRole('img')).toBeInTheDocument();
    await user.click(within(preview).getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'Check file' }));
    expect(await screen.findByText('Present')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Archive' }));
    const archive = await screen.findByRole('dialog');
    await user.click(within(archive).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(screen.getByText('No evidence attached')).toBeInTheDocument());

    await user.click(screen.getByLabelText('Show archived'));
    expect(await screen.findByText('Archived')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(screen.queryByText('Archived')).not.toBeInTheDocument());
    expect(screen.getByText('Present')).toBeInTheDocument();
  });
});
