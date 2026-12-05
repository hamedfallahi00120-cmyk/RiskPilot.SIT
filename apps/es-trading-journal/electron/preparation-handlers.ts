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

export function registerPreparationIpcHandlers(runtime: JournalRuntime): void {
  ipcMain.handle(IPC_CHANNELS.preparationOptions, () => envelope(() => runtime.preparation.options()));
  ipcMain.handle(IPC_CHANNELS.preparationFind, (_event, query: unknown) =>
    envelope(() => runtime.preparation.find(query)),
  );
  ipcMain.handle(IPC_CHANNELS.preparationGet, (_event, id: unknown) =>
    envelope(() => runtime.preparation.get(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.preparationList, (_event, query: unknown) =>
    envelope(() => runtime.preparation.list(query)),
  );
  ipcMain.handle(IPC_CHANNELS.preparationSave, (_event, input: unknown) =>
    envelope(() => runtime.preparation.save(input)),
  );

  ipcMain.handle(IPC_CHANNELS.catalogueTerms, () =>
    envelope(() => runtime.catalogue.terms({ includeInactive: true })),
  );
  ipcMain.handle(IPC_CHANNELS.catalogueTermCreate, (_event, input: unknown) =>
    envelope(() => runtime.catalogue.createTerm(input)),
  );
  ipcMain.handle(IPC_CHANNELS.catalogueTermArchive, (_event, id: unknown) =>
    envelope(() => runtime.catalogue.archiveTerm(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.catalogueSessions, () =>
    envelope(() => runtime.catalogue.sessions()),
  );
  ipcMain.handle(IPC_CHANNELS.catalogueSessionCreate, (_event, input: unknown) =>
    envelope(() => runtime.catalogue.createSession(input)),
  );
  ipcMain.handle(IPC_CHANNELS.catalogueSessionArchive, (_event, id: unknown) =>
    envelope(() => runtime.catalogue.archiveSession(String(id))),
  );
}
