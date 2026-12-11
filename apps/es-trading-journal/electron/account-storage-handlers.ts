import { join } from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';
import { secureHandle } from './ipc-security';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type { BridgeErrorPayload, BridgeResult } from '@shared/trade-ipc';
import { accountStorageAccountInputSchema } from '@shared/account-storage-schemas';
import type { AccountStorageService } from '@data/services/account-storage-service';
import { ServiceError } from '@data/services/service-errors';

function toErrorPayload(error: unknown): BridgeErrorPayload {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
  }
  return {
    code: 'DATABASE_ERROR',
    message: 'The account storage operation could not be completed. No data was changed.',
  };
}

function envelope<T>(operation: () => T): BridgeResult<T> {
  try {
    return { ok: true, data: operation() };
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}

function defaultFileName(accountAlias: string): string {
  const safe = accountAlias.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${safe.length > 0 ? safe : 'account'}.db`;
}

export function registerAccountStorageIpcHandlers(service: AccountStorageService): void {
  const windowFor = (sender: Electron.WebContents): BrowserWindow | null =>
    BrowserWindow.fromWebContents(sender);

  const showSaveDialog = async (
    sender: Electron.WebContents,
    defaultName: string,
  ): Promise<string | null> => {
    const options: Electron.SaveDialogOptions = {
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'Account database', extensions: ['db'] }],
    };
    const parent = windowFor(sender);
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    return result.canceled || !result.filePath ? null : result.filePath;
  };

  const showOpenDialog = async (sender: Electron.WebContents): Promise<string | null> => {
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [
        { name: 'Account database', extensions: ['db'] },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    const parent = windowFor(sender);
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]!;
  };

  secureHandle(IPC_CHANNELS.accountStorageSnapshot, () => envelope(() => service.snapshot()));

  secureHandle(IPC_CHANNELS.accountStorageCreateNew, async (event, input: unknown) => {
    const parsed = accountStorageAccountInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'The account storage request is invalid.' },
      } satisfies BridgeResult<never>;
    }
    const view = service
      .snapshot()
      .accounts.find((account) => account.accountId === parsed.data.accountId);
    if (!view) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'The account was not found.' },
      } satisfies BridgeResult<never>;
    }
    if (view.databasePath) {
      return {
        ok: false,
        error: {
          code: 'ACCOUNT_STORAGE_ALREADY_REGISTERED',
          message: 'This account already has a registered database. Use Verify now instead.',
        },
      } satisfies BridgeResult<never>;
    }
    try {
      const path = await showSaveDialog(event.sender, defaultFileName(view.accountAlias));
      if (!path) return { ok: true, data: null } satisfies BridgeResult<null>;
      return envelope(() => service.createNew(parsed.data.accountId, path));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.accountStorageAttachExisting, async (event, input: unknown) => {
    const parsed = accountStorageAccountInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'The account storage request is invalid.' },
      } satisfies BridgeResult<never>;
    }
    const view = service
      .snapshot()
      .accounts.find((account) => account.accountId === parsed.data.accountId);
    if (!view) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'The account was not found.' },
      } satisfies BridgeResult<never>;
    }
    if (view.databasePath) {
      return {
        ok: false,
        error: {
          code: 'ACCOUNT_STORAGE_ALREADY_REGISTERED',
          message: 'This account already has a registered database. Use Verify now instead.',
        },
      } satisfies BridgeResult<never>;
    }
    try {
      const path = await showOpenDialog(event.sender);
      if (!path) return { ok: true, data: null } satisfies BridgeResult<null>;
      return envelope(() => service.attachExisting(parsed.data.accountId, path));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });

  secureHandle(IPC_CHANNELS.accountStorageVerify, (_event, input: unknown) => {
    const parsed = accountStorageAccountInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'The account storage request is invalid.' },
      } satisfies BridgeResult<never>;
    }
    return envelope(() => service.verify(parsed.data.accountId));
  });

  secureHandle(IPC_CHANNELS.accountStorageMove, async (event, input: unknown) => {
    const parsed = accountStorageAccountInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'The account storage request is invalid.' },
      } satisfies BridgeResult<never>;
    }
    const view = service
      .snapshot()
      .accounts.find((account) => account.accountId === parsed.data.accountId);
    if (!view) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'The account was not found.' },
      } satisfies BridgeResult<never>;
    }
    if (!view.databasePath) {
      return {
        ok: false,
        error: {
          code: 'ACCOUNT_STORAGE_NOT_REGISTERED',
          message: 'No database is registered for this account yet.',
        },
      } satisfies BridgeResult<never>;
    }
    try {
      const path = await showSaveDialog(event.sender, defaultFileName(view.accountAlias));
      if (!path) return { ok: true, data: null } satisfies BridgeResult<null>;
      return envelope(() => service.move(parsed.data.accountId, path));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });
}
