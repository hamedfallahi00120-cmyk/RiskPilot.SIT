import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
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
import { openAccountBackup } from '@data/services/account-backup-service';
import { readCatalogueSnapshot } from '@data/services/catalogue-replication';
import { sha256Buffer } from '@data/services/fs-utils';
import { ACCOUNT_CATALOGUE_REVISION } from '@shared/constants';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const workspaceMigrationsDir = join(migrationsDir, 'workspace');
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lz8cAAAAAElFTkSuQmCC',
  'base64',
);

interface AccountFixture {
  accountId: string;
  fingerprint: string;
  databasePath: string;
  evidenceRoot: string;
  alias: string;
}

interface Harness {
  root: string;
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  registry: AccountRuntimeRegistry;
  a: AccountFixture;
  b: AccountFixture;
}

const harnesses: Harness[] = [];

function createAccountFixture(
  root: string,
  journal: JournalRuntime,
  storage: AccountStorageService,
  alias: string,
  fingerprint: string,
  folder: string,
): AccountFixture {
  const account = journal.accounts.create({
    displayName: `Account ${alias}`,
    accountAlias: alias,
    broker: 'BrokerA',
    server: 'ServerA',
    platform: 'MetaTrader5',
    environment: 'live',
    baseCurrency: 'USD',
  });
  journal.integration.saveAccountMapping({
    broker: 'BrokerA',
    server: 'ServerA',
    accountAlias: alias,
    accountFingerprint: fingerprint,
    accountId: account.id,
  });
  const evidenceRoot = join(root, 'accounts', folder);
  mkdirSync(evidenceRoot, { recursive: true, mode: 0o700 });
  const databasePath = join(evidenceRoot, 'account.db');
  storage.createNew(account.id, databasePath);
  return { accountId: account.id, fingerprint, databasePath, evidenceRoot, alias };
}

function setup(): Harness {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-account-backup-'));
  const journal = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  const workspace = initializeWorkspace({
    dataRoot: root,
    migrationsDir: workspaceMigrationsDir,
    appVersion: 'test',
  });
  const registry = new AccountRuntimeRegistry();
  const storage = new AccountStorageService({
    journal,
    workspace,
    migrationsDir,
    runtimeRegistry: registry,
    integration: new IntegrationRepository(journal.db),
  });
  const a = createAccountFixture(root, journal, storage, 'acct-a', FINGERPRINT_A, 'a');
  const b = createAccountFixture(root, journal, storage, 'acct-b', FINGERPRINT_B, 'b');
  const harness = { root, journal, workspace, registry, a, b };
  harnesses.push(harness);
  return harness;
}

function seedAccount(harness: Harness, fixture: AccountFixture) {
  const runtime = openAccountRuntime({
    filename: fixture.databasePath,
    migrationsDir,
    identity: {
      accountId: fixture.accountId,
      accountFingerprint: fixture.fingerprint,
      catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
    },
    catalogue: readCatalogueSnapshot(harness.journal.db),
    appVersion: 'test',
    create: false,
  });
  try {
    runtime.trades.seedDemo();
    const position = runtime.db
      .prepare(
        'SELECT id, net_pnl_micros FROM positions WHERE is_demo = 1 ORDER BY created_at_utc LIMIT 1',
      )
      .get() as { id: string; net_pnl_micros: number | null };
    const image = join(harness.root, `${fixture.alias}.png`);
    writeFileSync(image, PNG);
    const attached = runtime.evidence.attachMany(
      {
        positionId: position.id,
        evidenceType: 'chart_context',
        capturedAtUtc: null,
        notes: null,
      },
      [image],
    );
    expect(attached.attached).toHaveLength(1);
    return { positionId: position.id, netPnl: position.net_pnl_micros };
  } finally {
    runtime.close();
  }
}

function fileHash(path: string): string {
  return sha256Buffer(readFileSync(path));
}

function treeHashes(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!existsSync(root)) return result;
  const walk = (current: string, prefix: string): void => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      const relative = prefix ? `${prefix}/${name}` : name;
      if (statSync(path).isDirectory()) walk(path, relative);
      else result[relative] = fileHash(path);
    }
  };
  walk(root, '');
  return result;
}

