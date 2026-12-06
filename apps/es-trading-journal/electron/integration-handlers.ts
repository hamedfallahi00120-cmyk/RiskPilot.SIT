import { ipcMain, shell } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type { BridgeErrorPayload, BridgeResult } from '@shared/trade-ipc';
import {
  integrationAccountMappingInputSchema,
  integrationConfigInputSchema,
  integrationEventQuerySchema,
  integrationInstrumentMappingInputSchema,
} from '@shared/integration-schemas';
import { ServiceError } from '@data/services/service-errors';
import type { JournalRuntime } from '@data/db/database';

function toErrorPayload(error: unknown): BridgeErrorPayload {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
  }
  return {
    code: 'DATABASE_ERROR',
    message: 'The integration operation could not be completed. No data was changed.',
  };
}

function envelope<T>(operation: () => T): BridgeResult<T> {
  try {
    return { ok: true, data: operation() };
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}

export function registerIntegrationIpcHandlers(runtime: JournalRuntime): void {
  ipcMain.handle(IPC_CHANNELS.integrationStatus, () =>
    envelope(() => runtime.integration.status()),
  );

  ipcMain.handle(IPC_CHANNELS.integrationConfigure, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationConfigInputSchema.parse(input);
      return runtime.integration.configure(parsed);
    }),
  );

  ipcMain.handle(IPC_CHANNELS.integrationSetEnabled, (_event, enabled: unknown) =>
    envelope(() => runtime.integration.setEnabled(Boolean(enabled))),
  );

  ipcMain.handle(IPC_CHANNELS.integrationAccountMappingSave, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationAccountMappingInputSchema.parse(input);
      return runtime.integration.saveAccountMapping(parsed);
    }),
  );

  ipcMain.handle(IPC_CHANNELS.integrationAccountMappingRemove, (_event, id: unknown) =>
    envelope(() => runtime.integration.removeAccountMapping(String(id))),
  );

  ipcMain.handle(IPC_CHANNELS.integrationInstrumentMappingSave, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationInstrumentMappingInputSchema.parse(input);
      return runtime.integration.saveInstrumentMapping(parsed);
    }),
  );

  ipcMain.handle(IPC_CHANNELS.integrationInstrumentMappingRemove, (_event, id: unknown) =>
    envelope(() => runtime.integration.removeInstrumentMapping(String(id))),
  );

  ipcMain.handle(IPC_CHANNELS.integrationScan, () => envelope(() => runtime.integration.scan()));

  ipcMain.handle(IPC_CHANNELS.integrationBackfill, () =>
    envelope(() => runtime.integration.backfill()),
  );

  ipcMain.handle(IPC_CHANNELS.integrationReconcile, () =>
    envelope(() => runtime.integration.reconcile()),
  );

  ipcMain.handle(IPC_CHANNELS.integrationRetryRejected, () =>
    envelope(() => runtime.integration.retryRejected()),
  );

  ipcMain.handle(IPC_CHANNELS.integrationEvents, (_event, query: unknown) =>
    envelope(() => {
      const parsed = integrationEventQuerySchema.parse(query ?? {});
      return runtime.integration.events(parsed);
    }),
  );

  ipcMain.handle(IPC_CHANNELS.integrationOpenOutboxFolder, async () => {
    const error = await shell.openPath(runtime.integration.outboxDirectory());
    return { ok: true, data: { opened: error === '' } };
  });
}
