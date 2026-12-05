import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type { BridgeErrorPayload, BridgeResult } from '@shared/trade-ipc';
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

export function registerTradeIpcHandlers(runtime: JournalRuntime): void {
  ipcMain.handle(IPC_CHANNELS.tradesOptions, () => envelope(() => runtime.trades.options()));
  ipcMain.handle(IPC_CHANNELS.tradesList, (_event, query: unknown) =>
    envelope(() => runtime.trades.list(query)),
  );
  ipcMain.handle(IPC_CHANNELS.tradesGet, (_event, id: unknown) =>
    envelope(() => runtime.trades.get(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.tradesCreate, (_event, input: unknown) =>
    envelope(() => runtime.trades.create(input)),
  );
  ipcMain.handle(IPC_CHANNELS.tradesUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.trades.update(String(id), input)),
  );
  ipcMain.handle(IPC_CHANNELS.tradesArchive, (_event, id: unknown) =>
    envelope(() => runtime.trades.archive(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.tradesRestore, (_event, id: unknown) =>
    envelope(() => runtime.trades.restore(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.tradesSeedDemo, () => envelope(() => runtime.trades.seedDemo()));
  ipcMain.handle(IPC_CHANNELS.tradesRemoveDemo, () => envelope(() => runtime.trades.removeDemo()));

  ipcMain.handle(IPC_CHANNELS.accountsList, () => envelope(() => runtime.accounts.list()));
  ipcMain.handle(IPC_CHANNELS.accountsCreate, (_event, input: unknown) =>
    envelope(() => runtime.accounts.create(input)),
  );
  ipcMain.handle(IPC_CHANNELS.accountsUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.accounts.update(String(id), input)),
  );
  ipcMain.handle(IPC_CHANNELS.accountsArchive, (_event, id: unknown) =>
    envelope(() => runtime.accounts.archive(String(id))),
  );

  ipcMain.handle(IPC_CHANNELS.instrumentsList, () => envelope(() => runtime.instruments.list()));
  ipcMain.handle(IPC_CHANNELS.instrumentsCreate, (_event, input: unknown) =>
    envelope(() => runtime.instruments.create(input)),
  );
  ipcMain.handle(IPC_CHANNELS.instrumentsUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.instruments.update(String(id), input)),
  );
  ipcMain.handle(IPC_CHANNELS.instrumentsVersionSpec, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.instruments.versionSpec(String(id), input)),
  );
  ipcMain.handle(IPC_CHANNELS.instrumentsArchive, (_event, id: unknown) =>
    envelope(() => runtime.instruments.archive(String(id))),
  );

  ipcMain.handle(IPC_CHANNELS.setupTypesList, () =>
    envelope(() => runtime.setupTypes.list({ includeInactive: true })),
  );
  ipcMain.handle(IPC_CHANNELS.setupTypesCreate, (_event, input: unknown) =>
    envelope(() => runtime.setupTypes.create(input)),
  );
}
