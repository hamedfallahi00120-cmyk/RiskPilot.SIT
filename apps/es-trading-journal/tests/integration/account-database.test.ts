import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initializeDatabase } from '@data/db/database';
import { openAccountRuntime, type AccountRuntime } from '@data/db/account-database';
import { AccountRuntimeRegistry } from '@data/db/account-runtime-registry';
import { openDatabase, type JournalDatabase } from '@data/db/connection';
import {
  readCatalogueSnapshot,
  type CatalogueSnapshot,
  type SqlValue,
} from '@data/services/catalogue-replication';
import {
  ACCOUNT_DATABASE_META_KEYS,
  AccountDatabaseMetaRepository,
} from '@data/repositories/account-database-meta-repository';
import { uuidv7 } from '@domain/trading/uuid';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;

const tempRoots: string[] = [];
const openRuntimes: AccountRuntime[] = [];
const openJournals: JournalDatabase[] = [];
const registries: AccountRuntimeRegistry[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-account-'));
  tempRoots.push(root);
  return root;
}

function accountsDir(root: string): string {
  const dir = join(root, 'accounts');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function sharedCatalogue(root: string): CatalogueSnapshot {
  const journal = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  try {
    return readCatalogueSnapshot(journal.db);
  } finally {
    journal.db.close();
  }
}

interface AccountOptionsOverrides {
  create?: boolean;
  catalogueRevision?: number;
}

function accountOptions(
  root: string,
  name: string,
  accountId: string,
  accountFingerprint: string,
  catalogue: CatalogueSnapshot,
  overrides: AccountOptionsOverrides = {},
) {
  return {
    filename: join(accountsDir(root), name),
    migrationsDir,
    identity: {
      accountId,
      accountFingerprint,
      catalogueRevision: overrides.catalogueRevision ?? 1,
    },
    catalogue,
    appVersion: 'test',
    create: overrides.create ?? true,
  };
}

function open(root: string, options: ReturnType<typeof accountOptions>): AccountRuntime {
  const runtime = openAccountRuntime(options);
  openRuntimes.push(runtime);
  return runtime;
}

function rowsById(rows: Record<string, SqlValue>[]): Record<string, SqlValue>[] {
  return [...rows].sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

afterEach(() => {
  while (registries.length > 0) registries.pop()?.closeAll();
  while (openRuntimes.length > 0) openRuntimes.pop()?.close();
  while (openJournals.length > 0) {
    const db = openJournals.pop();
    if (db?.open) db.close();
  }
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe('explicit filename bootstrap', () => {
  it('opens the journal database at the exact path instead of dataRoot/journal.db', () => {
    const root = tempRoot();
    const explicitDir = join(root, 'explicit');
    mkdirSync(explicitDir, { recursive: true });
    const filename = join(explicitDir, 'custom.db');

    const runtime = initializeDatabase({
      dataRoot: root,
      filename,
      migrationsDir,
      appVersion: 'test',
    });
    openJournals.push(runtime.db);

    expect(existsSync(filename)).toBe(true);
    expect(existsSync(join(root, 'journal.db'))).toBe(false);
    expect(runtime.schemaVersion).toBe(10);
  });
});

describe('account runtime lifecycle', () => {
  it('opens two independent account databases and closes one without affecting the other', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const registry = new AccountRuntimeRegistry();
    registries.push(registry);
    const accountA = uuidv7();
    const accountB = uuidv7();

    const a = registry.open(accountOptions(root, 'a.db', accountA, FINGERPRINT_A, catalogue));
    const b = registry.open(accountOptions(root, 'b.db', accountB, FINGERPRINT_B, catalogue));

    expect(a.identity.accountId).toBe(accountA);
    expect(b.identity.accountId).toBe(accountB);
    expect(a.identity.accountDbUuid).not.toBe(b.identity.accountDbUuid);
    expect(a.filename).not.toBe(b.filename);
    expect(a.schemaVersion).toBe(10);
    expect(b.schemaVersion).toBe(10);
    const migrationsA = a.db
      .prepare('SELECT version FROM schema_migrations ORDER BY version')
      .all();
    const migrationsB = b.db
      .prepare('SELECT version FROM schema_migrations ORDER BY version')
      .all();
    expect(migrationsA).toHaveLength(10);
    expect(migrationsB).toEqual(migrationsA);
    expect(a.instruments.list().map((instrument) => instrument.symbol)).toEqual(['ES', 'MES']);
    expect(b.instruments.list().map((instrument) => instrument.symbol)).toEqual(['ES', 'MES']);
    expect(a.db.pragma('foreign_key_check')).toEqual([]);
    expect(b.db.pragma('foreign_key_check')).toEqual([]);

    expect(registry.close(accountA)).toBe(true);
    expect(a.db.open).toBe(false);
    expect(registry.get(accountA)).toBeNull();
    expect(b.db.open).toBe(true);
    expect(registry.has(accountB)).toBe(true);
    expect(b.instruments.list()).toHaveLength(2);

    registry.close(accountB);
    expect(b.db.open).toBe(false);
  });

  it('rejects opening the same account or the same file twice', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const registry = new AccountRuntimeRegistry();
    registries.push(registry);
    const accountA = uuidv7();
    const accountB = uuidv7();
    const optionsA = accountOptions(root, 'a.db', accountA, FINGERPRINT_A, catalogue);

    registry.open(optionsA);
    expect(() => registry.open(optionsA)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_ALREADY_OPEN' }),
    );

    const samePathOtherAccount = accountOptions(root, 'a.db', accountB, FINGERPRINT_B, catalogue);
    expect(() => registry.open(samePathOtherAccount)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_PATH_IN_USE' }),
    );
  });

  it('records verifiable identity metadata in app_meta', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const accountId = uuidv7();
    const runtime = open(
      root,
      accountOptions(root, 'identity.db', accountId, FINGERPRINT_A, catalogue),
    );

    const meta = new AccountDatabaseMetaRepository(runtime.db);
    expect(meta.read()).toEqual(runtime.identity);
    expect(runtime.identity).toMatchObject({
      accountId,
      accountFingerprint: FINGERPRINT_A,
      catalogueRevision: 1,
    });
    const stored = runtime.db
      .prepare('SELECT value FROM app_meta WHERE key = ?')
      .get(ACCOUNT_DATABASE_META_KEYS.accountDbUuid) as { value: string };
    expect(stored.value).toBe(runtime.identity.accountDbUuid);
  });

  it('replicates shared catalogue rows with identical UUIDs and no trade data', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const runtime = open(
      root,
      accountOptions(root, 'catalogue.db', uuidv7(), FINGERPRINT_A, catalogue),
    );

    const local = readCatalogueSnapshot(runtime.db);
    for (const sourceTable of catalogue.tables) {
      const localTable = local.tables.find((table) => table.table === sourceTable.table);
      expect(localTable).toBeDefined();
      expect(rowsById(localTable?.rows ?? [])).toEqual(rowsById(sourceTable.rows));
    }
    expect(runtime.db.pragma('foreign_key_check')).toEqual([]);

    const counts = runtime.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM trading_accounts) AS accounts,
           (SELECT COUNT(*) FROM positions) AS positions,
           (SELECT COUNT(*) FROM deals) AS deals`,
      )
      .get() as { accounts: number; positions: number; deals: number };
    expect(counts).toEqual({ accounts: 0, positions: 0, deals: 0 });
  });
});

describe('account runtime fail-closed behaviour', () => {
  it('reports a missing file instead of creating one', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'missing.db', uuidv7(), FINGERPRINT_A, catalogue, {
      create: false,
    });

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_MISSING' }),
    );
    expect(existsSync(options.filename)).toBe(false);
  });

  it('reports an unavailable location instead of creating directories', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const unavailableDir = join(root, 'missing-drive');
    const options = {
      ...accountOptions(root, 'unavailable.db', uuidv7(), FINGERPRINT_A, catalogue),
      filename: join(unavailableDir, 'account.db'),
    };

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_UNAVAILABLE' }),
    );
    expect(existsSync(unavailableDir)).toBe(false);
  });

  it('reports a corrupt file and leaves it untouched', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'corrupt.db', uuidv7(), FINGERPRINT_A, catalogue);
    writeFileSync(options.filename, 'this is not a sqlite database');
    const before = readFileSync(options.filename);

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_CORRUPT' }),
    );
    expect(readFileSync(options.filename)).toEqual(before);
  });

  it('reports an empty file instead of replacing it', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'empty.db', uuidv7(), FINGERPRINT_A, catalogue);
    writeFileSync(options.filename, '');

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_EMPTY' }),
    );
    expect(readFileSync(options.filename)).toEqual(Buffer.alloc(0));
  });

  it('does not adopt an existing journal database without account identity', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const legacyPath = join(accountsDir(root), 'legacy.db');
    copyFileSync(join(root, 'journal.db'), legacyPath);
    const options = {
      ...accountOptions(root, 'legacy.db', uuidv7(), FINGERPRINT_A, catalogue),
      filename: legacyPath,
    };

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_IDENTITY_MISSING' }),
    );

    const db = openDatabase({ filename: legacyPath });
    try {
      expect(new AccountDatabaseMetaRepository(db).read()).toBeNull();
    } finally {
      db.close();
    }
  });

  it('rejects a wrong account, wrong fingerprint and wrong catalogue revision', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const accountA = uuidv7();
    const accountB = uuidv7();
    const first = open(
      root,
      accountOptions(root, 'identity.db', accountA, FINGERPRINT_A, catalogue),
    );
    const accountDbUuid = first.identity.accountDbUuid;
    first.close();

    expect(() =>
      openAccountRuntime(accountOptions(root, 'identity.db', accountB, FINGERPRINT_A, catalogue)),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_DB_IDENTITY_MISMATCH' }));

    expect(() =>
      openAccountRuntime(accountOptions(root, 'identity.db', accountA, FINGERPRINT_B, catalogue)),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_DB_IDENTITY_MISMATCH' }));

    expect(() =>
      openAccountRuntime(
        accountOptions(root, 'identity.db', accountA, FINGERPRINT_A, catalogue, {
          catalogueRevision: 2,
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_DB_CATALOGUE_REVISION_MISMATCH' }));

    const reopened = open(
      root,
      accountOptions(root, 'identity.db', accountA, FINGERPRINT_A, catalogue),
    );
    expect(reopened.identity.accountDbUuid).toBe(accountDbUuid);
  });

  it('rejects a newer schema and does not roll it back', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'future.db', uuidv7(), FINGERPRINT_A, catalogue);
    const first = open(root, options);
    first.close();

    const db = openDatabase({ filename: options.filename });
    db.prepare(
      `INSERT INTO schema_migrations (version, name, checksum, app_version)
       VALUES (?, ?, ?, ?)`,
    ).run(999, 'future_schema', 'a'.repeat(64), 'future');
    db.pragma('user_version = 999');
    db.close();

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_SCHEMA_NEWER' }),
    );

    const check = openDatabase({ filename: options.filename });
    try {
      const row = check
        .prepare('SELECT version FROM schema_migrations WHERE version = 999')
        .get() as { version: number } | undefined;
      expect(row).toEqual({ version: 999 });
    } finally {
      check.close();
    }
  });

  it('rejects a newer user_version even when the migration registry is behind', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'user-version.db', uuidv7(), FINGERPRINT_A, catalogue);
    const first = open(root, options);
    first.close();

    const db = openDatabase({ filename: options.filename });
    db.pragma('user_version = 999');
    db.close();

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_SCHEMA_NEWER' }),
    );
  });

  it('rejects a database with broken local foreign keys', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'orphan.db', uuidv7(), FINGERPRINT_A, catalogue);
    const first = open(root, options);
    first.close();

    const db = openDatabase({ filename: options.filename });
    db.pragma('foreign_keys = OFF');
    db.prepare(
      `INSERT INTO instrument_specs
        (id, instrument_id, tick_size_micros, tick_value_micros, point_value_micros,
         contract_multiplier_micros, min_quantity_micros, quantity_step_micros,
         valid_from_utc, source)
       VALUES (?, ?, 1, 1, 1, 1, 1, 1, ?, 'test')`,
    ).run(uuidv7(), uuidv7(), new Date().toISOString());
    db.close();

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_INTEGRITY_FAILED' }),
    );
  });

  it('rejects catalogue divergence instead of overwriting it', () => {
    const root = tempRoot();
    const catalogue = sharedCatalogue(root);
    const options = accountOptions(root, 'diverged.db', uuidv7(), FINGERPRINT_A, catalogue);
    const first = open(root, options);
    first.close();

    const db = openDatabase({ filename: options.filename });
    db.prepare("UPDATE instruments SET display_name = 'tampered' WHERE symbol = 'ES'").run();
    db.close();

    expect(() => openAccountRuntime(options)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_DB_CATALOGUE_MISMATCH' }),
    );

    const check = openDatabase({ filename: options.filename });
    try {
      const row = check
        .prepare("SELECT display_name FROM instruments WHERE symbol = 'ES'")
        .get() as { display_name: string };
      expect(row.display_name).toBe('tampered');
    } finally {
      check.close();
    }
  });
});
