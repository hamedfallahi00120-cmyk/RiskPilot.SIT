import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '@data/db/connection';
import { initializeDatabase } from '@data/db/database';
import { buildAccountSplitPreview } from '@data/services/account-split-preview';
import { uuidv7 } from '@domain/trading/uuid';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const NOW = '2026-01-01T00:00:00.000Z';
const FINGERPRINT_A = `mt5fp1_${'a'.repeat(43)}`;
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;

const tempRoots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'es-journal-split-preview-'));
  tempRoots.push(root);
  return root;
}

function sha256(filename: string): string {
  return createHash('sha256').update(readFileSync(filename)).digest('hex');
}

interface Fixture {
  root: string;
  source: string;
  accountA: string;
  accountB: string;
  sourceId: string;
  sharedBatchId: string;
  posA: string;
  posB: string;
  posNull: string;
  posInherit: string;
  posConflict: string;
  setupNull: string;
  setupConflict: string;
  dayNull: string;
  orderOrphan: string;
  eventA: string;
  eventB: string;
  evidenceNullPath: string;
  evidenceConflictPath: string;
}

function seedFixture(root: string): Fixture {
  const runtime = initializeDatabase({ dataRoot: root, migrationsDir, appVersion: 'test' });
  const db = runtime.db;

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

  const accountA = uuidv7();
  const accountB = uuidv7();
  const sourceId = uuidv7();
  const sharedBatchId = uuidv7();

  const insertAccount = db.prepare(
    `INSERT INTO trading_accounts (id, display_name, broker, server, account_alias, base_currency)
     VALUES (?, ?, ?, ?, ?, 'USD')`,
  );
  insertAccount.run(accountA, 'Account A', 'BrokerOne', 'ServerOne', 'acc-a');
  insertAccount.run(accountB, 'Account B', 'BrokerTwo', 'ServerTwo', 'acc-b');

  db.prepare(
    `INSERT INTO integration_sources (id, source_type, display_name, platform)
     VALUES (?, 'mt5_riskpilot', 'Test MT5 source', 'MetaTrader5')`,
  ).run(sourceId);

  db.prepare(
    `INSERT INTO import_batches (id, source_type, file_name, imported_at_utc, row_count, status)
     VALUES (?, 'mt5_riskpilot', 'shared.jsonl', ?, 2, 'completed')`,
  ).run(sharedBatchId, NOW);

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
  const setupB = uuidv7();
  const setupNull = uuidv7();
  const setupInherit = uuidv7();
  const setupConflict = uuidv7();
  const insertSetup = db.prepare(
    `INSERT INTO setups
       (id, trading_day_id, instrument_id, account_id, setup_type_id, source, import_batch_id)
     VALUES (?, ?, ?, ?, ?, 'manual', ?)`,
  );
  insertSetup.run(setupA, dayA, instrument, accountA, setupType, sharedBatchId);
  insertSetup.run(setupB, dayB, instrument, accountB, setupType, sharedBatchId);
  insertSetup.run(setupNull, dayNull, instrument, null, setupType, null);
  insertSetup.run(setupInherit, dayA, instrument, null, setupType, null);
  insertSetup.run(setupConflict, dayA, instrument, accountB, setupType, null);

  const posA = uuidv7();
  const posB = uuidv7();
  const posNull = uuidv7();
  const posInherit = uuidv7();
  const posConflict = uuidv7();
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
    null,
  );
  insertPosition.run(
    posB,
    setupB,
    accountB,
    instrument,
    'T-100',
    '2026-01-06',
    'mt5_riskpilot',
    sourceId,
    null,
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
    posInherit,
    setupInherit,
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

  const orderA = uuidv7();
  const orderB = uuidv7();
  const orderNull = uuidv7();
  const insertOrder = db.prepare(
    `INSERT INTO orders
       (id, position_id, account_id, external_order_id, side, order_type, quantity_micros,
        source, source_id)
     VALUES (?, ?, ?, ?, 'buy', 'market', 1, ?, ?)`,
  );
  insertOrder.run(orderA, posA, accountA, 'O-1', 'mt5_riskpilot', sourceId);
  insertOrder.run(orderB, posB, accountB, 'O-1', 'mt5_riskpilot', sourceId);
  insertOrder.run(orderNull, posNull, null, null, 'manual', null);

  const execA = uuidv7();
  const execB = uuidv7();
  const execNull = uuidv7();
  const insertExecution = db.prepare(
    `INSERT INTO executions
       (id, position_id, account_id, external_deal_id, execution_type, side, quantity_micros,
        price_micros, occurred_at_utc, source, source_id)
     VALUES (?, ?, ?, ?, 'entry', 'buy', 1, 5000000, ?, ?, ?)`,
  );
  insertExecution.run(execA, posA, accountA, 'D-1', NOW, 'mt5_riskpilot', sourceId);
  insertExecution.run(execB, posB, accountB, 'D-1', NOW, 'mt5_riskpilot', sourceId);
  insertExecution.run(execNull, posNull, null, null, NOW, 'manual', null);

  const dealA = uuidv7();
  const dealB = uuidv7();
  const dealNull = uuidv7();
  const insertDeal = db.prepare(
    `INSERT INTO deals
       (id, position_id, account_id, external_deal_id, side, quantity_micros, price_micros,
        occurred_at_utc, source, source_id)
     VALUES (?, ?, ?, ?, 'buy', 1, 5000000, ?, ?, ?)`,
  );
  insertDeal.run(dealA, posA, accountA, 'D-1', NOW, 'mt5_riskpilot', sourceId);
  insertDeal.run(dealB, posB, accountB, 'D-1', NOW, 'mt5_riskpilot', sourceId);
  insertDeal.run(dealNull, posNull, null, 'MANUAL-D-1', NOW, 'manual', null);

  const reviewA = uuidv7();
  const reviewNull = uuidv7();
  const insertReview = db.prepare(
    `INSERT INTO trade_reviews (id, setup_id, position_id, reviewed_at_utc)
     VALUES (?, ?, ?, ?)`,
  );
  insertReview.run(reviewA, setupA, posA, NOW);
  insertReview.run(reviewNull, setupNull, posNull, NOW);

  const psychA = uuidv7();
  const psychNull = uuidv7();
  const insertPsychology = db.prepare(
    `INSERT INTO psychology_reviews (id, setup_id, position_id, phase)
     VALUES (?, ?, ?, 'pre_trade')`,
  );
  insertPsychology.run(psychA, setupA, posA);
  insertPsychology.run(psychNull, setupNull, posNull);

  const evidenceA = uuidv7();
  const evidenceReview = uuidv7();
  const evidenceNull = uuidv7();
  const evidenceConflict = uuidv7();
  const evidenceNullPath = 'manual/chart.png';
  const evidenceConflictPath = 'conflict/chart.png';
  const insertEvidence = db.prepare(
    `INSERT INTO evidence_files
       (id, setup_id, position_id, trade_review_id, evidence_type, original_filename,
        relative_path, mime_type, file_size_bytes, captured_at_utc)
     VALUES (?, ?, ?, ?, 'chart_context', ?, ?, 'image/png', ?, ?)`,
  );
  insertEvidence.run(evidenceA, setupA, posA, null, 'chart.png', 'a/chart.png', 100, NOW);
  insertEvidence.run(evidenceReview, null, null, reviewA, 'review.png', 'a/review.png', 200, NOW);
  insertEvidence.run(
    evidenceNull,
    setupNull,
    posNull,
    null,
    'manual.png',
    evidenceNullPath,
    50,
    NOW,
  );
  insertEvidence.run(
    evidenceConflict,
    setupA,
    posB,
    null,
    'conflict.png',
    evidenceConflictPath,
    75,
    NOW,
  );

  const eventA = uuidv7();
  const eventB = uuidv7();
  const eventNull = uuidv7();
  const insertEvent = db.prepare(
    `INSERT INTO ea_events
       (id, event_id, source_id, event_type, schema_version, external_id, occurred_at_utc,
        received_at_utc, idempotency_key, raw_payload_json, account_id)
     VALUES (?, ?, ?, 'position.opened', '1.0', 'T-100', ?, ?, ?, '{}', ?)`,
  );
  insertEvent.run(eventA, 'evt-a', sourceId, NOW, NOW, 'idem-a', accountA);
  insertEvent.run(eventB, 'evt-b', sourceId, NOW, NOW, 'idem-b', accountB);
  insertEvent.run(eventNull, 'evt-null', sourceId, NOW, NOW, 'idem-null', null);

  db.prepare(`INSERT INTO ea_event_processing (event_id, status) VALUES (?, 'applied')`).run(
    eventA,
  );
  db.prepare(`INSERT INTO ea_event_processing (event_id, status) VALUES (?, 'applied')`).run(
    eventB,
  );
  db.prepare(`INSERT INTO ea_event_processing (event_id, status) VALUES (?, 'received')`).run(
    eventNull,
  );

  db.prepare('UPDATE positions SET source_event_id = ? WHERE id = ?').run(eventA, posA);
  db.prepare('UPDATE positions SET source_event_id = ? WHERE id = ?').run(eventB, posB);

  db.prepare(
    `INSERT INTO integration_account_maps
       (id, source_id, broker, server, account_alias, account_id, account_fingerprint)
     VALUES (?, ?, 'BrokerOne', 'ServerOne', 'acc-a', ?, ?)`,
  ).run(uuidv7(), sourceId, accountA, FINGERPRINT_A);
  db.prepare(
    `INSERT INTO integration_account_maps
       (id, source_id, broker, server, account_alias, account_id, account_fingerprint)
     VALUES (?, ?, 'BrokerTwo', 'ServerTwo', 'acc-b', ?, ?)`,
  ).run(uuidv7(), sourceId, accountB, FINGERPRINT_B);

  db.prepare(
    `INSERT INTO integration_identity_quarantine
       (id, entity_table, entity_id, source_id, external_id, reason)
     VALUES (?, 'positions', ?, ?, NULL, 'ACCOUNT_UNRESOLVED')`,
  ).run(uuidv7(), posNull, sourceId);

  const orderOrphan = uuidv7();
  db.pragma('foreign_keys = OFF');
  db.prepare(
    `INSERT INTO orders
       (id, position_id, account_id, side, order_type, quantity_micros, source)
     VALUES (?, ?, NULL, 'buy', 'market', 1, 'manual')`,
  ).run(orderOrphan, uuidv7());
  db.pragma('foreign_keys = ON');

  db.close();

  const source = join(root, 'legacy-copy.db');
  copyFileSync(join(root, 'journal.db'), source);

  return {
    root,
    source,
    accountA,
    accountB,
    sourceId,
    sharedBatchId,
    posA,
    posB,
    posNull,
    posInherit,
    posConflict,
    setupNull,
    setupConflict,
    dayNull,
    orderOrphan,
    eventA,
    eventB,
    evidenceNullPath,
    evidenceConflictPath,
  };
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe('account split preview', () => {
  it('reports per-account records and reconciles every count to the source', () => {
    const fixture = seedFixture(tempRoot());
    const report = buildAccountSplitPreview({ filename: fixture.source });

    expect(report.schemaVersion).toBe(11);
    expect(report.integrity.integrityCheck).toBe('ok');
    expect(report.integrity.ok).toBe(false);
    expect(report.integrity.foreignKeyViolations).toHaveLength(1);
    expect(report.integrity.foreignKeyViolations[0]).toMatchObject({
      table: 'orders',
      parent: 'positions',
    });

    expect(report.checks).toEqual({
      readOnly: true,
      deterministic: true,
      sourceUnchanged: true,
      countsReconcile: true,
    });

    const accountA = report.accounts.find((account) => account.accountId === fixture.accountA);
    const accountB = report.accounts.find((account) => account.accountId === fixture.accountB);
    expect(accountA).toBeDefined();
    expect(accountB).toBeDefined();

    const tableRows = (account: typeof accountA, table: string) =>
      account?.tables.find((entry) => entry.table === table)?.rows;
    expect(tableRows(accountA, 'trading_days')).toBe(1);
    expect(tableRows(accountA, 'setups')).toBe(2);
    expect(tableRows(accountA, 'positions')).toBe(2);
    expect(tableRows(accountA, 'orders')).toBe(1);
    expect(tableRows(accountA, 'executions')).toBe(1);
    expect(tableRows(accountA, 'deals')).toBe(1);
    expect(tableRows(accountA, 'trade_reviews')).toBe(1);
    expect(tableRows(accountA, 'psychology_reviews')).toBe(1);
    expect(tableRows(accountA, 'evidence_files')).toBe(2);
    expect(tableRows(accountA, 'ea_events')).toBe(1);
    expect(tableRows(accountA, 'ea_event_processing')).toBe(1);
    expect(accountA?.totalRows).toBe(14);

    expect(tableRows(accountB, 'trading_days')).toBe(1);
    expect(tableRows(accountB, 'setups')).toBe(1);
    expect(tableRows(accountB, 'positions')).toBe(1);
    expect(tableRows(accountB, 'orders')).toBe(1);
    expect(tableRows(accountB, 'executions')).toBe(1);
    expect(tableRows(accountB, 'deals')).toBe(1);
    expect(tableRows(accountB, 'trade_reviews')).toBe(0);
    expect(tableRows(accountB, 'psychology_reviews')).toBe(0);
    expect(tableRows(accountB, 'evidence_files')).toBe(0);
    expect(tableRows(accountB, 'ea_events')).toBe(1);
    expect(tableRows(accountB, 'ea_event_processing')).toBe(1);
    expect(accountB?.totalRows).toBe(8);

    expect(report.reconciliation.every((table) => table.matches)).toBe(true);
    expect(report.tables.find((table) => table.table === 'positions')).toMatchObject({
      sourceRows: 5,
      assignedRows: 3,
      inheritedRows: 1,
      unresolvedRows: 2,
      directAccountIdRows: 3,
      nullAccountIdRows: 2,
    });
    expect(report.tables.find((table) => table.table === 'orders')).toMatchObject({
      sourceRows: 4,
      assignedRows: 2,
      unresolvedRows: 2,
    });

    expect(accountA?.evidence).toEqual({
      count: 2,
      bytes: 300,
      paths: ['a/chart.png', 'a/review.png'],
    });
    expect(accountA?.importProvenance.importBatchIds).toEqual([fixture.sharedBatchId]);
    expect(accountB?.importProvenance.importBatchIds).toEqual([fixture.sharedBatchId]);
    expect(accountA?.importProvenance.sourceEventIds).toEqual([fixture.eventA]);
    expect(accountB?.importProvenance.sourceEventIds).toEqual([fixture.eventB]);
    expect(accountA?.integration).toMatchObject({
      eventCount: 1,
      sourceIds: [fixture.sourceId],
      accountMappingCount: 1,
    });
    expect(report.provenance.importBatches).toEqual({
      totalRows: 1,
      referencedRows: 1,
      sharedAcrossAccounts: [fixture.sharedBatchId],
    });
  });

  it('surfaces null, ambiguous and orphan records without guessing an account', () => {
    const fixture = seedFixture(tempRoot());
    const report = buildAccountSplitPreview({ filename: fixture.source });

    expect(report.unresolved.totalRows).toBe(15);
    expect(report.unresolved.byReason).toEqual({
      NO_ACCOUNT: 11,
      ORPHAN_ACCOUNT: 0,
      ORPHAN_PARENT: 1,
      CONFLICTING_PARENTS: 3,
      PARENT_UNRESOLVED: 0,
    });
    expect(report.manualMapping).toMatchObject({ required: true, unresolvedCount: 15 });

    const ids = new Set(report.unresolved.rows.map((row) => `${row.table}:${row.id}`));
    for (const expected of [
      `trading_days:${fixture.dayNull}`,
      `setups:${fixture.setupNull}`,
      `setups:${fixture.setupConflict}`,
      `positions:${fixture.posNull}`,
      `positions:${fixture.posConflict}`,
      `orders:${fixture.orderOrphan}`,
    ]) {
      expect(ids.has(expected)).toBe(true);
    }
    expect(ids.has(`positions:${fixture.posInherit}`)).toBe(false);

    const reasons = new Map(
      report.unresolved.rows.map((row) => [`${row.table}:${row.id}`, row.reason]),
    );
    expect(reasons.get(`setups:${fixture.setupConflict}`)).toBe('CONFLICTING_PARENTS');
    expect(reasons.get(`positions:${fixture.posConflict}`)).toBe('CONFLICTING_PARENTS');
    expect(reasons.get(`orders:${fixture.orderOrphan}`)).toBe('ORPHAN_PARENT');

    expect(report.unassignableEvidence.map((row) => row.id).sort()).toEqual(
      report.unresolved.rows
        .filter((row) => row.table === 'evidence_files')
        .map((row) => row.id)
        .sort(),
    );
    expect(report.unassignableEvidence).toHaveLength(2);
    expect(report.unassignableEvidence.map((row) => row.reason).sort()).toEqual([
      'CONFLICTING_PARENTS',
      'NO_ACCOUNT',
    ]);
    expect(report.unassignableEvidence.map((row) => row.evidencePath).sort()).toEqual(
      [fixture.evidenceNullPath, fixture.evidenceConflictPath].sort(),
    );

    expect(report.quarantine).toMatchObject({
      count: 1,
      rows: [
        {
          entityTable: 'positions',
          entityId: fixture.posNull,
          sourceId: fixture.sourceId,
          externalId: null,
          reason: 'ACCOUNT_UNRESOLVED',
        },
      ],
    });

    expect(report.sharedDependencies.find((entry) => entry.table === 'instruments')).toMatchObject({
      category: 'catalogue',
    });
    expect(
      report.sharedDependencies.find((entry) => entry.table === 'import_batches'),
    ).toMatchObject({ category: 'provenance' });
  });

  it('reports duplicate external tickets and whether the account scope resolves them', () => {
    const fixture = seedFixture(tempRoot());
    const report = buildAccountSplitPreview({ filename: fixture.source });

    const byTable = new Map(report.duplicateExternalTickets.map((group) => [group.table, group]));
    expect([...byTable.keys()].sort()).toEqual(['deals', 'executions', 'orders', 'positions']);
    for (const table of ['deals', 'executions', 'orders', 'positions']) {
      expect(byTable.get(table)).toMatchObject({
        rowCount: 2,
        accountIds: [fixture.accountA, fixture.accountB].sort(),
        unresolvedCount: 0,
        safeToSplit: true,
      });
    }
  });

  it('is deterministic and never modifies or creates files', () => {
    const fixture = seedFixture(tempRoot());
    const beforeHash = sha256(fixture.source);
    const beforeEntries = readdirSync(fixture.root).sort();

    const first = buildAccountSplitPreview({ filename: fixture.source });
    const second = buildAccountSplitPreview({ filename: fixture.source });

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(sha256(fixture.source)).toBe(beforeHash);
    expect(readdirSync(fixture.root).sort()).toEqual(beforeEntries);
    expect(existsSync(`${fixture.source}-wal`)).toBe(false);
    expect(existsSync(`${fixture.source}-shm`)).toBe(false);
  });

  it('fails closed on a missing or non-journal file without creating it', () => {
    const root = tempRoot();
    const missing = join(root, 'missing.db');
    expect(() => buildAccountSplitPreview({ filename: missing })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );
    expect(existsSync(missing)).toBe(false);

    const notJournal = join(root, 'not-journal.db');
    copyFileSync(join(process.cwd(), 'package.json'), notJournal);
    expect(() => buildAccountSplitPreview({ filename: notJournal })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );
  });

  it('reports an account_id that does not exist as ORPHAN_ACCOUNT', () => {
    const fixture = seedFixture(tempRoot());
    const db = openDatabase({ filename: fixture.source });
    try {
      const parent = db
        .prepare('SELECT setup_id, instrument_id FROM positions WHERE id = ?')
        .get(fixture.posA) as { setup_id: string; instrument_id: string };
      db.pragma('foreign_keys = OFF');
      db.prepare(
        `INSERT INTO positions
           (id, setup_id, account_id, instrument_id, side, trading_date, currency, source)
         VALUES (?, ?, 'missing-account', ?, 'long', '2026-01-08', 'USD', 'manual')`,
      ).run(uuidv7(), parent.setup_id, parent.instrument_id);
    } finally {
      db.close();
    }

    const report = buildAccountSplitPreview({ filename: fixture.source });
    expect(report.unresolved.byReason.ORPHAN_ACCOUNT).toBe(1);
    expect(report.unresolved.rows.find((row) => row.reason === 'ORPHAN_ACCOUNT')).toMatchObject({
      table: 'positions',
      accountId: 'missing-account',
    });
  });

  it('caps only the sample list while keeping exact unresolved counts', () => {
    const fixture = seedFixture(tempRoot());
    const report = buildAccountSplitPreview({ filename: fixture.source, unresolvedSampleLimit: 2 });

    expect(report.unresolved.totalRows).toBe(15);
    expect(report.unresolved.rows).toHaveLength(2);
    expect(report.unresolved.truncated).toBe(true);
    expect(report.manualMapping.unresolvedCount).toBe(15);
  });
});
