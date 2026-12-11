import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAccountRuntime, verifyAccountDatabaseReadOnly } from '@data/db/account-database';
import { AccountRuntimeRegistry } from '@data/db/account-runtime-registry';
import { openReadOnlyDatabase } from '@data/db/connection';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { initializeWorkspace, type WorkspaceRuntime } from '@data/db/workspace';
import { IntegrationRepository } from '@data/repositories/integration-repository';
import {
  AccountSplitMigrationRepository,
  type AccountSplitMigrationRecord,
} from '@data/repositories/account-split-migration-repository';
import { readCatalogueSnapshot } from '@data/services/catalogue-replication';
import {
  AccountSplitMigrationService,
  computeLegacySourceSha256,
  previewAccountSplitMigration,
  type AccountSplitMigrationPhase,
  type AccountSplitMigrationPreview,
  type AccountSplitMigrationRequest,
} from '@data/services/account-split-migration';
import { ACCOUNT_CATALOGUE_REVISION } from '@shared/constants';
import { uuidv7 } from '@domain/trading/uuid';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const workspaceMigrationsDir = join(migrationsDir, 'workspace');
const NOW = '2026-01-01T00:00:00.000Z';
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;

interface Harness {
  root: string;
  accountsDir: string;
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  registry: AccountRuntimeRegistry;
  service: AccountSplitMigrationService;
  migrations: AccountSplitMigrationRepository;
  accountA: string;
  accountB: string;
  sourceId: string;
  sharedBatchId: string;
  batchBId: string;
  dayA: string;
  dayB: string;
  dayNull: string;
  setupA: string;
  setupB: string;
  setupNull: string;
  posA: string;
  posB: string;
  posNull: string;
  posInherited: string;
  posConflict: string;
  posCrossEvent: string;
  orderCrossEvent: string;
  evidenceA: string;
  evidenceB: string;
  evidenceNull: string;
  evidenceShaA: string;
  legacyPath: string;
  backupFileName: string;
}

const harnesses: Harness[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-split-migration-'));
  return root;
}

function setup(): Harness {
  const root = tempRoot();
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
  const service = new AccountSplitMigrationService({
    journal,
    workspace,
    migrationsDir,
    runtimeRegistry: registry,
    integration,
  });
  const migrations = new AccountSplitMigrationRepository(workspace.db);

  const accountA = journal.accounts.create({
    displayName: 'Account A',
    accountAlias: 'acct-a',
    broker: 'BrokerA',
    server: 'ServerA',
    platform: 'MetaTrader5',
    environment: 'live',
    baseCurrency: 'USD',
  }).id;
  const accountB = journal.accounts.create({
    displayName: 'Account B',
    accountAlias: 'acct-b',
    broker: 'BrokerB',
    server: 'ServerB',
    platform: 'MetaTrader5',
    environment: 'live',
    baseCurrency: 'USD',
  }).id;
  journal.integration.saveAccountMapping({
    broker: 'BrokerA',
    server: 'ServerA',
    accountAlias: 'acct-a',
    accountFingerprint: FINGERPRINT_A,
    accountId: accountA,
  });
  journal.integration.saveAccountMapping({
    broker: 'BrokerB',
    server: 'ServerB',
    accountAlias: 'acct-b',
    accountFingerprint: FINGERPRINT_B,
    accountId: accountB,
  });

  const seeded = seedFixture(journal, root, accountA, accountB);
  const backup = journal.data.createBackup();

  const harness: Harness = {
    root,
    accountsDir,
    journal,
    workspace,
    registry,
    service,
    migrations,
    accountA,
    accountB,
    legacyPath: join(root, 'journal.db'),
    backupFileName: backup.fileName,
    ...seeded,
  };
  harnesses.push(harness);
  return harness;
}

function seedFixture(
  journal: JournalRuntime,
  root: string,
  accountA: string,
  accountB: string,
): Omit<
  Harness,
  | 'root'
  | 'accountsDir'
  | 'journal'
  | 'workspace'
  | 'registry'
  | 'service'
  | 'migrations'
  | 'accountA'
  | 'accountB'
  | 'legacyPath'
  | 'backupFileName'
