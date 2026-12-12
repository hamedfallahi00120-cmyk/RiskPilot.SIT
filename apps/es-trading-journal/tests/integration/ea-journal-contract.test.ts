import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { parseIntegrationEventLine } from '@shared/integration-schemas';

/**
 * Cross-repository contract proof for `mt5-riskpilot/1.1`.
 *
 * The producer fixtures are the P17 golden pack from RiskPilot-mql5-app, vendored as the
 * exact single-line JSONL that the exporter writes. This harness feeds those bytes through
 * the Journal's real schema parser and real importer pipeline into a disposable SQLite
 * database. It never compiles or runs an Expert Advisor, never connects to MT5, and never
 * touches a live account or production database.
 *
 * The fixtures are re-serialized from the canonical P17 files, not hand-authored. The
 * manifest pins the producer commit and a SHA-256 for every vendored line so drift fails
 * loudly. Derived vectors are limited to what the canonical examples cannot express by
 * themselves (an OUT_BY close and a second account with overlapping tickets) and are
 * labelled in the manifest.
 */

const GOLDEN_DIR = join(process.cwd(), 'tests', 'fixtures', 'ea-golden-jsonl');
const migrationsDir = join(process.cwd(), 'data', 'migrations');
const CONTRACT_VERSION = 'mt5-riskpilot/1.1';
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const FINGERPRINT_B = 'mt5fp1_aaqYVYNi5pmOfGnK8LbvdGreGmYeRzwowOugot6VxkM';
const BROKER = 'BrokerName';
const SERVER = 'BrokerServer';

interface GoldenDeal {
  ticket: string;
  position_ticket: string;
  entry: string;
  volume: string;
  price: string;
  commission: string | null;
  fee: string | null;
  swap: string | null;
  profit: string | null;
  part?: {
    parent_ticket: string;
    role: 'close' | 'open';
    parent_volume: string;
    parent_economics: {
      commission: string | null;
      fee: string | null;
      swap: string | null;
      profit: string | null;
    };
  } | null;
}

interface GoldenEvent {
  schema_version: string;
  event_id: string;
  event_type: string;
  account: { account_fingerprint: string; account_alias: string; currency: string };
  instrument: { symbol: string; asset_class: string; currency: string };
  deal: GoldenDeal;
}

interface ManifestEntry {
  file: string;
  lineSha256: string;
  kind: 'canonical' | 'derived';
  eventId: string;
  dealTicket: string;
  positionTicket: string;
  entry: string;
}

interface Manifest {
  contractVersion: string;
  producerRepository: string;
  producerCommit: string;
  publishedTestSaltHex: string;
  publishedTestFingerprint: string;
  secondTestFingerprint: string;
  files: ManifestEntry[];
}

interface PositionRow {
  id: string;
  account_id: string;
  instrument_id: string;
  external_position_id: string;
  status: string;
  quantity_opened_micros: number;
  quantity_closed_micros: number;
  average_entry_price_micros: number | null;
  gross_pnl_micros: number | null;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  net_pnl_micros: number | null;
  opened_at_utc: string | null;
  currency: string;
}

interface DealRow {
  external_deal_id: string;
  position_id: string;
  account_id: string;
  entry_type: string;
  source_revision: number;
  quantity_micros: number;
  price_micros: number;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  realized_pnl_micros: number | null;
  occurred_at_utc: string;
}

interface AccountRef {
  id: string;
}

function goldenRaw(name: string): Buffer {
  return readFileSync(join(GOLDEN_DIR, name));
}

function goldenLine(name: string): string {
  const text = goldenRaw(name).toString('utf8');
  expect(text.endsWith('\n')).toBe(true);
  const lines = text.split('\n').filter((line) => line.length > 0);
  expect(lines).toHaveLength(1);
  return lines[0]!;
}

function goldenEvent(name: string): GoldenEvent {
  return JSON.parse(goldenLine(name)) as GoldenEvent;
}

function micros(value: string | null): number {
  if (value === null) return 0;
  return Math.round(Number(value) * 1_000_000);
}

function writeLines(directory: string, fileName: string, lines: string[]): void {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, fileName), `${lines.join('\n')}\n`, 'utf8');
}