function positionNetPnl(databasePath: string): number | null {
  const db = openDatabase({ filename: databasePath });
  try {
    const row = db
      .prepare(
        'SELECT net_pnl_micros FROM positions WHERE is_demo = 1 ORDER BY created_at_utc LIMIT 1',
      )
      .get() as { net_pnl_micros: number | null };
    return row.net_pnl_micros;
  } finally {
    db.close();
  }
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

describe('per-account backup and restore', () => {
  it('backs up and restores one account without changing the other account', () => {
    const harness = setup();
    const seededA = seedAccount(harness, harness.a);
    seedAccount(harness, harness.b);

    const otherDbHash = fileHash(harness.b.databasePath);
    const otherEvidence = treeHashes(join(harness.b.evidenceRoot, 'evidence'));

    const opened = openAccountBackup({
      accountId: harness.a.accountId,
      databasePath: harness.a.databasePath,
      workspaceDataRoot: harness.root,
      appVersion: 'test',
      otherAccountDatabasePaths: [harness.b.databasePath],
    });

    const backup = opened.service.createBackup();
    expect(backup.manifest.account).toMatchObject({
      accountId: harness.a.accountId,
      accountFingerprint: FINGERPRINT_A,
      catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
    });
    expect(backup.manifest.account?.accountDbUuid).toMatch(/^[0-9a-f-]{36}$/i);
    expect(backup.manifest.evidence).toHaveLength(1);
    expect(backup.manifest.evidence[0]?.relativePath.startsWith('evidence/')).toBe(true);
    expect(opened.service.validateManagedBackup(backup.fileName).canRestore).toBe(true);

    // Damage account A only: change a value and remove its evidence file.
    const liveDb = openDatabase({ filename: harness.a.databasePath });
    try {
      liveDb
        .prepare('UPDATE positions SET net_pnl_micros = 1 WHERE id = ?')
        .run(seededA.positionId);
    } finally {
      liveDb.close();
    }
    rmSync(join(harness.a.evidenceRoot, backup.manifest.evidence[0]!.relativePath), {
      force: true,
    });

    const staged = opened.service.stageManagedRestore(backup.fileName);
    expect(staged.report.canRestore).toBe(true);
    opened.service.scheduleRestore(staged.stagingId);
    opened.close();

    const outcome = opened.service.applyPendingRestore();
    expect(outcome.applied).toBe(true);

    // Reopen the restored database and prove its identity before finalising, mirroring the
    // startup flow that keeps the rollback copy until the live database validates.
    const reopened = openAccountRuntime({
      filename: harness.a.databasePath,
      migrationsDir,
      identity: {
        accountId: harness.a.accountId,
        accountFingerprint: FINGERPRINT_A,
        catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
      },
      catalogue: readCatalogueSnapshot(harness.journal.db),
      appVersion: 'test',
      create: false,
    });
    expect(reopened.identity.accountDbUuid).toBe(backup.manifest.account?.accountDbUuid);
    reopened.close();

    expect(positionNetPnl(harness.a.databasePath)).toBe(seededA.netPnl);
    expect(
      existsSync(join(harness.a.evidenceRoot, backup.manifest.evidence[0]!.relativePath)),
    ).toBe(true);

    opened.service.finalizePendingRestore();
    expect(opened.service.recoveryStatus().lastResult?.status).toBe('applied');
    expect(opened.service.recoveryStatus().pending).toBe(false);

    // Account B is byte-for-byte unchanged in both database and evidence.
    expect(fileHash(harness.b.databasePath)).toBe(otherDbHash);
    expect(treeHashes(join(harness.b.evidenceRoot, 'evidence'))).toEqual(otherEvidence);
    expect(positionNetPnl(harness.b.databasePath)).not.toBe(1);
  });

  it('refuses to stage or restore another account backup', () => {
    const harness = setup();
    seedAccount(harness, harness.a);
    seedAccount(harness, harness.b);

    const openedA = openAccountBackup({
      accountId: harness.a.accountId,
      databasePath: harness.a.databasePath,
      workspaceDataRoot: harness.root,
      appVersion: 'test',
      otherAccountDatabasePaths: [harness.b.databasePath],
    });
    const backup = openedA.service.createBackup();
    openedA.close();
    const archivePath = join(openedA.service.backupsDirectory(), backup.fileName);

    const otherDbHash = fileHash(harness.b.databasePath);
    const otherEvidence = treeHashes(join(harness.b.evidenceRoot, 'evidence'));

    const openedB = openAccountBackup({
      accountId: harness.b.accountId,
      databasePath: harness.b.databasePath,
      workspaceDataRoot: harness.root,
      appVersion: 'test',
      otherAccountDatabasePaths: [harness.a.databasePath],
    });
    try {
      const report = openedB.service.validateArchive(archivePath);
      expect(report.canRestore).toBe(false);
      expect(report.account?.accountId).toBe(harness.a.accountId);
      expect(report.issues.some((entry) => entry.code === 'ACCOUNT_IDENTITY_MISMATCH')).toBe(true);

      expect(() => openedB.service.stageRestoreFromPath(archivePath)).toThrowError(
        expect.objectContaining({ code: 'RESTORE_INVALID' }),
      );
      expect(openedB.service.recoveryStatus().pending).toBe(false);
      expect(fileHash(harness.b.databasePath)).toBe(otherDbHash);
      expect(treeHashes(join(harness.b.evidenceRoot, 'evidence'))).toEqual(otherEvidence);
    } finally {
      openedB.close();
    }
  });

  it('rolls back an interrupted account restore without touching the other account', () => {
    const harness = setup();
    const seededA = seedAccount(harness, harness.a);
    seedAccount(harness, harness.b);
    const otherDbHash = fileHash(harness.b.databasePath);
    const otherEvidence = treeHashes(join(harness.b.evidenceRoot, 'evidence'));

    const opened = openAccountBackup({
      accountId: harness.a.accountId,
      databasePath: harness.a.databasePath,
      workspaceDataRoot: harness.root,
      appVersion: 'test',
      otherAccountDatabasePaths: [harness.b.databasePath],
    });
    const backup = opened.service.createBackup();

    const liveDb = openDatabase({ filename: harness.a.databasePath });
    try {
      liveDb
        .prepare('UPDATE positions SET net_pnl_micros = 1 WHERE id = ?')
        .run(seededA.positionId);
      liveDb.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      liveDb.close();
    }
    const staged = opened.service.stageManagedRestore(backup.fileName);
    opened.service.scheduleRestore(staged.stagingId);
    opened.close();

    const restoreRoot = join(harness.root, 'restore', 'accounts', harness.a.accountId);
    const rollbackDir = join(restoreRoot, 'rollback-simulated');
    mkdirSync(rollbackDir, { recursive: true });
    renameSync(harness.a.databasePath, join(rollbackDir, 'journal.db'));
    writeFileSync(
      join(restoreRoot, 'restore-state.json'),
      JSON.stringify({
        phase: 'swapping',
        stagingId: staged.stagingId,
        stagingDir: join(restoreRoot, `staging-${staged.stagingId}`),
        rollbackDir,
        liveDatabase: harness.a.databasePath,
        liveEvidence: join(harness.a.evidenceRoot, 'evidence'),
        safetyBackupFileName: null,
        startedAtUtc: new Date().toISOString(),
        account: {
          accountDbUuid: backup.manifest.account!.accountDbUuid,
          accountId: harness.a.accountId,
          accountFingerprint: FINGERPRINT_A,
          catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
        },
      }),
    );

    opened.service.recoverInterruptedRestore();

    expect(existsSync(harness.a.databasePath)).toBe(true);
    expect(existsSync(join(restoreRoot, 'restore-state.json'))).toBe(false);
    expect(positionNetPnl(harness.a.databasePath)).toBe(1);
    expect(opened.service.recoveryStatus().lastResult?.status).toBe('rolled_back');
    expect(opened.service.recoveryStatus().pending).toBe(false);

    expect(fileHash(harness.b.databasePath)).toBe(otherDbHash);
    expect(treeHashes(join(harness.b.evidenceRoot, 'evidence'))).toEqual(otherEvidence);
  });

  it('refuses to isolate accounts that share one evidence root', () => {
    const harness = setup();
    expect(() =>
      openAccountBackup({
        accountId: harness.a.accountId,
        databasePath: harness.a.databasePath,
        workspaceDataRoot: harness.root,
        appVersion: 'test',
        otherAccountDatabasePaths: [join(harness.a.evidenceRoot, 'second.db')],
      }),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_EVIDENCE_ROOT_SHARED' }));
  });

  it('refuses a database that belongs to another account', () => {
    const harness = setup();
    expect(() =>
      openAccountBackup({
        accountId: harness.b.accountId,
        databasePath: harness.a.databasePath,
        workspaceDataRoot: harness.root,
        appVersion: 'test',
      }),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_BACKUP_IDENTITY_MISMATCH' }));
  });
});
