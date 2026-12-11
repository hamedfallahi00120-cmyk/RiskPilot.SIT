import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { initializeWorkspace, type WorkspaceRuntime } from '@data/db/workspace';
import { AccountRuntimeRegistry } from '@data/db/account-runtime-registry';
import { openDatabase } from '@data/db/connection';
import { IntegrationRepository } from '@data/repositories/integration-repository';
import { AccountDatabaseMoveRepository } from '@data/repositories/account-database-move-repository';
import {
  AccountStorageService,
  type AccountStorageMovePhase,
} from '@data/services/account-storage-service';
import { uuidv7 } from '@domain/trading/uuid';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const workspaceMigrationsDir = join(migrationsDir, 'workspace');
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const EVIDENCE_SHA = 'a'.repeat(64);

const MOVE_PHASES: AccountStorageMovePhase[] = [
  'started',
  'destination_verified',
  'registry_unverified',
  'source_checkpointed',
  'staged',
  'verified',
  'safety_copied',
  'renamed',
  'mapping_switched',
  'reopened',
];

interface Harness {
  root: string;
  accountsDir: string;
  targetDir: string;
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  registry: AccountRuntimeRegistry;
  service: AccountStorageService;
  accountId: string;
  sourcePath: string;
}

const harnesses: Harness[] = [];

function setup(freeSpaceBytes?: (path: string) => number | null): Harness {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-move-'));
  const accountsDir = join(root, 'accounts');
  const targetDir = join(root, 'target');
  mkdirSync(accountsDir, { recursive: true, mode: 0o700 });
  mkdirSync(targetDir, { recursive: true, mode: 0o700 });
  const journal = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  const workspace = initializeWorkspace({
    dataRoot: root,
    migrationsDir: workspaceMigrationsDir,
    appVersion: 'test',
  });
  const registry = new AccountRuntimeRegistry();
  const service = new AccountStorageService({
    journal,
    workspace,
    migrationsDir,
    runtimeRegistry: registry,
    integration: new IntegrationRepository(journal.db),
    freeSpaceBytes,
  });
  const account = journal.accounts.create({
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
    accountId: account.id,
  });
  const sourcePath = join(accountsDir, 'a.db');
  service.createNew(account.id, sourcePath);
  seedAccountDatabase(sourcePath);
  const harness: Harness = {
    root,
    accountsDir,
    targetDir,
    journal,
    workspace,
    registry,
    service,
    accountId: account.id,
    sourcePath,
  };
  harnesses.push(harness);
  return harness;
}

function seedAccountDatabase(filename: string): void {
  const db = openDatabase({ filename });
  try {
    const instrument = db
      .prepare("SELECT id FROM instruments WHERE symbol = 'ES' LIMIT 1")
      .get() as { id: string };
    const dayId = uuidv7();
    const setupId = uuidv7();
    db.prepare(
      `INSERT INTO trading_days (id, trading_date, session_name, instrument_id)
       VALUES (?, '2026-12-10', 'test-session', ?)`,
    ).run(dayId, instrument.id);
    db.prepare(
      `INSERT INTO setups (id, trading_day_id, instrument_id)
       VALUES (?, ?, ?)`,
    ).run(setupId, dayId, instrument.id);
    db.prepare(
      `INSERT INTO evidence_files
        (id, setup_id, evidence_type, original_filename, relative_path, mime_type,
         file_size_bytes, sha256)
       VALUES (?, ?, 'chart_context', 'chart.png', 'evidence/chart.png', 'image/png', 123, ?)`,
    ).run(uuidv7(), setupId, EVIDENCE_SHA);
    db.prepare(
      "INSERT INTO app_settings (key, value_json) VALUES ('move-probe', '\"kept\"')",
    ).run();
  } finally {
    db.close();
  }
}

function registeredRow(harness: Harness) {
  return harness.workspace.db
    .prepare('SELECT * FROM account_database_paths WHERE account_id = ?')
    .get(harness.accountId) as
    { status: string; database_path: string; account_db_uuid: string } | undefined;
}

