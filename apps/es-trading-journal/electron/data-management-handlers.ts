import { randomUUID } from 'node:crypto';
import { app, BrowserWindow, dialog, shell } from 'electron';
import { secureHandle } from './ipc-security';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type { BridgeErrorPayload, BridgeResult } from '@shared/trade-ipc';
import {
  dataArchivePathInputSchema,
  dataBackupFileInputSchema,
  dataImportApplyInputSchema,
  dataImportSessionInputSchema,
  dataRestoreScheduleInputSchema,
  dataStagingInputSchema,
} from '@shared/data-management-schemas';
import { ServiceError } from '@data/services/service-errors';
import type { JournalRuntime } from '@data/db/database';

function toErrorPayload(error: unknown): BridgeErrorPayload {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
  }
  return {
    code: 'DATABASE_ERROR',
    message: 'The operation could not be completed. No data was changed.',
  };
}

function envelope<T>(operation: () => T): BridgeResult<T> {
  try {
    return { ok: true, data: operation() };
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}

function timestampSlug(date: Date): string {
  return date
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, '')
    .replace('T', '-');
}

const IMPORT_SESSION_TTL_MS = 30 * 60 * 1000;

export function registerDataManagementIpcHandlers(runtime: JournalRuntime): void {
  const importSessions = new Map<string, { path: string; sha256: string; createdAt: number }>();

  const windowFor = (sender: Electron.WebContents): BrowserWindow | null =>
    BrowserWindow.fromWebContents(sender);

  const saveDialog = async (
    sender: Electron.WebContents,
    defaultName: string,
    filters: Electron.FileFilter[],
  ): Promise<string | null> => {
    const options: Electron.SaveDialogOptions = {
      defaultPath: `${app.getPath('documents')}/${defaultName}`,
      filters,
    };
    const parent = windowFor(sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    return result.canceled || !result.filePath ? null : result.filePath;
  };

  const openDialog = async (
    sender: Electron.WebContents,
    filters: Electron.FileFilter[],
  ): Promise<string | null> => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters,
    };
    const parent = windowFor(sender);
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]!;
  };

  secureHandle(IPC_CHANNELS.dataExportJson, async (event) => {
    try {
      const destination = await saveDialog(
        event.sender,
        `es-journal-export-${timestampSlug(new Date())}.json`,
        [{ name: 'JSON export', extensions: ['json'] }],
      );
      if (!destination) return { ok: true, data: null };
      return envelope(() => runtime.data.exportJson(destination));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.dataExportCsv, async (event) => {
    try {
      const destination = await saveDialog(
        event.sender,
        `es-journal-trades-${timestampSlug(new Date())}.csv`,
        [{ name: 'CSV export', extensions: ['csv'] }],
      );
      if (!destination) return { ok: true, data: null };
      return envelope(() => runtime.data.exportCsv(destination));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.dataBackupCreate, () => envelope(() => runtime.data.createBackup()));
  secureHandle(IPC_CHANNELS.dataBackupHistory, () => envelope(() => runtime.data.listBackups()));
  secureHandle(IPC_CHANNELS.dataRecoveryStatus, () =>
    envelope(() => runtime.data.recoveryStatus()),
  );

  secureHandle(IPC_CHANNELS.dataBackupValidate, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataBackupFileInputSchema.parse(input);
      return runtime.data.validateManagedBackup(parsed.fileName);
    }),
  );

  secureHandle(IPC_CHANNELS.dataBackupPickValidate, async (event) => {
    try {
      const path = await openDialog(event.sender, [
        { name: 'ES Journal backup', extensions: ['gz', 'tgz'] },
        { name: 'All files', extensions: ['*'] },
      ]);
      if (!path) return { ok: true, data: null };
      return envelope(() => runtime.data.validateArchive(path));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.dataBackupCopy, async (event, input: unknown) => {
    try {
      const parsed = dataBackupFileInputSchema.parse(input);
      const destination = await saveDialog(event.sender, parsed.fileName, [
        { name: 'ES Journal backup', extensions: ['gz'] },
      ]);
      if (!destination) return { ok: true, data: null };
      return envelope(() => runtime.data.copyBackup(parsed.fileName, destination));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.dataRestoreStage, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataBackupFileInputSchema.parse(input);
      return runtime.data.stageManagedRestore(parsed.fileName);
    }),
  );

  secureHandle(IPC_CHANNELS.dataRestoreStagePath, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataArchivePathInputSchema.parse(input);
      return runtime.data.stageRestoreFromPath(parsed.archivePath);
    }),
  );

  secureHandle(IPC_CHANNELS.dataRestorePickStage, async (event) => {
    try {
      const path = await openDialog(event.sender, [
        { name: 'ES Journal backup', extensions: ['gz', 'tgz'] },
        { name: 'All files', extensions: ['*'] },
      ]);
      if (!path) return { ok: true, data: null };
      return envelope(() => runtime.data.stageRestoreFromPath(path));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.dataRestoreSchedule, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataRestoreScheduleInputSchema.parse(input);
      const result = runtime.data.scheduleRestore(parsed.stagingId);
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 900);
      return result;
    }),
  );

  secureHandle(IPC_CHANNELS.dataRestoreCancel, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataStagingInputSchema.parse(input);
      runtime.data.discardStaging(parsed.stagingId);
      return { discarded: true as const };
    }),
  );

  secureHandle(IPC_CHANNELS.dataImportPick, async (event) => {
    try {
      const path = await openDialog(event.sender, [
        { name: 'JSON export', extensions: ['json'] },
        { name: 'All files', extensions: ['*'] },
      ]);
      if (!path) return { ok: true, data: null };
      const preview = runtime.data.previewImport(path);
      const now = Date.now();
      for (const [id, session] of importSessions) {
        if (now - session.createdAt > IMPORT_SESSION_TTL_MS) importSessions.delete(id);
      }
      const sessionId = randomUUID();
      importSessions.set(sessionId, { path, sha256: preview.fileSha256, createdAt: now });
      return { ok: true, data: { sessionId, preview } };
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.dataImportApply, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataImportApplyInputSchema.parse(input);
      const session = importSessions.get(parsed.sessionId);
      if (!session) {
        throw new ServiceError(
          'IMPORT_INVALID',
          'The import preview expired. Choose the file again.',
        );
      }
      const result = runtime.data.applyImport(
        session.path,
        parsed.confirmConflicts,
        session.sha256,
      );
      importSessions.delete(parsed.sessionId);
      return result;
    }),
  );

  secureHandle(IPC_CHANNELS.dataImportCancel, (_event, input: unknown) =>
    envelope(() => {
      const parsed = dataImportSessionInputSchema.parse(input);
      importSessions.delete(parsed.sessionId);
      return { cancelled: true as const };
    }),
  );

  secureHandle(IPC_CHANNELS.dataOpenBackupFolder, async () => {
    const error = await shell.openPath(runtime.data.backupsDirectory());
    return { ok: true, data: { opened: error === '' } };
  });
}