> {
  const db = journal.db;
  const instrument = (
    db.prepare("SELECT id FROM instruments WHERE symbol = 'ES'").get() as { id: string }
  ).id;
  const setupType = (
    db.prepare('SELECT id FROM setup_types ORDER BY sort_order LIMIT 1').get() as { id: string }
  ).id;
  const session = (
    db.prepare('SELECT id FROM session_definitions ORDER BY sort_order LIMIT 1').get() as {
      id: string;
    }
  ).id;
  const sourceId = (
    db.prepare('SELECT id FROM integration_sources ORDER BY created_at_utc LIMIT 1').get() as {
      id: string;
    }
  ).id;

  const sharedBatchId = uuidv7();
  const batchBId = uuidv7();
  const insertBatch = db.prepare(
    `INSERT INTO import_batches (id, source_type, file_name, imported_at_utc, row_count, status)
     VALUES (?, 'mt5_riskpilot', ?, ?, 2, 'completed')`,
  );
  insertBatch.run(sharedBatchId, 'shared.jsonl', NOW);
  insertBatch.run(batchBId, 'only-b.jsonl', NOW);

  const dayA = uuidv7();
  const dayB = uuidv7();
  const dayNull = uuidv7();
  const insertDay = db.prepare(
    `INSERT INTO trading_days
       (id, trading_date, session_name, session_definition_id, account_id, instrument_id)
     VALUES (?, ?, 'Test session', ?, ?, ?)`,
  );
  insertDay.run(dayA, '2026-01-05', session, accountA, instrument);
  insertDay.run(dayB, '2026-01-06', session, accountB, instrument);
  insertDay.run(dayNull, '2026-01-07', session, null, instrument);

  const setupA = uuidv7();
  const setupAInherited = uuidv7();
  const setupB = uuidv7();
  const setupNull = uuidv7();
  const insertSetup = db.prepare(
    `INSERT INTO setups
       (id, trading_day_id, instrument_id, account_id, setup_type_id, source, import_batch_id)
     VALUES (?, ?, ?, ?, ?, 'manual', ?)`,
  );
  insertSetup.run(setupA, dayA, instrument, accountA, setupType, sharedBatchId);
  insertSetup.run(setupAInherited, dayA, instrument, null, setupType, null);
  insertSetup.run(setupB, dayB, instrument, accountB, setupType, batchBId);
  insertSetup.run(setupNull, dayNull, instrument, null, setupType, null);

  const eventA = uuidv7();
  const eventB = uuidv7();
  const insertEvent = db.prepare(
    `INSERT INTO ea_events
       (id, event_id, source_id, event_type, schema_version, external_id, occurred_at_utc,
        received_at_utc, idempotency_key, raw_payload_json, account_id)
     VALUES (?, ?, ?, 'position.opened', '1.0', ?, ?, ?, ?, '{}', ?)`,
  );
  insertEvent.run(eventA, 'evt-a', sourceId, 'T-100', NOW, NOW, 'idem-a', accountA);
  insertEvent.run(eventB, 'evt-b', sourceId, 'T-100', NOW, NOW, 'idem-b', accountB);
  db.prepare(`INSERT INTO ea_event_processing (event_id, status) VALUES (?, 'applied')`).run(
    eventA,
  );
  db.prepare(`INSERT INTO ea_event_processing (event_id, status) VALUES (?, 'applied')`).run(
    eventB,
  );

  const posA = uuidv7();
  const posB = uuidv7();
  const posNull = uuidv7();
  const posInherited = uuidv7();
  const posConflict = uuidv7();
  const posCrossEvent = uuidv7();
  const insertPosition = db.prepare(
    `INSERT INTO positions
       (id, setup_id, account_id, instrument_id, external_position_id, side, trading_date,
        currency, source, source_id, source_event_id)
     VALUES (?, ?, ?, ?, ?, 'long', ?, 'USD', ?, ?, ?)`,
  );
  insertPosition.run(
    posA,
    setupA,
    accountA,
    instrument,
    'T-100',
    '2026-01-05',
    'mt5_riskpilot',
    sourceId,
    eventA,
  );
  insertPosition.run(
    posB,
    setupB,
    accountB,
    instrument,
    'T-200',
    '2026-01-06',
    'mt5_riskpilot',
    sourceId,
    eventB,
  );
  insertPosition.run(
    posNull,
    setupNull,
    null,
    instrument,
    null,
    '2026-01-07',
    'manual',
    null,
    null,
  );
  insertPosition.run(
    posInherited,
    setupAInherited,
    null,
    instrument,
    null,
    '2026-01-05',
    'manual',
    null,
    null,
  );
  insertPosition.run(
    posConflict,
    setupB,
    accountA,
    instrument,
    null,
    '2026-01-06',
    'manual',
    null,
    null,
  );
  insertPosition.run(
    posCrossEvent,
    setupA,
    accountA,
    instrument,
    'T-CROSS',
    '2026-01-05',
    'mt5_riskpilot',
    sourceId,
    eventB,
  );

  const orderA = uuidv7();
  const orderB = uuidv7();
  const orderCrossEvent = uuidv7();
  const insertOrder = db.prepare(
    `INSERT INTO orders
       (id, position_id, account_id, external_order_id, side, order_type, quantity_micros,
        source, source_id, source_event_id)
     VALUES (?, ?, ?, ?, 'buy', 'market', 1, ?, ?, ?)`,
  );
  insertOrder.run(orderA, posA, accountA, 'O-1', 'mt5_riskpilot', sourceId, eventA);
  insertOrder.run(orderB, posB, accountB, 'O-2', 'mt5_riskpilot', sourceId, eventB);
  insertOrder.run(
    orderCrossEvent,
    posCrossEvent,
    accountA,
    'O-CROSS',
    'mt5_riskpilot',
    sourceId,
    null,
  );

  const execA = uuidv7();
  const execB = uuidv7();
  const insertExecution = db.prepare(
    `INSERT INTO executions
       (id, position_id, account_id, order_id, external_deal_id, execution_type, side,
        quantity_micros, price_micros, occurred_at_utc, source, source_id, source_event_id)
     VALUES (?, ?, ?, ?, ?, 'entry', 'buy', 1, 5000000, ?, ?, ?, ?)`,
  );
  insertExecution.run(execA, posA, accountA, orderA, 'D-1', NOW, 'mt5_riskpilot', sourceId, eventA);
  insertExecution.run(execB, posB, accountB, orderB, 'D-2', NOW, 'mt5_riskpilot', sourceId, eventB);

  const dealA = uuidv7();
  const dealB = uuidv7();
  const insertDeal = db.prepare(
    `INSERT INTO deals
       (id, position_id, account_id, execution_id, external_deal_id, side, quantity_micros,
        price_micros, occurred_at_utc, source, source_id, source_event_id)
     VALUES (?, ?, ?, ?, ?, 'buy', 1, 5000000, ?, ?, ?, ?)`,
  );
  insertDeal.run(dealA, posA, accountA, execA, 'D-1', NOW, 'mt5_riskpilot', sourceId, eventA);
  insertDeal.run(dealB, posB, accountB, execB, 'D-2', NOW, 'mt5_riskpilot', sourceId, eventB);

  const contextA = uuidv7();
  db.prepare('INSERT INTO trade_contexts (id, setup_id, position_id) VALUES (?, ?, ?)').run(
    contextA,
    setupA,
    posA,
  );

  const reviewA = uuidv7();
  db.prepare(
    'INSERT INTO trade_reviews (id, setup_id, position_id, reviewed_at_utc) VALUES (?, ?, ?, ?)',
  ).run(reviewA, setupA, posA, NOW);
  db.prepare(
    "INSERT INTO psychology_reviews (id, setup_id, position_id, phase) VALUES (?, ?, ?, 'pre_trade')",
  ).run(uuidv7(), setupA, posA);

  mkdirSync(join(root, 'evidence', 'a'), { recursive: true });
  mkdirSync(join(root, 'evidence', 'b'), { recursive: true });
  const evidenceBytesA = Buffer.from('evidence-a');
  const evidenceBytesB = Buffer.from('evidence-b');
  const evidenceShaA = createHash('sha256').update(evidenceBytesA).digest('hex');
  const evidenceShaB = createHash('sha256').update(evidenceBytesB).digest('hex');
  writeFileSync(join(root, 'evidence', 'a', 'chart.png'), evidenceBytesA);
  writeFileSync(join(root, 'evidence', 'b', 'chart.png'), evidenceBytesB);

  const evidenceA = uuidv7();
  const evidenceB = uuidv7();
  const evidenceNull = uuidv7();
  const insertEvidence = db.prepare(
    `INSERT INTO evidence_files
       (id, setup_id, position_id, trade_review_id, evidence_type, original_filename,
        relative_path, mime_type, file_size_bytes, sha256, captured_at_utc)
     VALUES (?, ?, ?, ?, 'chart_context', ?, ?, 'image/png', ?, ?, ?)`,
  );
  insertEvidence.run(
    evidenceA,
    setupA,
    posA,
    reviewA,
    'chart.png',
    'evidence/a/chart.png',
    evidenceBytesA.byteLength,
    evidenceShaA,
    NOW,
  );
  insertEvidence.run(
    evidenceB,
    setupB,
    posB,
    null,
    'chart.png',
    'evidence/b/chart.png',
    evidenceBytesB.byteLength,
    evidenceShaB,
    NOW,
  );
  insertEvidence.run(
    evidenceNull,
    setupNull,
    posNull,
    null,
    'null.png',
    'evidence/a/null.png',
    10,
    null,
    NOW,
  );

  return {
    sourceId,
    sharedBatchId,
    batchBId,
    dayA,
    dayB,
    dayNull,
    setupA,
    setupB,
    setupNull,
    posA,
    posB,
    posNull,
    posInherited,
    posConflict,
    posCrossEvent,
    orderCrossEvent,
    evidenceA,
    evidenceB,
    evidenceNull,
    evidenceShaA,
  };
}

