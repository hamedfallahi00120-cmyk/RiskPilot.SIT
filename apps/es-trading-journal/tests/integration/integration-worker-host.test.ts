import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DB_FILENAME } from '@shared/constants';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { openIntegrationWorkerRuntime } from '@data/db/integration-worker-runtime';
import type { IntegrationWorkerProgress } from '@shared/integration-worker';
import {
  IntegrationWorkerHost,
  type IntegrationWorkerHostOptions,
} from '../../electron/integration-worker-host';
import { v1EntryIn } from '../fixtures/mt5-contract-v1';
import {
  buildIntegrationWorkerBundle,
  type IntegrationWorkerBundle,
} from '../helpers/integration-worker-bundle';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const FINGERPRINT = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const PRODUCER_ID = 'rp-ea-7f3c9a12';
const BROKER = 'BrokerName';
const SERVER = 'BrokerServer';

describe('integration worker host', () => {
  let root: string;
  let runtime: JournalRuntime;
  let outboxPath: string;
  let filename: string;
  let bundle: IntegrationWorkerBundle;
  let host: IntegrationWorkerHost | null;
  let eventCounter = 0;

  beforeAll(async () => {
    bundle = await buildIntegrationWorkerBundle();
  }, 30_000);

  afterAll(() => {
    bundle.cleanup();
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-worker-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
    filename = join(root, 'data', DB_FILENAME);
    const account = runtime.accounts.create({
      displayName: 'MT5 Live',
      accountAlias: 'MT5-USD',
      broker: BROKER,
      server: SERVER,
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    const instrument = runtime.instruments.create({
      symbol: 'US500.i',
      displayName: 'US 500 Index CFD',
      assetClass: 'index_cfd',
      marketVenue: 'MT5',
      currency: 'USD',
      quantityUnit: 'lot',
      spec: {
        tickSizeMicros: 10_000,
        tickValueMicros: 1_000_000,
        contractMultiplierMicros: 100_000_000,
        minQuantityMicros: 100_000,
        quantityStepMicros: 100_000,
      },
    });
    runtime.integration.saveAccountMapping({
      broker: BROKER,
      server: SERVER,
      accountAlias: 'RiskPilot-Account',
      accountFingerprint: FINGERPRINT,
      accountId: account.id,
    });
    runtime.integration.saveInstrumentMapping({
      broker: BROKER,
      server: SERVER,
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });
    outboxPath = join(root, 'outbox');
    runtime.integration.configure({ outboxPath, isEnabled: true });
    eventCounter = 0;
    host = null;
  });

  afterEach(async () => {
    await host?.shutdown();
    host = null;
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function createHost(
    overrides: Partial<IntegrationWorkerHostOptions> = {},
  ): IntegrationWorkerHost {
    host = new IntegrationWorkerHost({
      dataRoot: join(root, 'data'),
      filename,
      expectedSchemaVersion: runtime.schemaVersion,
      workerScript: bundle.path,
      busyTimeoutMs: 2000,
      ...overrides,
    });
    return host;
  }

  function v1Line(index: number): string {
    eventCounter += 1;
    const wire = v1EntryIn();
    wire.event_id = `0193a6b2-7c4e-7d3a-9f10-${String(eventCounter).padStart(12, '0')}`;
    wire.producer_id = PRODUCER_ID;
    wire.producer_sequence = index;
    wire.idempotency_key = `mt5:1:${FINGERPRINT}:${100000 + index}:0`;
    const deal = wire.deal as Record<string, unknown>;
    deal.ticket = String(100000 + index);
    deal.order_ticket = String(900000 + index);
    deal.position_ticket = String(700000 + index);
    return JSON.stringify(wire);
  }

  function writeEvents(count: number): void {
    const lines: string[] = [];
    for (let index = 1; index <= count; index += 1) lines.push(v1Line(index));
    writeFileSync(join(outboxPath, 'events.jsonl'), `${lines.join('\n')}\n`, 'utf8');
  }

  function queueOffset(): number {
    const row = runtime.db
      .prepare('SELECT last_offset FROM integration_outbox_files WHERE file_name = ?')
      .get('events.jsonl') as { last_offset: number } | undefined;
    return row?.last_offset ?? 0;
  }

  function positionCount(): number {
    return (
      runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number }
    ).count;
  }

  function capturingFactory(workers: Worker[]) {
    return (data: Parameters<NonNullable<IntegrationWorkerHostOptions['workerFactory']>>[0]) => {
      const worker = new Worker(bundle.path, { workerData: data });
      workers.push(worker);
      return worker;
    };
  }

  it('opens its own correctly configured connection and closes it', () => {
    const workerRuntime = openIntegrationWorkerRuntime({
      dataRoot: join(root, 'data'),
      filename,
      expectedSchemaVersion: runtime.schemaVersion,
      busyTimeoutMs: 1234,
    });
    expect(workerRuntime.db.pragma('busy_timeout', { simple: true })).toBe(1234);
    expect(workerRuntime.db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(workerRuntime.db.pragma('foreign_keys', { simple: true })).toBe(1);
    workerRuntime.close();
    expect(runtime.db.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
    expect(() =>
      openIntegrationWorkerRuntime({
        dataRoot: join(root, 'data'),
        filename,
        expectedSchemaVersion: -1,
      }),
    ).toThrow(/schema/i);
  });

  it('runs a scan in a worker, forwards progress and shuts down cleanly', async () => {
    writeEvents(25);
    const progress: IntegrationWorkerProgress[] = [];
    const workers: Worker[] = [];
    const workerHost = createHost({
      onProgress: (entry) => progress.push(entry),
      workerFactory: capturingFactory(workers),
    });

    const result = await workerHost.run({ key: 'default', mode: 'scan' });

    expect(result.run.status).toBe('completed');
    expect(result.run.eventsApplied).toBe(25);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.every((entry) => entry.key === 'default')).toBe(true);
    expect(progress.some((entry) => entry.eventsRead > 0)).toBe(true);
    expect(workerHost.status().activeJobs).toEqual([]);
    expect(workerHost.status().state).toBe('idle');
    expect(workers).toHaveLength(1);

    await workerHost.shutdown();
    expect(workers[0]?.threadId).toBe(-1);
  }, 30_000);

  it('refuses a duplicate worker for the same source key', async () => {
    writeEvents(400);
    const workers: Worker[] = [];
    const workerHost = createHost({ workerFactory: capturingFactory(workers) });

    const first = workerHost.run({ key: 'default', mode: 'scan' });
    await expect(workerHost.run({ key: 'default', mode: 'scan' })).rejects.toMatchObject({
      code: 'INTEGRATION_WORKER_BUSY',
    });
    await expect(workerHost.tryRun({ key: 'default', mode: 'scan' })).resolves.toBeNull();

    const result = await first;
    expect(result.run.eventsApplied).toBe(400);
    expect(workers).toHaveLength(1);
  }, 60_000);

  it('cancels between committed events and resumes without duplicating', async () => {
    const total = 600;
    writeEvents(total);
    const workers: Worker[] = [];
    let signalProgress: (() => void) | null = null;
    const sawProgress = new Promise<void>((resolve) => {
      signalProgress = resolve;
    });
    const workerHost = createHost({
      onProgress: (entry) => {
        if (entry.eventsRead > 0) signalProgress?.();
      },
      workerFactory: capturingFactory(workers),
    });

    const running = workerHost.run({ key: 'default', mode: 'scan' });
    await sawProgress;
    const cancelled = await workerHost.cancel('default');

    expect(cancelled?.cancelled).toBe(true);
    expect(cancelled!.run.eventsRead).toBeLessThan(total);
    expect(queueOffset()).toBeGreaterThan(0);
    expect(positionCount()).toBe(cancelled!.run.eventsApplied);

    const resumed = await workerHost.run({ key: 'default', mode: 'scan' });
    expect(resumed.cancelled).toBe(false);
    expect(resumed.run.eventsDuplicate).toBe(0);
    expect(cancelled!.run.eventsApplied + resumed.run.eventsApplied).toBe(total);
    expect(positionCount()).toBe(total);
    await running;
  }, 60_000);

  it('keeps the main thread responsive while a large backlog is scanned', async () => {
    const total = 600;
    writeEvents(total);
    const workerHost = createHost();

    let maxGapMs = 0;
    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      maxGapMs = Math.max(maxGapMs, now - lastTick);
      lastTick = now;
    }, 5);

    const result = await workerHost.run({ key: 'default', mode: 'scan' });
    clearInterval(timer);

    expect(result.run.eventsApplied).toBe(total);
    expect(maxGapMs).toBeLessThan(250);
  }, 60_000);

  it('surfaces a busy database and recovers on the next run', async () => {
    writeEvents(30);
    const workerHost = createHost({ busyTimeoutMs: 50 });
    runtime.db.exec('BEGIN EXCLUSIVE');
    let busy = false;
    try {
      const result = await workerHost.run({ key: 'default', mode: 'scan' });
      busy = result.run.status === 'failed' && /busy|locked/i.test(result.run.error ?? '');
    } catch (error) {
      busy = /busy|locked/i.test((error as Error).message);
    } finally {
      runtime.db.exec('ROLLBACK');
    }
    expect(busy).toBe(true);
    expect(workerHost.status().lastError).not.toBeNull();

    const recovered = await workerHost.run({ key: 'default', mode: 'scan' });
    expect(recovered.run.status).toBe('completed');
    expect(recovered.run.eventsApplied).toBe(30);
    expect(workerHost.status().state).toBe('idle');
    expect(workerHost.status().lastError).toBeNull();
  }, 60_000);

  it('restarts safely after a worker exits before returning a result', async () => {
    const total = 300;
    writeEvents(total);
    const workers: Worker[] = [];
    let signalProgress: (() => void) | null = null;
    const sawProgress = new Promise<void>((resolve) => {
      signalProgress = resolve;
    });
    const workerHost = createHost({
      onProgress: (entry) => {
        if (entry.eventsRead > 0) signalProgress?.();
      },
      workerFactory: capturingFactory(workers),
    });

    const crashed = workerHost.run({ key: 'default', mode: 'scan' });
    await sawProgress;
    await workers[0]!.terminate();
    await expect(crashed).rejects.toMatchObject({ code: 'INTEGRATION_WORKER_EXITED' });
    expect(workerHost.status().state).toBe('failed');
    expect(workerHost.status().lastError?.code).toBe('INTEGRATION_WORKER_EXITED');

    const restarted = await workerHost.run({ key: 'default', mode: 'scan' });
    expect(restarted.run.status).toBe('completed');
    expect(restarted.run.eventsFailed).toBe(0);
    expect(restarted.run.eventsRejected).toBe(0);
    expect(positionCount()).toBe(total);
    expect(workers).toHaveLength(2);
    expect(workerHost.status().state).toBe('idle');
  }, 60_000);

  it('shuts down a running worker without leaving an active job', async () => {
    writeEvents(600);
    const workers: Worker[] = [];
    let signalProgress: (() => void) | null = null;
    const sawProgress = new Promise<void>((resolve) => {
      signalProgress = resolve;
    });
    const workerHost = createHost({
      onProgress: (entry) => {
        if (entry.eventsRead > 0) signalProgress?.();
      },
      workerFactory: capturingFactory(workers),
    });

    const running = workerHost.run({ key: 'default', mode: 'scan' });
    await sawProgress;
    await workerHost.shutdown();

    expect(workerHost.status().activeJobs).toEqual([]);
    expect(workerHost.isRunning()).toBe(false);
    expect(workers[0]?.threadId).toBe(-1);
    await running.catch(() => undefined);
  }, 60_000);
});
