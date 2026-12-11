import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { ACCOUNT_CATALOGUE_REVISION, DB_FILENAME, WORKSPACE_DB_FILENAME } from '@shared/constants';
import type { AccountRecord } from '@shared/trade-types';
import { isUuid, uuidv7 } from '@domain/trading/uuid';
import {
  openAccountRuntime,
  verifyAccountDatabaseReadOnly,
  type AccountRuntime,
  type OpenAccountDatabaseOptions,
} from '../db/account-database';
import type { AccountRuntimeRegistry } from '../db/account-runtime-registry';
import { openReadOnlyDatabase, type JournalDatabase } from '../db/connection';
import type { JournalRuntime } from '../db/database';
import type { WorkspaceRuntime } from '../db/workspace';
import { AccountDatabaseMoveRepository } from '../repositories/account-database-move-repository';
import { AccountDatabasePathRepository } from '../repositories/account-database-path-repository';
import {
  AccountSplitMigrationRepository,
  type AccountSplitMigrationRecord,
} from '../repositories/account-split-migration-repository';
import type { IntegrationRepository } from '../repositories/integration-repository';
import {
  MOVABLE_TABLES,
  asString,
  buildAccountSplitPreview,
  iterateRows,
  resolveRow,
  tableColumns,
  tableExists,
  type AccountSplitPreviewReport,
  type ParentCandidate,
  type Resolution,
} from './account-split-preview';
import { SHARED_CATALOGUE_TABLES, readCatalogueSnapshot } from './catalogue-replication';
import { sha256Buffer, sha256File } from './fs-utils';
import { ServiceError } from './service-errors';

export interface AccountSplitMigrationPreview {
  report: AccountSplitPreviewReport;
  previewFingerprint: string;
  sourceSha256: string;
}

export interface AccountSplitMigrationConfirmation {
  approved: true;
  accountId: string;
  previewFingerprint: string;
  sourceSha256: string;
}

export interface AccountSplitMigrationRequest {
  accountId: string;
  targetPath: string;
  backupFileName: string;
  confirmation: AccountSplitMigrationConfirmation;
  /** Defaults to the workspace journal.db. Tests use a disposable copy. */
  legacyDatabasePath?: string;
}

export type AccountSplitMigrationPhase =
  | 'started'
  | 'preview_verified'
  | 'backup_verified'
  | 'workspace_verified'
  | 'work_created'
  | 'rows_copied'
  | 'staged'
  | 'verified'
  | 'renamed'
  | 'registered'
  | 'completed';

export interface AccountSplitMigrationHooks {
  afterPhase?(phase: AccountSplitMigrationPhase): void;
}

export interface AccountSplitMigrationDeps {
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  migrationsDir: string;
  runtimeRegistry: AccountRuntimeRegistry;
  integration: IntegrationRepository;
  /** Test seam for deterministic free-space refusal. Defaults to statfs. */
  freeSpaceBytes?: (path: string) => number | null;
}

export interface AccountSplitMigrationTableCount {
  table: string;
  previewAssignedRows: number;
  acceptedRows: number;
  excludedRows: number;
  migratedRows: number;
}

export interface AccountSplitMigrationSharedCount {
  table: string;
  rows: number;
}

export interface AccountSplitMigrationExcludedRow {
  table: string;
  id: string;
  reason: string;
}

export interface AccountSplitMigrationManifest {
  formatVersion: 1;
  migrationId: string;
  accountId: string;
  accountAlias: string;
  source: {
    path: string;
    /** Content-derived UUID; legacy journal.db has no stored database identity. */
    databaseUuid: string;
    sha256: string;
    schemaVersion: number;
    sizeBytes: number;
  };
  preview: {
    fingerprint: string;
    assignedRows: number;
    unresolvedRows: number;
    unresolvedByReason: Record<string, number>;
  };
  backup: {
    fileName: string;
    sha256: string | null;
    createdAtUtc: string | null;
  };
  target: {
    path: string;
    databaseUuid: string;
    schemaVersion: number;
  };
  counts: {
    tables: AccountSplitMigrationTableCount[];
    shared: AccountSplitMigrationSharedCount[];
    totalMigratedRows: number;
    totalExcludedAssignedRows: number;
  };
  excludedAssigned: AccountSplitMigrationExcludedRow[];
  evidence: {
    count: number;
    bytes: number;
    sha256: string;
  };
  integrity: {
    integrityCheck: string;
    foreignKeyViolations: number;
    catalogueVerified: true;
  };
  completedAtUtc: string;
}

export interface AccountSplitMigrationResult {
  migrationId: string;
  accountId: string;
  legacyDatabasePath: string;
  legacySha256: string;
  targetPath: string;
  targetDbUuid: string;
  backupFileName: string;
  backupSha256: string | null;
  previewFingerprint: string;
  tables: AccountSplitMigrationTableCount[];
  shared: AccountSplitMigrationSharedCount[];
  excluded: AccountSplitMigrationExcludedRow[];
  evidence: { count: number; bytes: number; sha256: string };
  integrity: { integrityCheck: string; foreignKeyViolations: number };
  legacyRetained: true;
  manifest: AccountSplitMigrationManifest;
}

export interface AccountSplitRecoveryEntry {
  migrationId: string;
  accountId: string;
  action: 'completed' | 'rolled_back' | 'failed' | 'abandoned';
  message: string;
}

export interface AccountSplitRecoveryReport {
  recovered: AccountSplitRecoveryEntry[];
}

interface AssignedRow {
  table: string;
  id: string;
  row: Record<string, unknown>;
}

interface AssignmentSet {
  rows: Map<string, AssignedRow[]>;
  counts: Record<string, number>;
}

interface ForeignKeyRef {
  table: string;
  from: string;
  to: string;
}

interface DatabaseMetrics {
  ids: Record<string, string[]>;
  evidence: { count: number; bytes: number; sha256: string };
  integrityCheck: string;
  foreignKeyViolations: number;
}

const MIGRATION_FREE_SPACE_HEADROOM_BYTES = 1024 * 1024;

const COPY_ORDER = [
  'ea_events',
  'trading_days',
  'setups',
  'positions',
  'orders',
  'executions',
  'deals',
  'trade_contexts',
  'trade_reviews',
  'psychology_reviews',
  'evidence_files',
  'ea_event_processing',
] as const;

function samePath(left: string, right: string): boolean {
  return resolve(left) === resolve(right);
}

function quoteIdentifier(identifier: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new ServiceError('ACCOUNT_SPLIT_INTEGRITY_FAILED', 'An unsafe SQL identifier was found.');
  }
  return `"${identifier}"`;
}

