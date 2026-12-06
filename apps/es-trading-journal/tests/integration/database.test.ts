import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    expect(runtime.schemaVersion).toBe(5);
    expect(runtime.appliedMigrations).toEqual([1, 2, 3, 4, 5]);
    const rows = runtime.db
      .prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version')
      .all() as { version: number; name: string; checksum: string }[];
    expect(rows).toHaveLength(5);
    expect(rows[0]?.name).toBe('initial');
    expect(rows[1]?.name).toBe('manual_trade_core');
    expect(rows[2]?.name).toBe('daily_preparation');
    expect(rows[3]?.name).toBe('review_psychology_evidence');
    expect(rows[4]?.name).toBe('mt5_readonly_integration');
    expect(rows[0]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[1]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[2]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[3]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[4]?.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(runtime.db.pragma('user_version', { simple: true })).toBe(5);
    const meta = runtime.db.prepare('SELECT key, value FROM app_meta ORDER BY key').all() as {
      key: string;
      value: string;
    }[];
    expect(meta).toEqual(
      expect.arrayContaining([
        { key: 'app_version', value: 'test' },
        { key: 'db_schema_version', value: '5' },
        { key: 'ea_adapter_version', value: 'mt5-riskpilot/1.0' },
      ]),
    );

    const second = initializeDatabase({
      dataRoot: runtime.dataRoot,
      migrationsDir,
      appVersion: 'test',
    });
    expect(second.appliedMigrations).toEqual([]);
    expect(second.schemaVersion).toBe(5);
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
