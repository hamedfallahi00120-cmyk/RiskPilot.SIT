import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import type {
  BackupHistoryEntry,
  BackupValidationReport,
  ImportPreview,
} from '@domain/data-management/types';
import { DB_SCHEMA_VERSION } from '@shared/constants';
import type { AppInfo, EsJournalBridge } from '@shared/ipc';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

async function openDataManagement(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Data Management' }));
  await screen.findByRole('heading', { level: 1, name: 'Data Management' });
}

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

function productionBridge(): EsJournalBridge {
  const base = createPreviewBridge({ language: 'en', theme: 'light' });
  const bridge = withRuntime(base, 'electron');
  const now = new Date().toISOString();
  const sha256 = 'a'.repeat(64);
  const historyEntry: BackupHistoryEntry = {
    fileName: 'es-journal-backup-1.esjournal-backup.tar.gz',
    bytes: 1024,
    createdAtUtc: now,
    appVersion: '0.1.0',
    dbSchemaVersion: 5,
    formatVersion: '1.0',
    status: 'ok',
    issue: null,
  };
  const report: BackupValidationReport = {
    archivePath: '/data/backups/es-journal-backup-1.esjournal-backup.tar.gz',
    archiveBytes: 1024,
    archiveSha256: sha256,
    formatVersion: '1.0',
    appVersion: '0.1.0',
    dbSchemaVersion: 5,
    currentSchemaVersion: 5,
    createdAtUtc: now,
    compatible: true,
    canRestore: true,
    migrationsPending: false,
    databaseBytes: 512,
    evidenceCount: 0,
    missingEvidenceCount: 0,
    account: null,
    issues: [],
    inspectedAtUtc: now,
  };
  const importPreview: ImportPreview = {
    fileName: 'export.json',
    fileSha256: sha256,
    formatVersion: '1.0',
    appVersion: '0.1.0',
    dbSchemaVersion: 5,
    createdAtUtc: now,
    tables: [
      {
        table: 'positions',
        total: 3,
        insertable: 3,
        duplicate: 0,
        conflict: 0,
        incomplete: 0,
        invalid: 0,
      },
    ],
    totals: { rows: 3, insertable: 3, duplicate: 0, conflict: 0, incomplete: 0, invalid: 0 },
    conflicts: [],
    incomplete: [],
    requiresConflictConfirmation: false,
    canApply: true,
  };
  const stagingId = '00000000-0000-0000-0000-000000000001';

  return {
    ...bridge,
    dataManagement: {
      ...base.dataManagement,
      listBackups: async () => ({ directory: '/data/backups', entries: [historyEntry] }),
      validateBackup: async () => report,
      pickAndValidateBackup: async () => report,
      stageRestore: async () => ({ stagingId, stagedAtUtc: now, report }),
      stageRestoreFromPath: async () => ({ stagingId, stagedAtUtc: now, report }),
      pickAndStageRestore: async () => ({ stagingId, stagedAtUtc: now, report }),
      scheduleRestore: async (id) => ({
        scheduled: true,
        stagingId: id,
        safetyBackupFileName: 'safety.esjournal-backup.tar.gz',
        safetyBackupPath: '/data/backups/safety.esjournal-backup.tar.gz',
        requestedAtUtc: now,
      }),
      pickAndPreviewImport: async () => ({
        sessionId: '00000000-0000-0000-0000-000000000002',
        preview: importPreview,
      }),
      applyImport: async () => ({
        fileName: 'export.json',
        appliedAtUtc: now,
        inserted: 3,
        skippedDuplicate: 0,
        skippedConflict: 0,
        skippedIncomplete: 0,
        skippedInvalid: 0,
        tables: importPreview.tables,
        conflicts: [],
        incomplete: [],
      }),
    },
  };
}