interface ExpectedEconomics {
  quantity: number;
  commission: number;
  fee: number;
  swap: number;
  profit: number;
}

function expectedEconomics(events: readonly GoldenEvent[]): ExpectedEconomics {
  const sum = (pick: (deal: GoldenDeal) => string | null): number =>
    events.reduce((total, event) => total + micros(pick(event.deal)), 0);
  return {
    quantity: sum((deal) => deal.volume),
    commission: 0 - sum((deal) => deal.commission),
    fee: 0 - sum((deal) => deal.fee),
    swap: sum((deal) => deal.swap),
    profit: sum((deal) => deal.profit),
  };
}

interface ExpectedPosition {
  opened: number;
  closed: number;
  gross: number | null;
  commission: number;
  fee: number;
  swap: number;
  net: number | null;
}

function expectedPosition(
  events: readonly GoldenEvent[],
  positionTicket: string,
): ExpectedPosition {
  const own = events.filter((event) => event.deal.position_ticket === positionTicket);
  const entries = own.filter((event) => event.deal.entry === 'in');
  const exits = own.filter((event) => event.deal.entry === 'out' || event.deal.entry === 'out_by');
  const economics = expectedEconomics(own);
  const opened = entries.reduce((total, event) => total + micros(event.deal.volume), 0);
  const closed = exits.reduce((total, event) => total + micros(event.deal.volume), 0);
  const gross =
    exits.length > 0 ? exits.reduce((total, event) => total + micros(event.deal.profit), 0) : null;
  return {
    opened,
    closed,
    gross,
    commission: economics.commission,
    fee: economics.fee,
    swap: economics.swap,
    net:
      exits.length > 0 && gross !== null
        ? gross - economics.commission - economics.fee + economics.swap
        : null,
  };
}

