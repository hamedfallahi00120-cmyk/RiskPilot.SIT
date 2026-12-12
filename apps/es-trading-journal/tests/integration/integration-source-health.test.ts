import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { v1EntryIn } from '../fixtures/mt5-contract-v1';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const FINGERPRINT = `mt5fp1_${'a'.repeat(43)}`;
const BROKER = 'BrokerName';
const SERVER = 'BrokerServer';

interface LineOptions {
  ticket: string;
  position: string;
  sequence: number;
  alias: string;
  fingerprint: string;
}

function eventLine(options: LineOptions): string {
  const wire = v1EntryIn();
  const account = wire.account as Record<string, unknown>;
  account.account_alias = options.alias;
  account.account_fingerprint = options.fingerprint;
  const deal = wire.deal as Record<string, unknown>;
  deal.ticket = options.ticket;
  deal.order_ticket = `9${options.ticket}`;
  deal.position_ticket = options.position;
  wire.event_id = `0193a6b2-7c4e-7d3a-9f10-${options.ticket.padStart(12, '0')}`;
  wire.idempotency_key = `mt5:1:${options.fingerprint}:${options.ticket}:0`;
  wire.producer_sequence = options.sequence;
  return JSON.stringify(wire);
}

describe('per-source integration health', () => {
  let root: string;
  let runtime: JournalRuntime;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-source-health-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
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
    runtime.integration.saveInstrumentMapping({
      broker: BROKER,
      server: SERVER,
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function createMappedAccount(alias: string, fingerprint: string, outboxName: string) {
    const account = runtime.accounts.create({
      displayName: alias,
      accountAlias: alias,
      broker: BROKER,
      server: SERVER,
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    runtime.integration.saveAccountMapping({
      broker: BROKER,
      server: SERVER,
      accountAlias: alias,
      accountFingerprint: fingerprint,
      accountId: account.id,
    });
    const outboxPath = join(root, outboxName);
    mkdirSync(outboxPath, { recursive: true });
    runtime.integration.configureAccountSource({
      accountId: account.id,
      outboxPath,
      isEnabled: true,
    });
    return { account, outboxPath };
  }

  function healthFor(accountId: string) {
    const source = runtime.integration
      .status()
      .accountSources.find((candidate) => candidate.accountId === accountId);
    if (!source) throw new Error('Account source view was not found.');
    return source.health;
  }

  it('moves from idle to sequence gap and reports unread bytes and quarantine', () => {
    const { account, outboxPath } = createMappedAccount('Account-A', FINGERPRINT, 'outbox-a');
    const content = [
      eventLine({
        ticket: '1001',
        position: '7001',
        sequence: 10,
        alias: 'Account-A',
        fingerprint: FINGERPRINT,
      }),
      eventLine({
        ticket: '1002',
        position: '7002',
        sequence: 12,
        alias: 'Account-A',
        fingerprint: FINGERPRINT,
      }),
      '{"not":"a complete event"',
    ].join('\n');
    writeFileSync(join(outboxPath, 'events.jsonl'), `${content}\n`, 'utf8');

    const before = healthFor(account.id);
    expect(before).toMatchObject({
      state: 'idle',
      unreadBytes: Buffer.byteLength(`${content}\n`, 'utf8'),
      sequenceGapCount: 0,
      quarantineCount: 0,
      outboxAvailable: true,
      accountDatabaseAvailable: true,
    });

    const scan = runtime.integration.scanAccountSource(account.id);
    expect(scan.run.eventsApplied).toBe(2);
    expect(scan.run.eventsRejected).toBe(1);

    const after = healthFor(account.id);
    expect(after.state).toBe('sequence_gap');
    expect(after.sequenceGapCount).toBe(1);
    expect(after.quarantineCount).toBe(1);
    expect(after.unreadBytes).toBe(0);
    expect(after.lastSuccessfulScanAtUtc).not.toBeNull();
    expect(after.lastEventAtUtc).toBe('2026-12-05T08:30:00.000Z');
    expect(after.lastError).not.toContain('mt5fp1_');

    const sourceId = runtime.integration
      .status()
      .accountSources.find((candidate) => candidate.accountId === account.id)!.sourceId;
    expect(
      runtime.db
        .prepare(
          'SELECT COUNT(*) AS count FROM integration_sequence_diagnostics WHERE source_id = ?',
        )
        .get(sourceId),
    ).toEqual({ count: 1 });
  });

  it('reports healthy after a clean scan and unavailable when the outbox disappears', () => {
    const { account, outboxPath } = createMappedAccount('Account-B', FINGERPRINT, 'outbox-b');
    writeFileSync(
      join(outboxPath, 'events.jsonl'),
      `${eventLine({
        ticket: '2001',
        position: '8001',
        sequence: 20,
        alias: 'Account-B',
        fingerprint: FINGERPRINT,
      })}\n`,
      'utf8',
    );

    runtime.integration.scanAccountSource(account.id);
    expect(healthFor(account.id)).toMatchObject({
      state: 'healthy',
      unreadBytes: 0,
      sequenceGapCount: 0,
      quarantineCount: 0,
      outboxAvailable: true,
      accountDatabaseAvailable: true,
    });

    rmSync(outboxPath, { recursive: true, force: true });
    const view = runtime.integration
      .status()
      .accountSources.find((candidate) => candidate.accountId === account.id)!;
    expect(view.health).toMatchObject({ state: 'unavailable', outboxAvailable: false });
    // Source status is independent from the health probe and the outbox path.
    expect(view.status).toBe('connected');
    expect(view.outboxPath).toBe(outboxPath);
  });

  it('sanitizes stored source errors before they reach the view', () => {
    const { account } = createMappedAccount('Account-C', FINGERPRINT, 'outbox-c');
    const initial = runtime.integration.status();
    const sourceId = initial.accountSources.find(
      (candidate) => candidate.accountId === account.id,
    )!.sourceId;
    runtime.db
      .prepare('UPDATE integration_sources SET last_error = ? WHERE id IN (?, ?)')
      .run(
        `login=12345678 password=hunter2 ${FINGERPRINT} account 987654321 salt=abc123`,
        sourceId,
        initial.source!.id,
      );

    const snapshot = runtime.integration.status();
    const view = snapshot.accountSources.find((candidate) => candidate.accountId === account.id)!;
    const serialized = JSON.stringify(view);
    expect(view.lastError).not.toContain('12345678');
    expect(view.lastError).not.toContain('hunter2');
    expect(view.lastError).not.toContain(FINGERPRINT);
    expect(view.health.lastError).toBe(view.lastError);
    expect(snapshot.source!.lastError).not.toContain(FINGERPRINT);
    expect(snapshot.source!.lastError).not.toContain('12345678');
    expect(serialized).not.toContain(FINGERPRINT);
  });
});
