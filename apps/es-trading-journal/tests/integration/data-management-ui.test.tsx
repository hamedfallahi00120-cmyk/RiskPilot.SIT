import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

async function openDataManagement(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Data Management' }));
  await screen.findByRole('heading', { level: 1, name: 'Data Management' });
}

describe('Data Management screen', () => {
  it('creates a backup and shows it in history', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    expect(await screen.findByText('No backups yet')).toBeInTheDocument();
    await user.click(screen.getByTestId('create-backup'));
    await screen.findByText('Full backup created.');
    const table = await screen.findByTestId('backup-history-table');
    expect(within(table).getByText('preview-backup-1.esjournal-backup.tar.gz')).toBeInTheDocument();
    expect(within(table).getByText('Valid')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    expect(screen.getByText('Archive SHA-256')).toBeInTheDocument();
  });

  it('exports archival JSON and analytical CSV', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    await user.click(screen.getByTestId('export-json'));
    await screen.findByText('Archival JSON export created.');
    expect(screen.getByText('Last JSON export')).toBeInTheDocument();

    await user.click(screen.getByTestId('export-csv'));
    await screen.findByText('Analytical CSV export created.');
    expect(screen.getByText('Last CSV export')).toBeInTheDocument();
  });

  it('previews and applies an import with duplicate and conflict counts', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    await user.click(screen.getByTestId('pick-import'));
    const preview = await screen.findByTestId('import-preview');
    expect(within(preview).getByText('Import preview')).toBeInTheDocument();
    expect(within(preview).getByText('positions')).toBeInTheDocument();
    expect(within(preview).getByText('No conflicts were detected.')).toBeInTheDocument();

    await user.click(screen.getByTestId('apply-import'));
    await screen.findByText('Import applied');
    expect(screen.getByTestId('import-result')).toHaveTextContent('3 inserted');
  });

  it('validates, stages, and schedules a restore after explicit confirmation', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    await user.click(screen.getByRole('button', { name: 'Choose and validate a backup…' }));
    const report = await screen.findByTestId('validation-panel');
    expect(within(report).getByText('Can restore')).toBeInTheDocument();
    expect(within(report).getByText('Backup format version')).toBeInTheDocument();
    expect(within(report).getByText('1.0')).toBeInTheDocument();
    expect(
      within(report).getByText('No structural, hash, path, or schema problems were found.'),
    ).toBeInTheDocument();

    await user.click(within(report).getByRole('button', { name: 'Stage this backup' }));
    await screen.findByText('Restore staged and validated.');
    const apply = await screen.findByTestId('apply-restore');
    await user.click(apply);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Apply restore and restart?')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Apply and restart' }));
    await screen.findByText('Restore scheduled. The app will restart.');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('renders in Persian RTL without losing technical controls', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'fa', theme: 'light' });
    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    await user.click(screen.getByRole('button', { name: 'مدیریت داده' }));
    await screen.findByRole('heading', { level: 1, name: 'مدیریت داده' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByTestId('export-json')).toBeEnabled();
    expect(screen.getByTestId('create-backup')).toBeEnabled();
  });
});