function request(
  harness: Harness,
  preview: AccountSplitMigrationPreview,
  overrides: Partial<AccountSplitMigrationRequest> = {},
): AccountSplitMigrationRequest {
  return {
    accountId: harness.accountA,
    targetPath: join(harness.accountsDir, 'a.db'),
    backupFileName: harness.backupFileName,
    confirmation: {
      approved: true,
      accountId: harness.accountA,
      previewFingerprint: preview.previewFingerprint,
      sourceSha256: preview.sourceSha256,
    },
    ...overrides,
  };
}

function targetPath(harness: Harness, name = 'a.db'): string {
  return join(harness.accountsDir, name);
}

function count(db: import('better-sqlite3').Database, table: string): number {
  return (db.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get() as { count: number }).count;
}

afterEach(() => {
  while (harnesses.length > 0) {
    const harness = harnesses.pop();
    if (!harness) continue;
    harness.registry.closeAll();
    harness.workspace.close();
    harness.journal.db.close();
    rmSync(harness.root, { recursive: true, force: true });
  }
});

describe('account split migration execution', () => {
  it('migrates one explicitly confirmed account with row and evidence parity', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });
    const legacyHashBefore = computeLegacySourceSha256(harness.legacyPath);
    expect(legacyHashBefore).toBe(preview.sourceSha256);
    expect(preview.report.integrity.ok).toBe(true);
    expect(preview.report.unresolved.totalRows).toBe(5);

    const target = targetPath(harness);
    const result = harness.service.execute(request(harness, preview), {
      afterPhase: () => undefined,
    });

    expect(result.legacyRetained).toBe(true);
    expect(result.targetPath).toBe(target);
    expect(existsSync(target)).toBe(true);
    expect(computeLegacySourceSha256(harness.legacyPath)).toBe(legacyHashBefore);

    const table = (name: string) => result.tables.find((entry) => entry.table === name);
    expect(table('trading_days')).toMatchObject({
      previewAssignedRows: 1,
      acceptedRows: 1,
      excludedRows: 0,
      migratedRows: 1,
    });
    expect(table('positions')).toMatchObject({
      previewAssignedRows: 3,
      acceptedRows: 2,
      excludedRows: 1,
      migratedRows: 2,
    });
    expect(table('orders')).toMatchObject({
      previewAssignedRows: 2,
      acceptedRows: 1,
      excludedRows: 1,
      migratedRows: 1,
    });
    expect(result.excluded).toEqual(
      expect.arrayContaining([
        {
          table: 'positions',
          id: harness.posCrossEvent,
          reason: 'MISSING_PARENT:ea_events',
        },
        {
          table: 'orders',
          id: harness.orderCrossEvent,
          reason: 'MISSING_PARENT:positions',
        },
      ]),
    );
    expect(result.shared).toEqual(
      expect.arrayContaining([
        { table: 'trading_accounts', rows: 1 },
        { table: 'integration_sources', rows: 1 },
        { table: 'import_batches', rows: 1 },
        { table: 'integration_account_maps', rows: 1 },
      ]),
    );

    const db = openReadOnlyDatabase({ filename: target });
    try {
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(db.pragma('foreign_key_check')).toEqual([]);
      expect(count(db, 'trading_accounts')).toBe(1);
      expect((db.prepare('SELECT id FROM trading_accounts').get() as { id: string }).id).toBe(
        harness.accountA,
      );
      expect(count(db, 'ea_events')).toBe(1);
      expect(count(db, 'trading_days')).toBe(1);
      expect(count(db, 'setups')).toBe(2);
      expect(count(db, 'positions')).toBe(2);
      expect(count(db, 'orders')).toBe(1);
      expect(count(db, 'executions')).toBe(1);
      expect(count(db, 'deals')).toBe(1);
      expect(count(db, 'trade_contexts')).toBe(1);
      expect(count(db, 'trade_reviews')).toBe(1);
      expect(count(db, 'psychology_reviews')).toBe(1);
      expect(count(db, 'evidence_files')).toBe(1);
      expect(count(db, 'ea_event_processing')).toBe(1);
      expect(count(db, 'import_batches')).toBe(1);
      expect(count(db, 'integration_account_maps')).toBe(1);
      expect((db.prepare('SELECT id FROM import_batches').get() as { id: string }).id).toBe(
        harness.sharedBatchId,
      );

      for (const id of [
        harness.posB,
        harness.posNull,
        harness.posConflict,
        harness.posCrossEvent,
        harness.dayNull,
        harness.evidenceB,
        harness.evidenceNull,
        harness.batchBId,
      ]) {
        const tables = ['positions', 'trading_days', 'evidence_files', 'import_batches'];
        for (const tableName of tables) {
          const row = db.prepare(`SELECT 1 AS present FROM "${tableName}" WHERE id = ?`).get(id) as
            { present: number } | undefined;
          expect(row).toBeUndefined();
        }
      }

      expect(
        db
          .prepare('SELECT sha256, relative_path FROM evidence_files WHERE id = ?')
          .get(harness.evidenceA) as { sha256: string; relative_path: string },
      ).toEqual({ sha256: harness.evidenceShaA, relative_path: 'evidence/a/chart.png' });
    } finally {
      db.close();
    }

    const registered = harness.workspace.db
      .prepare('SELECT * FROM account_database_paths WHERE account_id = ?')
      .get(harness.accountA) as
      { status: string; database_path: string; account_db_uuid: string } | undefined;
    expect(registered).toMatchObject({
      status: 'verified',
      database_path: target,
      account_db_uuid: result.targetDbUuid,
    });

    const migration = harness.workspace.db
      .prepare('SELECT * FROM account_split_migrations WHERE id = ?')
      .get(result.migrationId) as
      { status: string; manifest_json: string; target_db_uuid: string } | undefined;
    expect(migration).toBeDefined();
    expect(migration?.status).toBe('completed');
    expect(migration?.target_db_uuid).toBe(result.targetDbUuid);
    const manifest = JSON.parse(migration!.manifest_json) as {
      source: { databaseUuid: string; sha256: string };
      target: { databaseUuid: string; path: string };
      counts: { totalMigratedRows: number; totalExcludedAssignedRows: number };
      excludedAssigned: unknown[];
    };
    expect(manifest.source.sha256).toBe(preview.sourceSha256);
    expect(manifest.source.databaseUuid).toMatch(/^[a-f0-9-]{36}$/);
    expect(manifest.target.databaseUuid).toBe(result.targetDbUuid);
    expect(manifest.target.path).toBe(target);
    expect(manifest.counts.totalMigratedRows).toBe(14);
    expect(manifest.counts.totalExcludedAssignedRows).toBe(2);
    expect(manifest.excludedAssigned).toHaveLength(2);
    expect(harness.service.recoverInterruptedMigrations().recovered).toEqual([]);
  });

  it('refuses a stale preview after the legacy database changes', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });
    harness.journal.db
      .prepare("UPDATE trading_days SET session_name = 'changed' WHERE id = ?")
      .run(harness.dayA);

    expect(() => harness.service.execute(request(harness, preview))).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_SPLIT_PREVIEW_STALE' }),
    );
    expect(existsSync(targetPath(harness))).toBe(false);
    expect(
      harness.workspace.db
        .prepare('SELECT COUNT(*) AS count FROM account_split_migrations')
        .get() as { count: number },
    ).toMatchObject({ count: 0 });
  });

  it('requires explicit confirmation naming the account', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });

    expect(() =>
      harness.service.execute(
        request(harness, preview, {
          confirmation: {
            approved: false,
            accountId: harness.accountA,
            previewFingerprint: preview.previewFingerprint,
            sourceSha256: preview.sourceSha256,
          } as unknown as AccountSplitMigrationRequest['confirmation'],
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_SPLIT_CONFIRMATION_REQUIRED' }));

    expect(() =>
      harness.service.execute(
        request(harness, preview, {
          confirmation: {
            approved: true,
            accountId: harness.accountB,
            previewFingerprint: preview.previewFingerprint,
            sourceSha256: preview.sourceSha256,
          },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_SPLIT_CONFIRMATION_REQUIRED' }));
    expect(existsSync(targetPath(harness))).toBe(false);
  });

  it('requires a verified managed backup', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });

    expect(() =>
      harness.service.execute(
        request(harness, preview, { backupFileName: 'missing-backup.tar.gz' }),
      ),
    ).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(existsSync(targetPath(harness))).toBe(false);
  });

  it('refuses when the account already has a registered database', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });
    harness.workspace.db
      .prepare(
        `INSERT INTO account_database_paths
           (account_id, database_path, status, account_db_uuid, account_fingerprint)
         VALUES (?, ?, 'verified', ?, ?)`,
      )
      .run(harness.accountA, targetPath(harness, 'existing.db'), uuidv7(), FINGERPRINT_A);

    expect(() => harness.service.execute(request(harness, preview))).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_SPLIT_WORKSPACE_DIRTY' }),
    );
  });

  it('refuses when an interrupted split is still in progress', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });
    insertInterrupted(harness, {
      targetPath: targetPath(harness),
      targetDbUuid: null,
      workPath: join(harness.accountsDir, '.a.db.work.db'),
      stagingPath: join(harness.accountsDir, '.a.db.staged.db'),
    });

    expect(() => harness.service.execute(request(harness, preview))).toThrowError(
      expect.objectContaining({ code: 'ACCOUNT_SPLIT_IN_PROGRESS' }),
    );
  });
});

