import { Worker } from 'node:worker_threads';
import { redactText } from '@domain/integration/redact';
import type { IntegrationScanResult } from '@domain/integration/types';
import {
  INTEGRATION_WORKER_CHANNELS,
  type IntegrationWorkerData,
  type IntegrationWorkerErrorPayload,
  type IntegrationWorkerJob,
  type IntegrationWorkerMessage,
  type IntegrationWorkerProgress,
  type IntegrationWorkerStatus,
} from '@shared/integration-worker';

export class IntegrationWorkerError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'IntegrationWorkerError';
    this.code = code;
  }
}

export class IntegrationWorkerBusyError extends IntegrationWorkerError {
  constructor(key: string) {
    super(
      'INTEGRATION_WORKER_BUSY',
      `An integration worker is already running for ${key}. Wait for it to finish.`,
    );
    this.name = 'IntegrationWorkerBusyError';
  }
}

export interface IntegrationWorkerHostOptions {
  dataRoot: string;
  filename: string;
  expectedSchemaVersion: number;
  workerScript: string;
  busyTimeoutMs?: number;
  /** Resolved at spawn time so a newly registered account database is always protected. */
  protectedPaths?: () => string[];
  startupTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  workerFactory?: (data: IntegrationWorkerData) => Worker;
  onProgress?: (progress: IntegrationWorkerProgress) => void;
  onError?: (error: IntegrationWorkerErrorPayload) => void;
}

interface ActiveWorker {
  job: IntegrationWorkerJob;
  worker: Worker;
  started: boolean;
  settled: boolean;
  done: Promise<IntegrationScanResult>;
  resolveDone: (result: IntegrationScanResult) => void;
  rejectDone: (error: Error) => void;
  exited: Promise<void>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Owns at most one worker per source/account key. The host never touches the journal database:
 * it only starts workers, forwards progress, and turns worker exit/error into a surfaced state.
 */
export class IntegrationWorkerHost {
  private readonly active = new Map<string, ActiveWorker>();
  private shuttingDown = false;
  private lastProgress: IntegrationWorkerProgress | null = null;
  private lastError: IntegrationWorkerErrorPayload | null = null;
  private lastCompletedAtUtc: string | null = null;
  private failureCount = 0;

  constructor(private readonly options: IntegrationWorkerHostOptions) {}

  isRunning(key?: string): boolean {
    return key ? this.active.has(key) : this.active.size > 0;
  }

  status(): IntegrationWorkerStatus {
    return {
      state: this.active.size > 0 ? 'running' : this.lastError ? 'failed' : 'idle',
      activeJobs: [...this.active.keys()],
      lastProgress: this.lastProgress,
      lastError: this.lastError,
      lastCompletedAtUtc: this.lastCompletedAtUtc,
      failureCount: this.failureCount,
    };
  }

  /** Polling uses this: a run that is already active is skipped, never duplicated. */
  async tryRun(job: IntegrationWorkerJob): Promise<IntegrationScanResult | null> {
    if (this.active.has(job.key)) return null;
    return this.run(job);
  }

  async run(job: IntegrationWorkerJob): Promise<IntegrationScanResult> {
    if (this.shuttingDown) {
      throw new IntegrationWorkerError(
        'INTEGRATION_WORKER_SHUTTING_DOWN',
        'The integration worker host is shutting down.',
      );
    }
    if (this.active.has(job.key)) throw new IntegrationWorkerBusyError(job.key);
    const active = this.spawn(job);
    try {
      return await active.done;
    } finally {
      await this.waitForExit(active);
      if (this.active.get(job.key) === active) this.active.delete(job.key);
    }
  }

  async cancel(key: string): Promise<IntegrationScanResult | null> {
    const active = this.active.get(key);
    if (!active) return null;
    try {
      active.worker.postMessage({ type: INTEGRATION_WORKER_CHANNELS.cancel });
    } catch {
      // A worker that already exited is handled by the exit listener.
    }
    const timeout = delay(this.options.shutdownTimeoutMs ?? 2000).then(() => null);
    const result = await Promise.race([active.done.catch(() => null), timeout]);
    if (result === null && !active.settled) {
      await active.worker.terminate().catch(() => undefined);
    }
    // Do not return while the old worker is still registered: the next run must be allowed to
    // start only after the previous thread has exited and released its connection.
    await this.waitForExit(active);
    if (this.active.get(key) === active) this.active.delete(key);
    return result;
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    const actives = [...this.active.values()];
    for (const active of actives) {
      try {
        active.worker.postMessage({ type: INTEGRATION_WORKER_CHANNELS.cancel });
      } catch {
        // Ignore a worker that is already gone.
      }
    }
    await Promise.all(
      actives.map(async (active) => {
        await Promise.race([
          active.done.catch(() => null),
          delay(this.options.shutdownTimeoutMs ?? 2000),
        ]);
        if (!active.settled) await active.worker.terminate().catch(() => undefined);
        await active.exited.catch(() => undefined);
      }),
    );
    this.active.clear();
  }

