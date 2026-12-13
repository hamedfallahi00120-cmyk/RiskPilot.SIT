import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { initializeWorkspace, type WorkspaceRuntime } from '@data/db/workspace';
import { AccountRuntimeRegistry } from '@data/db/account-runtime-registry';
import { openAccountRuntime } from '@data/db/account-database';
import { openDatabase } from '@data/db/connection';
import { IntegrationRepository } from '@data/repositories/integration-repository';
import { AccountStorageService } from '@data/services/account-storage-service';
import { readCatalogueSnapshot } from '@data/services/catalogue-replication';
import { ACCOUNT_CATALOGUE_REVISION } from '@shared/constants';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const workspaceMigrationsDir = join(migrationsDir, 'workspace');
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;
const FINGERPRINT_C = `mt5fp1_${'c'.repeat(43)}`;
const FINGERPRINT_D = `mt5fp1_${'d'.repeat(43)}`;

interface Harness {
  root: string;
  accountsDir: string;
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  registry: AccountRuntimeRegistry;
  service: AccountStorageService;
  integration: IntegrationRepository;
  accountA: ReturnType<JournalRuntime['accounts']['create']>;
}

const harnesses: Harness[] = [];

function setup(): Harness {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-storage-'));
  const accountsDir = join(root, 'accounts');
  mkdirSync(accountsDir, { recursive: true, mode: 0o700 });
  const journal = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  const workspace = initializeWorkspace({
    dataRoot: root,
    migrationsDir: workspaceMigrationsDir,
    appVersion: 'test',
  });
  const registry = new AccountRuntimeRegistry();
  const integration = new IntegrationRepository(journal.db);
  const service = new AccountStorageService({
    journal,
    workspace,
    migrationsDir,
    runtimeRegistry: registry,
    integration,
  });
  const accountA = journal.accounts.create({
    displayName: 'Account A',
    accountAlias: 'acct-a',
    broker: 'BrokerA',
    server: 'ServerA',
    platform: 'MetaTrader5',
    environment: 'live',
    baseCurrency: 'USD',
  });
  journal.integration.saveAccountMapping({
    broker: 'BrokerA',
    server: 'ServerA',
    accountAlias: 'acct-a',
    accountFingerprint: FINGERPRINT_A,
    accountId: accountA.id,
  });
  const harness = {
    root,
    accountsDir,
    journal,
    workspace,
    registry,
    service,
    integration,
    accountA,
  };
  harnesses.push(harness);
  return harness;
}

function addAccount(
  harness: Harness,
  alias: string,
  fingerprint: string,
  options: { isDemo?: boolean; environment?: 'demo' | 'live' } = {},
) {
  const account = harness.journal.accounts.create({
    displayName: `Account ${alias}`,
    accountAlias: alias,
    broker: 'BrokerA',
    server: 'ServerA',
    platform: 'MetaTrader5',
    environment: options.environment ?? 'live',
    baseCurrency: 'USD',
    isDemo: options.isDemo,
  });
  harness.journal.integration.saveAccountMapping({
    broker: 'BrokerA',
    server: 'ServerA',
    accountAlias: alias,
    accountFingerprint: fingerprint,
    accountId: account.id,
  });
  return account;
}

function createDatabaseDirectly(
  harness: Harness,
  filename: string,
  accountId: string,
  fingerprint: string,
): void {
  const runtime = openAccountRuntime({
    filename,
    migrationsDir,
    identity: {
      accountId,
      accountFingerprint: fingerprint,
      catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
    },
    catalogue: readCatalogueSnapshot(harness.journal.db),
    appVersion: 'test',
    create: true,
  });
  runtime.close();
}

function registeredRow(harness: Harness, accountId: string) {
  return harness.workspace.db
    .prepare('SELECT * FROM account_database_paths WHERE account_id = ?')
    .get(accountId) as
    | {
        status: string;
        database_path: string;
        account_db_uuid: string;
        account_fingerprint: string;
      }
    | undefined;
}

function restart(harness: Harness): void {
  harness.registry.closeAll();
  harness.workspace.close();
  if (harness.journal.db.open) harness.journal.db.close();
  harness.journal = initializeDatabase({
    dataRoot: harness.root,
    migrationsDir,
    appVersion: 'test',
  });
  harness.workspace = initializeWorkspace({
    dataRoot: harness.root,
    migrationsDir: workspaceMigrationsDir,
    appVersion: 'test',
  });
  harness.registry = new AccountRuntimeRegistry();
  harness.integration = new IntegrationRepository(harness.journal.db);
  harness.service = new AccountStorageService({
    journal: harness.journal,
    workspace: harness.workspace,
    migrationsDir,
    runtimeRegistry: harness.registry,
    integration: harness.integration,
  });
}

