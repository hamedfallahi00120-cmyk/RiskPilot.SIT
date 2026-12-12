import { app, BrowserWindow, dialog, shell } from 'electron';
import { secureHandle } from './ipc-security';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type { BridgeErrorPayload, BridgeResult } from '@shared/trade-ipc';
import {
  integrationAccountMappingInputSchema,
  integrationAccountSourceConfigSchema,
  integrationAccountSourceInputSchema,
  integrationConfigInputSchema,
  integrationEventQuerySchema,
  integrationInstrumentMappingInputSchema,
} from '@shared/integration-schemas';
import { ServiceError } from '@data/services/service-errors';
import type { JournalRuntime } from '@data/db/database';
import { IntegrationWorkerError, type IntegrationWorkerHost } from './integration-worker-host';

function toErrorPayload(error: unknown): BridgeErrorPayload {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
  }
  if (error instanceof IntegrationWorkerError) {
    return { code: error.code, message: error.message };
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

async function envelopeAsync<T>(operation: () => Promise<T>): Promise<BridgeResult<T>> {
  try {
    return { ok: true, data: await operation() };
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}

export function registerIntegrationIpcHandlers(
  runtime: JournalRuntime,
  workerHost: IntegrationWorkerHost,
): void {
  secureHandle(IPC_CHANNELS.integrationStatus, () => envelope(() => runtime.integration.status()));

  secureHandle(IPC_CHANNELS.integrationConfigure, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationConfigInputSchema.parse(input);
      return runtime.integration.configure(parsed);
    }),
  );

  secureHandle(IPC_CHANNELS.integrationSetEnabled, (_event, enabled: unknown) =>
    envelope(() => runtime.integration.setEnabled(Boolean(enabled))),
  );

  secureHandle(IPC_CHANNELS.integrationAccountSourceConfigure, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationAccountSourceConfigSchema.parse(input);
      return runtime.integration.configureAccountSource(parsed);
    }),
  );

  secureHandle(IPC_CHANNELS.integrationAccountSourceScan, (_event, input: unknown) =>
    envelopeAsync(() => {
      const parsed = integrationAccountSourceInputSchema.parse(input);
      return workerHost.run({
        key: `account:${parsed.accountId}`,
        mode: 'scan',
        accountId: parsed.accountId,
      });
    }),
  );

  secureHandle(IPC_CHANNELS.integrationAccountSourceOpenOutbox, async (_event, input: unknown) => {
    const parsed = integrationAccountSourceInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'The account source request is invalid.' },
      } satisfies BridgeResult<never>;
    }
    return envelopeAsync(async () => {
      const error = await shell.openPath(
        runtime.integration.accountSourceOutboxPath(parsed.data.accountId),
      );
      return { opened: error === '' };
    });
  });

  secureHandle(IPC_CHANNELS.integrationPickOutboxDirectory, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a local JSONL outbox folder',
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    return {
      ok: true,
      data: { path: result.canceled ? null : (result.filePaths[0] ?? null) },
    } satisfies BridgeResult<{ path: string | null }>;
  });

  secureHandle(IPC_CHANNELS.integrationAccountMappingSave, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationAccountMappingInputSchema.parse(input);
      return runtime.integration.saveAccountMapping(parsed);
    }),
  );

  secureHandle(IPC_CHANNELS.integrationAccountMappingRemove, (_event, id: unknown) =>
    envelope(() => runtime.integration.removeAccountMapping(String(id))),
  );

  secureHandle(IPC_CHANNELS.integrationInstrumentMappingSave, (_event, input: unknown) =>
    envelope(() => {
      const parsed = integrationInstrumentMappingInputSchema.parse(input);
      return runtime.integration.saveInstrumentMapping(parsed);
    }),
  );

  secureHandle(IPC_CHANNELS.integrationInstrumentMappingRemove, (_event, id: unknown) =>
    envelope(() => runtime.integration.removeInstrumentMapping(String(id))),
  );

  secureHandle(IPC_CHANNELS.integrationScan, () =>
    envelopeAsync(() => workerHost.run({ key: 'default', mode: 'scan' })),
  );

  secureHandle(IPC_CHANNELS.integrationBackfill, () =>
    envelopeAsync(() => workerHost.run({ key: 'default', mode: 'backfill' })),
  );

  secureHandle(IPC_CHANNELS.integrationReconcile, () =>
    envelope(() => runtime.integration.reconcile()),
  );

  secureHandle(IPC_CHANNELS.integrationRetryRejected, () =>
    envelopeAsync(() => workerHost.run({ key: 'default', mode: 'manual_sync' })),
  );

  secureHandle(IPC_CHANNELS.integrationWorkerStatus, () => envelope(() => workerHost.status()));

  secureHandle(IPC_CHANNELS.integrationEvents, (_event, query: unknown) =>
    envelope(() => {
      const parsed = integrationEventQuerySchema.parse(query ?? {});
      return runtime.integration.events(parsed);
    }),
  );

  secureHandle(IPC_CHANNELS.integrationOpenOutboxFolder, () =>
    envelopeAsync(async () => {
      const error = await shell.openPath(runtime.integration.outboxDirectoryForOpen());
      return { opened: error === '' };
    }),
  );
}