const FAULT_PHASES: AccountSplitMigrationPhase[] = [
  'started',
  'preview_verified',
  'backup_verified',
  'workspace_verified',
  'work_created',
  'rows_copied',
  'staged',
  'verified',
  'renamed',
];

describe('account split migration fault injection', () => {
  for (const phase of FAULT_PHASES) {
    it(`keeps the legacy database usable when the split fails at ${phase}`, () => {
      const harness = setup();
      const preview = previewAccountSplitMigration({ filename: harness.legacyPath });
      const legacyHashBefore = computeLegacySourceSha256(harness.legacyPath);
      const target = targetPath(harness);

      expect(() =>
        harness.service.execute(request(harness, preview), {
          afterPhase: (reached) => {
            if (reached === phase) throw new Error(`injected failure at ${phase}`);
          },
        }),
      ).toThrowError(expect.objectContaining({ code: 'ACCOUNT_SPLIT_INTEGRITY_FAILED' }));

      expect(existsSync(harness.legacyPath)).toBe(true);
      expect(computeLegacySourceSha256(harness.legacyPath)).toBe(legacyHashBefore);
      expect(existsSync(target)).toBe(false);
      expect(
        readdirSync(harness.accountsDir).filter(
          (name) => name.includes('.work.db') || name.includes('.staged.db'),
        ),
      ).toEqual([]);
      expect(
        harness.workspace.db
          .prepare('SELECT COUNT(*) AS count FROM account_database_paths')
          .get() as { count: number },
      ).toMatchObject({ count: 0 });
      const row = harness.workspace.db
        .prepare('SELECT status FROM account_split_migrations ORDER BY created_at_utc DESC LIMIT 1')
        .get() as { status: string };
      expect(row.status).toBe('rolled_back');
    });
  }
});

