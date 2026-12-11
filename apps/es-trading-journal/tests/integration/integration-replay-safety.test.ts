import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { v1EntryIn } from '../fixtures/mt5-contract-v1';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const FINGERPRINT = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const PRODUCER_ID = 'rp-ea-7f3c9a12';
const BROKER = 'BrokerName';
const SERVER = 'BrokerServer';

interface LineOptions {
  ticket: string;
  position: string;
  sequence: number;
  producerId?: string;
  eventId?: string;
  comment?: string;
}

describe('MT5 outbox replay safety', () => {
  let root: string;
  let runtime: JournalRuntime;
  let outboxPath: string;
  let eventCounter = 0;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-replay-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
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
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function v1Line(options: LineOptions): string {
    eventCounter += 1;
    const wire = v1EntryIn();
    wire.event_id =
      options.eventId ?? `0193a6b2-7c4e-7d3a-9f10-${String(eventCounter).padStart(12, '0')}`;
    wire.producer_id = options.producerId ?? PRODUCER_ID;
    wire.producer_sequence = options.sequence;
    wire.idempotency_key = `mt5:1:${FINGERPRINT}:${options.ticket}:0`;
    const deal = wire.deal as Record<string, unknown>;
    deal.ticket = options.ticket;
    deal.order_ticket = `9${options.ticket}`;
    deal.position_ticket = options.position;
    if (options.comment !== undefined) deal.comment = options.comment;
    return JSON.stringify(wire);
  }

  function writeFile(name: string, contents: string): void {
    writeFileSync(join(outboxPath, name), contents, 'utf8');
  }

  function queueRow(name: string): {
    last_offset: number;
    file_identity: string | null;
    processed_sha256: string | null;
    status: string;
  } {
    return runtime.db
      .prepare(
        `SELECT last_offset, file_identity, processed_sha256, status
         FROM integration_outbox_files WHERE file_name = ?`,
      )
      .get(name) as {
      last_offset: number;
      file_identity: string | null;
      processed_sha256: string | null;
      status: string;
    };
  }

  function positionCount(): number {
    return (
      runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number }
    ).count;
  }

  function positionQuantity(externalId: string): number | undefined {
    const row = runtime.db
      .prepare('SELECT quantity_opened_micros FROM positions WHERE external_position_id = ?')
      .get(externalId) as { quantity_opened_micros: number } | undefined;
    return row?.quantity_opened_micros;
  }

  function emptySha256(): string {
    return createHash('sha256').digest('hex');
  }

  it('resets the offset when a different file replaces the outbox file', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    const second = v1Line({ ticket: '1002', position: '7002', sequence: 2 });
    writeFile('events.jsonl', `${first}\n${second}\n`);
    const firstScan = runtime.integration.scan();
    expect(firstScan.run.eventsApplied).toBe(2);
    expect(positionCount()).toBe(2);
    const originalIdentity = queueRow('events.jsonl').file_identity;
    expect(originalIdentity).toMatch(/^[a-f0-9]{64}$/);

    // A replacement file is longer than the old offset, so a stale offset would start in the
    // middle of a record. The identity mismatch must reset it to zero.
    const replacementOne = v1Line({
      ticket: '2001',
      position: '7101',
      sequence: 3,
      comment: 'replacement file',
    });
    const replacementTwo = v1Line({ ticket: '2002', position: '7102', sequence: 4 });
    writeFile('events.jsonl', `${replacementOne}\n${replacementTwo}\n`);
    const secondScan = runtime.integration.scan();

    expect(secondScan.run.eventsRejected).toBe(0);
    expect(secondScan.run.eventsApplied).toBe(2);
    expect(positionCount()).toBe(4);
    expect(positionQuantity('7101')).toBe(1_000_000);
    expect(queueRow('events.jsonl').file_identity).not.toBe(originalIdentity);
    expect(secondScan.run.details?.fileResets).toEqual([
      { fileName: 'events.jsonl', reason: 'replaced' },
    ]);
  });

  it('re-reads a truncated file and relies on idempotency for applied records', () => {
    const lines = [
      v1Line({ ticket: '1001', position: '7001', sequence: 1 }),
      v1Line({ ticket: '1002', position: '7002', sequence: 2 }),
      v1Line({ ticket: '1003', position: '7003', sequence: 3 }),
    ];
    writeFile('events.jsonl', `${lines.join('\n')}\n`);
    expect(runtime.integration.scan().run.eventsApplied).toBe(3);
    expect(positionCount()).toBe(3);

    writeFile('events.jsonl', `${lines[0]}\n`);
    const truncated = runtime.integration.scan();
    expect(truncated.run.eventsRead).toBe(1);
    expect(truncated.run.eventsDuplicate).toBe(1);
    expect(truncated.run.eventsApplied).toBe(0);
    expect(truncated.run.eventsRejected).toBe(0);
    expect(truncated.run.details?.fileResets).toEqual([
      { fileName: 'events.jsonl', reason: 'truncated' },
    ]);
    expect(positionCount()).toBe(3);
    expect(positionQuantity('7001')).toBe(1_000_000);
  });

  it('detects a rewrite that keeps the first line but changes consumed bytes', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    const second = v1Line({ ticket: '1002', position: '7002', sequence: 2 });
    writeFile('events.jsonl', `${first}\n${second}\n`);
    expect(runtime.integration.scan().run.eventsApplied).toBe(2);

    const rewrittenSecond = v1Line({
      ticket: '2002',
      position: '7009',
      sequence: 3,
      comment: 'rewritten behind the offset',
    });
    writeFile('events.jsonl', `${first}\n${rewrittenSecond}\n`);
    const rescan = runtime.integration.scan();

    expect(rescan.run.details?.fileResets).toEqual([
      { fileName: 'events.jsonl', reason: 'rewritten' },
    ]);
    expect(rescan.run.eventsDuplicate).toBe(1);
    expect(rescan.run.eventsApplied).toBe(1);
    expect(positionQuantity('7009')).toBe(1_000_000);
    expect(positionCount()).toBe(3);
  });

  it('defers a partial last line until it is completed', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    const second = v1Line({ ticket: '1002', position: '7002', sequence: 2 });
    const firstBytes = Buffer.byteLength(`${first}\n`, 'utf8');
    writeFile('events.jsonl', `${first}\n${second.slice(0, 40)}`);

    const partial = runtime.integration.scan();
    expect(partial.run.eventsRead).toBe(1);
    expect(partial.run.eventsApplied).toBe(1);
    expect(partial.run.eventsRejected).toBe(0);
    expect(positionQuantity('7002')).toBeUndefined();
    expect(queueRow('events.jsonl').last_offset).toBe(firstBytes);

    writeFile('events.jsonl', `${first}\n${second}\n`);
    const completed = runtime.integration.scan();
    expect(completed.run.eventsRead).toBe(1);
    expect(completed.run.eventsDuplicate).toBe(0);
    expect(completed.run.eventsApplied).toBe(1);
    expect(positionQuantity('7002')).toBe(1_000_000);
    expect(positionCount()).toBe(2);
  });

  it('never processes a partial first line and keeps the offset at zero', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    writeFile('events.jsonl', first.slice(0, 50));

    const partial = runtime.integration.scan();
    expect(partial.run.eventsRead).toBe(0);
    expect(partial.run.eventsApplied).toBe(0);
    expect(queueRow('events.jsonl')).toMatchObject({
      last_offset: 0,
      file_identity: null,
      status: 'pending',
    });

    writeFile('events.jsonl', `${first}\n`);
    const completed = runtime.integration.scan();
    expect(completed.run.eventsApplied).toBe(1);
    expect(positionQuantity('7001')).toBe(1_000_000);
  });

  it('replays safely when a crash loses the offset after the transaction commits', () => {
    const line = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    writeFile('events.jsonl', `${line}\n`);
    expect(runtime.integration.scan().run.eventsApplied).toBe(1);
    const committedOffset = queueRow('events.jsonl').last_offset;

    // Simulate a crash after the DB commit but before the offset write: the file identity
    // stays valid, but the offset and consumed-prefix digest are behind.
    runtime.db
      .prepare(
        `UPDATE integration_outbox_files
         SET last_offset = 0, processed_sha256 = ? WHERE file_name = 'events.jsonl'`,
      )
      .run(emptySha256());
    const replay = runtime.integration.scan();

    expect(replay.run.eventsDuplicate).toBe(1);
    expect(replay.run.eventsApplied).toBe(0);
    expect(positionCount()).toBe(1);
    expect(positionQuantity('7001')).toBe(1_000_000);
    expect(queueRow('events.jsonl').last_offset).toBe(committedOffset);
    expect(
      runtime.db
        .prepare('SELECT last_sequence FROM integration_producer_state WHERE producer_id = ?')
        .get(PRODUCER_ID),
    ).toEqual({ last_sequence: 1 });
  });

  it('does not advance the offset past a line whose transaction failed', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    const second = v1Line({ ticket: '1002', position: '7002', sequence: 2 });
    const secondEventId = (JSON.parse(second) as { event_id: string }).event_id;
    writeFile('events.jsonl', `${first}\n${second}\n`);

    runtime.db.exec(`
      CREATE TRIGGER fail_second_event BEFORE INSERT ON ea_events
      WHEN NEW.event_id = '${secondEventId}'
      BEGIN SELECT RAISE(ABORT, 'injected commit failure'); END;
    `);
    const failed = runtime.integration.scan();
    expect(failed.run.status).toBe('failed');
    expect(positionQuantity('7002')).toBeUndefined();
    expect(queueRow('events.jsonl').last_offset).toBe(Buffer.byteLength(`${first}\n`, 'utf8'));
    expect(
      runtime.db
        .prepare('SELECT COUNT(*) AS count FROM ea_events WHERE event_id = ?')
        .get(secondEventId),
    ).toEqual({ count: 0 });

    runtime.db.exec('DROP TRIGGER fail_second_event');
    const recovered = runtime.integration.scan();
    expect(recovered.run.eventsRead).toBe(1);
    expect(recovered.run.eventsDuplicate).toBe(0);
    expect(recovered.run.eventsApplied).toBe(1);
    expect(positionQuantity('7002')).toBe(1_000_000);
  });

  it('records and surfaces a producer sequence gap without rejecting the event', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 10 });
    const afterGap = v1Line({ ticket: '1002', position: '7002', sequence: 12 });
    writeFile('events.jsonl', `${first}\n${afterGap}\n`);

    const scan = runtime.integration.scan();
    expect(scan.run.status).toBe('completed');
    expect(scan.run.eventsApplied).toBe(2);
    expect(scan.run.eventsRejected).toBe(0);
    expect(scan.run.details?.sequenceDiagnostics).toMatchObject([
      {
        producerId: PRODUCER_ID,
        kind: 'gap',
        expectedSequence: 11,
        actualSequence: 12,
        missingCount: 1,
      },
    ]);
    expect(scan.status.sequenceDiagnostics).toMatchObject([
      { producerId: PRODUCER_ID, kind: 'gap', missingCount: 1 },
    ]);
    expect(
      runtime.db
        .prepare(
          `SELECT kind, expected_sequence, actual_sequence, missing_count
           FROM integration_sequence_diagnostics WHERE producer_id = ?`,
        )
        .all(PRODUCER_ID),
    ).toEqual([{ kind: 'gap', expected_sequence: 11, actual_sequence: 12, missing_count: 1 }]);
    expect(readFileSync(join(root, 'data', 'logs', 'integration.log'), 'utf8')).toContain(
      'PRODUCER_SEQUENCE_GAP',
    );
  });

  it('rejects an event whose producer does not match the outbox file producer', () => {
    const first = v1Line({ ticket: '1001', position: '7001', sequence: 1 });
    const foreign = v1Line({
      ticket: '1002',
      position: '7002',
      sequence: 2,
      producerId: 'rp-ea-ffffffff',
    });
    writeFile('events.jsonl', `${first}\n${foreign}\n`);

    const scan = runtime.integration.scan();
    expect(scan.run.eventsApplied).toBe(1);
    expect(scan.run.eventsRejected).toBe(1);
    expect(scan.run.status).toBe('partial');
    expect(positionQuantity('7002')).toBeUndefined();
    expect(queueRow('events.jsonl').status).toBe('error');
  });
});
