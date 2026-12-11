import {
  copyFileSync,
  existsSync,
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
import { initializeDatabase } from '@data/db/database';
import { initializeWorkspace, type WorkspaceRuntime } from '@data/db/workspace';
import { openDatabase } from '@data/db/connection';
import { MigrationError } from '@data/db/migration-runner';
import {
  LEGACY_PREFERENCES_MIGRATION_KEY,
  type LegacyPreferenceEntry,
} from '@data/services/workspace-preferences-service';
import { ServiceError } from '@data/services/service-errors';
import { uuidv7 } from '@domain/trading/uuid';

const journalMigrationsDir = join(process.cwd(), 'data', 'migrations');
const workspaceMigrationsDir = join(journalMigrationsDir, 'workspace');
const tempRoots: string[] = [];
const openWorkspaces: WorkspaceRuntime[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-workspace-'));
  tempRoots.push(root);
  return root;
}

function openWorkspace(
  root: string,
  legacyPreferences: readonly LegacyPreferenceEntry[] = [],
): WorkspaceRuntime {
  const workspace = initializeWorkspace({
    dataRoot: root,
    migrationsDir: workspaceMigrationsDir,
    appVersion: 'test',
    legacyPreferences,
  });
  openWorkspaces.push(workspace);
  return workspace;
}

afterEach(() => {
  while (openWorkspaces.length > 0) {
    openWorkspaces.pop()?.close();
  }
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe('workspace database bootstrap', () => {
  it('creates and reopens an independent workspace database', () => {
    const root = tempRoot();
    const first = openWorkspace(root);

    expect(first.schemaVersion).toBe(4);
    expect(first.appliedMigrations).toEqual([1, 2, 3, 4]);
    expect(first.preferenceImport).toMatchObject({
      status: 'completed',
      parity: true,
      sourceEntryCount: 0,
    });
    const tables = first.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[];
    expect(tables.map((table) => table.name)).toEqual(
      expect.arrayContaining([
        'workspace_meta',
        'workspace_settings',
        'account_storage',
        'account_storage_history',
        'account_database_paths',
        'account_database_move_events',
        'account_split_migrations',
      ]),
    );
    expect(first.meta.get('app_version')).toBe('test');
    expect(first.meta.get('workspace_schema_version')).toBe('4');
    expect(statSync(join(root, 'workspace.db')).mode & 0o777).toBe(0o600);

    const accountId = uuidv7();
    first.accounts.register({ accountId });
    first.preferences.set('language', '"fa"');
    first.close();
    openWorkspaces.pop();

    const second = openWorkspace(root);
    expect(second.schemaVersion).toBe(4);
    expect(second.appliedMigrations).toEqual([]);
    expect(second.preferences.get('language')).toBe('"fa"');
    expect(second.accounts.get(accountId)).toMatchObject({
      accountId,
      storageMode: 'legacy_shared',
      storageRelpath: 'journal.db',
    });
    expect(existsSync(join(root, 'journal.db'))).toBe(false);
  });

  it('leaves an existing journal database readable and byte-identical', () => {
    const root = tempRoot();
    const journal = initializeDatabase({
      dataRoot: root,
      migrationsDir: journalMigrationsDir,
      appVersion: 'test',
    });
    journal.preferences.update({ language: 'fa', theme: 'dark', lastScreen: 'journal' });
    const legacyPreferences = journal.preferences.exportAll();
    journal.db.close();

    const before = readFileSync(join(root, 'journal.db'));
    const workspace = openWorkspace(root, legacyPreferences);
    expect(workspace.preferenceImport.parity).toBe(true);
    workspace.close();
    openWorkspaces.pop();

    expect(readFileSync(join(root, 'journal.db'))).toEqual(before);

    const reopened = initializeDatabase({
      dataRoot: root,
      migrationsDir: journalMigrationsDir,
      appVersion: 'test',
    });
    expect(reopened.preferences.get().preferences).toMatchObject({
      language: 'fa',
      theme: 'dark',
      lastScreen: 'journal',
    });
    const workspaceTables = reopened.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'workspace%'")
      .all();
    expect(workspaceTables).toEqual([]);
    const stored = reopened.db.prepare('SELECT COUNT(*) AS count FROM app_settings').get() as {
      count: number;
    };
    expect(stored.count).toBe(legacyPreferences.length);
    reopened.db.close();
  });
});

describe('workspace preference migration', () => {
  function journalPreferences(root: string): LegacyPreferenceEntry[] {
    const journal = initializeDatabase({
      dataRoot: root,
      migrationsDir: journalMigrationsDir,
      appVersion: 'test',
    });
    journal.preferences.update({ language: 'fa', theme: 'dark', lastScreen: 'journal' });
    const entries = journal.preferences.exportAll();
    journal.db.close();
    return entries;
  }

  it('copies preferences idempotently and proves parity', () => {
    const root = tempRoot();
    const legacy = journalPreferences(root);
    const workspace = openWorkspace(root, legacy);

    expect(workspace.preferenceImport).toMatchObject({
      status: 'completed',
      parity: true,
      conflicts: [],
      invalidKeys: [],
    });
    expect(workspace.preferenceImport.copiedKeys).toHaveLength(legacy.length);
    const stored = workspace.preferences.getAll();
    for (const entry of legacy) {
      expect(stored[entry.key]).toBe(entry.valueJson);
    }

    const second = workspace.preferences.importLegacy(legacy);
    expect(second.copiedKeys).toEqual([]);
    expect(second.preservedKeys).toHaveLength(legacy.length);
    expect(second.parity).toBe(true);
    const rows = workspace.db.prepare('SELECT COUNT(*) AS count FROM workspace_settings').get() as {
      count: number;
    };
    expect(rows.count).toBe(legacy.length);

    const marker = JSON.parse(workspace.meta.get(LEGACY_PREFERENCES_MIGRATION_KEY) ?? 'null') as {
      status: string;
      parity: boolean;
      sourceSha256: string;
    };
    expect(marker).toMatchObject({ status: 'completed', parity: true });
    expect(marker.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('preserves workspace values and reports conflicts instead of overwriting', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    workspace.preferences.set('language', '"fa"');

    const result = workspace.preferences.importLegacy([
      { key: 'language', valueJson: '"en"' },
      { key: 'theme', valueJson: '"dark"' },
    ]);

    expect(result.status).toBe('completed_with_conflicts');
    expect(result.parity).toBe(false);
    expect(result.copiedKeys).toEqual(['theme']);
    expect(result.preservedKeys).toEqual([]);
    expect(result.conflicts).toEqual([
      { key: 'language', workspaceValueJson: '"fa"', legacyValueJson: '"en"' },
    ]);
    expect(workspace.preferences.get('language')).toBe('"fa"');
    expect(workspace.preferences.get('theme')).toBe('"dark"');
    expect(
      workspace.preferences.verifyParity([{ key: 'language', valueJson: '"en"' }]),
    ).toMatchObject({
      parity: false,
      conflicts: [{ key: 'language' }],
    });
  });

  it('heals an interrupted preference copy without duplicating rows', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    workspace.preferences.set('language', '"fa"');
    workspace.db
      .prepare('DELETE FROM workspace_meta WHERE key = ?')
      .run(LEGACY_PREFERENCES_MIGRATION_KEY);

    const result = workspace.preferences.importLegacy([
      { key: 'language', valueJson: '"fa"' },
      { key: 'theme', valueJson: '"dark"' },
    ]);

    expect(result.copiedKeys).toEqual(['theme']);
    expect(result.preservedKeys).toEqual(['language']);
    expect(result.parity).toBe(true);
    expect(workspace.meta.get(LEGACY_PREFERENCES_MIGRATION_KEY)).not.toBeNull();
    const rows = workspace.db.prepare('SELECT COUNT(*) AS count FROM workspace_settings').get() as {
      count: number;
    };
    expect(rows.count).toBe(2);

    const again = workspace.preferences.importLegacy([
      { key: 'language', valueJson: '"fa"' },
      { key: 'theme', valueJson: '"dark"' },
    ]);
    expect(again.copiedKeys).toEqual([]);
    expect(again.parity).toBe(true);
  });

  it('rejects malformed legacy values without copying them', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);

    const result = workspace.preferences.importLegacy([
      { key: 'language', valueJson: '"fa"' },
      { key: 'broken', valueJson: '{not-json' },
    ]);

    expect(result.status).toBe('completed_with_conflicts');
    expect(result.parity).toBe(false);
    expect(result.invalidKeys).toEqual(['broken']);
    expect(workspace.preferences.get('broken')).toBeNull();
    expect(workspace.preferences.get('language')).toBe('"fa"');
  });
});

describe('workspace migrations', () => {
  it('rolls back an interrupted migration and resumes forward-only', () => {
    const root = tempRoot();
    const migrationsDir = join(root, 'workspace-migrations');
    mkdirSync(migrationsDir, { recursive: true });
    copyFileSync(
      join(workspaceMigrationsDir, '0001_workspace_registry.up.sql'),
      join(migrationsDir, '0001_workspace_registry.up.sql'),
    );
    const secondMigration = join(migrationsDir, '0002_probe.up.sql');
    writeFileSync(
      secondMigration,
      `CREATE TABLE workspace_partial_probe (id TEXT PRIMARY KEY NOT NULL) STRICT;
       INSERT INTO missing_table (id) VALUES ('x');
      `,
    );

    expect(() =>
      initializeWorkspace({ dataRoot: root, migrationsDir, appVersion: 'test' }),
    ).toThrow(MigrationError);

    const interrupted = openDatabase({ filename: join(root, 'workspace.db') });
    const applied = interrupted
      .prepare('SELECT version FROM schema_migrations ORDER BY version')
      .all() as { version: number }[];
    expect(applied).toEqual([{ version: 1 }]);
    const partial = interrupted
      .prepare("SELECT name FROM sqlite_master WHERE name = 'workspace_partial_probe'")
      .all();
    expect(partial).toEqual([]);
    interrupted.close();

    writeFileSync(
      secondMigration,
      'CREATE TABLE workspace_extra_probe (id TEXT PRIMARY KEY NOT NULL) STRICT;',
    );
    const resumed = initializeWorkspace({ dataRoot: root, migrationsDir, appVersion: 'test' });
    openWorkspaces.push(resumed);
    expect(resumed.schemaVersion).toBe(2);
    expect(resumed.appliedMigrations).toEqual([2]);
    expect(
      resumed.db
        .prepare("SELECT name FROM sqlite_master WHERE name = 'workspace_extra_probe'")
        .get(),
    ).toBeTruthy();
    resumed.close();
    openWorkspaces.pop();

    writeFileSync(secondMigration, 'CREATE TABLE workspace_tampered_probe (id TEXT) STRICT;');
    expect(() =>
      initializeWorkspace({ dataRoot: root, migrationsDir, appVersion: 'test' }),
    ).toThrow(/checksum mismatch/i);
  });

  it('records checksummed workspace migrations', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    const rows = workspace.db
      .prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version')
      .all() as { version: number; name: string; checksum: string }[];
    expect(rows).toEqual([
      {
        version: 1,
        name: 'workspace_registry',
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      {
        version: 2,
        name: 'account_database_paths',
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      {
        version: 3,
        name: 'account_database_move_events',
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      {
        version: 4,
        name: 'account_split_migrations',
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    ]);
    expect(workspace.db.pragma('user_version', { simple: true })).toBe(4);
    expect(workspace.db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(workspace.db.pragma('secure_delete', { simple: true })).toBe(1);
  });
});

describe('workspace account registry', () => {
  it('registers accounts and rejects duplicate account and path registrations', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    const accountA = uuidv7();
    const accountB = uuidv7();
    const accountC = uuidv7();
    const accountD = uuidv7();

    const registered = workspace.accounts.register({ accountId: accountA });
    expect(registered).toMatchObject({
      accountId: accountA,
      storageMode: 'legacy_shared',
      storageRelpath: 'journal.db',
    });
    expect(workspace.accounts.history(accountA)).toHaveLength(1);
    expect(workspace.accounts.history(accountA)[0]).toMatchObject({
      action: 'registered',
      previousStorageMode: null,
      newStorageMode: 'legacy_shared',
      newStorageRelpath: 'journal.db',
    });

    expect(() => workspace.accounts.register({ accountId: accountA })).toThrowError(
      expect.objectContaining({ code: 'DUPLICATE_ACCOUNT_STORAGE' }),
    );
    expect(workspace.accounts.list()).toHaveLength(1);

    workspace.accounts.register({
      accountId: accountB,
      storageMode: 'dedicated',
      storageRelpath: 'accounts/b.db',
    });
    expect(() =>
      workspace.accounts.register({
        accountId: accountC,
        storageMode: 'dedicated',
        storageRelpath: 'accounts/b.db',
      }),
    ).toThrowError(expect.objectContaining({ code: 'DUPLICATE_STORAGE_PATH' }));
    expect(workspace.accounts.get(accountC)).toBeNull();
    expect(workspace.accounts.history(accountC)).toEqual([]);

    workspace.accounts.register({ accountId: accountD });
    expect(workspace.accounts.get(accountD)).toMatchObject({
      storageMode: 'legacy_shared',
      storageRelpath: 'journal.db',
    });
  });

  it('updates storage mappings transactionally and records history', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    const accountA = uuidv7();
    const accountB = uuidv7();
    workspace.accounts.register({ accountId: accountA });
    workspace.accounts.register({ accountId: accountB });

    const assigned = workspace.accounts.assignStorage(accountA, 'accounts/a.db');
    expect(assigned).toMatchObject({
      accountId: accountA,
      storageMode: 'dedicated',
      storageRelpath: 'accounts/a.db',
    });
    expect(workspace.accounts.history(accountA).map((row) => row.action)).toEqual([
      'registered',
      'storage_assigned',
    ]);

    const changed = workspace.accounts.assignStorage(accountA, 'accounts/a2.db');
    expect(changed.storageRelpath).toBe('accounts/a2.db');
    const history = workspace.accounts.history(accountA);
    expect(history.map((row) => row.action)).toEqual([
      'registered',
      'storage_assigned',
      'storage_changed',
    ]);
    expect(history[2]).toMatchObject({
      previousStorageMode: 'dedicated',
      previousStorageRelpath: 'accounts/a.db',
      newStorageMode: 'dedicated',
      newStorageRelpath: 'accounts/a2.db',
    });

    workspace.accounts.assignStorage(accountB, 'accounts/b.db');
    expect(() => workspace.accounts.assignStorage(accountA, 'accounts/b.db')).toThrowError(
      expect.objectContaining({ code: 'DUPLICATE_STORAGE_PATH' }),
    );
    expect(workspace.accounts.get(accountA)?.storageRelpath).toBe('accounts/a2.db');
    expect(workspace.accounts.history(accountA)).toHaveLength(3);

    expect(() => workspace.accounts.assignStorage(uuidv7(), 'accounts/missing.db')).toThrowError(
      expect.objectContaining({ code: 'NOT_FOUND' }),
    );
  });

  it('rolls back a registration when its history row cannot be written', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    const accountId = uuidv7();
    workspace.db.exec('DROP TABLE account_storage_history');

    expect(() => workspace.accounts.register({ accountId })).toThrow();
    expect(workspace.accounts.get(accountId)).toBeNull();
  });

  it('rejects unsafe paths and keeps history append-only', () => {
    const root = tempRoot();
    const workspace = openWorkspace(root);
    const accountId = uuidv7();

    for (const storageRelpath of [
      '../escape.db',
      '/absolute.db',
      'C:\\accounts\\a.db',
      'accounts/a.txt',
      'journal.db',
      'workspace.db',
    ]) {
      expect(() =>
        workspace.accounts.register({
          accountId,
          storageMode: 'dedicated',
          storageRelpath,
        }),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    }
    expect(workspace.accounts.list()).toEqual([]);
    expect(() => workspace.accounts.register({ accountId: 'not-a-uuid' })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );

    workspace.accounts.register({ accountId });
    const historyId = workspace.accounts.history(accountId)[0]?.id ?? '';
    expect(() =>
      workspace.db
        .prepare('UPDATE account_storage_history SET action = ? WHERE id = ?')
        .run('storage_changed', historyId),
    ).toThrow(/append-only/);
    expect(() =>
      workspace.db.prepare('DELETE FROM account_storage_history WHERE id = ?').run(historyId),
    ).toThrow(/append-only/);
  });
});

describe('workspace database protection', () => {
  it('refuses to write exports over the workspace database', () => {
    const root = tempRoot();
    const journal = initializeDatabase({
      dataRoot: root,
      migrationsDir: journalMigrationsDir,
      appVersion: 'test',
    });
    const workspace = openWorkspace(root);
    workspace.close();
    openWorkspaces.pop();

    const before = readFileSync(join(root, 'workspace.db'));
    expect(() => journal.data.exportJson(join(root, 'workspace.db'))).toThrow(ServiceError);
    expect(() => journal.data.exportJson(join(root, 'workspace.db-wal'))).toThrow(ServiceError);
    expect(readFileSync(join(root, 'workspace.db'))).toEqual(before);
    journal.db.close();
  });
});
