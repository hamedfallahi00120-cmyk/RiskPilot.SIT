import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import {
  dealEvent,
  dealPayload,
  eventLine,
  orderEvent,
  orderPayload,
  positionEvent,
  positionPayload,
} from '../fixtures/mt5-events';
import { v1EntryIn, v1Rebate, v1ReversalClose, v1ReversalOpen } from '../fixtures/mt5-contract-v1';

const migrationsDir = join(process.cwd(), 'data', 'migrations');

interface PositionRow {
  id: string;
  is_demo: number;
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
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function writeEvents(fileName: string, lines: string[]): void {
    writeFileSync(join(outboxPath, fileName), `${lines.join('\n')}\n`, 'utf8');
  }

  interface RawWire {
    account?: Record<string, unknown> | null;
    deal?: Record<string, unknown> | null;
    position?: Record<string, unknown> | null;
  }

  // Rewrites the wire form of an event so a test can set raw MT5 cost signs directly.
  function rawLine(event: ReturnType<typeof dealEvent>, patch: (wire: RawWire) => void): string {
    const wire = JSON.parse(eventLine(event)) as RawWire;
    patch(wire);
    return JSON.stringify(wire);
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

  it('normalizes negative raw costs across multiple partial closes and computes net P/L once', () => {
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
        profitMicros: 400_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
      position: positionPayload({
        status: 'partially_closed',
        volumeClosedMicros: 400_000,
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
        profitMicros: 1_200_000_000,
        occurredAtUtc: '2026-12-05T09:30:00.000Z',
      }),
      position: positionPayload({
        status: 'closed',
        volumeClosedMicros: 1_000_000,
        occurredAtUtc: '2026-12-05T09:30:00.000Z',
      }),
    });
    const lines = [
      rawLine(entry, (wire) =>
        Object.assign(wire.deal!, { commission: '-2.0', fee: '-1.0', swap: '0.0' }),
      ),
      rawLine(partial, (wire) =>
        Object.assign(wire.deal!, { commission: '-1.0', fee: '0.0', swap: '0.0' }),
      ),
      rawLine(final, (wire) =>
        Object.assign(wire.deal!, { commission: '-1.0', fee: '0.0', swap: '-2.0' }),
      ),
    ];
    const firstWire = JSON.parse(lines[0]!) as { deal: { commission: string; fee: string } };
    expect(firstWire.deal.commission).toBe('-2.0');
    expect(firstWire.deal.fee).toBe('-1.0');
    writeEvents('events.jsonl', lines);

    const result = runtime.integration.scan();
    expect(result.run.status).toBe('completed');
    expect(result.run.eventsApplied).toBe(3);

    const row = position();
    expect(row.status).toBe('closed');
    expect(row.quantity_opened_micros).toBe(1_000_000);
    expect(row.quantity_closed_micros).toBe(1_000_000);
    expect(row.gross_pnl_micros).toBe(1_600_000_000);
    expect(row.commission_micros).toBe(4_000_000);
    expect(row.fee_micros).toBe(1_000_000);
    expect(row.swap_micros).toBe(-2_000_000);
    expect(row.net_pnl_micros).toBe(1_593_000_000);
  });

  it('keeps missing raw commission and fee unknown instead of zero', () => {
    const entry = dealEvent({
      deal: dealPayload({ ticket: '1001', volumeMicros: 1_000_000, priceMicros: 6_000_000_000 }),
      position: positionPayload({ stopLossPriceMicros: 5_990_000_000 }),
    });
    const line = rawLine(entry, (wire) => {
      delete wire.deal!.commission;
      delete wire.deal!.fee;
    });
    writeEvents('events.jsonl', [line]);

    const result = runtime.integration.scan();
    expect(result.run.status).toBe('completed');
    const row = position();
    expect(row.commission_micros).toBeNull();
    expect(row.fee_micros).toBeNull();
    expect(row.net_pnl_micros).toBeNull();
  });

  it('normalizes raw negative costs on a snapshot-only position', () => {
    const snapshot = positionEvent({
      eventType: 'position.closed',
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      position: positionPayload({
        status: 'closed',
        volumeInitialMicros: 1_000_000,
        volumeCurrentMicros: 0,
        volumeClosedMicros: 1_000_000,
        entryPriceMicros: 6_000_000_000,
        exitPriceMicros: 6_010_000_000,
        realizedPnlMicros: 500_000_000,
        stopLossPriceMicros: null,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    const line = rawLine(snapshot, (wire) =>
      Object.assign(wire.position!, {
        commission: '-2.0',
        fee: '-1.0',
        swap: '-0.5',
        realized_pnl: '500.0',
      }),
    );
    writeEvents('events.jsonl', [line]);

    const result = runtime.integration.scan();
    expect(result.run.status).toBe('completed');
    const row = position();
    expect(row.status).toBe('closed');
    expect(row.gross_pnl_micros).toBe(500_000_000);
    expect(row.commission_micros).toBe(2_000_000);
    expect(row.fee_micros).toBe(1_000_000);
    expect(row.swap_micros).toBe(-500_000);
    expect(row.net_pnl_micros).toBe(496_500_000);
  });

  it('reconciles deal-level and snapshot-level costs after the same normalization', () => {
    const entry = dealEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      deal: dealPayload({
        ticket: '1001',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
      position: positionPayload({
        stopLossPriceMicros: 5_990_000_000,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
    });
    const snapshot = positionEvent({
      eventType: 'position.modified',
      occurredAtUtc: '2026-12-05T08:35:00.000Z',
      position: positionPayload({
        status: 'open',
        volumeInitialMicros: 1_000_000,
        volumeCurrentMicros: 1_000_000,
        volumeClosedMicros: 0,
        entryPriceMicros: 6_000_000_000,
        occurredAtUtc: '2026-12-05T08:35:00.000Z',
      }),
    });
    const entryLine = rawLine(entry, (wire) =>
      Object.assign(wire.deal!, { commission: '-2.0', fee: '-1.0', swap: '0.0' }),
    );
    const snapshotLine = rawLine(snapshot, (wire) =>
      Object.assign(wire.position!, { commission: '-2.0', fee: '-1.0', swap: '0.0' }),
    );
    writeEvents('events.jsonl', [entryLine, snapshotLine]);

    const scan = runtime.integration.scan();
    expect(scan.run.status).toBe('completed');
    const result = runtime.integration.reconcile();
    expect(result.positionsWithIssues).toBe(0);
    expect(result.issues.join(' ')).not.toContain('Commission differs');
    expect(result.issues.join(' ')).not.toContain('Fee differs');
  });

  it('preserves signed commission and fee rebates and charges', () => {
    const entry = dealEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      deal: dealPayload({
        ticket: '1001',
        positionTicket: '7001',
        side: 'buy',
        entry: 'in',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
        profitMicros: 0,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
    });
    const close = dealEvent({
      occurredAtUtc: '2026-12-05T09:30:00.000Z',
      deal: dealPayload({
        ticket: '1002',
        positionTicket: '7001',
        side: 'sell',
        entry: 'out',
        volumeMicros: 1_000_000,
        priceMicros: 6_100_000_000,
        profitMicros: 10_000_000,
        occurredAtUtc: '2026-12-05T09:30:00.000Z',
      }),
    });
    writeEvents('events.jsonl', [
      rawLine(entry, (wire) =>
        Object.assign(wire.deal!, { commission: '0.5', fee: '0.0', swap: '0.0' }),
      ),
      rawLine(close, (wire) =>
        Object.assign(wire.deal!, { commission: '-0.25', fee: '0.1', swap: '0.0' }),
      ),
    ]);

    const result = runtime.integration.scan();
    expect(result.run.eventsRejected).toBe(0);
    expect(result.run.eventsApplied).toBe(2);
    const row = position('7001');
    expect(row.commission_micros).toBe(-250_000);
    expect(row.fee_micros).toBe(-100_000);
    expect(row.gross_pnl_micros).toBe(10_000_000);
    expect(row.net_pnl_micros).toBe(10_350_000);
    expect(
      runtime.db
        .prepare(
          'SELECT external_deal_id, commission_micros, fee_micros FROM deals ORDER BY external_deal_id',
        )
        .all(),
    ).toEqual([
      { external_deal_id: '1001', commission_micros: -500_000, fee_micros: 0 },
      { external_deal_id: '1002', commission_micros: 250_000, fee_micros: -100_000 },
    ]);
  });

  it('ingests demo-account events and excludes them from default analytics', () => {
    const demoAccount = runtime.accounts.create({
      displayName: 'MT5 Demo',
      accountAlias: 'MT5-Demo',
      broker: 'BrokerName',
      server: 'BrokerServer',
      platform: 'MetaTrader5',
      environment: 'demo',
      baseCurrency: 'USD',
    });
    runtime.db.prepare('UPDATE trading_accounts SET is_demo = 1 WHERE id = ?').run(demoAccount.id);
    runtime.integration.saveAccountMapping({
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Demo',
      accountId: demoAccount.id,
    });

    const entry = dealEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      deal: dealPayload({
        ticket: '2001',
        positionTicket: '7101',
        side: 'buy',
        entry: 'in',
        volumeMicros: 1_000_000,
        priceMicros: 6_000_000_000,
        commissionMicros: 2_000_000,
        feeMicros: 1_000_000,
        profitMicros: 0,
        occurredAtUtc: '2026-12-05T08:30:00.000Z',
      }),
    });
    const close = dealEvent({
      occurredAtUtc: '2026-12-05T09:30:00.000Z',
      deal: dealPayload({
        ticket: '2002',
        positionTicket: '7101',
        side: 'sell',
        entry: 'out',
        volumeMicros: 1_000_000,
        priceMicros: 6_100_000_000,
        commissionMicros: 1_000_000,
        feeMicros: 0,
        profitMicros: 10_000_000,
        occurredAtUtc: '2026-12-05T09:30:00.000Z',
      }),
    });
    const demoLine = (event: ReturnType<typeof dealEvent>) =>
      rawLine(event, (wire) => {
        (wire.account as Record<string, unknown>).account_alias = 'RiskPilot-Demo';
      });
    writeEvents('events.jsonl', [demoLine(entry), demoLine(close)]);

    const result = runtime.integration.scan();
    expect(result.run.eventsRejected).toBe(0);
    expect(result.run.eventsApplied).toBe(2);
    const row = position('7101');
    expect(row.is_demo).toBe(1);
    expect(row.status).toBe('closed');
    expect(row.net_pnl_micros).toBe(6_000_000);
    expect(
      runtime.db
        .prepare('SELECT is_demo FROM trading_days WHERE account_id = ?')
        .get(demoAccount.id),
    ).toEqual({ is_demo: 1 });
    expect(
      runtime.db.prepare('SELECT is_demo FROM setups WHERE account_id = ?').get(demoAccount.id),
    ).toEqual({ is_demo: 1 });

    const excluded = runtime.analytics.report({});
    expect(excluded.demoIncluded).toBe(false);
    expect(excluded.datasets.reduce((total, dataset) => total + dataset.n, 0)).toBe(0);
    const only = runtime.analytics.report({ filter: { demo: 'only' } });
    expect(only.demoIncluded).toBe(true);
    expect(only.datasets.reduce((total, dataset) => total + dataset.n, 0)).toBe(1);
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

  it('runs an explicit historical backfill scan and records the run mode', () => {
    writeEvents('history.jsonl', [eventLine(dealEvent())]);
    const result = runtime.integration.backfill();
    expect(result.run.mode).toBe('backfill');
    expect(result.run.status).toBe('completed');
    expect(result.run.eventsApplied).toBe(1);
    expect(position().status).toBe('open');
  });

  it('reports the last successful import after a completed scan', () => {
    expect(runtime.integration.status().lastSuccessfulImportAtUtc).toBeNull();
    writeEvents('events.jsonl', [eventLine(dealEvent())]);
    const result = runtime.integration.scan();
    expect(result.run.status).toBe('completed');
    expect(runtime.integration.status().lastSuccessfulImportAtUtc).not.toBeNull();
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

  it('flags a position snapshot that reports more closed volume than its deal history', () => {
    const entry = dealEvent();
    const closedSnapshot = positionEvent({
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      position: positionPayload({
        status: 'closed',
        volumeCurrentMicros: 0,
        volumeClosedMicros: 100_000,
        exitPriceMicros: 6_010_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    writeEvents('events.jsonl', [eventLine(entry), eventLine(closedSnapshot)]);
    runtime.integration.scan();
    const result = runtime.integration.reconcile();
    expect(result.positionsWithIssues).toBe(1);
    expect(result.issues.join(' ')).toContain('a close deal may be missing');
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

  it('stores an order lifecycle event with its source state and revision', () => {
    writeEvents('orders.jsonl', [
      eventLine(dealEvent()),
      eventLine(
        orderEvent({
          eventType: 'order.updated',
          revision: 2,
          order: orderPayload({
            sourceState: 'FILLED',
            status: 'filled',
            stopLossPriceMicros: 5_990_000_000,
          }),
        }),
      ),
    ]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(2);
    const order = runtime.db
      .prepare('SELECT * FROM orders WHERE external_order_id = ?')
      .get('9001') as {
      source_state: string;
      source_revision: number;
      status: string;
      stop_price_micros: number | null;
    };
    expect(order.source_state).toBe('FILLED');
    expect(order.source_revision).toBe(2);
    expect(order.status).toBe('filled');
    expect(order.stop_price_micros).toBeNull();
  });

  it('rejects a stop-limit order until separate trigger and limit prices are contracted', () => {
    writeEvents('orders.jsonl', [
      eventLine(dealEvent()),
      eventLine(
        orderEvent({
          eventType: 'order.created',
          order: orderPayload({ orderType: 'stop_limit', sourceState: 'PLACED' }),
        }),
      ),
    ]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(1);
    expect(result.run.eventsRejected).toBe(1);
    const processing = runtime.db
      .prepare(
        `SELECT p.status, p.last_error FROM ea_event_processing p
         JOIN ea_events e ON e.id = p.event_id
         WHERE e.event_type = 'order.created'`,
      )
      .get() as { status: string; last_error: string };
    expect(processing.status).toBe('rejected');
    expect(processing.last_error).toContain('UNSUPPORTED_ORDER_TYPE');
  });

  it('tracks consecutive failures and recovers after a successful scan', () => {
    rmSync(outboxPath, { recursive: true, force: true });
    writeFileSync(outboxPath, 'not a directory', 'utf8');
    const failed = runtime.integration.scan();
    expect(failed.run.status).toBe('failed');
    expect(runtime.integration.status().source?.consecutiveFailures).toBe(1);
    expect(runtime.integration.status().source?.status).toBe('error');

    rmSync(outboxPath, { force: true });
    mkdirSync(outboxPath);
    const recovered = runtime.integration.scan();
    expect(recovered.run.status).toBe('completed');
    expect(runtime.integration.status().source?.consecutiveFailures).toBe(0);
    expect(runtime.integration.status().source?.status).toBe('connected');
  });

  it('keeps manual journaling usable when the integration is disabled and its outbox is gone', () => {
    runtime.integration.setEnabled(false);
    rmSync(outboxPath, { recursive: true, force: true });
    const es = runtime.instruments
      .list()
      .find((instrument) => instrument.symbol === 'ES' && instrument.assetClass === 'futures');
    if (!es) throw new Error('The seeded ES instrument is missing.');
    const leg = (executionType: 'entry' | 'exit', side: 'buy' | 'sell', price: number) => ({
      executionType,
      side,
      quantityMicros: 1_000_000,
      priceMicros: price,
      occurredAtUtc: '2026-12-05T14:10:00.000Z',
      commissionMicros: null,
      feeMicros: null,
      externalOrderId: null,
      externalDealId: null,
      notes: null,
    });
    const trade = runtime.trades.create({
      tradingDate: '2026-12-05',
      sessionName: 'New York Open',
      accountId: null,
      instrumentId: es.id,
      side: 'long',
      setupTypeId: null,
      entryLocation: 'Daily VWAP',
      contextQuality: 'high',
      marketCondition: 'Trend',
      thesisText: null,
      invalidationText: null,
      initialStopPriceMicros: 5_998_000_000,
      plannedEntryPriceMicros: null,
      plannedStopPriceMicros: null,
      externalPositionId: null,
      commissionMicros: 0,
      feeMicros: 0,
      swapMicros: null,
      legs: [leg('entry', 'buy', 6_000_000_000), leg('exit', 'sell', 6_001_000_000)],
      context: null,
      review: null,
    });
    expect(runtime.trades.get(trade.id).id).toBe(trade.id);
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
    const sourceId = result.status.source!.id;
    const quarantined = JSON.parse(
      readFileSync(
        join(root, 'data', 'integration', 'quarantine', sourceId, 'events.jsonl.0.json'),
        'utf8',
      ),
    ) as { payload: string | null };
    expect(quarantined.payload).toBeNull();
    expect(JSON.stringify(quarantined)).not.toContain('super-secret');
  });

  it('rejects credential-like text in a free-text field', () => {
    const event = dealEvent({ deal: dealPayload({ comment: 'password=hunter2' }) });
    writeEvents('events.jsonl', [eventLine(event)]);
    const result = runtime.integration.scan();
    expect(result.run.eventsRejected).toBe(1);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM ea_events').get() as { count: number },
    ).toEqual({ count: 0 });
    const sourceId = result.status.source!.id;
    const quarantined = JSON.parse(
      readFileSync(
        join(root, 'data', 'integration', 'quarantine', sourceId, 'events.jsonl.0.json'),
        'utf8',
      ),
    ) as { payload: string | null };
    expect(quarantined.payload).toBeNull();
    expect(JSON.stringify(quarantined)).not.toContain('hunter2');
  });

  it.each(['login', 'account_number', 'investor_password', 'server_password', 'token', 'salt'])(
    'rejects an event that carries a %s field',
    (field) => {
      const wire = JSON.parse(eventLine(dealEvent())) as Record<string, unknown>;
      wire[field] = 'secret-value-123';
      writeEvents('events.jsonl', [JSON.stringify(wire)]);
      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(1);
      expect(
        runtime.db.prepare('SELECT COUNT(*) AS count FROM ea_events').get() as { count: number },
      ).toEqual({ count: 0 });
      const sourceId = result.status.source!.id;
      const quarantined = JSON.parse(
        readFileSync(
          join(root, 'data', 'integration', 'quarantine', sourceId, 'events.jsonl.0.json'),
          'utf8',
        ),
      ) as { payload: string | null };
      expect(quarantined.payload).toBeNull();
      expect(JSON.stringify(quarantined)).not.toContain('secret-value-123');
    },
  );

  it.each([
    'investor_password=hunter2',
    'server_password=hunter2',
    'login=12345678',
    'account_number=98765432',
    'salt=abc123',
  ])('rejects credential-like text in a free-text field (%s)', (comment) => {
    const event = dealEvent({ deal: dealPayload({ comment }) });
    writeEvents('events.jsonl', [eventLine(event)]);
    const result = runtime.integration.scan();
    expect(result.run.eventsRejected).toBe(1);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM ea_events').get() as { count: number },
    ).toEqual({ count: 0 });
    const sourceId = result.status.source!.id;
    const quarantined = JSON.parse(
      readFileSync(
        join(root, 'data', 'integration', 'quarantine', sourceId, 'events.jsonl.0.json'),
        'utf8',
      ),
    ) as { payload: string | null };
    expect(quarantined.payload).toBeNull();
    expect(JSON.stringify(quarantined)).not.toContain(comment);
  });

  it('rejects an unmapped account without creating a position', () => {
    const event = dealEvent({
      account: {
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'Unknown-Account',
        accountFingerprint: null,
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

  describe('account fingerprint identity', () => {
    const fingerprint = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';

    function liveAccount() {
      const account = runtime.accounts.list().find((row) => row.accountAlias === 'MT5-USD');
      if (!account) throw new Error('Expected the fixture account.');
      return account;
    }

    function lastProcessingError(): string {
      const row = runtime.db
        .prepare('SELECT last_error FROM ea_event_processing ORDER BY rowid DESC LIMIT 1')
        .get() as { last_error: string | null };
      return row.last_error ?? '';
    }

    it('resolves a known fingerprint to exactly one account and survives an alias rename', () => {
      const account = liveAccount();
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const renamed = runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'Renamed-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const bound = renamed.accountMappings.filter(
        (mapping) => mapping.accountFingerprint === fingerprint,
      );
      expect(bound).toHaveLength(1);
      expect(bound[0]).toMatchObject({
        accountAlias: 'Renamed-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });

      writeEvents('events.jsonl', [JSON.stringify(v1EntryIn())]);
      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(0);
      expect(result.run.eventsApplied).toBe(1);
      const position = runtime.db
        .prepare('SELECT account_id FROM positions WHERE external_position_id = ?')
        .get('7001') as { account_id: string };
      expect(position.account_id).toBe(account.id);
    });

    it('applies decomposed reversal close/open parts with distinct identities and exact economics', () => {
      const account = liveAccount();
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });

      writeEvents('events.jsonl', [
        JSON.stringify(v1EntryIn()),
        JSON.stringify(v1ReversalClose()),
        JSON.stringify(v1ReversalOpen()),
      ]);
      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(0);
      expect(result.run.eventsApplied).toBe(3);

      const closed = position('7001');
      expect(closed.status).toBe('closed');
      expect(closed.quantity_opened_micros).toBe(1_000_000);
      expect(closed.quantity_closed_micros).toBe(1_000_000);
      expect(closed.gross_pnl_micros).toBe(150_000_000);
      expect(closed.commission_micros).toBe(4_000_000);
      expect(closed.fee_micros).toBe(2_000_000);
      expect(closed.net_pnl_micros).toBe(144_000_000);

      const opened = position('7002');
      expect(opened.status).toBe('open');
      expect(opened.quantity_opened_micros).toBe(500_000);
      expect(opened.quantity_closed_micros).toBe(0);
      expect(opened.commission_micros).toBe(1_000_000);
      expect(opened.fee_micros).toBe(500_000);
      expect(opened.net_pnl_micros).toBeNull();

      expect(
        runtime.db
          .prepare(
            `SELECT external_deal_id, position_id, commission_micros, fee_micros,
                    realized_pnl_micros
             FROM deals WHERE external_deal_id IN ('2001:c', '2001:o')
             ORDER BY external_deal_id`,
          )
          .all(),
      ).toEqual([
        {
          external_deal_id: '2001:c',
          position_id: closed.id,
          commission_micros: 2_000_000,
          fee_micros: 1_000_000,
          realized_pnl_micros: 150_000_000,
        },
        {
          external_deal_id: '2001:o',
          position_id: opened.id,
          commission_micros: 1_000_000,
          fee_micros: 500_000,
          realized_pnl_micros: 0,
        },
      ]);
    });

    it('persists a v1 positive wire rebate as a negative internal cost', () => {
      const account = liveAccount();
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const rebate = v1Rebate();
      (rebate.deal as Record<string, unknown>).position_ticket = '7001';
      writeEvents('events.jsonl', [JSON.stringify(v1EntryIn()), JSON.stringify(rebate)]);

      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(0);
      expect(result.run.eventsApplied).toBe(2);
      const row = position('7001');
      expect(row.status).toBe('closed');
      expect(row.gross_pnl_micros).toBe(100_000_000);
      expect(row.commission_micros).toBe(1_500_000);
      expect(row.fee_micros).toBe(1_000_000);
      expect(row.net_pnl_micros).toBe(97_500_000);
      expect(
        runtime.db
          .prepare('SELECT commission_micros FROM deals WHERE external_deal_id = ?')
          .get('3001'),
      ).toEqual({ commission_micros: -500_000 });
    });

    it('rejects a v1 demo account-kind event mapped to a real account', () => {
      const account = liveAccount();
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const demoEvent = v1EntryIn();
      (demoEvent.account as Record<string, unknown>).account_kind = 'demo';
      writeEvents('events.jsonl', [JSON.stringify(demoEvent)]);

      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(1);
      expect(result.run.eventsApplied).toBe(0);
      expect(lastProcessingError()).toContain('DEMO_SOURCE_TO_REAL_DESTINATION');
      expect(
        runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number },
      ).toEqual({ count: 0 });
    });

    it('imports a v1 demo account-kind event into a demo account and marks demo records', () => {
      const demoAccount = runtime.accounts.create({
        displayName: 'MT5 Demo Fingerprint',
        accountAlias: 'MT5-Demo-Fingerprint',
        broker: 'BrokerName',
        server: 'BrokerServer',
        platform: 'MetaTrader5',
        environment: 'demo',
        baseCurrency: 'USD',
        isDemo: true,
      });
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: demoAccount.id,
      });
      const demoEvent = v1EntryIn();
      (demoEvent.account as Record<string, unknown>).account_kind = 'demo';
      writeEvents('events.jsonl', [JSON.stringify(demoEvent)]);

      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(0);
      expect(result.run.eventsApplied).toBe(1);
      expect(position('7001').is_demo).toBe(1);
      expect(
        runtime.db
          .prepare('SELECT is_demo FROM trading_days WHERE account_id = ?')
          .get(demoAccount.id),
      ).toEqual({ is_demo: 1 });
      expect(
        runtime.db.prepare('SELECT is_demo FROM setups WHERE account_id = ?').get(demoAccount.id),
      ).toEqual({ is_demo: 1 });
    });

    it('fails closed when a fingerprint is unknown instead of falling back to the alias', () => {
      const account = liveAccount();
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const wire = v1EntryIn();
      (wire.account as Record<string, unknown>).account_fingerprint = `mt5fp1_${'A'.repeat(43)}`;
      writeEvents('events.jsonl', [JSON.stringify(wire)]);
      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(1);
      expect(result.run.eventsApplied).toBe(0);
      expect(
        runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number },
      ).toEqual({ count: 0 });
      expect(lastProcessingError()).toContain('UNMAPPED_ACCOUNT');
    });

    it('quarantines an ambiguous legacy alias instead of guessing an account', () => {
      const primary = liveAccount();
      const secondary = runtime.accounts.create({
        displayName: 'MT5 Second',
        accountAlias: 'MT5-USD-2',
        broker: 'BrokerName',
        server: 'BrokerServer',
        platform: 'MetaTrader5',
        environment: 'live',
        baseCurrency: 'USD',
      });
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'Ambiguous-Account',
        accountId: primary.id,
      });
      runtime.integration.saveAccountMapping({
        broker: 'AnotherBroker',
        server: 'AnotherServer',
        accountAlias: 'Ambiguous-Account',
        accountId: secondary.id,
      });
      const event = dealEvent({
        account: {
          broker: 'RenamedBroker',
          server: 'RenamedServer',
          accountAlias: 'Ambiguous-Account',
          accountFingerprint: null,
          currency: 'USD',
        },
      });
      writeEvents('events.jsonl', [eventLine(event)]);
      const result = runtime.integration.scan();
      expect(result.run.eventsRejected).toBe(1);
      expect(
        runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number },
      ).toEqual({ count: 0 });
      expect(lastProcessingError()).toContain('AMBIGUOUS_LEGACY_ACCOUNT');
    });

    it('keeps one mapping per fingerprint and rejects a duplicate row', () => {
      const account = liveAccount();
      const first = runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const second = runtime.integration.saveAccountMapping({
        broker: 'OtherBroker',
        server: 'OtherServer',
        accountAlias: 'Renamed-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const firstMapping = first.accountMappings.find(
        (mapping) => mapping.accountFingerprint === fingerprint,
      );
      const secondMapping = second.accountMappings.find(
        (mapping) => mapping.accountFingerprint === fingerprint,
      );
      expect(secondMapping?.id).toBe(firstMapping?.id);
      expect(
        second.accountMappings.filter((mapping) => mapping.accountFingerprint === fingerprint),
      ).toHaveLength(1);

      expect(() =>
        runtime.db
          .prepare(
            `INSERT INTO integration_account_maps
              (id, source_id, broker, server, account_alias, account_fingerprint, account_id)
             VALUES ('duplicate-id', ?, 'ThirdBroker', 'ThirdServer', 'Third-Alias', ?, ?)`,
          )
          .run(second.source!.id, fingerprint, account.id),
      ).toThrow();
    });

    it('stores the fingerprint without storing or logging a raw login', () => {
      const account = liveAccount();
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias: 'RiskPilot-Account',
        accountFingerprint: fingerprint,
        accountId: account.id,
      });
      const columns = runtime.db.prepare('PRAGMA table_info(integration_account_maps)').all() as {
        name: string;
      }[];
      expect(columns.map((column) => column.name)).not.toContain('login');

      writeEvents('events.jsonl', [JSON.stringify(v1EntryIn())]);
      expect(runtime.integration.scan().run.eventsApplied).toBe(1);
      const row = runtime.db
        .prepare('SELECT account_fingerprint, raw_payload_json FROM ea_events LIMIT 1')
        .get() as { account_fingerprint: string; raw_payload_json: string };
      expect(row.account_fingerprint).toBe(fingerprint);
      expect(row.raw_payload_json).not.toContain('login');
    });

    it('rejects a malformed fingerprint at the service boundary', () => {
      const account = liveAccount();
      expect(() =>
        runtime.integration.saveAccountMapping({
          broker: 'BrokerName',
          server: 'BrokerServer',
          accountAlias: 'RiskPilot-Account',
          accountFingerprint: 'mt5fp1_short',
          accountId: account.id,
        }),
      ).toThrow(ServiceError);
    });
  });

  describe('strict account environment matching', () => {
    const REAL_DESTINATION_FINGERPRINT = `mt5fp1_${'r'.repeat(43)}`;
    const DEMO_DESTINATION_FINGERPRINT = `mt5fp1_${'d'.repeat(43)}`;
    const CONTRADICTORY_DESTINATION_FINGERPRINT = `mt5fp1_${'c'.repeat(43)}`;

    function realDestination() {
      const account = runtime.accounts.list().find((row) => row.accountAlias === 'MT5-USD');
      if (!account) throw new Error('Expected the fixture account.');
      return account;
    }

    function createDestination(input: {
      accountAlias: string;
      environment: 'live' | 'demo';
      isDemo: boolean;
    }) {
      return runtime.accounts.create({
        displayName: input.accountAlias,
        accountAlias: input.accountAlias,
        broker: 'BrokerName',
        server: 'BrokerServer',
        platform: 'MetaTrader5',
        environment: input.environment,
        baseCurrency: 'USD',
        isDemo: input.isDemo,
      });
    }

    function mapDestination(accountId: string, accountAlias: string, fingerprint: string) {
      runtime.integration.saveAccountMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        accountAlias,
        accountFingerprint: fingerprint,
        accountId,
      });
    }

    function v1EventFor(input: {
      accountKind: 'real' | 'demo' | 'contest' | 'unknown';
      fingerprint: string;
      ticket: string;
      sequence: number;
    }): string {
      const wire = v1EntryIn();
      const account = wire.account as Record<string, unknown>;
      account.account_kind = input.accountKind;
      account.account_fingerprint = input.fingerprint;
      const deal = wire.deal as Record<string, unknown>;
      deal.ticket = input.ticket;
      deal.order_ticket = `9${input.ticket}`;
      deal.position_ticket = `7${input.ticket}`;
      wire.event_id = `0193a6b2-7c4e-7d3a-9f10-${input.sequence.toString().padStart(12, '0')}`;
      wire.producer_sequence = input.sequence;
      wire.idempotency_key = `mt5:1:${input.fingerprint}:${input.ticket}:0`;
      return JSON.stringify(wire);
    }

    it('accepts exact real-to-real and demo-to-demo imports and rejects every other combination', () => {
      const realAccount = realDestination();
      const demoAccount = createDestination({
        accountAlias: 'Matrix-Demo',
        environment: 'demo',
        isDemo: true,
      });
      const contradictoryAccount = createDestination({
        accountAlias: 'Matrix-Contradictory',
        environment: 'live',
        isDemo: true,
      });

      mapDestination(realAccount.id, 'Matrix-Real', REAL_DESTINATION_FINGERPRINT);
      mapDestination(demoAccount.id, 'Matrix-Demo', DEMO_DESTINATION_FINGERPRINT);
      mapDestination(
        contradictoryAccount.id,
        'Matrix-Contradictory',
        CONTRADICTORY_DESTINATION_FINGERPRINT,
      );

      const cases: Array<{
        ticket: string;
        kind: 'real' | 'demo' | 'contest' | 'unknown';
        fingerprint: string;
        expected: { status: 'reconciled' } | { status: 'rejected'; code: string };
      }> = [
        {
          ticket: '7201',
          kind: 'real',
          fingerprint: REAL_DESTINATION_FINGERPRINT,
          expected: { status: 'reconciled' },
        },
        {
          ticket: '7202',
          kind: 'demo',
          fingerprint: DEMO_DESTINATION_FINGERPRINT,
          expected: { status: 'reconciled' },
        },
        {
          ticket: '7203',
          kind: 'real',
          fingerprint: DEMO_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'REAL_SOURCE_TO_DEMO_DESTINATION' },
        },
        {
          ticket: '7204',
          kind: 'demo',
          fingerprint: REAL_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'DEMO_SOURCE_TO_REAL_DESTINATION' },
        },
        {
          ticket: '7205',
          kind: 'contest',
          fingerprint: REAL_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'CONTEST_ACCOUNT_REJECTED' },
        },
        {
          ticket: '7206',
          kind: 'contest',
          fingerprint: DEMO_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'CONTEST_ACCOUNT_REJECTED' },
        },
        {
          ticket: '7207',
          kind: 'unknown',
          fingerprint: REAL_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'UNKNOWN_ACCOUNT_REJECTED' },
        },
        {
          ticket: '7208',
          kind: 'unknown',
          fingerprint: DEMO_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'UNKNOWN_ACCOUNT_REJECTED' },
        },
        {
          ticket: '7209',
          kind: 'real',
          fingerprint: CONTRADICTORY_DESTINATION_FINGERPRINT,
          expected: { status: 'rejected', code: 'ACCOUNT_ENVIRONMENT_CONTRADICTION' },
        },
      ];

      writeEvents(
        'matrix.jsonl',
        cases.map((entry, index) =>
          v1EventFor({
            accountKind: entry.kind,
            fingerprint: entry.fingerprint,
            ticket: entry.ticket,
            sequence: 2100 + index,
          }),
        ),
      );

      const result = runtime.integration.scan();
      expect(result.run.eventsApplied).toBe(2);
      expect(result.run.eventsRejected).toBe(7);

      const processing = runtime.db
        .prepare(
          `SELECT e.external_id AS externalId, p.status, p.last_error AS lastError
           FROM ea_events e JOIN ea_event_processing p ON p.event_id = e.id
           ORDER BY e.external_id`,
        )
        .all() as Array<{ externalId: string; status: string; lastError: string | null }>;
      expect(processing).toHaveLength(cases.length);

      for (const entry of cases) {
        const row = processing.find((candidate) => candidate.externalId === entry.ticket);
        expect(row, `missing processing row for ${entry.ticket}`).toBeDefined();
        expect(row?.status).toBe(entry.expected.status);
        if (entry.expected.status === 'rejected') {
          expect(row?.lastError).toContain(entry.expected.code);
          expect(row?.lastError).not.toContain(entry.fingerprint);
        }
      }

      const importedPositions = runtime.db
        .prepare(
          `SELECT external_position_id AS externalId, is_demo AS isDemo
           FROM positions ORDER BY external_position_id`,
        )
        .all() as Array<{ externalId: string; isDemo: number }>;
      expect(importedPositions).toEqual([
        { externalId: '77201', isDemo: 0 },
        { externalId: '77202', isDemo: 1 },
      ]);

      const rejectedDeals = runtime.db
        .prepare(
          `SELECT external_deal_id AS externalId FROM deals
           WHERE external_deal_id IN ('7203','7204','7205','7206','7207','7208','7209')`,
        )
        .all();
      expect(rejectedDeals).toEqual([]);
    });
  });

  it('keeps identical MT5 tickets independent per account and fails closed on a cross-account reference', () => {
    const primary = runtime.accounts.list().find((row) => row.accountAlias === 'MT5-USD');
    if (!primary) throw new Error('Expected the fixture account.');
    const secondary = runtime.accounts.create({
      displayName: 'MT5 Second',
      accountAlias: 'MT5-USD-2',
      broker: 'BrokerName2',
      server: 'BrokerServer2',
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    runtime.integration.saveAccountMapping({
      broker: 'BrokerName2',
      server: 'BrokerServer2',
      accountAlias: 'RiskPilot-Account-2',
      accountId: secondary.id,
    });
    const instrument = runtime.instruments
      .list()
      .find((row) => row.symbol === 'US500.i' && row.marketVenue === 'MT5');
    if (!instrument) throw new Error('Expected the fixture instrument.');
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerName2',
      server: 'BrokerServer2',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });

    const accountA = {
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Account',
      accountFingerprint: null,
      currency: 'USD',
    };
    const accountB = {
      broker: 'BrokerName2',
      server: 'BrokerServer2',
      accountAlias: 'RiskPilot-Account-2',
      accountFingerprint: null,
      currency: 'USD',
    };

    const entryA = dealEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      account: accountA,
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
      position: positionPayload({ occurredAtUtc: '2026-12-05T08:30:00.000Z' }),
    });
    const exitA = dealEvent({
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      account: accountA,
      deal: dealPayload({
        ticket: '1002',
        orderTicket: '9002',
        positionTicket: '7001',
        side: 'sell',
        entry: 'out',
        volumeMicros: 1_000_000,
        priceMicros: 6_010_000_000,
        commissionMicros: 1_000_000,
        feeMicros: 0,
        profitMicros: 1_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
      position: positionPayload({
        status: 'closed',
        volumeClosedMicros: 1_000_000,
        occurredAtUtc: '2026-12-05T09:00:00.000Z',
      }),
    });
    const entryB = dealEvent({
      occurredAtUtc: '2026-12-05T08:31:00.000Z',
      account: accountB,
      deal: dealPayload({
        ticket: '1001',
        orderTicket: '9001',
        positionTicket: '7001',
        side: 'buy',
        entry: 'in',
        volumeMicros: 2_000_000,
        priceMicros: 6_100_000_000,
        commissionMicros: 4_000_000,
        feeMicros: 2_000_000,
        profitMicros: 0,
        occurredAtUtc: '2026-12-05T08:31:00.000Z',
      }),
      position: positionPayload({
        volumeInitialMicros: 2_000_000,
        volumeCurrentMicros: 2_000_000,
        entryPriceMicros: 6_100_000_000,
        occurredAtUtc: '2026-12-05T08:31:00.000Z',
      }),
    });
    const exitB = dealEvent({
      occurredAtUtc: '2026-12-05T09:01:00.000Z',
      account: accountB,
      deal: dealPayload({
        ticket: '1002',
        orderTicket: '9002',
        positionTicket: '7001',
        side: 'sell',
        entry: 'out',
        volumeMicros: 2_000_000,
        priceMicros: 6_120_000_000,
        commissionMicros: 2_000_000,
        feeMicros: 0,
        profitMicros: 4_000_000,
        occurredAtUtc: '2026-12-05T09:01:00.000Z',
      }),
      position: positionPayload({
        status: 'closed',
        volumeInitialMicros: 2_000_000,
        volumeClosedMicros: 2_000_000,
        entryPriceMicros: 6_100_000_000,
        exitPriceMicros: 6_120_000_000,
        occurredAtUtc: '2026-12-05T09:01:00.000Z',
      }),
    });
    const orderA = orderEvent({
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
      account: accountA,
      order: orderPayload({ ticket: '9001', positionTicket: '7001' }),
    });
    const orderB = orderEvent({
      occurredAtUtc: '2026-12-05T08:31:00.000Z',
      account: accountB,
      order: orderPayload({ ticket: '9001', positionTicket: '7001' }),
    });

    const lines = [entryA, exitA, entryB, exitB, orderA, orderB].map(eventLine);
    writeEvents('events.jsonl', lines);
    const result = runtime.integration.scan();
    expect(result.run.eventsRejected).toBe(0);
    expect(result.run.eventsApplied).toBe(6);

    const positions = runtime.db
      .prepare(
        `SELECT id, account_id, quantity_opened_micros, quantity_closed_micros, net_pnl_micros
         FROM positions WHERE external_position_id = '7001' ORDER BY account_id`,
      )
      .all() as Array<{
      id: string;
      account_id: string;
      quantity_opened_micros: number;
      quantity_closed_micros: number;
      net_pnl_micros: number | null;
    }>;
    expect(positions).toHaveLength(2);
    const positionA = positions.find((row) => row.account_id === primary.id);
    const positionB = positions.find((row) => row.account_id === secondary.id);
    expect(positionA).toMatchObject({
      quantity_opened_micros: 1_000_000,
      quantity_closed_micros: 1_000_000,
    });
    expect(positionB).toMatchObject({
      quantity_opened_micros: 2_000_000,
      quantity_closed_micros: 2_000_000,
    });
    expect(positionA?.net_pnl_micros).not.toBe(positionB?.net_pnl_micros);

    const deals = runtime.db
      .prepare(
        `SELECT account_id, external_deal_id, quantity_micros, realized_pnl_micros
         FROM deals WHERE external_position_id = '7001' ORDER BY account_id, external_deal_id`,
      )
      .all() as Array<{
      account_id: string;
      external_deal_id: string;
      quantity_micros: number;
      realized_pnl_micros: number | null;
    }>;
    expect(deals).toHaveLength(4);
    expect(deals.filter((row) => row.account_id === primary.id)).toMatchObject([
      { external_deal_id: '1001', quantity_micros: 1_000_000 },
      { external_deal_id: '1002', quantity_micros: 1_000_000, realized_pnl_micros: 1_000_000 },
    ]);
    expect(deals.filter((row) => row.account_id === secondary.id)).toMatchObject([
      { external_deal_id: '1001', quantity_micros: 2_000_000 },
      { external_deal_id: '1002', quantity_micros: 2_000_000, realized_pnl_micros: 4_000_000 },
    ]);

    const executions = runtime.db
      .prepare(
        `SELECT account_id, external_deal_id FROM executions
         WHERE external_deal_id IN ('1001','1002') ORDER BY account_id, external_deal_id`,
      )
      .all() as Array<{ account_id: string; external_deal_id: string }>;
    expect(executions).toHaveLength(4);

    const orders = runtime.db
      .prepare(
        `SELECT account_id, external_order_id FROM orders
         WHERE external_order_id = '9001' ORDER BY account_id`,
      )
      .all() as Array<{ account_id: string; external_order_id: string }>;
    expect(orders).toEqual([
      { account_id: primary.id, external_order_id: '9001' },
      { account_id: secondary.id, external_order_id: '9001' },
    ]);

    writeEvents('events-repeat.jsonl', lines);
    const rescan = runtime.integration.scan();
    expect(rescan.run.eventsDuplicate).toBe(6);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM deals').get() as { count: number },
    ).toEqual({ count: 4 });
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as { count: number },
    ).toEqual({ count: 2 });

    const third = runtime.accounts.create({
      displayName: 'MT5 Third',
      accountAlias: 'MT5-USD-3',
      broker: 'BrokerName3',
      server: 'BrokerServer3',
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    runtime.integration.saveAccountMapping({
      broker: 'BrokerName3',
      server: 'BrokerServer3',
      accountAlias: 'RiskPilot-Account-3',
      accountId: third.id,
    });
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerName3',
      server: 'BrokerServer3',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });
    const conflict = orderEvent({
      occurredAtUtc: '2026-12-05T10:00:00.000Z',
      account: {
        broker: 'BrokerName3',
        server: 'BrokerServer3',
        accountAlias: 'RiskPilot-Account-3',
        accountFingerprint: null,
        currency: 'USD',
      },
      order: orderPayload({ ticket: '9001', positionTicket: '7001' }),
    });
    writeEvents('conflict.jsonl', [eventLine(conflict)]);
    const conflictResult = runtime.integration.scan();
    expect(conflictResult.run.eventsRejected).toBe(1);
    const conflictError = runtime.db
      .prepare('SELECT last_error FROM ea_event_processing ORDER BY rowid DESC LIMIT 1')
      .get() as { last_error: string | null };
    expect(conflictError.last_error).toContain('ACCOUNT_IDENTITY_CONFLICT');
    expect(
      runtime.db
        .prepare('SELECT COUNT(*) AS count FROM orders WHERE account_id = ?')
        .get(third.id) as { count: number },
    ).toEqual({ count: 0 });
  });

  it('blocks mapping the MT5 source to a futures instrument', () => {
    const futures = runtime.instruments
      .list()
      .find((instrument) => instrument.assetClass === 'futures');
    expect(futures).toBeDefined();
    expect(() =>
      runtime.integration.saveInstrumentMapping({
        broker: 'BrokerName',
        server: 'BrokerServer',
        rawSymbol: futures!.symbol,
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
