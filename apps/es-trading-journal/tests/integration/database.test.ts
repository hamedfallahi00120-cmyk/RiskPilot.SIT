import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { MigrationError } from '@data/db/migration-runner';
import { PreferencesValidationError } from '@data/services/preferences-service';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const tempRoots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-'));
  tempRoots.push(root);
  return root;
}

function open(root = tempRoot()): JournalRuntime {
  return initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe('SQLite bootstrap and migrations', () => {
  it('applies the initial migration once and records its checksum', () => {
    const runtime = open();
    expect(runtime.schemaVersion).toBe(6);
    expect(runtime.appliedMigrations).toEqual([1, 2, 3, 4, 5, 6]);
    const rows = runtime.db
      .prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version')
      .all() as { version: number; name: string; checksum: string }[];
    expect(rows).toHaveLength(6);
    expect(rows[0]?.name).toBe('initial');
    expect(rows[1]?.name).toBe('manual_trade_core');
    expect(rows[2]?.name).toBe('daily_preparation');
    expect(rows[3]?.name).toBe('review_psychology_evidence');
    expect(rows[4]?.name).toBe('mt5_readonly_integration');
    expect(rows[5]?.name).toBe('account_fingerprint_mapping');
    expect(rows[0]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[1]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[2]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[3]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[4]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[5]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(runtime.db.pragma('user_version', { simple: true })).toBe(6);
    const meta = runtime.db.prepare('SELECT key, value FROM app_meta ORDER BY key').all() as {
      key: string;
      value: string;
    }[];
    expect(meta).toEqual(
      expect.arrayContaining([
        { key: 'app_version', value: 'test' },
        { key: 'db_schema_version', value: '6' },
        { key: 'ea_adapter_version', value: 'mt5-riskpilot/1.0' },
      ]),
    );

    const second = initializeDatabase({
      dataRoot: runtime.dataRoot,
      migrationsDir,
      appVersion: 'test',
    });
    expect(second.appliedMigrations).toEqual([]);
    expect(second.schemaVersion).toBe(6);
    second.db.close();
    runtime.db.close();
  });

  it('upgrades a Phase 1 database through Phase 5 without losing data', () => {
    const root = tempRoot();
    const phaseOneMigrations = join(root, 'phase-one-migrations');
    mkdirSync(phaseOneMigrations, { recursive: true });
    copyFileSync(
      join(migrationsDir, '0001_initial.up.sql'),
      join(phaseOneMigrations, '0001_initial.up.sql'),
    );

    const phaseOne = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir: phaseOneMigrations,
    });
    expect(phaseOne.schemaVersion).toBe(1);
    phaseOne.preferences.update({ language: 'fa', lastScreen: 'journal' });
    phaseOne.db.close();

    copyFileSync(
      join(migrationsDir, '0002_manual_trade_core.up.sql'),
      join(phaseOneMigrations, '0002_manual_trade_core.up.sql'),
    );
    const phaseTwo = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir: phaseOneMigrations,
    });
    expect(phaseTwo.schemaVersion).toBe(2);
    expect(phaseTwo.appliedMigrations).toEqual([2]);
    expect(phaseTwo.preferences.get().preferences).toMatchObject({
      language: 'fa',
      lastScreen: 'journal',
    });
    const columns = phaseTwo.db.prepare('PRAGMA table_info(trading_accounts)').all() as {
      name: string;
    }[];
    expect(columns.map((column) => column.name)).toContain('is_demo');
    phaseTwo.db.close();

    copyFileSync(
      join(migrationsDir, '0003_daily_preparation.up.sql'),
      join(phaseOneMigrations, '0003_daily_preparation.up.sql'),
    );
    const phaseThree = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir: phaseOneMigrations,
    });
    expect(phaseThree.schemaVersion).toBe(3);
    expect(phaseThree.appliedMigrations).toEqual([3]);
    expect(phaseThree.preferences.get().preferences).toMatchObject({
      language: 'fa',
      lastScreen: 'journal',
    });
    const termCount = phaseThree.db
      .prepare("SELECT COUNT(*) AS count FROM catalog_terms WHERE catalog_key = 'checklist'")
      .get() as { count: number };
    expect(termCount.count).toBeGreaterThan(0);
    phaseThree.db.close();

    copyFileSync(
      join(migrationsDir, '0004_review_psychology_evidence.up.sql'),
      join(phaseOneMigrations, '0004_review_psychology_evidence.up.sql'),
    );
    const phaseFour = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir: phaseOneMigrations,
    });
    expect(phaseFour.schemaVersion).toBe(4);
    expect(phaseFour.appliedMigrations).toEqual([4]);
    expect(phaseFour.preferences.get().preferences).toMatchObject({
      language: 'fa',
      lastScreen: 'journal',
    });
    const evidenceColumns = phaseFour.db.prepare('PRAGMA table_info(evidence_files)').all() as {
      name: string;
    }[];
    expect(evidenceColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(['archived_at_utc', 'purged_at_utc']),
    );
    const reviewColumns = phaseFour.db.prepare('PRAGMA table_info(trade_reviews)').all() as {
      name: string;
    }[];
    expect(reviewColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(['decisive_evidence', 'what_happened', 'lesson_learned']),
    );
    const phaseFourIndexes = phaseFour.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all() as { name: string }[];
    expect(phaseFourIndexes.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'ix_evidence_live',
        'ix_evidence_hash',
        'ix_psychology_position_phase',
      ]),
    );
    phaseFour.db.close();

    copyFileSync(
      join(migrationsDir, '0005_mt5_readonly_integration.up.sql'),
      join(phaseOneMigrations, '0005_mt5_readonly_integration.up.sql'),
    );
    const phaseFive = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir: phaseOneMigrations,
    });
    expect(phaseFive.schemaVersion).toBe(5);
    expect(phaseFive.appliedMigrations).toEqual([5]);
    expect(phaseFive.preferences.get().preferences).toMatchObject({
      language: 'fa',
      lastScreen: 'journal',
    });
    const integrationTables = phaseFive.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    expect(integrationTables.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'integration_account_maps',
        'integration_instrument_maps',
        'integration_outbox_files',
        'integration_import_runs',
      ]),
    );
    const dealColumns = phaseFive.db.prepare('PRAGMA table_info(deals)').all() as {
      name: string;
    }[];
    expect(dealColumns.map((column) => column.name)).toEqual(
      expect.arrayContaining(['entry_type', 'external_position_id', 'source_revision']),
    );
    phaseFive.db.close();
  });

  it('rejects a changed migration file after it was applied', () => {
    const root = tempRoot();
    const customMigrations = join(root, 'migrations');
    mkdirSync(customMigrations, { recursive: true });
    copyFileSync(
      join(migrationsDir, '0001_initial.up.sql'),
      join(customMigrations, '0001_initial.up.sql'),
    );

    const first = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir: customMigrations,
    });
    first.db.close();

    const migrationPath = join(customMigrations, '0001_initial.up.sql');
    writeFileSync(migrationPath, `${readFileSync(migrationPath, 'utf8')}\n-- changed\n`, 'utf8');

    expect(() =>
      initializeDatabase({ dataRoot: join(root, 'data'), migrationsDir: customMigrations }),
    ).toThrow(MigrationError);
  });
});