afterEach(() => {
  while (harnesses.length > 0) {
    const harness = harnesses.pop();
    if (!harness) continue;
    harness.registry.closeAll();
    harness.workspace.close();
    if (harness.journal.db.open) harness.journal.db.close();
    rmSync(harness.root, { recursive: true, force: true });
  }
});

describe('account storage service', () => {
  it('creates, verifies and registers a new account database', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'a.db');

    const view = harness.service.createNew(harness.accountA.id, filename);

    expect(view.status).toBe('verified');
    expect(view.databasePath).toBe(filename);
    expect(view.accountFingerprint).toBe(FINGERPRINT_A);
    expect(existsSync(filename)).toBe(true);
    expect(registeredRow(harness, harness.accountA.id)).toMatchObject({
      status: 'verified',
      database_path: filename,
      account_fingerprint: FINGERPRINT_A,
    });

    const db = openDatabase({ filename });
    try {
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      db.close();
    }

    const snapshot = harness.service.snapshot();
    expect(snapshot.accounts).toHaveLength(1);
    expect(snapshot.accounts[0]).toMatchObject({ status: 'verified', databasePath: filename });
  });

  it('never overwrites an existing file', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'a.db');
    writeFileSync(filename, 'user data');
    const before = readFileSync(filename);

    expect(() => harness.service.createNew(harness.accountA.id, filename)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_STORAGE_PATH_EXISTS' }),
    );
    expect(readFileSync(filename)).toEqual(before);
    expect(registeredRow(harness, harness.accountA.id)).toBeUndefined();
  });

  it('does not create a directory or database for a missing drive', () => {
    const harness = setup();
    const missingDir = join(harness.root, 'missing-drive');
    const filename = join(missingDir, 'a.db');

    expect(() => harness.service.createNew(harness.accountA.id, filename)).toThrowError(
      expect.objectContaining({
        code: 'ACCOUNT_STORAGE_REFUSED',
        fieldErrors: expect.objectContaining({ status: 'unavailable' }),
      }),
    );
    expect(existsSync(missingDir)).toBe(false);
    expect(registeredRow(harness, harness.accountA.id)).toBeUndefined();
  });

  it('refuses a path already registered to another account', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'a.db');
    harness.service.createNew(harness.accountA.id, filename);
    const accountB = addAccount(harness, 'acct-b', FINGERPRINT_B);

    expect(() => harness.service.createNew(accountB.id, filename)).toThrowError(
      expect.objectContaining({ code: 'DUPLICATE_STORAGE_PATH' }),
    );
  });

  it('refuses to create a database without an account fingerprint', () => {
    const harness = setup();
    const accountC = harness.journal.accounts.create({
      displayName: 'Account C',
      accountAlias: 'acct-c',
      broker: 'BrokerA',
      server: 'ServerA',
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });

    expect(() =>
      harness.service.createNew(accountC.id, join(harness.accountsDir, 'c.db')),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_STORAGE_FINGERPRINT_REQUIRED' }));
    expect(existsSync(join(harness.accountsDir, 'c.db'))).toBe(false);
  });

  it('attaches and registers a valid existing database without migrating it', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'existing.db');
    createDatabaseDirectly(harness, filename, harness.accountA.id, FINGERPRINT_A);

    const view = harness.service.attachExisting(harness.accountA.id, filename);

    expect(view.status).toBe('verified');
    expect(view.databasePath).toBe(filename);
    expect(registeredRow(harness, harness.accountA.id)?.status).toBe('verified');
  });

  it('refuses a database that belongs to a different account', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'a.db');
    createDatabaseDirectly(harness, filename, harness.accountA.id, FINGERPRINT_A);
    const accountB = addAccount(harness, 'acct-b', FINGERPRINT_B);

    expect(() => harness.service.attachExisting(accountB.id, filename)).toThrowError(
      expect.objectContaining({
        code: 'ACCOUNT_STORAGE_REFUSED',
        fieldErrors: expect.objectContaining({ status: 'wrong_account' }),
      }),
    );
    expect(registeredRow(harness, accountB.id)).toBeUndefined();
  });

  it('refuses a corrupt database and leaves it untouched', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'corrupt.db');
    writeFileSync(filename, 'this is not a sqlite database');
    const before = readFileSync(filename);

    expect(() => harness.service.attachExisting(harness.accountA.id, filename)).toThrowError(
      expect.objectContaining({
        code: 'ACCOUNT_STORAGE_REFUSED',
        fieldErrors: expect.objectContaining({ status: 'unavailable' }),
      }),
    );
    expect(readFileSync(filename)).toEqual(before);
    expect(registeredRow(harness, harness.accountA.id)).toBeUndefined();
  });

  it('refuses a database written by a newer schema without rolling it back', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'newer.db');
    createDatabaseDirectly(harness, filename, harness.accountA.id, FINGERPRINT_A);
    const db = openDatabase({ filename });
    db.prepare(
      `INSERT INTO schema_migrations (version, name, checksum, app_version)
       VALUES (999, 'future_migration', '${'f'.repeat(64)}', 'test')`,
    ).run();
    db.pragma('user_version = 999');
    db.close();

    expect(() => harness.service.attachExisting(harness.accountA.id, filename)).toThrowError(
      expect.objectContaining({
        code: 'ACCOUNT_STORAGE_REFUSED',
        fieldErrors: expect.objectContaining({ status: 'schema_mismatch' }),
      }),
    );

    const reopened = openDatabase({ filename });
    try {
      expect(reopened.pragma('user_version', { simple: true })).toBe(999);
    } finally {
      reopened.close();
    }
    expect(registeredRow(harness, harness.accountA.id)).toBeUndefined();
  });

  it('keeps an unavailable account visible instead of creating an empty database', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'a.db');
    harness.service.createNew(harness.accountA.id, filename);
    rmSync(filename, { force: true });
    rmSync(`${filename}-wal`, { force: true });
    rmSync(`${filename}-shm`, { force: true });

    const view = harness.service.verify(harness.accountA.id);

    expect(view.status).toBe('unavailable');
    expect(view.databasePath).toBe(filename);
    expect(existsSync(filename)).toBe(false);
    expect(registeredRow(harness, harness.accountA.id)?.status).toBe('unavailable');
    expect(harness.service.snapshot().accounts[0]).toMatchObject({
      status: 'unavailable',
      databasePath: filename,
    });
  });

  it('detects a replaced file as the wrong account', () => {
    const harness = setup();
    const filenameA = join(harness.accountsDir, 'a.db');
    harness.service.createNew(harness.accountA.id, filenameA);
    const accountB = addAccount(harness, 'acct-b', FINGERPRINT_B);
    const filenameB = join(harness.accountsDir, 'b.db');
    createDatabaseDirectly(harness, filenameB, accountB.id, FINGERPRINT_B);
    rmSync(`${filenameA}-wal`, { force: true });
    rmSync(`${filenameA}-shm`, { force: true });
    copyFileSync(filenameB, filenameA);

    const view = harness.service.verify(harness.accountA.id);

    expect(view.status).toBe('wrong_account');
    expect(view.databasePath).toBe(filenameA);
    expect(existsSync(filenameA)).toBe(true);
  });

  it('reports a locked database while a runtime owns it', () => {
    const harness = setup();
    const filename = join(harness.accountsDir, 'a.db');
    harness.service.createNew(harness.accountA.id, filename);
    const runtime = harness.registry.open({
      filename,
      migrationsDir,
      identity: {
        accountId: harness.accountA.id,
        accountFingerprint: FINGERPRINT_A,
        catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
      },
      catalogue: readCatalogueSnapshot(harness.journal.db),
      appVersion: 'test',
      create: false,
    });

    try {
      expect(harness.service.verify(harness.accountA.id).status).toBe('locked');
    } finally {
      runtime.close();
    }
  });

  it('rejects unsafe paths and keeps the storage roots separate', () => {
    const harness = setup();

    expect(() =>
      harness.service.createNew(harness.accountA.id, join(harness.accountsDir, 'a.txt')),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_PATH' }));
    expect(() =>
      harness.service.createNew(harness.accountA.id, join(harness.root, 'journal.db')),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_PATH' }));
    expect(() => harness.service.createNew(harness.accountA.id, harness.accountsDir)).toThrowError(
      expect.objectContaining({ code: 'INVALID_PATH' }),
    );

    const alias = join(harness.accountsDir, 'journal-alias.db');
    symlinkSync(join(harness.root, 'journal.db'), alias);
    expect(() => harness.service.attachExisting(harness.accountA.id, alias)).toThrowError(
      expect.objectContaining({ code: 'INVALID_PATH' }),
    );

    const snapshot = harness.service.snapshot();
    expect(snapshot.locations.evidenceRoot).toContain('evidence');
    expect(snapshot.locations.backupRoot).toContain('backup');
    expect(snapshot.locations.outboxPath).toContain('outbox');
    expect(snapshot.locations.evidenceRoot).not.toBe(snapshot.locations.backupRoot);
    expect(snapshot.locations.backupRoot).not.toBe(snapshot.locations.outboxPath);
    expect(snapshot.accounts[0]).toMatchObject({
      status: 'unverified',
      databasePath: null,
      accountAlias: 'acct-a',
    });
  });

  it('creates and lists a dedicated database for a demo account', () => {
    const harness = setup();
    const demo = addAccount(harness, 'acct-demo', FINGERPRINT_B, {
      isDemo: true,
      environment: 'demo',
    });
    const filename = join(harness.accountsDir, 'demo.db');

    const view = harness.service.createNew(demo.id, filename);

    expect(view.status).toBe('verified');
    expect(view.accountId).toBe(demo.id);
    expect(view.databasePath).toBe(filename);
    expect(view.accountFingerprint).toBe(FINGERPRINT_B);
    expect(registeredRow(harness, demo.id)).toMatchObject({
      status: 'verified',
      database_path: filename,
      account_fingerprint: FINGERPRINT_B,
    });

    const snapshot = harness.service.snapshot();
    const demoView = snapshot.accounts.find((account) => account.accountId === demo.id);
    expect(demoView).toMatchObject({ status: 'verified', databasePath: filename });
    expect(snapshot.accounts.some((account) => account.accountId === harness.accountA.id)).toBe(
      true,
    );
    expect(harness.service.verify(demo.id).status).toBe('verified');
  });

  it('attaches an existing demo account database', () => {
    const harness = setup();
    const demo = addAccount(harness, 'acct-demo', FINGERPRINT_B, {
      isDemo: true,
      environment: 'demo',
    });
    const filename = join(harness.accountsDir, 'existing-demo.db');
    createDatabaseDirectly(harness, filename, demo.id, FINGERPRINT_B);

    const view = harness.service.attachExisting(demo.id, filename);

    expect(view.status).toBe('verified');
    expect(view.accountId).toBe(demo.id);
    expect(view.databasePath).toBe(filename);
    expect(registeredRow(harness, demo.id)?.status).toBe('verified');
    expect(harness.service.verify(demo.id).status).toBe('verified');
  });

  it('keeps demo and real account databases isolated', () => {
    const harness = setup();
    const demo = addAccount(harness, 'acct-demo', FINGERPRINT_B, {
      isDemo: true,
      environment: 'demo',
    });
    const real = addAccount(harness, 'acct-b', FINGERPRINT_C);
    const demoFile = join(harness.accountsDir, 'demo.db');
    const realFile = join(harness.accountsDir, 'real.db');

    const demoView = harness.service.createNew(demo.id, demoFile);
    const realView = harness.service.createNew(real.id, realFile);

    expect(demoView.databasePath).not.toBe(realView.databasePath);
    expect(demoView.accountDbUuid).not.toBe(realView.accountDbUuid);
    expect(registeredRow(harness, demo.id)?.database_path).toBe(demoFile);
    expect(registeredRow(harness, real.id)?.database_path).toBe(realFile);

    const unregisteredReal = addAccount(harness, 'acct-c', FINGERPRINT_D);
    const demoCopy = join(harness.accountsDir, 'demo-copy.db');
    createDatabaseDirectly(harness, demoCopy, demo.id, FINGERPRINT_B);
    expect(() => harness.service.attachExisting(unregisteredReal.id, demoCopy)).toThrowError(
      expect.objectContaining({
        code: 'ACCOUNT_STORAGE_REFUSED',
        fieldErrors: expect.objectContaining({ status: 'wrong_account' }),
      }),
    );
    expect(registeredRow(harness, unregisteredReal.id)).toBeUndefined();
    expect(registeredRow(harness, demo.id)?.database_path).toBe(demoFile);
  });

  it('reconnects a demo account database after an application restart', () => {
    const harness = setup();
    const demo = addAccount(harness, 'acct-demo', FINGERPRINT_B, {
      isDemo: true,
      environment: 'demo',
    });
    const filename = join(harness.accountsDir, 'demo.db');
    const created = harness.service.createNew(demo.id, filename);

    restart(harness);

    const verified = harness.service.verify(demo.id);
    expect(verified.status).toBe('verified');
    expect(verified.databasePath).toBe(filename);
    expect(verified.accountDbUuid).toBe(created.accountDbUuid);
    expect(verified.accountFingerprint).toBe(FINGERPRINT_B);
    expect(
      harness.service.snapshot().accounts.find((account) => account.accountId === demo.id),
    ).toMatchObject({ status: 'verified', databasePath: filename });
  });
});