  private spawn(job: IntegrationWorkerJob): ActiveWorker {
    const data: IntegrationWorkerData = {
      ...job,
      dataRoot: this.options.dataRoot,
      filename: this.options.filename,
      expectedSchemaVersion: this.options.expectedSchemaVersion,
      busyTimeoutMs: this.options.busyTimeoutMs,
      protectedPaths: this.options.protectedPaths?.() ?? [],
    };
    const worker = this.options.workerFactory
      ? this.options.workerFactory(data)
      : new Worker(this.options.workerScript, { workerData: data });

    let resolveDone!: (result: IntegrationScanResult) => void;
    let rejectDone!: (error: Error) => void;
    const done = new Promise<IntegrationScanResult>((resolve, reject) => {
      resolveDone = resolve;
      rejectDone = reject;
    });
    let resolveExited!: () => void;
    const exited = new Promise<void>((resolve) => {
      resolveExited = resolve;
    });
    const active: ActiveWorker = {
      job,
      worker,
      started: false,
      settled: false,
      done,
      resolveDone,
      rejectDone,
      exited,
    };

    const startupTimer = setTimeout(() => {
      if (active.started || active.settled) return;
      this.fail(
        active,
        'INTEGRATION_WORKER_START_TIMEOUT',
        'The integration worker did not start in time.',
      );
      void worker.terminate().catch(() => undefined);
    }, this.options.startupTimeoutMs ?? 10_000);

    worker.on('message', (message: IntegrationWorkerMessage) => {
      if (!message || typeof message !== 'object') return;
      if (message.type === INTEGRATION_WORKER_CHANNELS.started) {
        active.started = true;
        clearTimeout(startupTimer);
        return;
      }
      if (message.type === INTEGRATION_WORKER_CHANNELS.progress) {
        this.lastProgress = message.progress;
        try {
          this.options.onProgress?.(message.progress);
        } catch {
          // Progress forwarding must never break the worker lifecycle.
        }
        return;
      }
      if (message.type === INTEGRATION_WORKER_CHANNELS.result) {
        clearTimeout(startupTimer);
        this.complete(active, message.result);
        return;
      }
      if (message.type === INTEGRATION_WORKER_CHANNELS.error) {
        clearTimeout(startupTimer);
        this.fail(active, message.error.code, message.error.message);
      }
    });

    worker.on('error', (error) => {
      clearTimeout(startupTimer);
      this.fail(
        active,
        'INTEGRATION_WORKER_FAILED',
        error instanceof Error ? error.message : String(error),
      );
    });

    worker.on('exit', (code) => {
      clearTimeout(startupTimer);
      if (!active.settled) {
        this.fail(
          active,
          'INTEGRATION_WORKER_EXITED',
          `The integration worker exited before returning a result (code ${code}).`,
        );
      }
      resolveExited();
      if (this.active.get(job.key) === active) this.active.delete(job.key);
    });

    this.active.set(job.key, active);
    return active;
  }

  private complete(active: ActiveWorker, result: IntegrationScanResult): void {
    if (active.settled) return;
    active.settled = true;
    if (result.run.status === 'failed') {
      const payload: IntegrationWorkerErrorPayload = {
        code: 'INTEGRATION_SCAN_FAILED',
        message: redactText(result.run.error ?? 'The integration scan failed.'),
      };
      this.lastError = payload;
      this.failureCount += 1;
      try {
        this.options.onError?.(payload);
      } catch {
        // Keep the run result available even when the error listener fails.
      }
    } else {
      this.lastError = null;
      this.lastCompletedAtUtc = new Date().toISOString();
    }
    active.resolveDone(result);
  }

  private fail(active: ActiveWorker, code: string, message: string): void {
    if (active.settled) return;
    active.settled = true;
    const payload: IntegrationWorkerErrorPayload = { code, message: redactText(message) };
    this.lastError = payload;
    this.failureCount += 1;
    try {
      this.options.onError?.(payload);
    } catch {
      // The rejection below still surfaces the failure to the caller.
    }
    active.rejectDone(new IntegrationWorkerError(code, payload.message));
  }

  private async waitForExit(active: ActiveWorker): Promise<void> {
    const timeout = setTimeout(() => {
      void active.worker.terminate().catch(() => undefined);
    }, this.options.shutdownTimeoutMs ?? 2000);
    try {
      await active.exited;
    } finally {
      clearTimeout(timeout);
    }
  }
}
