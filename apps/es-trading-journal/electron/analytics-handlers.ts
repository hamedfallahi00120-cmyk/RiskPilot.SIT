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
    message: 'The analytics report could not be calculated. No data was changed.',
  };
}

function envelope<T>(operation: () => T): BridgeResult<T> {
  try {
    return { ok: true, data: operation() };
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}

export function registerAnalyticsIpcHandlers(runtime: JournalRuntime): void {
  secureHandle(IPC_CHANNELS.analyticsReport, (_event, query: unknown) =>
    envelope(() => runtime.analytics.report(query)),
  );
}