function latestEvent(harness: Harness) {
  return harness.workspace.db
    .prepare(
      `SELECT event, state, source_path, target_path, staging_path, safety_copy_path,
              details_json
       FROM account_database_move_events
       ORDER BY created_at_utc DESC, id DESC LIMIT 1`,
    )
    .get() as
    | {
        event: string;
        state: string;
        source_path: string;
        target_path: string;
        staging_path: string | null;
        safety_copy_path: string | null;
        details_json: string | null;
      }
    | undefined;
}

function eventCount(harness: Harness): number {
  const row = harness.workspace.db
    .prepare('SELECT COUNT(*) AS count FROM account_database_move_events')
    .get() as { count: number };
  return row.count;
}

function switchMappingTo(harness: Harness, targetPath: string): void {
  harness.workspace.db
    .prepare(
      `UPDATE account_database_paths
       SET database_path = ?, status = 'verified',
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE account_id = ?`,
    )
    .run(targetPath, harness.accountId);
}

function appendInterrupted(
  harness: Harness,
  phase: AccountStorageMovePhase,
  targetPath: string,
): { moveId: string; stagingPath: string } {
  const moves = new AccountDatabaseMoveRepository(harness.workspace.db);
  const moveId = uuidv7();
  const stagingPath = join(dirname(targetPath), `.${moveId}.tmp`);
  moves.append({
    moveId,
    accountId: harness.accountId,
    event: 'started',
    state: 'in_progress',
    sourcePath: harness.sourcePath,
    targetPath,
    stagingPath,
    safetyCopyPath: join(harness.root, 'account-storage', 'safety', `${moveId}.db`),
  });
  moves.append({
    moveId,
    accountId: harness.accountId,
    event: phase,
    state: 'in_progress',
    sourcePath: harness.sourcePath,
    targetPath,
    stagingPath,
    safetyCopyPath: join(harness.root, 'account-storage', 'safety', `${moveId}.db`),
  });
  return { moveId, stagingPath };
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

describe('account database move', () => {
  it('moves a verified database, keeps the source and records an append-only history', () => {
    const harness = setup();
    const target = join(harness.targetDir, 'a-moved.db');
    const sourceBytes = readFileSync(harness.sourcePath);

    const result = harness.service.move(harness.accountId, target);

    expect(result.sourcePath).toBe(harness.sourcePath);
    expect(result.targetPath).toBe(target);
    expect(result.retainedSourcePath).toBe(harness.sourcePath);
    expect(existsSync(harness.sourcePath)).toBe(true);
    expect(existsSync(target)).toBe(true);
    expect(existsSync(result.safetyCopyPath)).toBe(true);
    expect(readFileSync(harness.sourcePath)).toEqual(sourceBytes);
    expect(registeredRow(harness)).toMatchObject({
      status: 'verified',
      database_path: target,
    });

    const view = harness.service.snapshot().accounts[0]!;
    expect(view).toMatchObject({
      databasePath: target,
      retainedSourcePath: harness.sourcePath,
      status: 'verified',
    });

    const moved = openDatabase({ filename: target });
    try {
      expect(moved.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(moved.pragma('foreign_key_check')).toEqual([]);
      expect(
        moved.prepare("SELECT value_json FROM app_settings WHERE key = 'move-probe'").get(),
      ).toEqual({ value_json: '"kept"' });
      expect(moved.prepare('SELECT COUNT(*) AS count FROM evidence_files').get()).toEqual({
        count: 1,
      });
    } finally {
      moved.close();
    }

    const committed = harness.workspace.db
      .prepare(
        `SELECT event, state, details_json FROM account_database_move_events
         WHERE event = 'committed'`,
      )
      .get() as { event: string; state: string; details_json: string };
    expect(committed.state).toBe('completed');
    const details = JSON.parse(committed.details_json) as {
      evidenceHash: string;
      evidenceCount: number;
      rowCounts: Record<string, number>;
    };
    expect(details.evidenceCount).toBe(1);
    expect(details.evidenceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(details.rowCounts.evidence_files).toBe(1);
    expect(details.rowCounts.setups).toBe(1);

    const history = harness.workspace.db
      .prepare('SELECT event FROM account_database_move_events ORDER BY created_at_utc, id')
      .all() as { event: string }[];
    expect(history.map((row) => row.event)).toEqual([
      'started',
      'destination_verified',
      'registry_unverified',
      'source_checkpointed',
      'staged',
      'verified',
      'safety_copied',
      'renamed',
      'mapping_switched',
      'reopened',
      'committed',
    ]);
  });

  it('refuses unsafe destinations without touching the source or registry', () => {
    const harness = setup();
    const target = join(harness.targetDir, 'a-moved.db');
    writeFileSync(target, 'existing');

    expect(() => harness.service.move(harness.accountId, target)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_STORAGE_PATH_EXISTS' }),
    );
    expect(() => harness.service.move(harness.accountId, harness.sourcePath)).toThrowError(
      expect.objectContaining({ code: 'INVALID_PATH' }),
    );
    expect(() =>
      harness.service.move(harness.accountId, join(harness.targetDir, 'a-moved.txt')),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_PATH' }));
    expect(() =>
      harness.service.move(harness.accountId, join(harness.root, 'journal.db')),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_PATH' }));
    expect(() =>
      harness.service.move(harness.accountId, join(harness.root, 'missing-drive', 'a.db')),
    ).toThrowError(
      expect.objectContaining({
        code: 'ACCOUNT_STORAGE_REFUSED',
        fieldErrors: expect.objectContaining({ status: 'unavailable' }),
      }),
    );

    expect(existsSync(harness.sourcePath)).toBe(true);
    expect(registeredRow(harness)).toMatchObject({
      status: 'verified',
      database_path: harness.sourcePath,
    });
    expect(eventCount(harness)).toBe(0);
  });

  it('refuses a move when the destination does not have enough free space', () => {
    const harness = setup(() => 1024);
    const target = join(harness.targetDir, 'a-moved.db');

    expect(() => harness.service.move(harness.accountId, target)).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_STORAGE_INSUFFICIENT_SPACE' }),
    );
    expect(existsSync(harness.sourcePath)).toBe(true);
    expect(existsSync(target)).toBe(false);
    expect(registeredRow(harness)).toMatchObject({
      status: 'verified',
      database_path: harness.sourcePath,
    });
  });

  it('refuses a move when the account has no registered database', () => {
    const harness = setup();
    const account = harness.journal.accounts.create({
      displayName: 'Account B',
      accountAlias: 'acct-b',
      broker: 'BrokerA',
      server: 'ServerA',
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });

    expect(() => harness.service.move(account.id, join(harness.targetDir, 'b.db'))).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_STORAGE_NOT_REGISTERED' }),
    );
  });

  it('refuses a second move while a move event is still in progress', () => {
    const harness = setup();
    appendInterrupted(harness, 'staged', join(harness.targetDir, 'a-moved.db'));

    expect(() =>
      harness.service.move(harness.accountId, join(harness.targetDir, 'other.db')),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_STORAGE_MOVE_IN_PROGRESS' }));
  });
});

describe('account database move fault injection', () => {
  for (const phase of MOVE_PHASES) {
    it(`leaves the source usable when the move fails at ${phase}`, () => {
      const harness = setup();
      const target = join(harness.targetDir, 'a-moved.db');

      expect(() =>
        harness.service.move(harness.accountId, target, {
          afterPhase: (reached) => {
            if (reached === phase) throw new Error(`injected failure at ${phase}`);
          },
        }),
      ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_STORAGE_REFUSED' }));

      expect(existsSync(harness.sourcePath)).toBe(true);
      expect(existsSync(target)).toBe(false);
      expect(readdirSync(harness.targetDir).filter((name) => name.includes('.tmp'))).toEqual([]);
      expect(harness.service.verify(harness.accountId).status).toBe('verified');
      expect(registeredRow(harness)).toMatchObject({
        status: 'verified',
        database_path: harness.sourcePath,
      });
      expect(latestEvent(harness)).toMatchObject({
        event: 'failed',
        state: 'failed',
        source_path: harness.sourcePath,
      });
    });
  }
});

describe('account database move crash recovery', () => {
  for (const phase of MOVE_PHASES) {
    it(`reports an interrupted move at ${phase} without adopting a temp file`, () => {
      const harness = setup();
      const target = join(harness.targetDir, 'a-moved.db');
      const mappingSwitched =
        phase === 'renamed' || phase === 'mapping_switched' || phase === 'reopened';
      if (mappingSwitched) {
        copyFileSync(harness.sourcePath, target);
        switchMappingTo(harness, target);
      }
      const { stagingPath } = appendInterrupted(harness, phase, target);
      writeFileSync(stagingPath, 'uncommitted staging copy');

      const report = harness.service.recoverInterruptedMoves();

      expect(report.recovered).toHaveLength(1);
      if (mappingSwitched) {
        expect(report.recovered[0]).toMatchObject({ action: 'completed' });
        expect(registeredRow(harness)).toMatchObject({
          status: 'verified',
          database_path: target,
        });
        expect(harness.service.verify(harness.accountId).status).toBe('verified');
      } else {
        expect(report.recovered[0]).toMatchObject({ action: 'abandoned' });
        expect(registeredRow(harness)).toMatchObject({
          status: 'verified',
          database_path: harness.sourcePath,
        });
        expect(existsSync(target)).toBe(false);
      }
      expect(existsSync(harness.sourcePath)).toBe(true);
      expect(existsSync(stagingPath)).toBe(true);
      expect(latestEvent(harness)).toMatchObject({ event: 'recovered', state: 'interrupted' });
    });
  }

  it('rolls the mapping back to the source when the destination fails recovery verification', () => {
    const harness = setup();
    const target = join(harness.targetDir, 'a-moved.db');
    writeFileSync(target, 'not a sqlite database');
    switchMappingTo(harness, target);
    appendInterrupted(harness, 'mapping_switched', target);

    const report = harness.service.recoverInterruptedMoves();

    expect(report.recovered[0]).toMatchObject({ action: 'rolled_back' });
    expect(existsSync(harness.sourcePath)).toBe(true);
    expect(registeredRow(harness)).toMatchObject({
      status: 'verified',
      database_path: harness.sourcePath,
    });
    expect(harness.service.verify(harness.accountId).status).toBe('verified');
  });
});

describe('account database reconnect', () => {
  it('keeps a disconnected destination unavailable and reconnects when the drive returns', () => {
    const harness = setup();
    const target = join(harness.targetDir, 'a-moved.db');
    harness.service.move(harness.accountId, target);
    const movedBytes = readFileSync(target);

    rmSync(target, { force: true });
    const unavailable = harness.service.verify(harness.accountId);
    expect(unavailable.status).toBe('unavailable');
    expect(existsSync(harness.sourcePath)).toBe(true);

    writeFileSync(target, movedBytes);
    const reconnected = harness.service.verify(harness.accountId);
    expect(reconnected.status).toBe('verified');
    expect(reconnected.databasePath).toBe(target);
    expect(reconnected.retainedSourcePath).toBe(harness.sourcePath);

    const reconnect = harness.workspace.db
      .prepare(
        `SELECT event, state FROM account_database_move_events
         WHERE event = 'reconnect_verified'`,
      )
      .get() as { event: string; state: string } | undefined;
    expect(reconnect).toMatchObject({ event: 'reconnect_verified', state: 'completed' });
  });
});
