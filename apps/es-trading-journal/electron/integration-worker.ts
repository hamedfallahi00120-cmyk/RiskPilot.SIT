import { parentPort, receiveMessageOnPort, workerData } from 'node:worker_threads';
import { redactText } from '@domain/integration/redact';
import type { IntegrationScanControl } from '@domain/integration/types';
import { ServiceError } from '@data/services/service-errors';
import { openIntegrationWorkerRuntime } from '@data/db/integration-worker-runtime';
import {
  INTEGRATION_WORKER_CHANNELS,
  type IntegrationWorkerData,
  type IntegrationWorkerErrorPayload,
  type IntegrationWorkerMessage,
  type IntegrationWorkerProgress,
} from '@shared/integration-worker';

const PROGRESS_INTERVAL_MS = 200;

const data = workerData as IntegrationWorkerData;
const port = parentPort;
let cancelRequested = false;

/**
 * The scan loop is synchronous, so a normal `message` listener would not run until it
 * finished. Polling the port synchronously lets cancellation stop between committed events.
 */
function cancelPending(): boolean {
  if (!port) return false;
  while (true) {
    const received = receiveMessageOnPort(port);
    if (!received) return cancelRequested;
    const message = received.message as { type?: unknown } | null;
    if (
      message &&
      typeof message === 'object' &&
      message.type === INTEGRATION_WORKER_CHANNELS.cancel
    ) {
      cancelRequested = true;
    }
  }
}

function post(message: IntegrationWorkerMessage): void {
  port?.postMessage(message);
}

function errorPayload(error: unknown): IntegrationWorkerErrorPayload {
  if (error instanceof ServiceError) {
    return { code: error.code, message: redactText(error.message) };
  }
  const code = (error as { code?: unknown } | null)?.code;
  const message = redactText(error instanceof Error ? error.message : String(error));
  if (typeof code === 'string' && code.startsWith('SQLITE_BUSY')) {
    return {
      code: 'INTEGRATION_DB_BUSY',
      message: 'The integration database is busy. The scan will resume on the next poll.',
    };
  }
  return { code: 'INTEGRATION_WORKER_FAILED', message };
}

function run(): void {
  const runtime = openIntegrationWorkerRuntime({
    dataRoot: data.dataRoot,
    filename: data.filename,
    expectedSchemaVersion: data.expectedSchemaVersion,
    busyTimeoutMs: data.busyTimeoutMs,
    protectedPaths: data.protectedPaths,
  });
  let lastProgressAt = 0;
  let lastForwarded: IntegrationWorkerProgress | null = null;
  const control: IntegrationScanControl = {
    shouldCancel: cancelPending,
    onProgress: (progress) => {
      const now = Date.now();
      const forwarded: IntegrationWorkerProgress = {
        ...progress,
        key: data.key,
        mode: data.mode,
        accountId: data.accountId ?? null,
      };
      lastForwarded = forwarded;
      if (
        progress.eventsRead > 0 &&
        !progress.cancelled &&
        now - lastProgressAt < PROGRESS_INTERVAL_MS
      ) {
        return;
      }
      lastProgressAt = now;
      post({ type: INTEGRATION_WORKER_CHANNELS.progress, progress: forwarded });
    },
  };
  try {
    post({ type: INTEGRATION_WORKER_CHANNELS.started, key: data.key });
    const result = data.accountId
      ? runtime.integration.scanAccountSource(data.accountId, control)
      : data.mode === 'backfill'
        ? runtime.integration.backfill(control)
        : data.mode === 'manual_sync'
          ? runtime.integration.retryRejected(control)
          : runtime.integration.scan(control);
    if (lastForwarded) {
      post({ type: INTEGRATION_WORKER_CHANNELS.progress, progress: lastForwarded });
    }
    post({ type: INTEGRATION_WORKER_CHANNELS.result, result });
  } finally {
    runtime.close();
  }
}

try {
  run();
} catch (error) {
  post({ type: INTEGRATION_WORKER_CHANNELS.error, error: errorPayload(error) });
} finally {
  port?.close();
}
