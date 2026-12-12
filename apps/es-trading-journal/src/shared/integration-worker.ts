import type {
  ImportRunMode,
  IntegrationScanProgress,
  IntegrationScanResult,
} from '@domain/integration/types';

export const INTEGRATION_WORKER_CHANNELS = {
  progress: 'progress',
  started: 'started',
  result: 'result',
  error: 'error',
  cancel: 'cancel',
} as const;

export interface IntegrationWorkerJob {
  /** One active worker per key prevents two scans of the same source or account. */
  key: string;
  mode: Extract<ImportRunMode, 'scan' | 'backfill' | 'manual_sync'>;
  accountId?: string | null;
}

export interface IntegrationWorkerData extends IntegrationWorkerJob {
  dataRoot: string;
  filename: string;
  expectedSchemaVersion: number;
  busyTimeoutMs?: number;
  /** Account database paths the worker must treat as protected outbox conflicts. */
  protectedPaths?: string[];
}

export interface IntegrationWorkerProgress extends IntegrationScanProgress {
  key: string;
  mode: IntegrationWorkerJob['mode'];
  accountId: string | null;
}

export interface IntegrationWorkerErrorPayload {
  code: string;
  message: string;
}

export type IntegrationWorkerMessage =
  | { type: typeof INTEGRATION_WORKER_CHANNELS.started; key: string }
  | { type: typeof INTEGRATION_WORKER_CHANNELS.progress; progress: IntegrationWorkerProgress }
  | {
      type: typeof INTEGRATION_WORKER_CHANNELS.result;
      result: IntegrationScanResult;
    }
  | {
      type: typeof INTEGRATION_WORKER_CHANNELS.error;
      error: IntegrationWorkerErrorPayload;
    };

export interface IntegrationWorkerStatus {
  state: 'idle' | 'running' | 'failed';
  activeJobs: string[];
  lastProgress: IntegrationWorkerProgress | null;
  lastError: IntegrationWorkerErrorPayload | null;
  lastCompletedAtUtc: string | null;
  failureCount: number;
}
