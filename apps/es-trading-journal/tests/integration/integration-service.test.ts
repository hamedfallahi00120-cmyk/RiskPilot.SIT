import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import { dealEvent, dealPayload, eventLine, positionPayload } from '../fixtures/mt5-events';

const migrationsDir = join(process.cwd(), 'data', 'migrations');

interface PositionRow {
  status: string;
  quantity_opened_micros: number;
  quantity_closed_micros: number;
  average_entry_price_micros: number | null;
  average_exit_price_micros: number | null;
  gross_pnl_micros: number | null;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  net_pnl_micros: number | null;
  initial_stop_price_micros: number | null;
  initial_risk_micros: number | null;
  source_revision: number;
}

describe('MT5 read-only integration service', () => {
  let root: string;
  let runtime: JournalRuntime;
  let outboxPath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-mt5-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
    const account = runtime.accounts.create({
      displayName: 'MT5 Live',
      accountAlias: 'MT5-USD',
      broker: 'BrokerName',
      server: 'DemoServer',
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
      server: 'DemoServer',
      accountAlias: 'My-MT5-Demo',
      accountId: account.id,
    });
    runtime.integration.saveInstrumentMapping({
      symbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });
    outboxPath = join(root, 'outbox');
    runtime.integration.configure({ outboxPath, isEnabled: true });
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function writeEvents(fileName: string, lines: string[]): void {
    writeFileSync(join(outboxPath, fileName), `${lines.join('\n')}\n`, 'utf8');
  }

  function position(externalId = '7001'): PositionRow {
    return runtime.db
      .prepare('SELECT * FROM positions WHERE external_position_id = ?')
      .get(externalId) as PositionRow;
  }

  it('ingests an entry, a partial close, and a final close with costs and swap', () => {
    const entry = dealEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      deal: dealPayload({
        ticket: '1001',
        orderTicket: '9001',
        positionTicket: '7001',
        side: 'buy',
        entry: 'in',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
        commissionMicros: 2_000_000,
        feeMicros: 1_000_000,
        profitMicros: 0,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
      position: positionPayload({
        stopLossPriceMicros: 5_990_000_000,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
    });
    const partial = dealEvent({
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      deal: dealPayload({
        ticket: '1002',
        orderTicket: '9002',
        positionTicket: '7001',
        side: 'sell',
        entry: 'out',
        volumeMicros: 400_000,
        priceMicros: 6_010_000_000,
        commissionMicros: 1_000_000,
        feeMicros: 0,
        profitMicros: 400_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
      position: positionPayload({
        status: 'partially_closed',
        volumeClosedMicros: 400_000,
        stopLossPriceMicros: 5_990_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    const final = dealEvent({
      occurredAtUtc: '2026-12-05T09:30:00.000Z',
      deal: dealPayload({
        ticket: '1003',
        orderTicket: '9003',
        positionTicket: '7001',
        side: 'sell',
        entry: 'out',
        volumeMicros: 600_000,
        priceMicros: 6_020_000_000,
        commissionMicros: 1_000_000,
        feeMicros: 0,
        swapMicros: -1_000_000,
        profitMicros: 1_200_000_000,
        occurredAtUtc: '2026-12-05T09:30:00.000Z',
      }),
      position: positionPayload({
        status: 'closed',
        volumeClosedMicros: 1_000_000,
        stopLossPriceMicros: 5_990_000_000,
        occurredAtUtc: '2026-12-05T09:30:00.000Z',
      }),
    });
    writeEvents('events.jsonl', [eventLine(entry), eventLine(partial), eventLine(final)]);

    const result = runtime.integration.scan();
    expect(result.run.status).toBe('completed');
    expect(result.run.eventsApplied).toBe(3);

    const row = position();
    expect(row.status).toBe('closed');
    expect(row.quantity_opened_micros).toBe(1_000_000);
    expect(row.quantity_closed_micros).toBe(1_000_000);
    expect(row.average_entry_price_micros).toBe(6_000_000_000);
    expect(row.average_exit_price_micros).toBe(6_016_000_000);
    expect(row.gross_pnl_micros).toBe(1_600_000_000);
    expect(row.commission_micros).toBe(4_000_000);
    expect(row.fee_micros).toBe(1_000_000);
    expect(row.swap_micros).toBe(-1_000_000);
    expect(row.net_pnl_micros).toBe(1_594_000_000);
    expect(row.initial_stop_price_micros).toBe(5_990_000_000);
    expect(row.initial_risk_micros).toBe(1_000_000_000);
  });

  it('does not double count a duplicate event or a repeated file scan', () => {
    const entry = dealEvent({
      deal: dealPayload({
        ticket: '1001',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
      }),
    });
    writeEvents('events.jsonl', [eventLine(entry), eventLine(entry)]);

    const first = runtime.integration.scan();
    expect(first.run.eventsRead).toBe(2);
    expect(first.run.eventsApplied).toBe(1);
    expect(first.run.eventsDuplicate).toBe(1);
    expect(position().quantity_opened_micros).toBe(1_000_000);

    const second = runtime.integration.scan();
    expect(second.run.eventsRead).toBe(0);
    expect(position().quantity_opened_micros).toBe(1_000_000);
  });

  it('recomputes deterministically when an exit arrives before its entry', () => {
    const exit = dealEvent({
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      deal: dealPayload({
        ticket: '1002',
        orderTicket: '9002',
        side: 'sell',
        entry: 'out',
        volumeMicros: 400_000,
        priceMicros: 6_010_000_000,
        profitMicros: 400_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    writeEvents('events.jsonl', [eventLine(exit)]);
    const first = runtime.integration.scan();
    expect(first.run.eventsApplied).toBe(1);
    expect(position().status).toBe('draft');
    expect(position().quantity_opened_micros).toBe(0);
    expect(position().quantity_closed_micros).toBe(0);

    const entry = dealEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      deal: dealPayload({
        ticket: '1001',
        orderTicket: '9001',
        side: 'buy',
        entry: 'in',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
      position: positionPayload({
        stopLossPriceMicros: 5_990_000_000,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
    });
    writeFileSync(join(outboxPath, 'events.jsonl'), `${eventLine(entry)}\n`, {
      flag: 'a',
    });
    const second = runtime.integration.scan();
    expect(second.run.eventsRead).toBe(1);
    expect(position().status).toBe('partially_closed');
    expect(position().quantity_opened_micros).toBe(1_000_000);
    expect(position().quantity_closed_micros).toBe(400_000);
    expect(position().gross_pnl_micros).toBe(400_000_000);
  });

  it('applies a corrected deal revision without double counting the original', () => {
    const entry = dealEvent({
      deal: dealPayload({
        ticket: '1001',
        side: 'buy',
        entry: 'in',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
      position: positionPayload({ stopLossPriceMicros: 5_990_000_000 }),
    });
    const exit = dealEvent({
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      deal: dealPayload({
        ticket: '1002',
        orderTicket: '9002',
        side: 'sell',
        entry: 'out',
        volumeMicros: 400_000,
        priceMicros: 6_010_000_000,
        profitMicros: 400_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    const correction = dealEvent({
      eventType: 'deal.corrected',
      revision: 1,
      supersedesEventId: exit.eventId,
      occurredAtUtc: '2026-12-05T09:05:00.000Z',
      deal: dealPayload({
        ticket: '1002',
        orderTicket: '9002',
        side: 'sell',
        entry: 'out',
        volumeMicros: 400_000,
        priceMicros: 6_021_000_000,
        profitMicros: 840_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    writeEvents('events.jsonl', [eventLine(entry), eventLine(exit)]);
    runtime.integration.scan();
    expect(position().gross_pnl_micros).toBe(400_000_000);

    writeFileSync(join(outboxPath, 'events.jsonl'), `${eventLine(correction)}\n`, {
      flag: 'a',
    });
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(1);
    expect(position().gross_pnl_micros).toBe(840_000_000);
    expect(position().quantity_closed_micros).toBe(400_000);
  });

  it('rejects an event that carries a credential-like field', () => {
    const wire = JSON.parse(eventLine(dealEvent())) as Record<string, unknown>;
    wire.password = 'super-secret';
    writeEvents('events.jsonl', [JSON.stringify(wire)]);
    const result = runtime.integration.scan();
    expect(result.run.eventsRejected).toBe(1);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM ea_events').get() as { count: number },
    ).toEqual({ count: 0 });
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number },
    ).toEqual({ count: 0 });
    const quarantined = JSON.parse(
      readFileSync(join(root, 'data', 'integration', 'quarantine', 'events.jsonl.0.json'), 'utf8'),
    ) as { payload: string | null };
    expect(quarantined.payload).toBeNull();
    expect(JSON.stringify(quarantined)).not.toContain('super-secret');
  });

  it('rejects an unmapped account without creating a position', () => {
    const event = dealEvent({
      account: {
        broker: 'BrokerName',
        server: 'DemoServer',
        accountAlias: 'Unknown-Account',
        currency: 'USD',
      },
    });
    writeEvents('events.jsonl', [eventLine(event)]);
    const result = runtime.integration.scan();
    expect(result.run.status).toBe('partial');
    expect(result.run.eventsRejected).toBe(1);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number },
    ).toEqual({ count: 0 });
    expect(result.status.unmappedAccounts[0]?.accountAlias).toBe('Unknown-Account');
  });

  it('blocks mapping the MT5 source to a futures instrument', () => {
    const futures = runtime.instruments
      .list()
      .find((instrument) => instrument.assetClass === 'futures');
    expect(futures).toBeDefined();
    expect(() =>
      runtime.integration.saveInstrumentMapping({
        symbol: futures!.symbol,
        assetClass: 'futures',
        instrumentId: futures!.id,
      }),
    ).toThrow(ServiceError);
  });

  it('stays disabled and keeps manual account access when the integration is off', () => {
    runtime.integration.configure({ outboxPath, isEnabled: false });
    const status = runtime.integration.status();
    expect(status.source?.isEnabled).toBe(false);
    expect(status.source?.status).toBe('disabled');
    expect(runtime.accounts.list().length).toBe(1);
    expect(runtime.instruments.list().some((instrument) => instrument.symbol === 'US500.i')).toBe(
      true,
    );
    expect(() => runtime.integration.scan()).toThrow(ServiceError);
  });
});