describe('Data Management screen in Browser Preview', () => {
  it('marks a simulated backup in history and never presents it as valid or hashed', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    expect(screen.getByTestId('data-management-preview-notice')).toHaveTextContent(
      'Preview-only data management',
    );

    await user.click(screen.getByTestId('create-backup'));
    await screen.findByText('Preview simulation: no backup archive was created.');

    const table = await screen.findByTestId('backup-history-table');
    expect(within(table).getByText('preview-backup-1.esjournal-backup.tar.gz')).toBeInTheDocument();
    expect(within(table).getByText('Simulated')).toBeInTheDocument();
    expect(within(table).queryByText('Valid')).not.toBeInTheDocument();
    expect(within(table).getByText('Not created (simulated)')).toBeInTheDocument();
    expect(within(table).getByText(String(DB_SCHEMA_VERSION))).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Restore' })).toBeDisabled();

    expect(screen.getByText('Archive SHA-256')).toBeInTheDocument();
    expect(screen.getByText('Not computed (simulated)')).toBeInTheDocument();
    expect(screen.queryByText('0'.repeat(64))).not.toBeInTheDocument();
    expect(screen.queryByText('preview-simulation-no-integrity-hash')).not.toBeInTheDocument();
  });

  it('labels simulated JSON and CSV exports without presenting files or hashes', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    await user.click(screen.getByTestId('export-json'));
    await screen.findByText('Preview simulation: no JSON export file was created.');
    expect(screen.getByText('Last JSON export')).toBeInTheDocument();
    expect(screen.getByText('No file created (simulated)')).toBeInTheDocument();

    await user.click(screen.getByTestId('export-csv'));
    await screen.findByText('Preview simulation: no CSV export file was created.');
    expect(screen.getByText('Last CSV export')).toBeInTheDocument();
    expect(screen.getAllByText('No file created (simulated)')).toHaveLength(2);
    expect(screen.getAllByText('Preview simulation')).toHaveLength(2);
  });

  it('reports a simulated validation that cannot be restored and disables staging', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    expect(screen.getByRole('button', { name: 'Choose and stage a restore…' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Choose and validate a backup…' }));
    const report = await screen.findByTestId('validation-panel');
    expect(within(report).getByText('Cannot restore')).toBeInTheDocument();
    expect(
      within(report).getByText(`${DB_SCHEMA_VERSION} / ${DB_SCHEMA_VERSION}`),
    ).toBeInTheDocument();
    expect(within(report).getByTestId('validation-preview-notice')).toHaveTextContent(
      'This validation report is simulated',
    );
    expect(within(report).getByRole('button', { name: 'Stage this backup' })).toBeDisabled();
    expect(screen.getByTestId('restore-preview-hint')).toHaveTextContent(
      'Restore is disabled in Browser Preview',
    );
  });

  it('labels a simulated import preview and disables applying it', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openDataManagement(user);

    await user.click(screen.getByTestId('pick-import'));
    const preview = await screen.findByTestId('import-preview');
    expect(within(preview).getByTestId('import-preview-simulation')).toHaveTextContent(
      'Preview simulation',
    );
    expect(preview).toHaveTextContent('0 rows in the file');
    expect(within(preview).getByTestId('apply-import')).toBeDisabled();
    expect(screen.queryByTestId('import-result')).not.toBeInTheDocument();
  });

  it('renders in Persian RTL without losing technical controls', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'fa', theme: 'light' });
    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    await user.click(screen.getByRole('button', { name: 'مدیریت داده' }));
    await screen.findByRole('heading', { level: 1, name: 'مدیریت داده' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByTestId('data-management-preview-notice')).toBeInTheDocument();
    expect(screen.getByTestId('export-json')).toBeEnabled();
    expect(screen.getByTestId('create-backup')).toBeEnabled();
  });
});

describe('Data Management screen in the Electron runtime', () => {
  it('keeps production restore and import controls enabled', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp(undefined, productionBridge());
    await openDataManagement(user);

    expect(screen.queryByTestId('data-management-preview-notice')).not.toBeInTheDocument();

    const table = await screen.findByTestId('backup-history-table');
    expect(within(table).getByText('Valid')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Restore' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Choose and validate a backup…' }));
    const report = await screen.findByTestId('validation-panel');
    expect(within(report).getByText('Can restore')).toBeInTheDocument();
    expect(within(report).queryByTestId('validation-preview-notice')).not.toBeInTheDocument();

    await user.click(within(report).getByRole('button', { name: 'Stage this backup' }));
    await screen.findByText('Restore staged and validated.');
    const apply = await screen.findByTestId('apply-restore');
    expect(apply).toBeEnabled();
    await user.click(apply);

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Apply and restart' }));
    await screen.findByText('Restore scheduled. The app will restart.');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByTestId('pick-import'));
    const importPreview = await screen.findByTestId('import-preview');
    expect(
      within(importPreview).queryByTestId('import-preview-simulation'),
    ).not.toBeInTheDocument();
    const applyImport = within(importPreview).getByTestId('apply-import');
    expect(applyImport).toBeEnabled();
    await user.click(applyImport);
    await screen.findByText('Import applied');
    expect(screen.getByTestId('import-result')).toHaveTextContent('3 inserted');
  });
});