describe('EA-to-Journal mt5-riskpilot/1.1 contract round trip', () => {
  let root: string;
  let runtime: JournalRuntime;
  let defaultOutbox: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ea-journal-contract-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
    defaultOutbox = join(root, 'outbox');
    runtime.integration.configure({ outboxPath: defaultOutbox, isEnabled: true });
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function createAccount(alias: string, baseCurrency = 'USD'): AccountRef {
    return runtime.accounts.create({
      displayName: alias,
      accountAlias: alias,
      broker: BROKER,
      server: SERVER,
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency,
    });
  }

  function createUs500(): AccountRef {
    return runtime.instruments.create({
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
  }

  function createEurusd(): AccountRef {
    return runtime.instruments.create({
      symbol: 'EURUSD',
      displayName: 'Euro vs US Dollar',
      assetClass: 'forex',
      marketVenue: 'MT5',
      currency: 'USD',
      quantityUnit: 'lot',
      spec: {
        tickSizeMicros: 10,
        tickValueMicros: 1_000_000,
        contractMultiplierMicros: 100_000_000,
        minQuantityMicros: 1_000,
        quantityStepMicros: 1_000,
      },
    });
  }

  function createGer40(): AccountRef {
    return runtime.instruments.create({
      symbol: 'GER40.i',
      displayName: 'Germany 40 Index CFD',
      assetClass: 'index_cfd',
      marketVenue: 'MT5',
      currency: 'EUR',
      quantityUnit: 'lot',
      spec: {
        tickSizeMicros: 100_000,
        tickValueMicros: 1_000_000,
        contractMultiplierMicros: 100_000_000,
        minQuantityMicros: 100_000,
        quantityStepMicros: 100_000,
      },
    });
  }

  function mapAccount(accountId: string, fingerprint: string, alias: string): void {
    runtime.integration.saveAccountMapping({
      broker: BROKER,
      server: SERVER,
      accountAlias: alias,
      accountFingerprint: fingerprint,
      accountId,
    });
  }

  function mapInstrument(
    rawSymbol: string,
    instrumentId: string,
    assetClass: 'index_cfd' | 'forex',
    broker = BROKER,
    server = SERVER,
  ): void {
    runtime.integration.saveInstrumentMapping({
      broker,
      server,
      rawSymbol,
      assetClass,
      instrumentId,
    });
  }

  function positions(accountId?: string): PositionRow[] {
    const sql = accountId
      ? 'SELECT * FROM positions WHERE account_id = ? AND deleted_at_utc IS NULL ORDER BY external_position_id'
      : 'SELECT * FROM positions WHERE deleted_at_utc IS NULL ORDER BY external_position_id';
    return (
      accountId ? runtime.db.prepare(sql).all(accountId) : runtime.db.prepare(sql).all()
    ) as PositionRow[];
  }

  function position(accountId: string, externalPositionId: string): PositionRow {
    const row = positions(accountId).find(
      (candidate) => candidate.external_position_id === externalPositionId,
    );
    if (!row) throw new Error(`Position ${externalPositionId} was not persisted.`);
    return row;
  }

  function deals(accountId?: string): DealRow[] {
    const sql = accountId
      ? 'SELECT * FROM deals WHERE account_id = ? AND deleted_at_utc IS NULL ORDER BY external_deal_id'
      : 'SELECT * FROM deals WHERE deleted_at_utc IS NULL ORDER BY external_deal_id';
    return (
      accountId ? runtime.db.prepare(sql).all(accountId) : runtime.db.prepare(sql).all()
    ) as DealRow[];
  }

  function deal(accountId: string, externalDealId: string): DealRow {
    const row = deals(accountId).find((candidate) => candidate.external_deal_id === externalDealId);
    if (!row) throw new Error(`Deal ${externalDealId} was not persisted.`);
    return row;
  }

  function dbTotals(accountId: string): ExpectedEconomics {
    const rows = deals(accountId);
    const sum = (field: keyof DealRow): number =>
      rows.reduce((total, row) => total + ((row[field] as number | null) ?? 0), 0);
    return {
      quantity: sum('quantity_micros'),
      commission: sum('commission_micros'),
      fee: sum('fee_micros'),
      swap: sum('swap_micros'),
      profit: sum('realized_pnl_micros'),
    };
  }

  function expectPositionEconomics(row: PositionRow, expected: ExpectedPosition): void {
    expect(row.quantity_opened_micros).toBe(expected.opened);
    expect(row.quantity_closed_micros).toBe(expected.closed);
    expect(row.gross_pnl_micros).toBe(expected.gross);
    expect(row.commission_micros).toBe(expected.commission);
    expect(row.fee_micros).toBe(expected.fee);
    expect(row.swap_micros).toBe(expected.swap);
    expect(row.net_pnl_micros).toBe(expected.net);
  }

  function lastProcessingError(): string {
    const row = runtime.db
      .prepare('SELECT last_error FROM ea_event_processing ORDER BY rowid DESC LIMIT 1')
      .get() as { last_error: string | null } | undefined;
    return row?.last_error ?? '';
  }

  it('pins the vendored producer fixtures to the P17 manifest and the v1 schema', () => {
    const manifest = JSON.parse(
      readFileSync(join(GOLDEN_DIR, 'MANIFEST.json'), 'utf8'),
    ) as Manifest;
    expect(manifest.contractVersion).toBe(CONTRACT_VERSION);
    expect(manifest.producerRepository).toContain('RiskPilot-mql5-app');
    expect(manifest.producerCommit).toMatch(/^[a-f0-9]{40}$/);
    expect(manifest.publishedTestFingerprint).toBe(FINGERPRINT_A);
    expect(manifest.secondTestFingerprint).toBe(FINGERPRINT_B);

    const canonical = manifest.files.filter((entry) => entry.kind === 'canonical');
    const derived = manifest.files.filter((entry) => entry.kind === 'derived');
    expect(canonical).toHaveLength(12);
    expect(derived).toHaveLength(2);

    for (const entry of manifest.files) {
      const line = goldenLine(entry.file);
      const digest = createHash('sha256').update(goldenRaw(entry.file)).digest('hex');
      expect(digest, `${entry.file} drifted from the pinned producer line`).toBe(entry.lineSha256);
      const event = JSON.parse(line) as GoldenEvent;
      expect(event.schema_version).toBe(CONTRACT_VERSION);
      expect(event.event_id).toBe(entry.eventId);
      expect(event.deal.ticket).toBe(entry.dealTicket);
      expect(event.deal.position_ticket).toBe(entry.positionTicket);
      expect(event.deal.entry).toBe(entry.entry);
      expect(line).not.toContain(manifest.publishedTestSaltHex);
    }

    for (const name of [
      '14_01_valid_entry_deal.jsonl',
      '14_02_valid_partial_close.jsonl',
      '14_03_duplicate_of_14_02.jsonl',
      '14_04_corrected_deal.jsonl',
      '14_05_reversal_close.jsonl',
      '14_05_reversal_open.jsonl',
      '14_06_rebate.jsonl',
      '14_07_small_volume.jsonl',
      '14_08_mixed_currency.jsonl',
    ]) {
      expect(parseIntegrationEventLine(goldenLine(name)).ok, name).toBe(true);
    }

    const credential = parseIntegrationEventLine(goldenLine('14_09_credential_field.jsonl'));
    expect(credential.ok).toBe(false);
    if (!credential.ok) expect(credential.message).toMatch(/credential/i);

    // The v1 deal schema excludes the raw `inout` entry, so the reversal rejection happens
    // at the schema boundary rather than in the importer. The contract's intent (a raw INOUT
    // must never be applied) holds; only the rejection code differs from the P17 table.
    const rawInout = parseIntegrationEventLine(goldenLine('14_10_raw_inout.jsonl'));
    expect(rawInout.ok).toBe(false);

    const order = parseIntegrationEventLine(goldenLine('14_11_excluded_order.jsonl'));
    expect(order.ok).toBe(false);

    expect(goldenLine('14_09_credential_field.jsonl')).toContain('12345678');
  });

  it('applies IN, OUT, duplicate, and corrected revision with exact economics and no double count', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    const effective = [
      goldenEvent('14_01_valid_entry_deal.jsonl'),
      goldenEvent('14_04_corrected_deal.jsonl'),
    ];
    writeLines(defaultOutbox, 'events.jsonl', [
      goldenLine('14_01_valid_entry_deal.jsonl'),
      goldenLine('14_02_valid_partial_close.jsonl'),
      goldenLine('14_03_duplicate_of_14_02.jsonl'),
      goldenLine('14_04_corrected_deal.jsonl'),
    ]);

    const first = runtime.integration.scan();
    expect(first.run.status).toBe('completed');
    expect(first.run.eventsRead).toBe(4);
    expect(first.run.eventsApplied).toBe(3);
    expect(first.run.eventsDuplicate).toBe(1);
    expect(first.run.eventsRejected).toBe(0);

    expect(positions(account.id)).toHaveLength(1);
    expect(deals(account.id)).toHaveLength(2);
    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));

    const closed = position(account.id, '7001');
    expect(closed.status).toBe('partially_closed');
    expect(closed.opened_at_utc).toBe('2026-12-05T08:30:00.000Z');
    expectPositionEconomics(closed, expectedPosition(effective, '7001'));

    const corrected = deal(account.id, '1002');
    expect(corrected.source_revision).toBe(1);
    expect(corrected.price_micros).toBe(6_021_000_000);
    expect(corrected.realized_pnl_micros).toBe(840_000_000);
    expect(corrected.entry_type).toBe('out');
    expect(corrected.commission_micros).toBe(1_000_000);

    // The UTC instant and the deal instant are preserved without an implicit server offset.
    expect(deal(account.id, '1001').occurred_at_utc).toBe('2026-12-05T08:30:00.000Z');
    expect(corrected.occurred_at_utc).toBe('2026-12-05T09:00:00.000Z');
    expect(
      runtime.db
        .prepare('SELECT occurred_at_utc FROM ea_events WHERE event_id = ?')
        .get('0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e6f'),
    ).toEqual({ occurred_at_utc: '2026-12-05T08:30:00.000Z' });

    const sameFile = runtime.integration.scan();
    expect(sameFile.run.eventsRead).toBe(0);
    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));

    writeLines(defaultOutbox, 'replay.jsonl', [
      goldenLine('14_01_valid_entry_deal.jsonl'),
      goldenLine('14_02_valid_partial_close.jsonl'),
      goldenLine('14_03_duplicate_of_14_02.jsonl'),
      goldenLine('14_04_corrected_deal.jsonl'),
    ]);
    const replay = runtime.integration.scan();
    expect(replay.run.eventsRead).toBe(4);
    expect(replay.run.eventsApplied).toBe(0);
    expect(replay.run.eventsDuplicate).toBe(4);
    expect(replay.run.eventsRejected).toBe(0);
    expect(positions(account.id)).toHaveLength(1);
    expect(deals(account.id)).toHaveLength(2);
    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));
    expectPositionEconomics(position(account.id, '7001'), expectedPosition(effective, '7001'));
  });

  it('applies an OUT_BY close without treating it as a reversal', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    const effective = [
      goldenEvent('14_01_valid_entry_deal.jsonl'),
      goldenEvent('derived/14_02_out_by.jsonl'),
    ];
    writeLines(defaultOutbox, 'events.jsonl', [
      goldenLine('14_01_valid_entry_deal.jsonl'),
      goldenLine('derived/14_02_out_by.jsonl'),
    ]);

    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(2);
    expect(result.run.eventsRejected).toBe(0);

    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));
    const closed = position(account.id, '7001');
    expect(closed.status).toBe('partially_closed');
    expectPositionEconomics(closed, expectedPosition(effective, '7001'));
    expect(deal(account.id, '1002').entry_type).toBe('out_by');
    expect(
      runtime.db
        .prepare('SELECT execution_type FROM executions WHERE external_deal_id = ?')
        .get('1002'),
    ).toEqual({ execution_type: 'partial_exit' });
  });

  it('applies a decomposed INOUT reversal pair with exact split economics', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    const effective = [
      goldenEvent('14_01_valid_entry_deal.jsonl'),
      goldenEvent('14_05_reversal_close.jsonl'),
      goldenEvent('14_05_reversal_open.jsonl'),
    ];
    writeLines(defaultOutbox, 'events.jsonl', [
      goldenLine('14_01_valid_entry_deal.jsonl'),
      goldenLine('14_05_reversal_close.jsonl'),
      goldenLine('14_05_reversal_open.jsonl'),
    ]);

    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(3);
    expect(result.run.eventsRejected).toBe(0);

    expect(positions(account.id)).toHaveLength(2);
    expect(deals(account.id)).toHaveLength(3);
    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));

    const closed = position(account.id, '7001');
    expect(closed.status).toBe('closed');
    expectPositionEconomics(closed, expectedPosition(effective, '7001'));

    const opened = position(account.id, '7002');
    expect(opened.status).toBe('open');
    expect(opened.quantity_opened_micros).toBe(500_000);
    expect(opened.quantity_closed_micros).toBe(0);
    expect(opened.commission_micros).toBe(1_000_000);
    expect(opened.fee_micros).toBe(500_000);
    expect(opened.net_pnl_micros).toBeNull();

    const closePart = deal(account.id, '2001:c');
    const openPart = deal(account.id, '2001:o');
    expect(closePart).toMatchObject({
      entry_type: 'out',
      quantity_micros: 1_000_000,
      commission_micros: 2_000_000,
      fee_micros: 1_000_000,
      realized_pnl_micros: 150_000_000,
    });
    expect(openPart).toMatchObject({
      entry_type: 'in',
      quantity_micros: 500_000,
      commission_micros: 1_000_000,
      fee_micros: 500_000,
      realized_pnl_micros: 0,
    });

    const parent = effective[1]!.deal.part!;
    expect(parent.role).toBe('close');
    expect(closePart.quantity_micros + openPart.quantity_micros).toBe(micros(parent.parent_volume));
    expect(closePart.commission_micros! + openPart.commission_micros!).toBe(
      -micros(parent.parent_economics.commission),
    );
    expect(closePart.fee_micros! + openPart.fee_micros!).toBe(-micros(parent.parent_economics.fee));
    expect(closePart.realized_pnl_micros! + openPart.realized_pnl_micros!).toBe(
      micros(parent.parent_economics.profit),
    );
  });

  it('preserves a signed rebate as a negative internal cost', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    const effective = [goldenEvent('14_06_rebate.jsonl')];
    writeLines(defaultOutbox, 'events.jsonl', [goldenLine('14_06_rebate.jsonl')]);

    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(1);
    expect(result.run.eventsRejected).toBe(0);

    expect(deals(account.id)).toHaveLength(1);
    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));

    const rebate = deal(account.id, '3001');
    expect(rebate.commission_micros).toBe(-500_000);
    expect(rebate.fee_micros).toBe(0);
    expect(rebate.realized_pnl_micros).toBe(100_000_000);

    const awaitingEntry = position(account.id, '7003');
    expect(awaitingEntry.status).toBe('draft');
    expect(awaitingEntry.quantity_opened_micros).toBe(0);
  });

  it('accepts a 0.001-lot deal with three-decimal volume precision', () => {
    const account = createAccount('MT5-USD');
    const eurusd = createEurusd();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('EURUSD', eurusd.id, 'forex');

    const effective = [goldenEvent('14_07_small_volume.jsonl')];
    writeLines(defaultOutbox, 'events.jsonl', [goldenLine('14_07_small_volume.jsonl')]);

    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(1);
    expect(result.run.eventsRejected).toBe(0);

    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));
    const small = deal(account.id, '4001');
    expect(small.quantity_micros).toBe(1_000);
    expect(small.price_micros).toBe(1_234_560);
    expect(small.commission_micros).toBe(10_000);

    const opened = position(account.id, '7101');
    expect(opened.status).toBe('open');
    expect(opened.instrument_id).toBe(eurusd.id);
    expect(opened.quantity_opened_micros).toBe(1_000);
    expect(opened.average_entry_price_micros).toBe(1_234_560);
    expect(opened.commission_micros).toBe(10_000);
    expect(opened.fee_micros).toBe(0);
    expect(opened.net_pnl_micros).toBeNull();
  });

  it('resolves instruments by broker and server across two mapped symbols', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    const eurusd = createEurusd();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');
    mapInstrument('EURUSD', eurusd.id, 'forex');

    writeLines(defaultOutbox, 'events.jsonl', [
      goldenLine('14_01_valid_entry_deal.jsonl'),
      goldenLine('14_07_small_volume.jsonl'),
    ]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(2);
    expect(result.run.eventsRejected).toBe(0);

    expect(position(account.id, '7001').instrument_id).toBe(us500.id);
    expect(position(account.id, '7101').instrument_id).toBe(eurusd.id);
    expect(
      runtime.db.prepare('SELECT broker, server, symbol FROM ea_events ORDER BY rowid').all(),
    ).toEqual([
      { broker: BROKER, server: SERVER, symbol: 'US500.i' },
      { broker: BROKER, server: SERVER, symbol: 'EURUSD' },
    ]);
  });

  it('rejects an event whose broker and server are not mapped even when the symbol exists elsewhere', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd', 'OtherBroker', 'OtherServer');

    writeLines(defaultOutbox, 'events.jsonl', [goldenLine('14_01_valid_entry_deal.jsonl')]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(0);
    expect(result.run.eventsRejected).toBe(1);
    expect(positions(account.id)).toHaveLength(0);
    expect(deals(account.id)).toHaveLength(0);
    expect(lastProcessingError()).toContain('UNMAPPED_INSTRUMENT');
  });

  it('accepts the mixed-currency fixture without inventing a converted position value', () => {
    const account = createAccount('MT5-USD');
    const ger40 = createGer40();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('GER40.i', ger40.id, 'index_cfd');

    const effective = [goldenEvent('14_08_mixed_currency.jsonl')];
    writeLines(defaultOutbox, 'events.jsonl', [goldenLine('14_08_mixed_currency.jsonl')]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(1);
    expect(result.run.eventsRejected).toBe(0);

    expect(dbTotals(account.id)).toEqual(expectedEconomics(effective));
    const mixed = deal(account.id, '5001');
    expect(mixed.quantity_micros).toBe(1_000_000);
    expect(mixed.price_micros).toBe(18_100_000_000);
    expect(mixed.commission_micros).toBe(2_000_000);
    expect(mixed.fee_micros).toBe(1_000_000);
    expect(mixed.realized_pnl_micros).toBe(100_000_000);

    const awaitingEntry = position(account.id, '7201');
    expect(awaitingEntry.currency).toBe('EUR');
    expect(awaitingEntry.status).toBe('draft');
    expect(awaitingEntry.gross_pnl_micros).toBeNull();
  });

  it('keeps two accounts with overlapping tickets isolated', () => {
    const accountA = createAccount('MT5-USD');
    const accountB = createAccount('MT5-USD-B');
    const us500 = createUs500();
    mapAccount(accountA.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapAccount(accountB.id, FINGERPRINT_B, 'RiskPilot-Account-B');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    const outboxA = join(root, 'outbox-a');
    const outboxB = join(root, 'outbox-b');
    runtime.integration.configureAccountSource({
      accountId: accountA.id,
      outboxPath: outboxA,
      isEnabled: true,
    });
    runtime.integration.configureAccountSource({
      accountId: accountB.id,
      outboxPath: outboxB,
      isEnabled: true,
    });

    writeLines(outboxA, 'events.jsonl', [goldenLine('14_01_valid_entry_deal.jsonl')]);
    writeLines(outboxB, 'events.jsonl', [goldenLine('derived/14_01_second_account.jsonl')]);

    const scanA = runtime.integration.scanAccountSource(accountA.id);
    const scanB = runtime.integration.scanAccountSource(accountB.id);
    expect(scanA.run.eventsApplied).toBe(1);
    expect(scanB.run.eventsApplied).toBe(1);
    expect(scanA.run.eventsRejected).toBe(0);
    expect(scanB.run.eventsRejected).toBe(0);

    expect(positions()).toHaveLength(2);
    expect(deals()).toHaveLength(2);

    const positionA = position(accountA.id, '7001');
    const positionB = position(accountB.id, '7001');
    expect(positionA.id).not.toBe(positionB.id);
    expect(positionA.account_id).toBe(accountA.id);
    expect(positionB.account_id).toBe(accountB.id);

    expect(deal(accountA.id, '1001').position_id).toBe(positionA.id);
    expect(deal(accountB.id, '1001').position_id).toBe(positionB.id);

    const expected = expectedPosition([goldenEvent('14_01_valid_entry_deal.jsonl')], '7001');
    expectPositionEconomics(positionA, expected);
    expectPositionEconomics(positionB, expected);
    expect(positionA.status).toBe('open');
    expect(positionB.status).toBe('open');

    expect(runtime.integration.scanAccountSource(accountA.id).run.eventsRead).toBe(0);
    expect(runtime.integration.scanAccountSource(accountB.id).run.eventsRead).toBe(0);
    expect(positions()).toHaveLength(2);
    expect(deals()).toHaveLength(2);
  });

  it('rejects a credential-like field before any row is persisted', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    const line = goldenLine('14_09_credential_field.jsonl');
    writeLines(defaultOutbox, 'events.jsonl', [line]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(0);
    expect(result.run.eventsRejected).toBe(1);
    expect(positions(account.id)).toHaveLength(0);
    expect(deals(account.id)).toHaveLength(0);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM ea_events').get() as { count: number },
    ).toEqual({ count: 0 });
    expect(
      runtime.db
        .prepare("SELECT COUNT(*) AS count FROM ea_events WHERE raw_payload_json LIKE '%12345678%'")
        .get() as { count: number },
    ).toEqual({ count: 0 });
  });

  it('rejects a raw INOUT and an excluded order event', () => {
    const account = createAccount('MT5-USD');
    const us500 = createUs500();
    mapAccount(account.id, FINGERPRINT_A, 'RiskPilot-Account');
    mapInstrument('US500.i', us500.id, 'index_cfd');

    writeLines(defaultOutbox, 'events.jsonl', [
      goldenLine('14_10_raw_inout.jsonl'),
      goldenLine('14_11_excluded_order.jsonl'),
    ]);
    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(0);
    expect(result.run.eventsRejected).toBe(2);
    expect(positions(account.id)).toHaveLength(0);
    expect(deals(account.id)).toHaveLength(0);
    expect(
      runtime.db.prepare('SELECT COUNT(*) AS count FROM ea_events').get() as { count: number },
    ).toEqual({ count: 0 });
  });
});
