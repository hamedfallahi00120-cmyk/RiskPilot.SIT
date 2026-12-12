import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { v1EntryIn } from '../fixtures/mt5-contract-v1';

const fsReads = vi.hoisted(() => [] as Array<{ position: number; bytesRead: number }>);

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    readSync: vi.fn(
      (fd: number, buffer: Buffer, offset: number, length: number, position: number) => {
        const bytesRead = actual.readSync(fd, buffer, offset, length, position);
        if (bytesRead > 0) fsReads.push({ position, bytesRead });
        return bytesRead;
      },
    ) as unknown as typeof actual.readSync,
  };
});

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const FINGERPRINT = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const PRODUCER_ID = 'rp-ea-7f3c9a12';

interface LineOptions {
  ticket: string;
  position: string;
  sequence: number;
}

describe('MT5 outbox incremental reads', () => {
  let root: string;
  let runtime: JournalRuntime;
  let outboxPath: string;
  let eventCounter = 0;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-incremental-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
    const account = runtime.accounts.create({
      displayName: 'MT5 Live',
      accountAlias: 'MT5-USD',
      broker: 'BrokerName',
      server: 'BrokerServer',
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
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Account',
      accountFingerprint: FINGERPRINT,
      accountId: account.id,
    });
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerName',
      server: 'BrokerServer',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });
    outboxPath = join(root, 'outbox');
    runtime.integration.configure({ outboxPath, isEnabled: true });
    eventCounter = 0;
    fsReads.length = 0;
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
    fsReads.length = 0;
  });

  function v1Line(options: LineOptions): string {
    eventCounter += 1;
    const wire = v1EntryIn();
    wire.event_id = `0193a6b2-7c4e-7d3a-9f10-${String(eventCounter).padStart(12, '0')}`;
    wire.producer_id = PRODUCER_ID;
    wire.producer_sequence = options.sequence;
    wire.idempotency_key = `mt5:1:${FINGERPRINT}:${options.ticket}:0`;
    const deal = wire.deal as Record<string, unknown>;
    deal.ticket = options.ticket;
    deal.order_ticket = `9${options.ticket}`;
    deal.position_ticket = options.position;
    return JSON.stringify(wire);
  }

  function writeFile(contents: string): void {
    writeFileSync(join(outboxPath, 'events.jsonl'), contents, 'utf8');
  }

  function appendFile(contents: string): void {
    appendFileSync(join(outboxPath, 'events.jsonl'), contents, 'utf8');
  }

  function queueRow(): { last_offset: number } {
    return runtime.db
      .prepare(`SELECT last_offset FROM integration_outbox_files WHERE file_name = 'events.jsonl'`)
      .get() as { last_offset: number };
  }

  function positionCount(): number {
    return (
      runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number }
    ).count;
  }

  function clearReads(): void {
    fsReads.length = 0;
  }

  function totalBytesRead(): number {
    return fsReads.reduce((total, read) => total + read.bytesRead, 0);
  }

  function assertNoReadOfConsumedMiddle(middleStart: number, middleEnd: number): void {
    for (const read of fsReads) {
      const readEnd = read.position + read.bytesRead;
      expect(
        readEnd <= middleStart || read.position >= middleEnd,
        `read [${read.position}, ${readEnd}) overlaps the consumed middle [${middleStart}, ${middleEnd})`,
      ).toBe(true);
    }
  }

  it('reads only the appended range on a second scan', () => {
    const lines = Array.from({ length: 20 }, (_, index) =>
      v1Line({
        ticket: String(1001 + index),
        position: String(7001 + index),
        sequence: index + 1,
      }),
    );
    writeFile(`${lines.join('\n')}\n`);
    expect(runtime.integration.scan().run.eventsApplied).toBe(20);
    const offset = queueRow().last_offset;
    const firstLineBytes = Buffer.byteLength(`${lines[0]}\n`, 'utf8');
    expect(offset).toBeGreaterThan(firstLineBytes * 10);

    clearReads();
    const appended = v1Line({ ticket: '2001', position: '8001', sequence: 21 });
    appendFile(`${appended}\n`);
    const result = runtime.integration.scan();

    expect(result.run.eventsRead).toBe(1);
    expect(result.run.eventsApplied).toBe(1);
    expect(result.run.eventsDuplicate).toBe(0);
    expect(positionCount()).toBe(21);
    expect(queueRow().last_offset).toBe(Buffer.byteLength(`${lines.join('\n')}\n${appended}\n`));

    const appendedBytes = Buffer.byteLength(`${appended}\n`, 'utf8');
    const firstLineProbe = Math.ceil(firstLineBytes / 64) * 64;
    expect(totalBytesRead()).toBeLessThanOrEqual(firstLineProbe + 64 + appendedBytes);
    assertNoReadOfConsumedMiddle(firstLineProbe, offset - 64);
  });

  it('reads only the pending range when a partial line is completed', () => {
    const lines = Array.from({ length: 10 }, (_, index) =>
      v1Line({
        ticket: String(1001 + index),
        position: String(7001 + index),
        sequence: index + 1,
      }),
    );
    const pending = v1Line({ ticket: '2001', position: '8001', sequence: 11 });
    writeFile(`${lines.join('\n')}\n${pending.slice(0, 40)}`);
    expect(runtime.integration.scan().run.eventsApplied).toBe(10);
    const offset = queueRow().last_offset;
    expect(offset).toBe(Buffer.byteLength(`${lines.join('\n')}\n`, 'utf8'));
    const firstLineBytes = Buffer.byteLength(`${lines[0]}\n`, 'utf8');

    clearReads();
    appendFile(`${pending.slice(40)}\n`);
    const result = runtime.integration.scan();

    expect(result.run.eventsRead).toBe(1);
    expect(result.run.eventsApplied).toBe(1);
    expect(result.run.eventsDuplicate).toBe(0);
    expect(positionCount()).toBe(11);
    const fileBytes = Buffer.byteLength(`${lines.join('\n')}\n${pending}\n`, 'utf8');
    expect(queueRow().last_offset).toBe(fileBytes);

    const firstLineProbe = Math.ceil(firstLineBytes / 64) * 64;
    expect(totalBytesRead()).toBeLessThanOrEqual(firstLineProbe + 64 + (fileBytes - offset));
    assertNoReadOfConsumedMiddle(firstLineProbe, offset - 64);
  });

  it('caches queue depth without rereading complete files', () => {
    const lines = Array.from({ length: 10 }, (_, index) =>
      v1Line({
        ticket: String(1001 + index),
        position: String(7001 + index),
        sequence: index + 1,
      }),
    );
    writeFile(`${lines.join('\n')}\n`);

    const firstStatus = runtime.integration.status();
    expect(firstStatus.queueDepth).toBe(10);
    expect(firstStatus.queueDepthStatus).toBe('fresh');

    clearReads();
    const cachedStatus = runtime.integration.status();
    expect(cachedStatus.queueDepth).toBe(10);
    expect(cachedStatus.queueDepthStatus).toBe('cached');
    expect(totalBytesRead()).toBe(0);

    runtime.integration.scan();
    const scannedStatus = runtime.integration.status();
    expect(scannedStatus.queueDepth).toBe(0);

    clearReads();
    const appended = v1Line({ ticket: '2001', position: '8001', sequence: 11 });
    appendFile(`${appended}\n`);
    const appendedStatus = runtime.integration.status();
    expect(appendedStatus.queueDepth).toBe(1);
    expect(appendedStatus.queueDepthStatus).toBe('fresh');
    const offset = queueRow().last_offset;
    const firstLineBytes = Buffer.byteLength(`${lines[0]}\n`, 'utf8');
    const firstLineProbe = Math.ceil(firstLineBytes / 64) * 64;
    assertNoReadOfConsumedMiddle(firstLineProbe, offset - 64);

    clearReads();
    const cachedAppended = runtime.integration.status();
    expect(cachedAppended.queueDepth).toBe(1);
    expect(cachedAppended.queueDepthStatus).toBe('cached');
    expect(totalBytesRead()).toBe(0);

    writeFile('{"event_id":"different"}\n');
    const staleStatus = runtime.integration.status();
    expect(staleStatus.queueDepthStatus).toBe('stale');
  });
});