describe('preferences persistence', () => {
  it('persists preferences across database reopen', () => {
    const root = tempRoot();
    const first = open(root);
    expect(first.preferences.get().preferences.language).toBe('system');
    first.preferences.update({
      language: 'fa',
      theme: 'dark',
      timezone: 'Asia/Tehran',
      calendar: 'jalali',
      baseCurrency: 'EUR',
      defaultInstrumentId: '018f1f7e-7b3a-7c4d-8e2f-1234567890ab',
      defaultSession: 'ny-open',
      lastScreen: 'journal',
    });
    first.db.close();

    const second = open(root);
    expect(second.preferences.get().preferences).toMatchObject({
      language: 'fa',
      theme: 'dark',
      timezone: 'Asia/Tehran',
      calendar: 'jalali',
      baseCurrency: 'EUR',
      defaultInstrumentId: '018f1f7e-7b3a-7c4d-8e2f-1234567890ab',
      defaultSession: 'ny-open',
      lastScreen: 'journal',
    });
    expect(second.preferences.get().invalidKeys).toEqual([]);
    second.db.close();
  });

  it('reports invalid stored values and falls back without crashing', () => {
    const runtime = open();
    runtime.db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at_utc)
         VALUES ('language', '"de"', '2026-12-05T00:00:00.000Z')
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
      )
      .run();
    const loaded = runtime.preferences.get();
    expect(loaded.preferences.language).toBe('system');
    expect(loaded.invalidKeys).toContain('language');
    runtime.db.close();
  });

  it('validates update payloads and leaves existing values unchanged on failure', () => {
    const runtime = open();
    runtime.preferences.update({ theme: 'dark' });
    expect(() => runtime.preferences.update({ theme: 'sepia' as never })).toThrow(
      PreferencesValidationError,
    );
    expect(runtime.preferences.get().preferences.theme).toBe('dark');
    runtime.db.close();
  });

  it('resets preferences to canonical defaults', () => {
    const runtime = open();
    runtime.preferences.update({ language: 'fa', theme: 'light', lastScreen: 'analytics' });
    const reset = runtime.preferences.reset();
    expect(reset).toMatchObject({
      language: 'system',
      theme: 'system',
      lastScreen: 'dashboard',
    });
    expect(runtime.preferences.get().preferences).toMatchObject({
      language: 'system',
      theme: 'system',
      lastScreen: 'dashboard',
    });
    runtime.db.close();
  });
});