function insertInterrupted(
  harness: Harness,
  input: {
    targetPath: string;
    targetDbUuid: string | null;
    workPath: string;
    stagingPath: string;
    status?: AccountSplitMigrationRecord['status'];
  },
): AccountSplitMigrationRecord {
  writeFileSync(input.workPath, 'uncommitted work copy');
  writeFileSync(input.stagingPath, 'uncommitted staging copy');
  return harness.migrations.save({
    id: uuidv7(),
    accountId: harness.accountA,
    status: input.status ?? 'in_progress',
    legacyDatabasePath: harness.legacyPath,
    legacySha256: 'a'.repeat(64),
    previewFingerprint: 'b'.repeat(64),
    backupFileName: harness.backupFileName,
    backupSha256: null,
    targetPath: input.targetPath,
    workPath: input.workPath,
    stagingPath: input.stagingPath,
    accountFingerprint: FINGERPRINT_A,
    targetDbUuid: input.targetDbUuid,
    manifestJson: null,
    lastErrorCode: null,
    lastErrorMessage: null,
  });
}

describe('account split migration crash recovery', () => {
  it('rolls back an interrupted split that never created a target', () => {
    const harness = setup();
    const legacyHashBefore = computeLegacySourceSha256(harness.legacyPath);
    const workPath = join(harness.accountsDir, '.a.db.work.db');
    const stagingPath = join(harness.accountsDir, '.a.db.staged.db');
    const record = insertInterrupted(harness, {
      targetPath: targetPath(harness),
      targetDbUuid: null,
      workPath,
      stagingPath,
    });

    const report = harness.service.recoverInterruptedMigrations();

    expect(report.recovered).toEqual([
      expect.objectContaining({
        migrationId: record.id,
        accountId: harness.accountA,
        action: 'rolled_back',
      }),
    ]);
    expect(existsSync(harness.legacyPath)).toBe(true);
    expect(computeLegacySourceSha256(harness.legacyPath)).toBe(legacyHashBefore);
    expect(existsSync(workPath)).toBe(false);
    expect(existsSync(stagingPath)).toBe(false);
    expect(
      harness.workspace.db
        .prepare('SELECT status FROM account_split_migrations WHERE id = ?')
        .get(record.id) as { status: string },
    ).toMatchObject({ status: 'rolled_back' });
  });

  it('resumes an interrupted split whose target already verifies', () => {
    const harness = setup();
    const legacyHashBefore = computeLegacySourceSha256(harness.legacyPath);
    const target = targetPath(harness, 'recovered.db');
    const runtime = openAccountRuntime({
      filename: target,
      migrationsDir,
      identity: {
        accountId: harness.accountA,
        accountFingerprint: FINGERPRINT_A,
        catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
      },
      catalogue: readCatalogueSnapshot(harness.journal.db),
      appVersion: 'test',
      create: true,
    });
    const targetDbUuid = runtime.identity.accountDbUuid;
    runtime.close();

    const record = insertInterrupted(harness, {
      targetPath: target,
      targetDbUuid,
      workPath: join(harness.accountsDir, '.a.db.work.db'),
      stagingPath: join(harness.accountsDir, '.a.db.staged.db'),
    });

    const report = harness.service.recoverInterruptedMigrations();

    expect(report.recovered).toEqual([
      expect.objectContaining({
        migrationId: record.id,
        accountId: harness.accountA,
        action: 'completed',
      }),
    ]);
    expect(existsSync(harness.legacyPath)).toBe(true);
    expect(computeLegacySourceSha256(harness.legacyPath)).toBe(legacyHashBefore);
    expect(
      harness.workspace.db
        .prepare('SELECT database_path, status FROM account_database_paths WHERE account_id = ?')
        .get(harness.accountA) as { database_path: string; status: string },
    ).toMatchObject({ database_path: target, status: 'verified' });
    expect(
      harness.workspace.db
        .prepare('SELECT status FROM account_split_migrations WHERE id = ?')
        .get(record.id) as { status: string },
    ).toMatchObject({ status: 'completed' });
  });

  it('removes an unverified unregistered target and keeps the legacy database', () => {
    const harness = setup();
    const legacyHashBefore = computeLegacySourceSha256(harness.legacyPath);
    const target = targetPath(harness, 'broken.db');
    writeFileSync(target, 'not a sqlite database');
    const record = insertInterrupted(harness, {
      targetPath: target,
      targetDbUuid: uuidv7(),
      workPath: join(harness.accountsDir, '.a.db.work.db'),
      stagingPath: join(harness.accountsDir, '.a.db.staged.db'),
    });

    const report = harness.service.recoverInterruptedMigrations();

    expect(report.recovered).toEqual([
      expect.objectContaining({
        migrationId: record.id,
        accountId: harness.accountA,
        action: 'rolled_back',
      }),
    ]);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(harness.legacyPath)).toBe(true);
    expect(computeLegacySourceSha256(harness.legacyPath)).toBe(legacyHashBefore);
  });

  it('re-verifies a registered target left in progress', () => {
    const harness = setup();
    const preview = previewAccountSplitMigration({ filename: harness.legacyPath });
    const result = harness.service.execute(request(harness, preview));
    const record = insertInterrupted(harness, {
      targetPath: result.targetPath,
      targetDbUuid: result.targetDbUuid,
      workPath: join(harness.accountsDir, '.a.db.work.db'),
      stagingPath: join(harness.accountsDir, '.a.db.staged.db'),
    });

    const report = harness.service.recoverInterruptedMigrations();

    expect(report.recovered).toEqual([
      expect.objectContaining({
        migrationId: record.id,
        accountId: harness.accountA,
        action: 'completed',
      }),
    ]);
    expect(
      verifyAccountDatabaseReadOnly({
        filename: result.targetPath,
        migrationsDir,
        identity: {
          accountId: harness.accountA,
          accountFingerprint: FINGERPRINT_A,
          catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
        },
        catalogue: readCatalogueSnapshot(harness.journal.db),
        appVersion: 'test',
      }).identity.accountDbUuid,
    ).toBe(result.targetDbUuid);
  });
});
