import { secureHandle } from './ipc-security';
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
  secureHandle(IPC_CHANNELS.tradesOptions, () => envelope(() => runtime.trades.options()));
  secureHandle(IPC_CHANNELS.tradesList, (_event, query: unknown) =>
    envelope(() => runtime.trades.list(query)),
  );
  secureHandle(IPC_CHANNELS.tradesGet, (_event, id: unknown) =>
    envelope(() => runtime.trades.get(String(id))),
  );
  secureHandle(IPC_CHANNELS.tradesCreate, (_event, input: unknown) =>
    envelope(() => runtime.trades.create(input)),
  );
  secureHandle(IPC_CHANNELS.tradesUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.trades.update(String(id), input)),
  );
  secureHandle(IPC_CHANNELS.tradesArchive, (_event, id: unknown) =>
    envelope(() => runtime.trades.archive(String(id))),
  );
  secureHandle(IPC_CHANNELS.tradesRestore, (_event, id: unknown) =>
    envelope(() => runtime.trades.restore(String(id))),
  );
  secureHandle(IPC_CHANNELS.tradesSeedDemo, () => envelope(() => runtime.trades.seedDemo()));
  secureHandle(IPC_CHANNELS.tradesRemoveDemo, () => envelope(() => runtime.trades.removeDemo()));

  secureHandle(IPC_CHANNELS.accountsList, () => envelope(() => runtime.accounts.list()));
  secureHandle(IPC_CHANNELS.accountsCreate, (_event, input: unknown) =>
    envelope(() => runtime.accounts.create(input)),
  );
  secureHandle(IPC_CHANNELS.accountsUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.accounts.update(String(id), input)),
  );
  secureHandle(IPC_CHANNELS.accountsArchive, (_event, id: unknown) =>
    envelope(() => runtime.accounts.archive(String(id))),
  );

  secureHandle(IPC_CHANNELS.instrumentsList, () => envelope(() => runtime.instruments.list()));
  secureHandle(IPC_CHANNELS.instrumentsCreate, (_event, input: unknown) =>
    envelope(() => runtime.instruments.create(input)),
  );
  secureHandle(IPC_CHANNELS.instrumentsUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.instruments.update(String(id), input)),
  );
  secureHandle(IPC_CHANNELS.instrumentsVersionSpec, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.instruments.versionSpec(String(id), input)),
  );
  secureHandle(IPC_CHANNELS.instrumentsArchive, (_event, id: unknown) =>
    envelope(() => runtime.instruments.archive(String(id))),
  );

  secureHandle(IPC_CHANNELS.setupTypesList, () =>
    envelope(() => runtime.setupTypes.list({ includeInactive: true })),
  );
  secureHandle(IPC_CHANNELS.setupTypesCreate, (_event, input: unknown) =>
    envelope(() => runtime.setupTypes.create(input)),
  );
  secureHandle(IPC_CHANNELS.setupTypesUpdate, (_event, id: unknown, input: unknown) =>
    envelope(() => runtime.setupTypes.update(String(id), input)),
  );
  secureHandle(IPC_CHANNELS.setupTypesArchive, (_event, id: unknown) =>
    envelope(() => runtime.setupTypes.archive(String(id))),
  );
}