describe('release migration and file-permission checks', () => {
  it('upgrades a schema-4 database with real records to schema 5 without data loss', () => {
    const root = tempRoot();
    const phaseMigrations = join(root, 'migrations');
    mkdirSync(phaseMigrations, { recursive: true });
    for (const name of [
      '0001_initial.up.sql',
      '0002_manual_trade_core.up.sql',
      '0003_daily_preparation.up.sql',
      '0004_review_psychology_evidence.up.sql',
    ]) {
      copyFileSync(join(migrationsDir, name), join(phaseMigrations, name));
    }

    const dataRoot = join(root, 'data');
    const phaseFour = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseFour.schemaVersion).toBe(4);
    const es = phaseFour.instruments.list().find((instrument) => instrument.symbol === 'ES')!;
    const account = phaseFour.accounts.create({
      displayName: 'Migration test account',
      accountAlias: 'migration-test',
      broker: null,
      server: null,
      platform: 'manual',
      environment: 'live',
      baseCurrency: 'USD',
      startingBalanceMicros: 10_000_000_000,
    });
    const setupType = phaseFour.setupTypes.list()[0]!;
    const price = (value: number) => Math.round(value * 1_000_000);
    const quantity = (value: number) => Math.round(value * 1_000_000);
    const created = phaseFour.trades.create({
      tradingDate: '2026-12-01',
      sessionName: 'New York Open',
      accountId: account.id,
      instrumentId: es.id,
      side: 'long',
      setupTypeId: setupType.id,
      entryLocation: 'Daily VWAP',
      contextQuality: 'high',
      marketCondition: 'Trend',
      thesisText: 'Auction held the prior high.',
      invalidationText: null,
      initialStopPriceMicros: price(4998),
      plannedEntryPriceMicros: null,
      plannedStopPriceMicros: null,
      externalPositionId: null,
      commissionMicros: price(2.5),
      feeMicros: 0,
      swapMicros: null,
      legs: [
        {
          executionType: 'entry',
          side: 'buy',
          quantityMicros: quantity(1),
          priceMicros: price(5000),
          occurredAtUtc: '2026-12-01T14:10:00.000Z',
          commissionMicros: null,
          feeMicros: null,
          externalOrderId: null,
          externalDealId: null,
          notes: null,
        },
        {
          executionType: 'exit',
          side: 'sell',
          quantityMicros: quantity(1),
          priceMicros: price(5001),
          occurredAtUtc: '2026-12-01T14:20:00.000Z',
          commissionMicros: null,
          feeMicros: null,
          externalOrderId: null,
          externalDealId: null,
          notes: null,
        },
      ],
      context: {
        absorption: true,
        damPressure: false,
        bigTrades: false,
        domConfirmation: false,
        footprintConfirmation: false,
        priceReaction: false,
        volumeProfileContext: null,
        vwapContext: null,
        auctionContext: null,
        notes: null,
      },
      review: {
        executionScore: 8,
        ruleAdherence: 'followed',
        setupQualityScore: null,
        contextAccuracyScore: null,
        exitReason: null,
        decisiveEvidence: null,
        whatHappened: null,
        lessonLearned: null,
        reviewNotes: null,
        whatWentWell: null,
        whatToImprove: null,
      },
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    phaseFour.db.close();

    copyFileSync(
      join(migrationsDir, '0005_mt5_readonly_integration.up.sql'),
      join(phaseMigrations, '0005_mt5_readonly_integration.up.sql'),
    );
    const phaseFive = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseFive.schemaVersion).toBe(5);
    expect(phaseFive.appliedMigrations).toEqual([5]);
    expect(phaseFive.trades.get(created.id)?.id).toBe(created.id);
    expect(phaseFive.accounts.list().some((row) => row.id === account.id)).toBe(true);
    expect(phaseFive.db.pragma('foreign_key_check')).toEqual([]);
    expect(phaseFive.db.pragma('integrity_check', { simple: true })).toBe('ok');
    const position = phaseFive.db
      .prepare('SELECT quantity_opened_micros, quantity_closed_micros FROM positions WHERE id = ?')
      .get(created.id) as { quantity_opened_micros: number; quantity_closed_micros: number };
    expect(position.quantity_opened_micros).toBe(quantity(1));
    expect(position.quantity_closed_micros).toBe(quantity(1));
    phaseFive.db.close();
  });

  it('upgrades an untouched schema-5 database to schema 6 and keeps legacy alias mappings', () => {
    const root = tempRoot();
    const phaseMigrations = join(root, 'migrations');
    mkdirSync(phaseMigrations, { recursive: true });
    for (const name of [
      '0001_initial.up.sql',
      '0002_manual_trade_core.up.sql',
      '0003_daily_preparation.up.sql',
      '0004_review_psychology_evidence.up.sql',
      '0005_mt5_readonly_integration.up.sql',
    ]) {
      copyFileSync(join(migrationsDir, name), join(phaseMigrations, name));
    }

    const dataRoot = join(root, 'data');
    const phaseFive = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseFive.schemaVersion).toBe(5);
    const firstAccount = phaseFive.accounts.create({
      displayName: 'Legacy mapping account',
      accountAlias: 'legacy-mapping',
      broker: null,
      server: null,
      platform: 'manual',
      environment: 'live',
      baseCurrency: 'USD',
      startingBalanceMicros: 10_000_000_000,
    });
    const secondAccount = phaseFive.accounts.create({
      displayName: 'Ambiguous legacy account',
      accountAlias: 'legacy-mapping-2',
      broker: null,
      server: null,
      platform: 'manual',
      environment: 'live',
      baseCurrency: 'USD',
      startingBalanceMicros: 10_000_000_000,
    });
    const sourceId = '00000000-0000-4000-8000-000000000001';
    const firstMappingId = '00000000-0000-4000-8000-000000000002';
    const secondMappingId = '00000000-0000-4000-8000-000000000003';
    phaseFive.db
      .prepare(
        `INSERT INTO integration_sources
          (id, source_type, display_name, platform, status, is_enabled)
         VALUES (?, 'mt5_riskpilot', 'RiskPilot MT5 (read-only)', 'MetaTrader5', 'disabled', 0)`,
      )
      .run(sourceId);
    // The same legacy alias maps to two different accounts under different brokers. The
    // migration must preserve both rows and leave them unmapped rather than guessing.
    phaseFive.db
      .prepare(
        `INSERT INTO integration_account_maps
          (id, source_id, broker, server, account_alias, account_id)
         VALUES (?, ?, 'BrokerName', 'BrokerServer', 'Legacy-Account', ?)`,
      )
      .run(firstMappingId, sourceId, firstAccount.id);
    phaseFive.db
      .prepare(
        `INSERT INTO integration_account_maps
          (id, source_id, broker, server, account_alias, account_id)
         VALUES (?, ?, 'AnotherBroker', 'AnotherServer', 'Legacy-Account', ?)`,
      )
      .run(secondMappingId, sourceId, secondAccount.id);
    phaseFive.db.close();

    copyFileSync(
      join(migrationsDir, '0006_account_fingerprint_mapping.up.sql'),
      join(phaseMigrations, '0006_account_fingerprint_mapping.up.sql'),
    );
    const phaseSix = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseSix.schemaVersion).toBe(6);
    expect(phaseSix.appliedMigrations).toEqual([6]);

    const mappings = phaseSix.db
      .prepare(
        `SELECT id, broker, server, account_alias, account_fingerprint, account_id
         FROM integration_account_maps ORDER BY id`,
      )
      .all() as Array<{
      id: string;
      broker: string;
      server: string;
      account_alias: string;
      account_fingerprint: string | null;
      account_id: string;
    }>;
    expect(mappings).toEqual([
      {
        id: firstMappingId,
        broker: 'BrokerName',
        server: 'BrokerServer',
        account_alias: 'Legacy-Account',
        account_fingerprint: null,
        account_id: firstAccount.id,
      },
      {
        id: secondMappingId,
        broker: 'AnotherBroker',
        server: 'AnotherServer',
        account_alias: 'Legacy-Account',
        account_fingerprint: null,
        account_id: secondAccount.id,
      },
    ]);

    const eventColumns = phaseSix.db.prepare('PRAGMA table_info(ea_events)').all() as {
      name: string;
    }[];
    expect(eventColumns.map((column) => column.name)).toContain('account_fingerprint');
    const indexes = phaseSix.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all() as { name: string }[];
    expect(indexes.map((row) => row.name)).toContain('ux_integration_account_map_fingerprint');
    expect(phaseSix.db.pragma('foreign_key_check')).toEqual([]);
    expect(phaseSix.db.pragma('integrity_check', { simple: true })).toBe('ok');
    phaseSix.db.close();
  });

  it('creates the data root and database with restrictive POSIX permissions', () => {
    if (process.platform === 'win32') return;
    const root = tempRoot();
    const runtime = open(root);
    expect(statSync(root).mode & 0o777).toBe(0o700);
    expect(statSync(join(root, 'journal.db')).mode & 0o777).toBe(0o600);
    runtime.db.close();
  });
});
