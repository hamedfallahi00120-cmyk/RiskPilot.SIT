import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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
    expect(runtime.schemaVersion).toBe(11);
    expect(runtime.appliedMigrations).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const rows = runtime.db
      .prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version')
      .all() as { version: number; name: string; checksum: string }[];
    expect(rows).toHaveLength(11);
    expect(rows[0]?.name).toBe('initial');
    expect(rows[1]?.name).toBe('manual_trade_core');
    expect(rows[2]?.name).toBe('daily_preparation');
    expect(rows[3]?.name).toBe('review_psychology_evidence');
    expect(rows[4]?.name).toBe('mt5_readonly_integration');
    expect(rows[5]?.name).toBe('account_fingerprint_mapping');
    expect(rows[6]?.name).toBe('account_scoped_external_identity');
    expect(rows[7]?.name).toBe('instrument_mapping_broker_scope');
    expect(rows[8]?.name).toBe('account_outbox_sources');
    expect(rows[9]?.name).toBe('signed_rebate_costs');
    expect(rows[10]?.name).toBe('outbox_replay_identity');
    expect(rows[0]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[1]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[2]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[3]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[4]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[5]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[6]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[7]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[8]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[9]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[10]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(runtime.db.pragma('user_version', { simple: true })).toBe(11);
    const meta = runtime.db.prepare('SELECT key, value FROM app_meta ORDER BY key').all() as {
      key: string;
      value: string;
    }[];
    expect(meta).toEqual(
      expect.arrayContaining([
        { key: 'app_version', value: 'test' },
        { key: 'db_schema_version', value: '11' },
        { key: 'ea_adapter_version', value: 'mt5-riskpilot/1.0' },
      ]),
    );

    const second = initializeDatabase({
      dataRoot: runtime.dataRoot,
      migrationsDir,
      appVersion: 'test',
    });
    expect(second.appliedMigrations).toEqual([]);
    expect(second.schemaVersion).toBe(11);
    second.db.close();
    runtime.db.close();
  });

  it('adds account source bindings without changing the legacy source', () => {
    const root = tempRoot();
    const dataRoot = join(root, 'data');
    const phaseMigrations = join(root, 'migrations');
    mkdirSync(phaseMigrations, { recursive: true });
    for (const name of readdirSync(migrationsDir).filter((name) =>
      /^000[1-8]_.*\.up\.sql$/.test(name),
    )) {
      copyFileSync(join(migrationsDir, name), join(phaseMigrations, name));
    }
    const phaseEight = initializeDatabase({
      dataRoot,
      migrationsDir: phaseMigrations,
      appVersion: 'test',
    });
    expect(phaseEight.schemaVersion).toBe(8);
    const outboxPath = join(root, 'legacy-outbox');
    phaseEight.db
      .prepare(
        `INSERT INTO integration_sources
          (id, source_type, display_name, platform, status, is_enabled, outbox_path)
         VALUES ('legacy-source', 'mt5_riskpilot', 'RiskPilot MT5', 'MetaTrader5', 'connected', 1, ?)`,
      )
      .run(outboxPath);
    phaseEight.db.close();

    copyFileSync(
      join(migrationsDir, '0009_account_outbox_sources.up.sql'),
      join(phaseMigrations, '0009_account_outbox_sources.up.sql'),
    );
    const upgraded = initializeDatabase({
      dataRoot,
      migrationsDir: phaseMigrations,
      appVersion: 'test',
    });
    expect(upgraded.schemaVersion).toBe(9);
    expect(
      upgraded.db
        .prepare(
          `SELECT account_id, account_fingerprint, outbox_path
           FROM integration_sources WHERE id = 'legacy-source'`,
        )
        .get(),
    ).toEqual({ account_id: null, account_fingerprint: null, outbox_path: outboxPath });
    const indexes = upgraded.db.prepare(`PRAGMA index_list('integration_sources')`).all() as {
      name: string;
    }[];
    expect(indexes.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        'ux_integration_sources_account',
        'ux_integration_sources_fingerprint',
      ]),
    );
    upgraded.db.close();
  });

  it('relaxes the non-negative cost CHECK for signed rebates without losing data', () => {
    const root = tempRoot();
    const dataRoot = join(root, 'data');
    const phaseMigrations = join(root, 'migrations');
    mkdirSync(phaseMigrations, { recursive: true });
    for (const name of readdirSync(migrationsDir).filter((name) =>
      /^000[1-9]_.*\.up\.sql$/.test(name),
    )) {
      copyFileSync(join(migrationsDir, name), join(phaseMigrations, name));
    }

    const phaseNine = initializeDatabase({
      dataRoot,
      migrationsDir: phaseMigrations,
      appVersion: 'test',
    });
    expect(phaseNine.schemaVersion).toBe(9);
    phaseNine.db.exec(`
      INSERT INTO trading_accounts (id, display_name, account_alias, base_currency)
        VALUES ('acc1', 'Account', 'acc1', 'USD');
      INSERT INTO instruments
        (id, symbol, display_name, asset_class, market_venue, currency, quantity_unit)
        VALUES ('ins1', 'US500.i', 'US 500', 'index_cfd', 'MT5', 'USD', 'lot');
      INSERT INTO trading_days (id, trading_date, session_name, instrument_id, account_id)
        VALUES ('td1', '2026-12-05', 'MT5 import', 'ins1', 'acc1');
      INSERT INTO setups
        (id, trading_day_id, instrument_id, account_id, direction_thesis, source)
        VALUES ('s1', 'td1', 'ins1', 'acc1', 'long', 'mt5_riskpilot');
      INSERT INTO positions
        (id, setup_id, account_id, instrument_id, side, trading_date, currency, status, source)
        VALUES ('p1', 's1', 'acc1', 'ins1', 'long', '2026-12-05', 'USD', 'draft', 'mt5_riskpilot');
      INSERT INTO executions
        (id, position_id, execution_type, side, quantity_micros, price_micros,
         occurred_at_utc, commission_micros, fee_micros, source)
        VALUES ('e1', 'p1', 'entry', 'buy', 1000000, 6000000000,
                '2026-12-05T08:00:00.000Z', 2000000, 1000000, 'mt5_riskpilot');
      INSERT INTO deals
        (id, position_id, execution_id, external_deal_id, side, quantity_micros, price_micros,
         commission_micros, fee_micros, occurred_at_utc, source)
        VALUES ('d1', 'p1', 'e1', '1001', 'buy', 1000000, 6000000000,
                2000000, 1000000, '2026-12-05T08:00:00.000Z', 'mt5_riskpilot');
    `);
    phaseNine.db.close();

    copyFileSync(
      join(migrationsDir, '0010_signed_rebate_costs.up.sql'),
      join(phaseMigrations, '0010_signed_rebate_costs.up.sql'),
    );
    const upgraded = initializeDatabase({
      dataRoot,
      migrationsDir: phaseMigrations,
      appVersion: 'test',
    });
    expect(upgraded.schemaVersion).toBe(10);
    expect(upgraded.appliedMigrations).toEqual([10]);
    expect(
      upgraded.db
        .prepare('SELECT id, commission_micros, fee_micros FROM deals WHERE id = ?')
        .get('d1'),
    ).toEqual({ id: 'd1', commission_micros: 2000000, fee_micros: 1000000 });
    expect(upgraded.db.pragma('foreign_key_check')).toEqual([]);

    const schema = upgraded.db
      .prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'table'`)
      .all() as Array<{ name: string; sql: string }>;
    for (const table of ['positions', 'executions', 'deals']) {
      const ddl = schema.find((row) => row.name === table)?.sql ?? '';
      expect(ddl).not.toMatch(/commission_micros\s+IS\s+NULL\s+OR\s+commission_micros\s+>=\s+0/);
      expect(ddl).not.toMatch(/fee_micros\s+IS\s+NULL\s+OR\s+fee_micros\s+>=\s+0/);
    }

    upgraded.db.prepare('UPDATE positions SET commission_micros = ?, fee_micros = ? WHERE id = ?')
      .run(-500000, -250000, 'p1');
    upgraded.db.prepare('UPDATE executions SET commission_micros = ? WHERE id = ?')
      .run(-500000, 'e1');
    upgraded.db.prepare('UPDATE deals SET commission_micros = ? WHERE id = ?')
      .run(-500000, 'd1');
    expect(
      upgraded.db
        .prepare('SELECT commission_micros, fee_micros FROM positions WHERE id = ?')
        .get('p1'),
    ).toEqual({ commission_micros: -500000, fee_micros: -250000 });

    upgraded.db.prepare(`
      INSERT INTO deals
        (id, external_deal_id, side, quantity_micros, price_micros, commission_micros,
         fee_micros, occurred_at_utc, source)
        VALUES ('d2', '2002', 'sell', 500000, 6000000000, -1000000, -500000,
                '2026-12-05T09:00:00.000Z', 'mt5_riskpilot')
    `).run();
    expect(upgraded.db.pragma('foreign_key_check')).toEqual([]);
    upgraded.db.close();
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

  it('upgrades a schema-6 database to schema 7 and scopes external identity by account', () => {
    const root = tempRoot();
    const phaseMigrations = join(root, 'migrations');
    mkdirSync(phaseMigrations, { recursive: true });
    for (const name of [
      '0001_initial.up.sql',
      '0002_manual_trade_core.up.sql',
      '0003_daily_preparation.up.sql',
      '0004_review_psychology_evidence.up.sql',
      '0005_mt5_readonly_integration.up.sql',
      '0006_account_fingerprint_mapping.up.sql',
    ]) {
      copyFileSync(join(migrationsDir, name), join(phaseMigrations, name));
    }

    const dataRoot = join(root, 'data');
    const phaseSix = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseSix.schemaVersion).toBe(6);

    const firstAccount = phaseSix.accounts.create({
      displayName: 'Account One',
      accountAlias: 'account-one',
      broker: 'Broker',
      server: 'Server',
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    const secondAccount = phaseSix.accounts.create({
      displayName: 'Account Two',
      accountAlias: 'account-two',
      broker: 'Broker',
      server: 'Server',
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    const instrument = phaseSix.instruments.create({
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

    const sourceId = '00000000-0000-4000-8000-000000000101';
    const eventId = '00000000-0000-4000-8000-000000000102';
    const dayOne = '00000000-0000-4000-8000-000000000103';
    const dayTwo = '00000000-0000-4000-8000-000000000104';
    const setupOne = '00000000-0000-4000-8000-000000000105';
    const setupTwo = '00000000-0000-4000-8000-000000000106';

    phaseSix.db
      .prepare(
        `INSERT INTO integration_sources
          (id, source_type, display_name, platform, status, is_enabled)
         VALUES (?, 'mt5_riskpilot', 'RiskPilot MT5 (read-only)', 'MetaTrader5', 'disabled', 0)`,
      )
      .run(sourceId);
    phaseSix.db
      .prepare(
        `INSERT INTO ea_events
          (id, event_id, source_id, event_type, schema_version, external_id, occurred_at_utc,
           received_at_utc, idempotency_key, raw_payload_json)
         VALUES (?, 'evt-legacy-1', ?, 'deal.executed', 'mt5-riskpilot/1.0', '1001',
                 '2026-12-05T08:30:00.000Z', '2026-12-05T08:30:01.000Z', 'idem-legacy-1', '{}')`,
      )
      .run(eventId, sourceId);

    for (const [id, date, accountId] of [
      [dayOne, '2026-12-05', firstAccount.id],
      [dayTwo, '2026-12-05', secondAccount.id],
    ] as const) {
      phaseSix.db
        .prepare(
          `INSERT INTO trading_days (id, trading_date, session_name, instrument_id, account_id)
           VALUES (?, ?, 'MT5 import', ?, ?)`,
        )
        .run(id, date, instrument.id, accountId);
    }
    for (const [id, dayId, accountId] of [
      [setupOne, dayOne, firstAccount.id],
      [setupTwo, dayTwo, secondAccount.id],
    ] as const) {
      phaseSix.db
        .prepare(
          `INSERT INTO setups (id, trading_day_id, instrument_id, account_id, direction_thesis, source)
           VALUES (?, ?, ?, ?, 'long', 'mt5_riskpilot')`,
        )
        .run(id, dayId, instrument.id, accountId);
    }
    const ambiguousSetup = '00000000-0000-4000-8000-000000000107';
    const ambiguousDay = '00000000-0000-4000-8000-000000000108';
    phaseSix.db
      .prepare(
        `INSERT INTO trading_days (id, trading_date, session_name, instrument_id, account_id)
         VALUES (?, '2026-12-05', 'MT5 import', ?, NULL)`,
      )
      .run(ambiguousDay, instrument.id);
    phaseSix.db
      .prepare(
        `INSERT INTO setups (id, trading_day_id, instrument_id, account_id, direction_thesis, source)
         VALUES (?, ?, ?, NULL, 'long', 'mt5_riskpilot')`,
      )
      .run(ambiguousSetup, ambiguousDay, instrument.id);

    phaseSix.db
      .prepare(
        `INSERT INTO positions
          (id, setup_id, account_id, instrument_id, external_position_id, side, trading_date,
           currency, source)
         VALUES ('pos-one', ?, ?, ?, '7001', 'long', '2026-12-05', 'USD', 'mt5_riskpilot')`,
      )
      .run(setupOne, firstAccount.id, instrument.id);
    phaseSix.db
      .prepare(
        `INSERT INTO positions
          (id, setup_id, account_id, instrument_id, external_position_id, side, trading_date,
           currency, source)
         VALUES ('pos-ambiguous', ?, NULL, ?, '8001', 'long', '2026-12-05', 'USD', 'mt5_riskpilot')`,
      )
      .run(ambiguousSetup, instrument.id);

    phaseSix.db
      .prepare(
        `INSERT INTO orders
          (id, position_id, external_order_id, side, order_type, quantity_micros, source,
           source_event_id)
         VALUES ('order-one', 'pos-one', '9001', 'buy', 'market', 100000, 'mt5_riskpilot', ?)`,
      )
      .run(eventId);
    phaseSix.db
      .prepare(
        `INSERT INTO orders
          (id, position_id, external_order_id, side, order_type, quantity_micros, source)
         VALUES ('order-ambiguous', 'pos-ambiguous', '9002', 'buy', 'market', 100000,
                 'mt5_riskpilot')`,
      )
      .run();
    phaseSix.db
      .prepare(
        `INSERT INTO executions
          (id, position_id, external_deal_id, execution_type, side, quantity_micros,
           price_micros, occurred_at_utc, source, source_event_id)
         VALUES ('execution-one', 'pos-one', '1001', 'entry', 'buy', 100000, 6000000000,
                 '2026-12-05T08:30:00.000Z', 'mt5_riskpilot', ?)`,
      )
      .run(eventId);
    phaseSix.db
      .prepare(
        `INSERT INTO executions
          (id, position_id, external_deal_id, execution_type, side, quantity_micros,
           price_micros, occurred_at_utc, source)
         VALUES ('execution-ambiguous', 'pos-ambiguous', '1002', 'entry', 'buy', 100000,
                 6000000000, '2026-12-05T08:30:00.000Z', 'mt5_riskpilot')`,
      )
      .run();
    phaseSix.db
      .prepare(
        `INSERT INTO deals
          (id, position_id, external_deal_id, side, quantity_micros, price_micros,
           occurred_at_utc, source, source_event_id)
         VALUES ('deal-one', 'pos-one', '1001', 'buy', 100000, 6000000000,
                 '2026-12-05T08:30:00.000Z', 'mt5_riskpilot', ?)`,
      )
      .run(eventId);
    phaseSix.db
      .prepare(
        `INSERT INTO deals
          (id, position_id, external_deal_id, side, quantity_micros, price_micros,
           occurred_at_utc, source)
         VALUES ('deal-ambiguous', 'pos-ambiguous', '1002', 'buy', 100000, 6000000000,
                 '2026-12-05T08:30:00.000Z', 'mt5_riskpilot')`,
      )
      .run();
    phaseSix.db
      .prepare(
        `INSERT INTO deals
          (id, position_id, external_deal_id, side, quantity_micros, price_micros,
           occurred_at_utc, source)
         VALUES ('deal-orphan', NULL, '1003', 'buy', 100000, 6000000000,
                 '2026-12-05T08:30:00.000Z', 'mt5_riskpilot')`,
      )
      .run();
    phaseSix.db.close();

    copyFileSync(
      join(migrationsDir, '0007_account_scoped_external_identity.up.sql'),
      join(phaseMigrations, '0007_account_scoped_external_identity.up.sql'),
    );
    const phaseSeven = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseSeven.schemaVersion).toBe(7);
    expect(phaseSeven.appliedMigrations).toEqual([7]);

    const positionColumns = phaseSeven.db.prepare('PRAGMA table_info(positions)').all() as {
      name: string;
    }[];
    expect(positionColumns.map((column) => column.name)).toContain('source_id');
    for (const table of ['orders', 'executions', 'deals']) {
      const columns = phaseSeven.db.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string;
      }[];
      expect(columns.map((column) => column.name)).toEqual(
        expect.arrayContaining(['source_id', 'account_id']),
      );
    }

    const scoped = phaseSeven.db
      .prepare(
        `SELECT id, source_id, account_id FROM positions
         WHERE external_position_id = '7001'`,
      )
      .get() as { id: string; source_id: string; account_id: string };
    expect(scoped).toEqual({ id: 'pos-one', source_id: sourceId, account_id: firstAccount.id });

    const backfilled = phaseSeven.db
      .prepare(
        `SELECT
           (SELECT account_id FROM orders WHERE id = 'order-one') AS order_account,
           (SELECT account_id FROM executions WHERE id = 'execution-one') AS execution_account,
           (SELECT account_id FROM deals WHERE id = 'deal-one') AS deal_account,
           (SELECT source_id FROM orders WHERE id = 'order-one') AS order_source,
           (SELECT source_id FROM executions WHERE id = 'execution-one') AS execution_source,
           (SELECT source_id FROM deals WHERE id = 'deal-one') AS deal_source,
           (SELECT account_id FROM positions WHERE id = 'pos-ambiguous') AS ambiguous_account`,
      )
      .get() as Record<string, string | null>;
    expect(backfilled).toEqual({
      order_account: firstAccount.id,
      execution_account: firstAccount.id,
      deal_account: firstAccount.id,
      order_source: sourceId,
      execution_source: sourceId,
      deal_source: sourceId,
      ambiguous_account: null,
    });

    const quarantine = phaseSeven.db
      .prepare(
        `SELECT entity_table, entity_id, reason FROM integration_identity_quarantine
         ORDER BY entity_table, entity_id`,
      )
      .all() as Array<{ entity_table: string; entity_id: string; reason: string }>;
    expect(quarantine).toEqual([
      { entity_table: 'deals', entity_id: 'deal-ambiguous', reason: 'ACCOUNT_UNRESOLVED' },
      { entity_table: 'deals', entity_id: 'deal-orphan', reason: 'ACCOUNT_UNRESOLVED' },
      {
        entity_table: 'executions',
        entity_id: 'execution-ambiguous',
        reason: 'ACCOUNT_UNRESOLVED',
      },
      { entity_table: 'orders', entity_id: 'order-ambiguous', reason: 'ACCOUNT_UNRESOLVED' },
      { entity_table: 'positions', entity_id: 'pos-ambiguous', reason: 'ACCOUNT_UNRESOLVED' },
    ]);

    const indexes = phaseSeven.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all() as { name: string }[];
    const indexNames = indexes.map((row) => row.name);
    expect(indexNames).not.toContain('ux_positions_external');
    expect(indexNames).not.toContain('ux_deals_external');
    expect(indexNames).toEqual(
      expect.arrayContaining([
        'ux_positions_external_account',
        'ux_orders_external_account',
        'ux_executions_external_account',
        'ux_deals_external_account',
      ]),
    );

    const insertPosition = phaseSeven.db.prepare(
      `INSERT INTO positions
        (id, setup_id, account_id, instrument_id, external_position_id, side, trading_date,
         currency, source, source_id)
       VALUES (?, ?, ?, ?, '7001', 'long', '2026-12-05', 'USD', 'mt5_riskpilot', ?)`,
    );
    expect(() =>
      insertPosition.run('pos-two', setupTwo, secondAccount.id, instrument.id, sourceId),
    ).not.toThrow();
    expect(() =>
      insertPosition.run('pos-one-dup', setupOne, firstAccount.id, instrument.id, sourceId),
    ).toThrow();

    const insertDeal = phaseSeven.db.prepare(
      `INSERT INTO deals
        (id, position_id, external_deal_id, side, quantity_micros, price_micros,
         occurred_at_utc, source, source_id, account_id)
       VALUES (?, ?, '1001', 'buy', 100000, 6000000000, '2026-12-05T08:30:00.000Z',
               'mt5_riskpilot', ?, ?)`,
    );
    expect(() => insertDeal.run('deal-two', 'pos-two', sourceId, secondAccount.id)).not.toThrow();
    expect(() => insertDeal.run('deal-one-dup', 'pos-one', sourceId, firstAccount.id)).toThrow();

    const insertOrder = phaseSeven.db.prepare(
      `INSERT INTO orders
        (id, position_id, external_order_id, side, order_type, quantity_micros, source,
         source_id, account_id)
       VALUES (?, ?, '9001', 'buy', 'market', 100000, 'mt5_riskpilot', ?, ?)`,
    );
    expect(() => insertOrder.run('order-two', 'pos-two', sourceId, secondAccount.id)).not.toThrow();
    expect(() => insertOrder.run('order-one-dup', 'pos-one', sourceId, firstAccount.id)).toThrow();

    const insertExecution = phaseSeven.db.prepare(
      `INSERT INTO executions
        (id, position_id, external_deal_id, execution_type, side, quantity_micros,
         price_micros, occurred_at_utc, source, source_id, account_id)
       VALUES (?, ?, '1001', 'entry', 'buy', 100000, 6000000000,
               '2026-12-05T08:30:00.000Z', 'mt5_riskpilot', ?, ?)`,
    );
    expect(() =>
      insertExecution.run('execution-two', 'pos-two', sourceId, secondAccount.id),
    ).not.toThrow();
    expect(() =>
      insertExecution.run('execution-one-dup', 'pos-one', sourceId, firstAccount.id),
    ).toThrow();

    expect(phaseSeven.db.pragma('foreign_key_check')).toEqual([]);
    expect(phaseSeven.db.pragma('integrity_check', { simple: true })).toBe('ok');
    phaseSeven.db.close();
  });

  it('upgrades a schema-7 database to schema 8 and scopes instrument mappings by broker and server', () => {
    const root = tempRoot();
    const phaseMigrations = join(root, 'migrations');
    mkdirSync(phaseMigrations, { recursive: true });
    for (const name of [
      '0001_initial.up.sql',
      '0002_manual_trade_core.up.sql',
      '0003_daily_preparation.up.sql',
      '0004_review_psychology_evidence.up.sql',
      '0005_mt5_readonly_integration.up.sql',
      '0006_account_fingerprint_mapping.up.sql',
      '0007_account_scoped_external_identity.up.sql',
    ]) {
      copyFileSync(join(migrationsDir, name), join(phaseMigrations, name));
    }

    const dataRoot = join(root, 'data');
    const phaseSeven = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseSeven.schemaVersion).toBe(7);

    const source = { id: 'source-phase-eight' };
    phaseSeven.db
      .prepare(
        `INSERT INTO integration_sources (id, source_type, display_name, platform)
         VALUES (?, 'mt5_riskpilot', 'MT5', 'MetaTrader5')`,
      )
      .run(source.id);
    const instrument = phaseSeven.instruments.create({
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

    const insertEvent = phaseSeven.db.prepare(
      `INSERT INTO ea_events
        (id, event_id, source_id, event_type, schema_version, external_id, occurred_at_utc,
         received_at_utc, idempotency_key, raw_payload_json, broker, server, symbol)
       VALUES (?, ?, ?, 'deal.executed', 'mt5-riskpilot/1.0', ?, '2026-12-05T08:30:00.000Z',
               '2026-12-05T08:30:01.000Z', ?, '{}', ?, ?, ?)`,
    );
    insertEvent.run(
      'event-resolved',
      'evt-resolved',
      source.id,
      'resolved-1',
      'idem-resolved-1',
      'BrokerA',
      'ServerA',
      'US500.i',
    );
    insertEvent.run(
      'event-ambiguous-1',
      'evt-ambiguous-1',
      source.id,
      'ambiguous-1',
      'idem-ambiguous-1',
      'BrokerA',
      'ServerA',
      'XAUUSD',
    );
    insertEvent.run(
      'event-ambiguous-2',
      'evt-ambiguous-2',
      source.id,
      'ambiguous-2',
      'idem-ambiguous-2',
      'BrokerB',
      'ServerB',
      'XAUUSD',
    );

    const insertLegacyMap = phaseSeven.db.prepare(
      `INSERT INTO integration_instrument_maps
        (id, source_id, symbol, asset_class, instrument_id)
       VALUES (?, ?, ?, ?, ?)`,
    );
    insertLegacyMap.run('map-resolved', source.id, 'US500.i', 'index_cfd', instrument.id);
    insertLegacyMap.run('map-ambiguous', source.id, 'XAUUSD', 'index_cfd', instrument.id);
    phaseSeven.db.close();

    copyFileSync(
      join(migrationsDir, '0008_instrument_mapping_broker_scope.up.sql'),
      join(phaseMigrations, '0008_instrument_mapping_broker_scope.up.sql'),
    );
    const phaseEight = initializeDatabase({ dataRoot, migrationsDir: phaseMigrations });
    expect(phaseEight.schemaVersion).toBe(8);
    expect(phaseEight.appliedMigrations).toEqual([8]);

    const columns = phaseEight.db
      .prepare('PRAGMA table_info(integration_instrument_maps)')
      .all() as {
      name: string;
    }[];
    const columnNames = columns.map((column) => column.name);
    expect(columnNames).toEqual(
      expect.arrayContaining(['broker', 'server', 'raw_symbol', 'asset_class', 'instrument_id']),
    );
    expect(columnNames).not.toContain('symbol');

    const migrated = phaseEight.db
      .prepare(`SELECT id, broker, server, raw_symbol FROM integration_instrument_maps ORDER BY id`)
      .all() as Array<{ id: string; broker: string; server: string; raw_symbol: string }>;
    expect(migrated).toEqual([
      { id: 'map-ambiguous', broker: '', server: '', raw_symbol: 'XAUUSD' },
      { id: 'map-resolved', broker: 'BrokerA', server: 'ServerA', raw_symbol: 'US500.i' },
    ]);

    const insertMap = phaseEight.db.prepare(
      `INSERT INTO integration_instrument_maps
        (id, source_id, broker, server, raw_symbol, asset_class, instrument_id)
       VALUES (?, ?, ?, ?, ?, 'index_cfd', ?)`,
    );
    expect(() =>
      insertMap.run('map-dup', source.id, 'BrokerA', 'ServerA', 'US500.i', instrument.id),
    ).toThrow();
    expect(() =>
      insertMap.run('map-other-broker', source.id, 'BrokerB', 'ServerB', 'US500.i', instrument.id),
    ).not.toThrow();

    const indexes = phaseEight.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all() as { name: string }[];
    expect(indexes.map((row) => row.name)).toContain('ux_integration_instrument_map');

    expect(phaseEight.db.pragma('foreign_key_check')).toEqual([]);
    expect(phaseEight.db.pragma('integrity_check', { simple: true })).toBe('ok');
    phaseEight.db.close();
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