function defaultFreeSpaceBytes(path: string): number | null {
  try {
    const stats = statfsSync(path);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

function readHeader(filename: string): Buffer | null {
  try {
    const descriptor = openSync(filename, 'r');
    try {
      const header = Buffer.alloc(20);
      const bytesRead = readSync(descriptor, header, 0, 20, 0);
      return bytesRead < 20 ? null : header;
    } finally {
      closeSync(descriptor);
    }
  } catch {
    return null;
  }
}

/**
 * Returns a deterministic UUID for the legacy database content. journal.db has no stored
 * database identity, so the verified content hash is the stable source identifier.
 */
function contentDatabaseUuid(sha256: string): string {
  const hex = sha256.slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Hashes the logical legacy database content. A WAL database is snapshotted first so the
 * hash covers committed WAL pages instead of only the main file.
 */
export function computeLegacySourceSha256(filename: string): string {
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new ServiceError('VALIDATION_FAILED', 'A database filename is required.');
  }
  let stat;
  try {
    stat = statSync(filename);
  } catch {
    throw new ServiceError('VALIDATION_FAILED', 'The preview source file does not exist.');
  }
  if (!stat.isFile()) {
    throw new ServiceError('VALIDATION_FAILED', 'The preview source is not a regular file.');
  }

  const header = readHeader(filename);
  const isWal = header !== null && header[18] === 2 && header[19] === 2;
  if (!isWal) return sha256File(filename);

  const tempDir = mkdtempSync(join(tmpdir(), 'es-journal-split-hash-'));
  try {
    const snapshot = join(tempDir, 'snapshot.db');
    copyFileSync(filename, snapshot);
    if (existsSync(`${filename}-wal`)) copyFileSync(`${filename}-wal`, `${snapshot}-wal`);
    const vacuumed = join(tempDir, 'vacuum.db');
    const db = openReadOnlyDatabase({ filename: snapshot });
    try {
      db.exec(`VACUUM INTO '${vacuumed.replaceAll("'", "''")}'`);
    } finally {
      if (db.open) db.close();
    }
    return sha256File(vacuumed);
  } catch (error) {
    throw new ServiceError('DATABASE_ERROR', 'The source database could not be hashed.', {
      reason: error instanceof Error ? error.message : String(error),
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

/**
 * Binds a review to stable preview content. The main file size is excluded because a WAL
 * checkpoint can change it without changing the logical database that the source hash covers.
 */
function canonicalPreviewFingerprint(report: AccountSplitPreviewReport): string {
  const stableSource = {
    filename: report.source.filename,
    pageSize: report.source.pageSize,
    pageCount: report.source.pageCount,
  };
  return sha256Buffer(JSON.stringify({ ...report, source: stableSource }));
}

/** Builds the reviewed preview plus the fingerprints a confirmation must name. */
export function previewAccountSplitMigration(options: {
  filename: string;
  unresolvedSampleLimit?: number;
}): AccountSplitMigrationPreview {
  const report = buildAccountSplitPreview(options);
  return {
    report,
    previewFingerprint: canonicalPreviewFingerprint(report),
    sourceSha256: computeLegacySourceSha256(options.filename),
  };
}

function collectAssignedRows(db: JournalDatabase, accountId: string): AssignmentSet {
  const accountRows = db.prepare('SELECT id FROM trading_accounts').all() as { id: string }[];
  const accountIds = new Set(accountRows.map((row) => row.id));
  const resolutionsByTable = new Map<string, Map<string, Resolution>>();
  const rows = new Map<string, AssignedRow[]>();
  const counts: Record<string, number> = {};

  for (const spec of MOVABLE_TABLES) {
    rows.set(spec.table, []);
    counts[spec.table] = 0;
    if (!tableExists(db, spec.table)) {
      resolutionsByTable.set(spec.table, new Map());
      continue;
    }

    const columns = tableColumns(db, spec.table);
    const resolutions = new Map<string, Resolution>();
    resolutionsByTable.set(spec.table, resolutions);
    const assigned: AssignedRow[] = [];

    for (const row of iterateRows(db, spec.table)) {
      const id = asString(row[spec.idColumn]);
      if (id === null) {
        throw new ServiceError(
          'ACCOUNT_SPLIT_INTEGRITY_FAILED',
          `The ${spec.table} table contains a row without a usable ${spec.idColumn}.`,
        );
      }

      const hasAccountColumn = spec.accountColumn !== null && columns.has(spec.accountColumn);
      const ownAccountId = hasAccountColumn ? asString(row[spec.accountColumn!]) : null;
      const parents: ParentCandidate[] = [];
      for (const ref of spec.parentRefs) {
        if (!columns.has(ref.column)) continue;
        const parentId = asString(row[ref.column]);
        if (parentId === null) continue;
        const parentResolution = resolutionsByTable.get(ref.table)?.get(parentId);
        parents.push({
          table: ref.table,
          id: parentId,
          resolution: parentResolution ?? {
            status: 'unresolved',
            accountId: null,
            via: null,
            reason: 'ORPHAN_PARENT',
            parentTable: null,
            parentId: null,
            detail: `${ref.table}:${parentId} does not exist`,
          },
        });
      }

      const resolution = resolveRow(ownAccountId, parents, accountIds);
      resolutions.set(id, resolution);
      if (resolution.status === 'assigned' && resolution.accountId === accountId) {
        assigned.push({ table: spec.table, id, row });
      }
    }

    rows.set(spec.table, assigned);
    counts[spec.table] = assigned.length;
  }

  return { rows, counts };
}

function foreignKeys(db: JournalDatabase, table: string): ForeignKeyRef[] {
  return (
    db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`).all() as {
      table: string;
      from: string;
      to: string;
    }[]
  ).map((row) => ({ table: row.table, from: row.from, to: row.to }));
}

function replicatedParentIds(db: JournalDatabase, accountId: string): Map<string, Set<string>> {
  const ids = new Map<string, Set<string>>();
  ids.set('trading_accounts', new Set([accountId]));
  for (const table of ['integration_sources', 'import_batches']) {
    if (!tableExists(db, table)) continue;
    const rows = db.prepare(`SELECT id FROM ${quoteIdentifier(table)}`).all() as {
      id: string;
    }[];
    ids.set(table, new Set(rows.map((row) => row.id)));
  }
  for (const table of SHARED_CATALOGUE_TABLES) {
    if (!tableExists(db, table)) continue;
    const rows = db.prepare(`SELECT id FROM ${quoteIdentifier(table)}`).all() as {
      id: string;
    }[];
    ids.set(table, new Set(rows.map((row) => row.id)));
  }
  return ids;
}

/**
 * Keeps only rows whose local foreign keys resolve inside the selected account or inside a
 * replicated shared parent. A missing reference excludes the row and, transitively, every
 * dependent row. No account is guessed.
 */
function closeAssignedRows(
  db: JournalDatabase,
  assignment: AssignmentSet,
  accountId: string,
): {
  accepted: Map<string, AssignedRow[]>;
  excluded: AccountSplitMigrationExcludedRow[];
} {
  const parentIds = replicatedParentIds(db, accountId);
  const acceptedIds = new Map<string, Map<string, Record<string, unknown>>>();
  for (const spec of MOVABLE_TABLES) acceptedIds.set(spec.table, new Map());

  const accepted = new Map<string, AssignedRow[]>();
  for (const table of COPY_ORDER) accepted.set(table, []);
  const excluded: AccountSplitMigrationExcludedRow[] = [];

  for (const table of COPY_ORDER) {
    const refs = foreignKeys(db, table);
    for (const row of assignment.rows.get(table) ?? []) {
      let reason: string | null = null;
      for (const ref of refs) {
        const value = row.row[ref.from];
        if (value === null || value === undefined) continue;
        const parent = ref.table;
        const shared = parentIds.get(parent);
        if (shared) {
          if (!shared.has(String(value))) {
            reason = `MISSING_SHARED_PARENT:${parent}`;
            break;
          }
          continue;
        }
        const parentRows = acceptedIds.get(parent);
        if (!parentRows) {
          reason = `UNRESOLVED_PARENT_TABLE:${parent}`;
          break;
        }
        if (!parentRows.has(String(value))) {
          reason = `MISSING_PARENT:${parent}`;
          break;
        }
      }
      if (reason !== null) {
        excluded.push({ table, id: row.id, reason });
        continue;
      }
      acceptedIds.get(table)!.set(row.id, row.row);
      accepted.get(table)!.push(row);
    }
  }

  return { accepted, excluded };
}

function insertRows(
  db: JournalDatabase,
  table: string,
  rows: readonly Record<string, unknown>[],
): void {
  if (rows.length === 0) return;
  const targetColumns = tableColumns(db, table);
  if (targetColumns.size === 0) {
    throw new ServiceError(
      'ACCOUNT_SPLIT_INTEGRITY_FAILED',
      `The target database is missing the ${table} table.`,
    );
  }
  const first = rows[0];
  if (!first) return;
  const sourceColumns = Object.keys(first).sort();
  for (const column of sourceColumns) {
    if (!targetColumns.has(column)) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_INTEGRITY_FAILED',
        `The target ${table} table is missing the ${column} column.`,
      );
    }
  }
  const sql = `INSERT INTO ${quoteIdentifier(table)}
    (${sourceColumns.map(quoteIdentifier).join(', ')})
    VALUES (${sourceColumns.map(() => '?').join(', ')})`;
  const statement = db.prepare(sql);
  for (const row of rows) {
    statement.run(...sourceColumns.map((column) => row[column] ?? null));
  }
}

function tableIdList(db: JournalDatabase, table: string, idColumn: string): string[] {
  const rows = db
    .prepare(
      `SELECT ${quoteIdentifier(idColumn)} AS id FROM ${quoteIdentifier(table)}
       ORDER BY ${quoteIdentifier(idColumn)}`,
    )
    .all() as { id: string }[];
  return rows.map((row) => row.id);
}

function rowDigest(row: Record<string, unknown>): string {
  const digest = createHash('sha256');
  for (const column of Object.keys(row).sort()) {
    digest.update(column).update('\0');
    const value = row[column];
    if (value === null || value === undefined) {
      digest.update('n');
    } else if (value instanceof Uint8Array) {
      digest.update('b').update(Buffer.from(value));
    } else if (typeof value === 'bigint') {
      digest.update('i').update(value.toString());
    } else if (typeof value === 'number') {
      digest.update('i').update(String(value));
    } else {
      digest.update('s').update(String(value));
    }
    digest.update('\0');
  }
  return digest.digest('hex');
}

function evidenceMetrics(
  db: JournalDatabase,
  ids: readonly string[] | null,
): { count: number; bytes: number; sha256: string } {
  const digest = createHash('sha256');
  let bytes = 0;
  let count = 0;
  if (ids === null || ids.length > 0) {
    const rows =
      ids === null
        ? (db
            .prepare(
              `SELECT id, sha256, relative_path, file_size_bytes FROM evidence_files ORDER BY id`,
            )
            .all() as {
            id: string;
            sha256: string | null;
            relative_path: string;
            file_size_bytes: number | null;
          }[])
        : (db
            .prepare(
              `SELECT id, sha256, relative_path, file_size_bytes FROM evidence_files
               WHERE id IN (${ids.map(() => '?').join(', ')}) ORDER BY id`,
            )
            .all(...ids) as {
            id: string;
            sha256: string | null;
            relative_path: string;
            file_size_bytes: number | null;
          }[]);
    for (const row of rows) {
      digest.update(`${row.id}\0${row.sha256 ?? ''}\0${row.relative_path}\n`);
      bytes += row.file_size_bytes ?? 0;
      count += 1;
    }
  }
  return { count, bytes, sha256: digest.digest('hex') };
}

function collectMetrics(
  filename: string,
  expectedIds: Record<string, readonly string[]>,
): DatabaseMetrics {
  const db = openReadOnlyDatabase({ filename });
  try {
    const integrityCheck = String(db.pragma('integrity_check', { simple: true }));
    const foreignKeyViolations = (db.pragma('foreign_key_check') as unknown[]).length;
    const ids: Record<string, string[]> = {};
    for (const spec of MOVABLE_TABLES) {
      const actual = tableIdList(db, spec.table, spec.idColumn);
      ids[spec.table] = actual;
      const expected = expectedIds[spec.table] ?? [];
      if (actual.length !== expected.length) {
        throw new ServiceError(
          'ACCOUNT_SPLIT_INTEGRITY_FAILED',
          `The target ${spec.table} row count does not match the migrated rows.`,
          { expected: String(expected.length), actual: String(actual.length) },
        );
      }
    }
    return {
      ids,
      evidence: evidenceMetrics(db, expectedIds.evidence_files ?? []),
      integrityCheck,
      foreignKeyViolations,
    };
  } finally {
    if (db.open) db.close();
  }
}

export class AccountSplitMigrationService {
  private readonly paths: AccountDatabasePathRepository;
  private readonly moves: AccountDatabaseMoveRepository;
  private readonly migrations: AccountSplitMigrationRepository;
  private readonly freeSpaceBytes: (path: string) => number | null;

  constructor(private readonly deps: AccountSplitMigrationDeps) {
    this.paths = new AccountDatabasePathRepository(deps.workspace.db);
    this.moves = new AccountDatabaseMoveRepository(deps.workspace.db);
    this.migrations = new AccountSplitMigrationRepository(deps.workspace.db);
    this.freeSpaceBytes = deps.freeSpaceBytes ?? defaultFreeSpaceBytes;
  }

  execute(
    request: AccountSplitMigrationRequest,
    hooks: AccountSplitMigrationHooks = {},
  ): AccountSplitMigrationResult {
    const account = this.account(request.accountId);
    const confirmation = request.confirmation;
    if (
      !confirmation ||
      confirmation.approved !== true ||
      confirmation.accountId !== account.id ||
      !/^[a-f0-9]{64}$/.test(confirmation.previewFingerprint ?? '') ||
      !/^[a-f0-9]{64}$/.test(confirmation.sourceSha256 ?? '')
    ) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_CONFIRMATION_REQUIRED',
        'The split requires explicit confirmation naming the account and the reviewed preview.',
        { accountId: account.id },
      );
    }

    const legacyPath = resolve(
      request.legacyDatabasePath ?? join(this.deps.journal.dataRoot, DB_FILENAME),
    );
    if (!existsSync(legacyPath)) {
      throw new ServiceError('VALIDATION_FAILED', 'The legacy journal database does not exist.', {
        filePath: legacyPath,
      });
    }
    const target = this.assertTargetPath(request.targetPath, legacyPath);
    this.assertCleanWorkspace(account.id);
    this.assertFreeSpace(target, statSync(legacyPath).size);

    const accountFingerprint = this.expectedFingerprint(account.id);
    const preview = previewAccountSplitMigration({ filename: legacyPath });
    this.assertFreshPreview(preview, account.id, confirmation);
    this.assertPreviewCounts(preview.report, account.id);

    const backup = this.deps.journal.data.validateManagedBackup(request.backupFileName);
    if (!backup.canRestore || !backup.archiveSha256) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_BACKUP_INVALID',
        'The split requires a verified backup that can be restored.',
        { fileName: request.backupFileName },
      );
    }
    if (
      backup.dbSchemaVersion !== null &&
      backup.dbSchemaVersion !== preview.report.schemaVersion
    ) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_BACKUP_INVALID',
        'The verified backup was created from a different database schema version.',
        { fileName: request.backupFileName },
      );
    }

    const migrationId = uuidv7();
    const workPath = join(dirname(target), `.${basename(target)}.${migrationId}.work.db`);
    const stagingPath = join(dirname(target), `.${basename(target)}.${migrationId}.staged.db`);
    for (const path of [workPath, stagingPath]) {
      if (existsSync(path)) {
        throw new ServiceError(
          'ACCOUNT_STORAGE_PATH_EXISTS',
          'A temporary split file already exists. Nothing was replaced.',
          { filePath: path },
        );
      }
    }

    let record = this.migrations.save({
      id: migrationId,
      accountId: account.id,
      status: 'in_progress',
      legacyDatabasePath: legacyPath,
      legacySha256: confirmation.sourceSha256,
      previewFingerprint: confirmation.previewFingerprint,
      backupFileName: request.backupFileName,
      backupSha256: backup.archiveSha256,
      targetPath: target,
      workPath,
      stagingPath,
      accountFingerprint,
      targetDbUuid: null,
      manifestJson: null,
      lastErrorCode: null,
      lastErrorMessage: null,
    });

    const phase = (value: AccountSplitMigrationPhase): void => {
      hooks.afterPhase?.(value);
    };
    let workRuntime: AccountRuntime | null = null;
    let renamed = false;
    let registered = false;

    try {
      phase('started');
      record = this.save(record, { status: 'in_progress' });
      phase('preview_verified');
      record = this.save(record, { status: 'in_progress' });
      phase('backup_verified');
      record = this.save(record, { status: 'in_progress' });
      phase('workspace_verified');

      const legacy = this.openLegacyReadOnly(legacyPath);
      let assignment: AssignmentSet;
      let closed: {
        accepted: Map<string, AssignedRow[]>;
        excluded: AccountSplitMigrationExcludedRow[];
      };
      let shared: {
        accountRow: Record<string, unknown>;
        sources: Record<string, unknown>[];
        batches: Record<string, unknown>[];
        maps: Record<string, unknown>[];
      };
      try {
        assignment = collectAssignedRows(legacy.db, account.id);
        closed = closeAssignedRows(legacy.db, assignment, account.id);
        shared = this.collectSharedRows(legacy.db, account.id, closed.accepted);
      } finally {
        legacy.close();
      }

      const expectedIds: Record<string, string[]> = {};
      for (const spec of MOVABLE_TABLES) {
        expectedIds[spec.table] = (closed.accepted.get(spec.table) ?? [])
          .map((row) => row.id)
          .sort();
      }
      expectedIds.evidence_files = expectedIds.evidence_files ?? [];

      workRuntime = openAccountRuntime(
        this.openOptions(account.id, workPath, accountFingerprint, true),
      );
      phase('work_created');

      const workDb = workRuntime.db;
      const insertAll = workDb.transaction(() => {
        workDb.pragma('defer_foreign_keys = ON');
        insertRows(workDb, 'trading_accounts', [shared.accountRow]);
        insertRows(workDb, 'integration_sources', shared.sources);
        insertRows(workDb, 'import_batches', shared.batches);
        insertRows(workDb, 'integration_account_maps', shared.maps);
        for (const table of COPY_ORDER) {
          insertRows(
            workDb,
            table,
            (closed.accepted.get(table) ?? []).map((row) => row.row),
          );
        }
        const violations = workDb.pragma('foreign_key_check') as unknown[];
        if (violations.length > 0) {
          throw new ServiceError(
            'ACCOUNT_SPLIT_INTEGRITY_FAILED',
            'The staged account rows violate local foreign keys.',
            { violations: String(violations.length) },
          );
        }
      });
      insertAll();
      phase('rows_copied');

      workRuntime.close();
      workRuntime = null;

      const stagingDb = openReadOnlyDatabase({ filename: workPath });
      try {
        stagingDb.exec(`VACUUM INTO '${stagingPath.replaceAll("'", "''")}'`);
      } finally {
        if (stagingDb.open) stagingDb.close();
      }
      this.removeDatabaseFiles(workPath);
      phase('staged');

      const verification = verifyAccountDatabaseReadOnly(
        this.openOptions(account.id, stagingPath, accountFingerprint, false),
      );
      if (this.paths.findByUuid(verification.identity.accountDbUuid, account.id)) {
        throw new ServiceError(
          'ACCOUNT_SPLIT_INTEGRITY_FAILED',
          'The staged account database UUID is already registered.',
          { filePath: stagingPath },
        );
      }
      const metrics = collectMetrics(stagingPath, expectedIds);
      if (metrics.integrityCheck !== 'ok' || metrics.foreignKeyViolations > 0) {
        throw new ServiceError(
          'ACCOUNT_SPLIT_INTEGRITY_FAILED',
          'The staged account database failed its integrity or foreign-key check.',
          {
            integrityCheck: metrics.integrityCheck,
            foreignKeyViolations: String(metrics.foreignKeyViolations),
          },
        );
      }
      this.assertTargetParity(
        stagingPath,
        account.id,
        closed.accepted,
        expectedIds,
        shared,
        metrics,
      );
      phase('verified');

      const manifest = this.buildManifest({
        migrationId,
        account,
        legacyPath,
        legacySha256: confirmation.sourceSha256,
        preview,
        backupFileName: request.backupFileName,
        backupSha256: backup.archiveSha256,
        backupCreatedAtUtc: backup.createdAtUtc,
        target,
        targetDbUuid: verification.identity.accountDbUuid,
        targetSchemaVersion: verification.schemaVersion,
        assignment,
        closed,
        shared,
        metrics,
      });
      record = this.save(record, {
        status: 'in_progress',
        targetDbUuid: verification.identity.accountDbUuid,
        manifestJson: JSON.stringify(manifest),
      });

      if (existsSync(target)) {
        throw new ServiceError(
          'ACCOUNT_STORAGE_PATH_EXISTS',
          'The destination file appeared during the split. Nothing was replaced.',
          { filePath: target },
        );
      }
      renameSync(stagingPath, target);
      renamed = true;
      this.restrictFile(target);
      phase('renamed');

      this.paths.save({
        accountId: account.id,
        databasePath: target,
        status: 'verified',
        accountDbUuid: verification.identity.accountDbUuid,
        accountFingerprint: verification.identity.accountFingerprint,
        schemaVersion: verification.schemaVersion,
        lastVerifiedAtUtc: new Date().toISOString(),
        lastErrorCode: null,
        lastErrorMessage: null,
      });
      registered = true;
      record = this.save(record, { status: 'in_progress' });
      phase('registered');

      record = this.save(record, { status: 'completed' });
      phase('completed');

      return {
        migrationId,
        accountId: account.id,
        legacyDatabasePath: legacyPath,
        legacySha256: confirmation.sourceSha256,
        targetPath: target,
        targetDbUuid: verification.identity.accountDbUuid,
        backupFileName: request.backupFileName,
        backupSha256: backup.archiveSha256,
        previewFingerprint: confirmation.previewFingerprint,
        tables: manifest.counts.tables,
        shared: manifest.counts.shared,
        excluded: manifest.excludedAssigned,
        evidence: manifest.evidence,
        integrity: {
          integrityCheck: metrics.integrityCheck,
          foreignKeyViolations: metrics.foreignKeyViolations,
        },
        legacyRetained: true,
        manifest,
      };
    } catch (error) {
      if (workRuntime !== null) {
        try {
          workRuntime.close();
        } catch {
          // The original failure is the primary error.
        }
      }
      if (!registered) {
        if (renamed) this.removeDatabaseFiles(target);
        this.removeDatabaseFiles(stagingPath);
        this.removeDatabaseFiles(workPath);
      }
      const refusal = this.refusal(error, target);
      try {
        this.save(record, {
          status: registered ? 'failed' : 'rolled_back',
          lastErrorCode: refusal.code,
          lastErrorMessage: refusal.message,
        });
      } catch {
        // The original error remains the primary failure.
      }
      throw refusal;
    } finally {
      if (!registered) {
        this.removeDatabaseFiles(stagingPath);
        this.removeDatabaseFiles(workPath);
      }
    }
  }

  /**
   * Inspects in-progress split rows. A target that already verifies is registered and marked
   * completed; an unverified unregistered target is removed. The legacy database is never
   * removed or modified.
   */
  recoverInterruptedMigrations(): AccountSplitRecoveryReport {
    const recovered: AccountSplitRecoveryEntry[] = [];
    for (const record of this.migrations.listInProgress()) {
      const account = this.deps.journal.accounts
        .list()
        .find((candidate) => candidate.id === record.accountId && !candidate.isDemo);
      if (!account) {
        this.save(record, {
          status: 'failed',
          lastErrorCode: 'ACCOUNT_SPLIT_ACCOUNT_MISSING',
          lastErrorMessage: 'The account no longer exists.',
        });
        recovered.push({
          migrationId: record.id,
          accountId: record.accountId,
          action: 'abandoned',
          message: 'The account no longer exists.',
        });
        continue;
      }

      const registeredPath = this.paths.get(account.id)?.databasePath ?? null;
      if (registeredPath !== null && samePath(registeredPath, record.targetPath)) {
        try {
          const verification = verifyAccountDatabaseReadOnly(
            this.openOptions(
              account.id,
              record.targetPath,
              record.accountFingerprint ?? this.expectedFingerprint(account.id),
              false,
            ),
          );
          if (record.targetDbUuid && record.targetDbUuid !== verification.identity.accountDbUuid) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_INTEGRITY_FAILED',
              'The registered target no longer matches the recorded account database UUID.',
            );
          }
          this.save(record, { status: 'completed' });
          this.removeDatabaseFiles(record.workPath, record.legacyDatabasePath);
          this.removeDatabaseFiles(record.stagingPath, record.legacyDatabasePath);
          recovered.push({
            migrationId: record.id,
            accountId: record.accountId,
            action: 'completed',
            message: 'The registered target was re-verified.',
          });
        } catch {
          this.save(record, {
            status: 'failed',
            lastErrorCode: 'ACCOUNT_SPLIT_RECOVERY_FAILED',
            lastErrorMessage: 'The registered target failed verification.',
          });
          this.removeDatabaseFiles(record.workPath, record.legacyDatabasePath);
          this.removeDatabaseFiles(record.stagingPath, record.legacyDatabasePath);
          recovered.push({
            migrationId: record.id,
            accountId: record.accountId,
            action: 'failed',
            message: 'The registered target failed verification.',
          });
        }
        continue;
      }

      if (existsSync(record.targetPath) && record.targetDbUuid) {
        try {
          const verification = verifyAccountDatabaseReadOnly(
            this.openOptions(
              account.id,
              record.targetPath,
              record.accountFingerprint ?? this.expectedFingerprint(account.id),
              false,
            ),
          );
          if (verification.identity.accountDbUuid !== record.targetDbUuid) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_INTEGRITY_FAILED',
              'The target does not match the recorded account database UUID.',
            );
          }
          if (this.paths.findByPath(record.targetPath, account.id)) {
            throw new ServiceError(
              'DUPLICATE_STORAGE_PATH',
              'Another account already uses the recovered target path.',
            );
          }
          const current = this.paths.get(account.id);
          if (current && !samePath(current.databasePath, record.targetPath)) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_WORKSPACE_DIRTY',
              'The account already has a different registered database.',
            );
          }
          this.paths.save({
            accountId: account.id,
            databasePath: record.targetPath,
            status: 'verified',
            accountDbUuid: verification.identity.accountDbUuid,
            accountFingerprint: verification.identity.accountFingerprint,
            schemaVersion: verification.schemaVersion,
            lastVerifiedAtUtc: new Date().toISOString(),
            lastErrorCode: null,
            lastErrorMessage: null,
          });
          this.save(record, { status: 'completed' });
          this.removeDatabaseFiles(record.workPath);
          this.removeDatabaseFiles(record.stagingPath);
          recovered.push({
            migrationId: record.id,
            accountId: record.accountId,
            action: 'completed',
            message: 'The verified target was registered.',
          });
          continue;
        } catch {
          this.removeDatabaseFiles(record.targetPath, record.legacyDatabasePath);
        }
      } else if (existsSync(record.targetPath)) {
        this.removeDatabaseFiles(record.targetPath, record.legacyDatabasePath);
      }

      this.removeDatabaseFiles(record.workPath, record.legacyDatabasePath);
      this.removeDatabaseFiles(record.stagingPath, record.legacyDatabasePath);
      this.save(record, { status: 'rolled_back' });
      recovered.push({
        migrationId: record.id,
        accountId: record.accountId,
        action: 'rolled_back',
        message: 'The interrupted split was rolled back; the legacy database is unchanged.',
      });
    }
    return { recovered };
  }

  private assertFreshPreview(
    preview: AccountSplitMigrationPreview,
    accountId: string,
    confirmation: AccountSplitMigrationConfirmation,
  ): void {
    const report = preview.report;
    if (
      !report.checks.readOnly ||
      !report.checks.deterministic ||
      !report.checks.sourceUnchanged ||
      !report.checks.countsReconcile ||
      report.integrity.integrityCheck !== 'ok'
    ) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_PREVIEW_FAILED',
        'The account split preview did not pass its read-only reconciliation checks.',
      );
    }
    if (preview.previewFingerprint !== confirmation.previewFingerprint) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_PREVIEW_STALE',
        'The reviewed preview no longer matches the current legacy database.',
      );
    }
    if (preview.sourceSha256 !== confirmation.sourceSha256) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_PREVIEW_STALE',
        'The legacy database changed after the preview was reviewed.',
      );
    }
    const account = report.accounts.find((entry) => entry.accountId === accountId);
    if (!account) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_PREVIEW_FAILED',
        'The reviewed preview does not include the selected account.',
        { accountId },
      );
    }
    if (account.deletedAtUtc !== null) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_PREVIEW_FAILED',
        'The selected account is deleted and cannot be migrated.',
        { accountId },
      );
    }
    if (this.deps.journal.schemaVersion !== report.schemaVersion) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_PREVIEW_FAILED',
        'The legacy database schema does not match the running journal schema.',
      );
    }
  }

  private assertPreviewCounts(report: AccountSplitPreviewReport, accountId: string): void {
    const account = report.accounts.find((entry) => entry.accountId === accountId);
    if (!account) return;
    const legacy = this.openLegacyReadOnly(report.source.filename);
    try {
      const assignment = collectAssignedRows(legacy.db, accountId);
      for (const spec of MOVABLE_TABLES) {
        const previewRows = account.tables.find((table) => table.table === spec.table)?.rows ?? 0;
        const collected = assignment.counts[spec.table] ?? 0;
        if (previewRows !== collected) {
          throw new ServiceError(
            'ACCOUNT_SPLIT_PREVIEW_STALE',
            `The preview ${spec.table} count no longer matches the legacy database.`,
            { previewRows: String(previewRows), collectedRows: String(collected) },
          );
        }
      }
    } finally {
      legacy.close();
    }
  }

  private assertCleanWorkspace(accountId: string): void {
    if (this.paths.get(accountId)) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_WORKSPACE_DIRTY',
        'The account already has a registered database.',
        { accountId },
      );
    }
    if (this.migrations.latestInProgressForAccount(accountId)) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_IN_PROGRESS',
        'A split migration is already in progress for this account.',
        { accountId },
      );
    }
    if (this.moves.latestForAccount(accountId)?.state === 'in_progress') {
      throw new ServiceError(
        'ACCOUNT_STORAGE_MOVE_IN_PROGRESS',
        'A database move is in progress for this account.',
        { accountId },
      );
    }
    if (this.deps.runtimeRegistry.has(accountId)) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_WORKSPACE_DIRTY',
        'The account database is open in another runtime.',
        { accountId },
      );
    }
  }

  private assertTargetPath(filePath: string, legacyPath: string): string {
    if (typeof filePath !== 'string' || filePath.length === 0 || !isAbsolute(filePath)) {
      throw new ServiceError('INVALID_PATH', 'Choose an absolute account database path.', {
        filePath: 'Select a location with the native file dialog.',
      });
    }
    if (extname(filePath).toLowerCase() !== '.db') {
      throw new ServiceError('INVALID_PATH', 'The account database must use a .db file.', {
        filePath: 'Choose a .db file.',
      });
    }
    const resolved = resolve(filePath);
    if (samePath(resolved, legacyPath)) {
      throw new ServiceError('INVALID_PATH', 'The target must differ from the legacy database.', {
        filePath: resolved,
      });
    }
    const protectedPaths = new Set([
      resolve(join(this.deps.journal.dataRoot, DB_FILENAME)),
      resolve(join(this.deps.journal.dataRoot, WORKSPACE_DB_FILENAME)),
    ]);
    if (protectedPaths.has(resolved)) {
      throw new ServiceError(
        'INVALID_PATH',
        'The journal and workspace databases cannot be used as an account database.',
        { filePath: 'Choose a separate account database file.' },
      );
    }
    if (this.paths.findByPath(resolved)) {
      throw new ServiceError(
        'DUPLICATE_STORAGE_PATH',
        'Another account already uses this database path.',
        { filePath: resolved },
      );
    }
    if (existsSync(resolved)) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_PATH_EXISTS',
        'The selected file already exists. Choose a new file name; existing files are never replaced.',
        { filePath: resolved },
      );
    }
    let parent;
    try {
      parent = statSync(dirname(resolved));
    } catch {
      throw new ServiceError('INVALID_PATH', 'The destination folder is unavailable.', {
        filePath: resolved,
      });
    }
    if (!parent.isDirectory()) {
      throw new ServiceError('INVALID_PATH', 'The destination folder is not a directory.', {
        filePath: resolved,
      });
    }
    return resolved;
  }

  private assertFreeSpace(targetPath: string, sourceSize: number): void {
    const available = this.freeSpaceBytes(dirname(targetPath));
    if (available === null) return;
    const required = sourceSize * 2 + MIGRATION_FREE_SPACE_HEADROOM_BYTES;
    if (available < required) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_INSUFFICIENT_SPACE',
        'The destination does not have enough free space for a verified copy.',
        {
          filePath: targetPath,
          availableBytes: String(available),
          requiredBytes: String(required),
        },
      );
    }
  }

  private account(accountId: string): AccountRecord {
    if (!isUuid(accountId)) {
      throw new ServiceError('VALIDATION_FAILED', 'The account ID is invalid.', {
        accountId: 'Use a UUID from the journal account registry.',
      });
    }
    const account = this.deps.journal.accounts
      .list()
      .find((candidate) => candidate.id === accountId && !candidate.isDemo);
    if (!account) throw new ServiceError('NOT_FOUND', 'The account was not found.');
    return account;
  }

  private expectedFingerprint(accountId: string): string {
    const fingerprints = this.deps.integration.findAccountFingerprintsByAccountId(accountId);
    if (fingerprints.length !== 1) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_FINGERPRINT_REQUIRED',
        'The account needs exactly one MT5 fingerprint mapping before its database can be created.',
        { accountId },
      );
    }
    return fingerprints[0]!;
  }

  private openOptions(
    accountId: string,
    filename: string,
    accountFingerprint: string,
    create: boolean,
  ): OpenAccountDatabaseOptions {
    return {
      filename,
      migrationsDir: this.deps.migrationsDir,
      identity: {
        accountId,
        accountFingerprint,
        catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
      },
      catalogue: readCatalogueSnapshot(this.deps.journal.db),
      appVersion: this.deps.journal.appVersion,
      create,
    };
  }

  private openLegacyReadOnly(filename: string): { db: JournalDatabase; close: () => void } {
    const db = openReadOnlyDatabase({ filename });
    return {
      db,
      close: () => {
        if (db.open) db.close();
      },
    };
  }

  private collectSharedRows(
    legacy: JournalDatabase,
    accountId: string,
    accepted: Map<string, AssignedRow[]>,
  ): {
    accountRow: Record<string, unknown>;
    sources: Record<string, unknown>[];
    batches: Record<string, unknown>[];
    maps: Record<string, unknown>[];
  } {
    const accountRow = legacy
      .prepare('SELECT * FROM trading_accounts WHERE id = ?')
      .get(accountId) as Record<string, unknown> | undefined;
    if (!accountRow) {
      throw new ServiceError(
        'ACCOUNT_SPLIT_INTEGRITY_FAILED',
        'The selected account row is missing from the legacy database.',
        { accountId },
      );
    }

    const sources = tableExists(legacy, 'integration_sources')
      ? (legacy.prepare('SELECT * FROM integration_sources ORDER BY id').all() as Record<
          string,
          unknown
        >[])
      : [];

    const batchIds = new Set<string>();
    for (const rows of accepted.values()) {
      for (const row of rows) {
        const value = row.row.import_batch_id;
        if (typeof value === 'string' && value.length > 0) batchIds.add(value);
      }
    }
    const orderedBatchIds = [...batchIds].sort();
    const batches = orderedBatchIds.length
      ? (legacy
          .prepare(
            `SELECT * FROM import_batches WHERE id IN (${orderedBatchIds
              .map(() => '?')
              .join(', ')}) ORDER BY id`,
          )
          .all(...orderedBatchIds) as Record<string, unknown>[])
      : [];

    const maps = tableExists(legacy, 'integration_account_maps')
      ? (legacy
          .prepare('SELECT * FROM integration_account_maps WHERE account_id = ? ORDER BY id')
          .all(accountId) as Record<string, unknown>[])
      : [];

    return { accountRow, sources, batches, maps };
  }

  private assertTargetParity(
    filename: string,
    accountId: string,
    accepted: Map<string, AssignedRow[]>,
    expectedIds: Record<string, string[]>,
    shared: {
      accountRow: Record<string, unknown>;
      sources: Record<string, unknown>[];
      batches: Record<string, unknown>[];
      maps: Record<string, unknown>[];
    },
    metrics: DatabaseMetrics,
  ): void {
    const target = openReadOnlyDatabase({ filename });
    try {
      for (const spec of MOVABLE_TABLES) {
        const expected = expectedIds[spec.table] ?? [];
        const actual = metrics.ids[spec.table] ?? [];
        if (
          expected.length !== actual.length ||
          expected.some((id, index) => id !== actual[index])
        ) {
          throw new ServiceError(
            'ACCOUNT_SPLIT_INTEGRITY_FAILED',
            `The target ${spec.table} rows do not match the migrated rows.`,
          );
        }
        const sourceRows = new Map(
          (accepted.get(spec.table) ?? []).map((row) => [row.id, row.row]),
        );
        const select = target.prepare(
          `SELECT * FROM ${quoteIdentifier(spec.table)}
           WHERE ${quoteIdentifier(spec.idColumn)} = ?`,
        );
        for (const id of expected) {
          const targetRow = select.get(id) as Record<string, unknown> | undefined;
          const sourceRow = sourceRows.get(id);
          if (!targetRow || !sourceRow || rowDigest(targetRow) !== rowDigest(sourceRow)) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_INTEGRITY_FAILED',
              `The target ${spec.table} row ${id} does not preserve the legacy values.`,
            );
          }
        }
        if (
          spec.accountColumn !== null &&
          tableColumns(target, spec.table).has(spec.accountColumn)
        ) {
          const foreign = target
            .prepare(
              `SELECT COUNT(*) AS count FROM ${quoteIdentifier(spec.table)}
               WHERE ${quoteIdentifier(spec.accountColumn)} IS NOT NULL
                 AND ${quoteIdentifier(spec.accountColumn)} <> ?`,
            )
            .get(accountId) as { count: number };
          if (foreign.count !== 0) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_INTEGRITY_FAILED',
              `The target ${spec.table} table contains rows owned by another account.`,
            );
          }
        }
      }

      const sharedSources = new Map<string, Record<string, unknown>[]>();
      sharedSources.set('trading_accounts', [shared.accountRow]);
      sharedSources.set('integration_sources', shared.sources);
      sharedSources.set('import_batches', shared.batches);
      sharedSources.set('integration_account_maps', shared.maps);
      for (const [table, sourceRows] of sharedSources) {
        if (!tableExists(target, table)) {
          if (sourceRows.length > 0) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_INTEGRITY_FAILED',
              `The target database is missing the ${table} table.`,
            );
          }
          continue;
        }
        const ids = sourceRows.map((row) => String(row.id)).sort();
        const actual = tableIdList(target, table, 'id');
        if (actual.length !== ids.length || ids.some((id, index) => id !== actual[index])) {
          throw new ServiceError(
            'ACCOUNT_SPLIT_INTEGRITY_FAILED',
            `The target ${table} shared rows do not match the replicated rows.`,
          );
        }
        const sourceById = new Map(sourceRows.map((row) => [String(row.id), row]));
        const select = target.prepare(`SELECT * FROM ${quoteIdentifier(table)} WHERE "id" = ?`);
        for (const id of ids) {
          const targetRow = select.get(id) as Record<string, unknown> | undefined;
          const sourceRow = sourceById.get(id);
          if (!targetRow || !sourceRow || rowDigest(targetRow) !== rowDigest(sourceRow)) {
            throw new ServiceError(
              'ACCOUNT_SPLIT_INTEGRITY_FAILED',
              `The target ${table} row ${id} does not preserve the legacy values.`,
            );
          }
        }
      }

      const sourceEvidence = evidenceMetrics(target, expectedIds.evidence_files ?? []);
      if (
        sourceEvidence.count !== metrics.evidence.count ||
        sourceEvidence.bytes !== metrics.evidence.bytes ||
        sourceEvidence.sha256 !== metrics.evidence.sha256
      ) {
        throw new ServiceError(
          'ACCOUNT_SPLIT_INTEGRITY_FAILED',
          'The target evidence rows or hashes do not match the migrated evidence.',
        );
      }
    } finally {
      if (target.open) target.close();
    }
  }

  private buildManifest(input: {
    migrationId: string;
    account: AccountRecord;
    legacyPath: string;
    legacySha256: string;
    preview: AccountSplitMigrationPreview;
    backupFileName: string;
    backupSha256: string | null;
    backupCreatedAtUtc: string | null;
    target: string;
    targetDbUuid: string;
    targetSchemaVersion: number;
    assignment: AssignmentSet;
    closed: { accepted: Map<string, AssignedRow[]>; excluded: AccountSplitMigrationExcludedRow[] };
    shared: {
      accountRow: Record<string, unknown>;
      sources: Record<string, unknown>[];
      batches: Record<string, unknown>[];
      maps: Record<string, unknown>[];
    };
    metrics: DatabaseMetrics;
  }): AccountSplitMigrationManifest {
    const tables: AccountSplitMigrationTableCount[] = MOVABLE_TABLES.map((spec) => {
      const previewAssignedRows = input.assignment.counts[spec.table] ?? 0;
      const migratedRows = (input.closed.accepted.get(spec.table) ?? []).length;
      return {
        table: spec.table,
        previewAssignedRows,
        acceptedRows: migratedRows,
        excludedRows: previewAssignedRows - migratedRows,
        migratedRows,
      };
    });
    const shared: AccountSplitMigrationSharedCount[] = [
      { table: 'trading_accounts', rows: 1 },
      { table: 'integration_sources', rows: input.shared.sources.length },
      { table: 'import_batches', rows: input.shared.batches.length },
      { table: 'integration_account_maps', rows: input.shared.maps.length },
    ];
    const totalMigratedRows = tables.reduce((sum, table) => sum + table.migratedRows, 0);
    const totalExcludedAssignedRows = tables.reduce((sum, table) => sum + table.excludedRows, 0);
    return {
      formatVersion: 1,
      migrationId: input.migrationId,
      accountId: input.account.id,
      accountAlias: input.account.accountAlias,
      source: {
        path: input.legacyPath,
        databaseUuid: contentDatabaseUuid(input.legacySha256),
        sha256: input.legacySha256,
        schemaVersion: input.preview.report.schemaVersion,
        sizeBytes: input.preview.report.source.sizeBytes,
      },
      preview: {
        fingerprint: input.preview.previewFingerprint,
        assignedRows: Object.values(input.assignment.counts).reduce((sum, count) => sum + count, 0),
        unresolvedRows: input.preview.report.unresolved.totalRows,
        unresolvedByReason: input.preview.report.unresolved.byReason,
      },
      backup: {
        fileName: input.backupFileName,
        sha256: input.backupSha256,
        createdAtUtc: input.backupCreatedAtUtc,
      },
      target: {
        path: input.target,
        databaseUuid: input.targetDbUuid,
        schemaVersion: input.targetSchemaVersion,
      },
      counts: {
        tables,
        shared,
        totalMigratedRows,
        totalExcludedAssignedRows,
      },
      excludedAssigned: input.closed.excluded,
      evidence: input.metrics.evidence,
      integrity: {
        integrityCheck: input.metrics.integrityCheck,
        foreignKeyViolations: input.metrics.foreignKeyViolations,
        catalogueVerified: true,
      },
      completedAtUtc: new Date().toISOString(),
    };
  }

  private save(
    record: AccountSplitMigrationRecord,
    patch: Partial<
      Pick<
        AccountSplitMigrationRecord,
        'status' | 'targetDbUuid' | 'manifestJson' | 'lastErrorCode' | 'lastErrorMessage'
      >
    >,
  ): AccountSplitMigrationRecord {
    const next = { ...record, ...patch };
    return this.migrations.save({
      id: next.id,
      accountId: next.accountId,
      status: next.status,
      legacyDatabasePath: next.legacyDatabasePath,
      legacySha256: next.legacySha256,
      previewFingerprint: next.previewFingerprint,
      backupFileName: next.backupFileName,
      backupSha256: next.backupSha256,
      targetPath: next.targetPath,
      workPath: next.workPath,
      stagingPath: next.stagingPath,
      accountFingerprint: next.accountFingerprint,
      targetDbUuid: next.targetDbUuid,
      manifestJson: next.manifestJson,
      lastErrorCode: next.lastErrorCode,
      lastErrorMessage: next.lastErrorMessage,
    });
  }

  private removeDatabaseFiles(path: string, protectedPath?: string): void {
    if (protectedPath !== undefined && samePath(path, protectedPath)) return;
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        rmSync(`${path}${suffix}`, { force: true });
      } catch {
        // Best effort: the legacy database is never touched.
      }
    }
  }

  private restrictFile(filename: string): void {
    try {
      chmodSync(filename, 0o600);
    } catch {
      // Windows ACLs do not use POSIX modes; the user profile protects the file there.
    }
  }

  private refusal(error: unknown, filePath: string): ServiceError {
    if (error instanceof ServiceError) return error;
    const message = error instanceof Error ? error.message : 'The account split migration failed.';
    return new ServiceError('ACCOUNT_SPLIT_INTEGRITY_FAILED', message, { filePath });
  }
}
