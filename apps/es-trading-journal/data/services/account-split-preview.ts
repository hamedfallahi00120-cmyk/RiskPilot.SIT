import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ServiceError } from './service-errors';
import { openReadOnlyDatabase, type JournalDatabase } from '../db/connection';

export type SplitUnresolvedReason =
  'NO_ACCOUNT' | 'ORPHAN_ACCOUNT' | 'ORPHAN_PARENT' | 'CONFLICTING_PARENTS' | 'PARENT_UNRESOLVED';

export interface AccountSplitPreviewOptions {
  /** Path to a disposable copy of the legacy journal database. */
  readonly filename: string;
  /** Maximum unresolved rows included in the report. Counts always cover every row. */
  readonly unresolvedSampleLimit?: number;
}

export interface SplitTableCoverage {
  table: string;
  sourceRows: number;
  directAccountIdRows: number;
  nullAccountIdRows: number;
  assignedRows: number;
  inheritedRows: number;
  unresolvedRows: number;
  estimatedBytes: number;
}

export interface SplitTableCount {
  table: string;
  rows: number;
  estimatedBytes: number;
}

export interface SplitAccountSummary {
  accountId: string;
  accountAlias: string;
  displayName: string;
  broker: string | null;
  server: string | null;
  isDemo: boolean;
  deletedAtUtc: string | null;
  tables: SplitTableCount[];
  totalRows: number;
  estimatedBytes: number;
  evidence: {
    count: number;
    bytes: number;
    paths: string[];
  };
  importProvenance: {
    importBatchIds: string[];
    sourceEventIds: string[];
  };
  integration: {
    eventCount: number;
    sourceIds: string[];
    accountMappingCount: number;
  };
}

export interface SplitUnresolvedRow {
  table: string;
  id: string;
  reason: SplitUnresolvedReason;
  accountId: string | null;
  parentTable: string | null;
  parentId: string | null;
  detail: string;
  /** Evidence relative path when the unresolved row is an evidence reference. */
  evidencePath: string | null;
}

export interface SplitDuplicateTicketGroup {
  table: string;
  sourceId: string | null;
  externalId: string;
  rowCount: number;
  accountIds: string[];
  unresolvedCount: number;
  safeToSplit: boolean;
}

export interface SplitForeignKeyViolation {
  table: string;
  rowId: number | null;
  parent: string;
  foreignKeyIndex: number | null;
}

export interface SplitSharedDependency {
  table: string;
  category: 'catalogue' | 'integration' | 'provenance' | 'extension' | 'audit';
  rows: number;
  estimatedBytes: number;
  note: string;
}

export interface SplitQuarantineRow {
  entityTable: string;
  entityId: string;
  sourceId: string | null;
  externalId: string | null;
  reason: string;
}

export interface AccountSplitPreviewReport {
  source: {
    filename: string;
    sizeBytes: number;
    pageSize: number;
    pageCount: number;
  };
  schemaVersion: number;
  integrity: {
    ok: boolean;
    integrityCheck: string;
    foreignKeyViolations: SplitForeignKeyViolation[];
  };
  accounts: SplitAccountSummary[];
  tables: SplitTableCoverage[];
  reconciliation: {
    table: string;
    sourceCount: number;
    reportedCount: number;
    matches: boolean;
  }[];
  unresolved: {
    totalRows: number;
    byReason: Record<SplitUnresolvedReason, number>;
    rows: SplitUnresolvedRow[];
    truncated: boolean;
  };
  duplicateExternalTickets: SplitDuplicateTicketGroup[];
  sharedDependencies: SplitSharedDependency[];
  provenance: {
    importBatches: {
      totalRows: number;
      referencedRows: number;
      sharedAcrossAccounts: string[];
    };
  };
  quarantine: {
    count: number;
    rows: SplitQuarantineRow[];
  };
  unassignableEvidence: SplitUnresolvedRow[];
  manualMapping: {
    required: boolean;
    unresolvedCount: number;
    guidance: string[];
  };
  checks: {
    readOnly: true;
    deterministic: true;
    sourceUnchanged: true;
    countsReconcile: boolean;
  };
}

export interface MovableTableSpec {
  readonly table: string;
  readonly idColumn: string;
  readonly accountColumn: string | null;
  readonly parentRefs: readonly { readonly column: string; readonly table: string }[];
  readonly external: { readonly sourceColumn: string; readonly idColumn: string } | null;
}

export type Resolution =
  | {
      status: 'assigned';
      accountId: string;
      via: 'direct' | 'inherited';
      reason: null;
      parentTable: string | null;
      parentId: string | null;
      detail: null;
    }
  | {
      status: 'unresolved';
      accountId: string | null;
      via: null;
      reason: SplitUnresolvedReason;
      parentTable: string | null;
      parentId: string | null;
      detail: string;
    };

export interface ParentCandidate {
  table: string;
  id: string;
  resolution: Resolution;
}

interface DuplicateAccumulator {
  table: string;
  sourceId: string | null;
  externalId: string;
  rows: { accountId: string | null; resolved: boolean }[];
}

interface AccountAccumulator {
  tables: Map<string, { rows: number; bytes: number }>;
  importBatches: Set<string>;
  sourceEvents: Set<string>;
  integrationEventCount: number;
  integrationSourceIds: Set<string>;
  evidenceCount: number;
  evidenceBytes: number;
  evidencePaths: Set<string>;
  accountMappingCount: number;
}

const DEFAULT_UNRESOLVED_SAMPLE_LIMIT = 1000;

export const MOVABLE_TABLES: readonly MovableTableSpec[] = [
  {
    table: 'trading_days',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [],
    external: null,
  },
  {
    table: 'setups',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [{ column: 'trading_day_id', table: 'trading_days' }],
    external: null,
  },
  {
    table: 'positions',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [{ column: 'setup_id', table: 'setups' }],
    external: { sourceColumn: 'source_id', idColumn: 'external_position_id' },
  },
  {
    table: 'orders',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [{ column: 'position_id', table: 'positions' }],
    external: { sourceColumn: 'source_id', idColumn: 'external_order_id' },
  },
  {
    table: 'executions',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [{ column: 'position_id', table: 'positions' }],
    external: { sourceColumn: 'source_id', idColumn: 'external_deal_id' },
  },
  {
    table: 'deals',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [{ column: 'position_id', table: 'positions' }],
    external: { sourceColumn: 'source_id', idColumn: 'external_deal_id' },
  },
  {
    table: 'trade_contexts',
    idColumn: 'id',
    accountColumn: null,
    parentRefs: [
      { column: 'position_id', table: 'positions' },
      { column: 'setup_id', table: 'setups' },
    ],
    external: null,
  },
  {
    table: 'trade_reviews',
    idColumn: 'id',
    accountColumn: null,
    parentRefs: [
      { column: 'position_id', table: 'positions' },
      { column: 'setup_id', table: 'setups' },
    ],
    external: null,
  },
  {
    table: 'psychology_reviews',
    idColumn: 'id',
    accountColumn: null,
    parentRefs: [
      { column: 'position_id', table: 'positions' },
      { column: 'setup_id', table: 'setups' },
    ],
    external: null,
  },
  {
    table: 'evidence_files',
    idColumn: 'id',
    accountColumn: null,
    parentRefs: [
      { column: 'position_id', table: 'positions' },
      { column: 'setup_id', table: 'setups' },
      { column: 'trade_review_id', table: 'trade_reviews' },
    ],
    external: null,
  },
  {
    table: 'ea_events',
    idColumn: 'id',
    accountColumn: 'account_id',
    parentRefs: [],
    external: null,
  },
  {
    table: 'ea_event_processing',
    idColumn: 'event_id',
    accountColumn: null,
    parentRefs: [{ column: 'event_id', table: 'ea_events' }],
    external: null,
  },
];

const SHARED_DEPENDENCIES: readonly {
  table: string;
  category: SplitSharedDependency['category'];
  note: string;
}[] = [
  {
    table: 'instruments',
    category: 'catalogue',
    note: 'Shared catalogue. Every account database must receive the same rows with identical IDs.',
  },
  {
    table: 'instrument_specs',
    category: 'catalogue',
    note: 'Shared catalogue. Versioned instrument specifications are replicated, not partitioned.',
  },
  {
    table: 'setup_types',
    category: 'catalogue',
    note: 'Shared catalogue. Every account database must receive the same setup types.',
  },
  {
    table: 'session_definitions',
    category: 'catalogue',
    note: 'Shared catalogue. Session definitions are replicated, not partitioned.',
  },
  {
    table: 'catalog_terms',
    category: 'catalogue',
    note: 'Shared catalogue. Market-context terms are replicated, not partitioned.',
  },
  {
    table: 'integration_sources',
    category: 'integration',
    note: 'Shared integration configuration. A source may feed more than one account.',
  },
  {
    table: 'integration_account_maps',
    category: 'integration',
    note: 'Account fingerprint mappings currently live in journal.db and need an explicit owner before a split.',
  },
  {
    table: 'integration_instrument_maps',
    category: 'integration',
    note: 'Shared broker/server symbol mappings. Instrument identity is not account-scoped.',
  },
  {
    table: 'integration_outbox_files',
    category: 'integration',
    note: 'Shared JSONL offsets. A split must not duplicate or reset offsets.',
  },
  {
    table: 'integration_import_runs',
    category: 'integration',
    note: 'Shared import run history. Runs can span more than one account.',
  },
  {
    table: 'import_batches',
    category: 'provenance',
    note: 'Import batches may span accounts. Referenced batch IDs are reported per account.',
  },
  {
    table: 'custom_field_definitions',
    category: 'extension',
    note: 'Custom field definitions are a shared catalogue.',
  },
  {
    table: 'custom_field_values',
    category: 'extension',
    note: 'Custom field values use a polymorphic entity_id and are not account-attributed by this preview.',
  },
  {
    table: 'audit_log',
    category: 'audit',
    note: 'Local audit history has no account column and stays with the workspace owner.',
  },
];

export function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function estimateRowBytes(row: Record<string, unknown>): number {
  let bytes = 0;
  for (const value of Object.values(row)) {
    if (value === null || value === undefined) {
      bytes += 1;
    } else if (typeof value === 'number' || typeof value === 'bigint') {
      bytes += 8;
    } else if (value instanceof Uint8Array) {
      bytes += value.byteLength;
    } else {
      bytes += Buffer.byteLength(String(value), 'utf8');
    }
  }
  return bytes;
}

/**
 * SQLite creates -wal/-shm sidecars when a WAL-mode database is opened, even read-only.
 * To leave the source directory untouched, a WAL source is copied with its WAL into a
 * disposable temporary directory. Non-WAL sources are opened in place and need no sidecar.
 */
function prepareReadOnlySource(filename: string): { filename: string; cleanup: () => void } {
  let header: Buffer;
  try {
    const descriptor = openSync(filename, 'r');
    try {
      header = Buffer.alloc(20);
      const bytesRead = readSync(descriptor, header, 0, 20, 0);
      if (bytesRead < 20) return { filename, cleanup: () => undefined };
    } finally {
      closeSync(descriptor);
    }
  } catch (error) {
    throw new ServiceError('DATABASE_ERROR', 'The preview source could not be read.', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }

  const isWal = header[18] === 2 && header[19] === 2;
  if (!isWal) return { filename, cleanup: () => undefined };

  let tempDir: string | null = null;
  try {
    tempDir = mkdtempSync(join(tmpdir(), 'es-journal-split-preview-'));
    const snapshot = join(tempDir, 'snapshot.db');
    copyFileSync(filename, snapshot);
    if (existsSync(`${filename}-wal`)) copyFileSync(`${filename}-wal`, `${snapshot}-wal`);
    const createdDir = tempDir;
    return {
      filename: snapshot,
      cleanup: () => rmSync(createdDir, { recursive: true, force: true }),
    };
  } catch (error) {
    if (tempDir !== null) rmSync(tempDir, { recursive: true, force: true });
    throw new ServiceError('DATABASE_ERROR', 'The preview snapshot could not be prepared.', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

export function tableExists(db: JournalDatabase, table: string): boolean {
  const row = db
    .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { present: number } | undefined;
  return Boolean(row);
}

export function tableColumns(db: JournalDatabase, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

export function iterateRows(
  db: JournalDatabase,
  table: string,
): IterableIterator<Record<string, unknown>> {
  return db.prepare(`SELECT * FROM "${table}"`).iterate() as IterableIterator<
    Record<string, unknown>
  >;
}

export function resolveRow(
  ownAccountId: string | null,
  parents: readonly ParentCandidate[],
  accountIds: ReadonlySet<string>,
): Resolution {
  if (ownAccountId !== null && !accountIds.has(ownAccountId)) {
    return {
      status: 'unresolved',
      accountId: ownAccountId,
      via: null,
      reason: 'ORPHAN_ACCOUNT',
      parentTable: null,
      parentId: null,
      detail: `account_id ${ownAccountId} does not exist in trading_accounts`,
    };
  }

  const unresolvedParent = parents.find((parent) => parent.resolution.status === 'unresolved');
  if (unresolvedParent && unresolvedParent.resolution.status === 'unresolved') {
    return {
      status: 'unresolved',
      accountId: ownAccountId,
      via: null,
      reason: unresolvedParent.resolution.reason,
      parentTable: unresolvedParent.table,
      parentId: unresolvedParent.id,
      detail: `parent ${unresolvedParent.table}:${unresolvedParent.id} is unresolved (${unresolvedParent.resolution.reason})`,
    };
  }

  const parentAccounts = new Set<string>();
  for (const parent of parents) {
    if (parent.resolution.status === 'assigned') parentAccounts.add(parent.resolution.accountId);
  }

  if (ownAccountId !== null) {
    if (
      parentAccounts.size > 1 ||
      (parentAccounts.size === 1 && !parentAccounts.has(ownAccountId))
    ) {
      const firstParent = parents[0];
      return {
        status: 'unresolved',
        accountId: ownAccountId,
        via: null,
        reason: 'CONFLICTING_PARENTS',
        parentTable: firstParent?.table ?? null,
        parentId: firstParent?.id ?? null,
        detail: `account_id ${ownAccountId} conflicts with parent account(s) ${[...parentAccounts]
          .sort()
          .join(', ')}`,
      };
    }
    return {
      status: 'assigned',
      accountId: ownAccountId,
      via: 'direct',
      reason: null,
      parentTable: null,
      parentId: null,
      detail: null,
    };
  }

  if (parentAccounts.size === 1) {
    const [accountId] = [...parentAccounts];
    const firstParent = parents[0];
    return {
      status: 'assigned',
      accountId: accountId!,
      via: 'inherited',
      reason: null,
      parentTable: firstParent?.table ?? null,
      parentId: firstParent?.id ?? null,
      detail: null,
    };
  }

  if (parentAccounts.size > 1) {
    const firstParent = parents[0];
    return {
      status: 'unresolved',
      accountId: null,
      via: null,
      reason: 'CONFLICTING_PARENTS',
      parentTable: firstParent?.table ?? null,
      parentId: firstParent?.id ?? null,
      detail: `parents resolve to different accounts: ${[...parentAccounts].sort().join(', ')}`,
    };
  }

  return {
    status: 'unresolved',
    accountId: null,
    via: null,
    reason: 'NO_ACCOUNT',
    parentTable: null,
    parentId: null,
    detail: 'no account_id and no parent account',
  };
}

function emptyAccountAccumulator(): AccountAccumulator {
  return {
    tables: new Map<string, { rows: number; bytes: number }>(),
    importBatches: new Set<string>(),
    sourceEvents: new Set<string>(),
    integrationEventCount: 0,
    integrationSourceIds: new Set<string>(),
    evidenceCount: 0,
    evidenceBytes: 0,
    evidencePaths: new Set<string>(),
    accountMappingCount: 0,
  };
}

function tableStats(db: JournalDatabase, table: string): { rows: number; estimatedBytes: number } {
  if (!tableExists(db, table)) return { rows: 0, estimatedBytes: 0 };
  let rows = 0;
  let estimatedBytes = 0;
  for (const row of iterateRows(db, table)) {
    rows += 1;
    estimatedBytes += estimateRowBytes(row);
  }
  return { rows, estimatedBytes };
}

function emptyReasonCounts(): Record<SplitUnresolvedReason, number> {
  return {
    NO_ACCOUNT: 0,
    ORPHAN_ACCOUNT: 0,
    ORPHAN_PARENT: 0,
    CONFLICTING_PARENTS: 0,
    PARENT_UNRESOLVED: 0,
  };
}

export function buildAccountSplitPreview(
  options: AccountSplitPreviewOptions,
): AccountSplitPreviewReport {
  const filename = options.filename;
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new ServiceError('VALIDATION_FAILED', 'A database filename is required.');
  }

  let sourceSizeBytes: number;
  try {
    const stat = statSync(filename);
    if (!stat.isFile()) {
      throw new ServiceError('VALIDATION_FAILED', 'The preview source is not a regular file.');
    }
    sourceSizeBytes = stat.size;
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError('VALIDATION_FAILED', 'The preview source file does not exist.');
  }

  const prepared = prepareReadOnlySource(filename);
  let db: JournalDatabase;
  try {
    db = openReadOnlyDatabase({ filename: prepared.filename });
  } catch {
    prepared.cleanup();
    throw new ServiceError('DATABASE_ERROR', 'The preview source could not be opened read-only.');
  }

  try {
    db.pragma('query_only = ON');

    let recognized = false;
    try {
      recognized = tableExists(db, 'trading_accounts') && tableExists(db, 'schema_migrations');
    } catch {
      recognized = false;
    }
    if (!recognized) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The selected file is not a migrated ES Trading Journal database.',
      );
    }

    const accountRows = db
      .prepare(
        `SELECT id, display_name, account_alias, broker, server, is_demo, deleted_at_utc
         FROM trading_accounts
         ORDER BY account_alias COLLATE NOCASE, id`,
      )
      .all() as {
      id: string;
      display_name: string;
      account_alias: string;
      broker: string | null;
      server: string | null;
      is_demo: number;
      deleted_at_utc: string | null;
    }[];
    const accountIds = new Set(accountRows.map((row) => row.id));

    const accountsById = new Map<string, AccountAccumulator>();
    for (const account of accountRows) {
      const accumulator = emptyAccountAccumulator();
      for (const spec of MOVABLE_TABLES) accumulator.tables.set(spec.table, { rows: 0, bytes: 0 });
      accountsById.set(account.id, accumulator);
    }

    const schemaVersionRow = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
      .get() as { version: number };

    const integrityRows = db.pragma('integrity_check') as { integrity_check: string }[];
    const integrityCheck = integrityRows.map((row) => row.integrity_check).join('; ');
    const foreignKeyViolations = (
      db.pragma('foreign_key_check') as {
        table: string;
        rowid: number | null;
        parent: string;
        fkid: number | null;
      }[]
    ).map((row) => ({
      table: row.table,
      rowId: row.rowid,
      parent: row.parent,
      foreignKeyIndex: row.fkid,
    }));

    const pageSize = Number(db.pragma('page_size', { simple: true }));
    const pageCount = Number(db.pragma('page_count', { simple: true }));

    const resolutionsByTable = new Map<string, Map<string, Resolution>>();
    const coverage: SplitTableCoverage[] = [];
    const unresolvedRows: SplitUnresolvedRow[] = [];
    const reasonCounts = emptyReasonCounts();
    const duplicateGroups = new Map<string, DuplicateAccumulator>();

    for (const spec of MOVABLE_TABLES) {
      if (!tableExists(db, spec.table)) {
        coverage.push({
          table: spec.table,
          sourceRows: 0,
          directAccountIdRows: 0,
          nullAccountIdRows: 0,
          assignedRows: 0,
          inheritedRows: 0,
          unresolvedRows: 0,
          estimatedBytes: 0,
        });
        resolutionsByTable.set(spec.table, new Map<string, Resolution>());
        continue;
      }

      const columns = tableColumns(db, spec.table);
      const resolutions = new Map<string, Resolution>();
      resolutionsByTable.set(spec.table, resolutions);

      let sourceRows = 0;
      let directAccountIdRows = 0;
      let nullAccountIdRows = 0;
      let assignedRows = 0;
      let inheritedRows = 0;
      let unresolvedTableRows = 0;
      let estimatedBytes = 0;

      for (const row of iterateRows(db, spec.table)) {
        sourceRows += 1;
        const id = asString(row[spec.idColumn]);
        if (id === null) {
          throw new ServiceError(
            'DATABASE_ERROR',
            `The ${spec.table} table contains a row without a usable ${spec.idColumn}.`,
          );
        }

        const hasAccountColumn = spec.accountColumn !== null && columns.has(spec.accountColumn);
        const ownAccountId = hasAccountColumn ? asString(row[spec.accountColumn!]) : null;
        if (hasAccountColumn) {
          if (ownAccountId === null) nullAccountIdRows += 1;
          else directAccountIdRows += 1;
        } else {
          nullAccountIdRows += 1;
        }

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
        const rowBytes = estimateRowBytes(row);
        estimatedBytes += rowBytes;

        if (resolution.status === 'assigned') {
          assignedRows += 1;
          if (resolution.via === 'inherited') inheritedRows += 1;

          const accumulator = accountsById.get(resolution.accountId);
          if (accumulator) {
            const stats = accumulator.tables.get(spec.table) ?? { rows: 0, bytes: 0 };
            accumulator.tables.set(spec.table, {
              rows: stats.rows + 1,
              bytes: stats.bytes + rowBytes,
            });

            if (columns.has('import_batch_id')) {
              const batchId = asString(row.import_batch_id);
              if (batchId !== null) accumulator.importBatches.add(batchId);
            }
            if (columns.has('source_event_id')) {
              const eventId = asString(row.source_event_id);
              if (eventId !== null) accumulator.sourceEvents.add(eventId);
            }
            if (spec.table === 'ea_events') {
              accumulator.integrationEventCount += 1;
              if (columns.has('source_id')) {
                const sourceId = asString(row.source_id);
                if (sourceId !== null) accumulator.integrationSourceIds.add(sourceId);
              }
            }
            if (spec.table === 'evidence_files') {
              accumulator.evidenceCount += 1;
              accumulator.evidenceBytes += asNumber(row.file_size_bytes) ?? 0;
              const relativePath = asString(row.relative_path);
              if (relativePath !== null) accumulator.evidencePaths.add(relativePath);
            }
          }
        } else {
          unresolvedTableRows += 1;
          reasonCounts[resolution.reason] += 1;
          unresolvedRows.push({
            table: spec.table,
            id,
            reason: resolution.reason,
            accountId: resolution.accountId,
            parentTable: resolution.parentTable,
            parentId: resolution.parentId,
            detail: resolution.detail,
            evidencePath: spec.table === 'evidence_files' ? asString(row.relative_path) : null,
          });
        }

        if (
          spec.external !== null &&
          (spec.table === 'positions' ||
            spec.table === 'orders' ||
            spec.table === 'executions' ||
            spec.table === 'deals') &&
          columns.has(spec.external.idColumn)
        ) {
          const externalId = asString(row[spec.external.idColumn]);
          if (externalId !== null) {
            const sourceId = columns.has(spec.external.sourceColumn)
              ? asString(row[spec.external.sourceColumn])
              : null;
            const key = `${spec.table}\u001f${sourceId ?? ''}\u001f${externalId}`;
            const group = duplicateGroups.get(key) ?? {
              table: spec.table,
              sourceId,
              externalId,
              rows: [],
            };
            group.rows.push({
              accountId: resolution.status === 'assigned' ? resolution.accountId : null,
              resolved: resolution.status === 'assigned',
            });
            duplicateGroups.set(key, group);
          }
        }
      }

      coverage.push({
        table: spec.table,
        sourceRows,
        directAccountIdRows,
        nullAccountIdRows,
        assignedRows,
        inheritedRows,
        unresolvedRows: unresolvedTableRows,
        estimatedBytes,
      });
    }

    const accountMappingCounts = new Map<string, number>();
    if (tableExists(db, 'integration_account_maps')) {
      const rows = db
        .prepare(
          `SELECT account_id, COUNT(*) AS count FROM integration_account_maps GROUP BY account_id`,
        )
        .all() as { account_id: string; count: number }[];
      for (const row of rows) accountMappingCounts.set(row.account_id, row.count);
    }

    const accounts: SplitAccountSummary[] = accountRows.map((account) => {
      const accumulator = accountsById.get(account.id) ?? emptyAccountAccumulator();
      const tables = MOVABLE_TABLES.map((spec) => {
        const stats = accumulator.tables.get(spec.table) ?? { rows: 0, bytes: 0 };
        return { table: spec.table, rows: stats.rows, estimatedBytes: stats.bytes };
      });
      const totalRows = tables.reduce((sum, table) => sum + table.rows, 0);
      const estimatedBytes = tables.reduce((sum, table) => sum + table.estimatedBytes, 0);
      return {
        accountId: account.id,
        accountAlias: account.account_alias,
        displayName: account.display_name,
        broker: account.broker,
        server: account.server,
        isDemo: account.is_demo === 1,
        deletedAtUtc: account.deleted_at_utc,
        tables,
        totalRows,
        estimatedBytes,
        evidence: {
          count: accumulator.evidenceCount,
          bytes: accumulator.evidenceBytes,
          paths: [...accumulator.evidencePaths].sort(),
        },
        importProvenance: {
          importBatchIds: [...accumulator.importBatches].sort(),
          sourceEventIds: [...accumulator.sourceEvents].sort(),
        },
        integration: {
          eventCount: accumulator.integrationEventCount,
          sourceIds: [...accumulator.integrationSourceIds].sort(),
          accountMappingCount: accountMappingCounts.get(account.id) ?? 0,
        },
      };
    });

    const duplicateExternalTickets: SplitDuplicateTicketGroup[] = [...duplicateGroups.values()]
      .filter((group) => group.rows.length > 1)
      .map((group) => {
        const accountIds = [
          ...new Set(
            group.rows
              .map((row) => row.accountId)
              .filter((accountId): accountId is string => accountId !== null),
          ),
        ].sort();
        const unresolvedCount = group.rows.filter((row) => !row.resolved).length;
        return {
          table: group.table,
          sourceId: group.sourceId,
          externalId: group.externalId,
          rowCount: group.rows.length,
          accountIds,
          unresolvedCount,
          safeToSplit: unresolvedCount === 0,
        };
      })
      .sort((left, right) => {
        if (left.table !== right.table) return left.table.localeCompare(right.table);
        if ((left.sourceId ?? '') !== (right.sourceId ?? '')) {
          return (left.sourceId ?? '').localeCompare(right.sourceId ?? '');
        }
        return left.externalId.localeCompare(right.externalId);
      });

    const sharedDependencies: SplitSharedDependency[] = SHARED_DEPENDENCIES.map((dependency) => {
      const stats = tableStats(db, dependency.table);
      return {
        table: dependency.table,
        category: dependency.category,
        rows: stats.rows,
        estimatedBytes: stats.estimatedBytes,
        note: dependency.note,
      };
    });

    const batchOwners = new Map<string, Set<string>>();
    for (const [accountId, accumulator] of accountsById) {
      for (const batchId of accumulator.importBatches) {
        const owners = batchOwners.get(batchId) ?? new Set<string>();
        owners.add(accountId);
        batchOwners.set(batchId, owners);
      }
    }
    const sharedImportBatchIds = [...batchOwners.entries()]
      .filter(([, owners]) => owners.size > 1)
      .map(([batchId]) => batchId)
      .sort();
    const importBatchStats = tableStats(db, 'import_batches');

    const quarantineRows: SplitQuarantineRow[] = tableExists(db, 'integration_identity_quarantine')
      ? (
          db
            .prepare(
              `SELECT entity_table, entity_id, source_id, external_id, reason
             FROM integration_identity_quarantine
             ORDER BY entity_table, entity_id`,
            )
            .all() as {
            entity_table: string;
            entity_id: string;
            source_id: string | null;
            external_id: string | null;
            reason: string;
          }[]
        ).map((row) => ({
          entityTable: row.entity_table,
          entityId: row.entity_id,
          sourceId: row.source_id,
          externalId: row.external_id,
          reason: row.reason,
        }))
      : [];

    const sampleLimit =
      options.unresolvedSampleLimit === undefined
        ? DEFAULT_UNRESOLVED_SAMPLE_LIMIT
        : Math.max(0, Math.trunc(options.unresolvedSampleLimit));

    const sortedUnresolved = [...unresolvedRows].sort((left, right) => {
      const leftIndex = MOVABLE_TABLES.findIndex((spec) => spec.table === left.table);
      const rightIndex = MOVABLE_TABLES.findIndex((spec) => spec.table === right.table);
      if (leftIndex !== rightIndex) return leftIndex - rightIndex;
      return left.id.localeCompare(right.id);
    });

    const reconciliation = coverage.map((table) => {
      const sourceCount = (
        db.prepare(`SELECT COUNT(*) AS count FROM "${table.table}"`).get() as { count: number }
      ).count;
      const reportedCount = table.assignedRows + table.unresolvedRows;
      return {
        table: table.table,
        sourceCount,
        reportedCount,
        matches: sourceCount === reportedCount,
      };
    });

    const unassignableEvidence = sortedUnresolved.filter((row) => row.table === 'evidence_files');

    return {
      source: {
        filename,
        sizeBytes: sourceSizeBytes,
        pageSize,
        pageCount,
      },
      schemaVersion: schemaVersionRow.version,
      integrity: {
        ok: integrityCheck === 'ok' && foreignKeyViolations.length === 0,
        integrityCheck,
        foreignKeyViolations,
      },
      accounts,
      tables: coverage,
      reconciliation,
      unresolved: {
        totalRows: unresolvedRows.length,
        byReason: reasonCounts,
        rows: sortedUnresolved.slice(0, sampleLimit),
        truncated: sortedUnresolved.length > sampleLimit,
      },
      duplicateExternalTickets,
      sharedDependencies,
      provenance: {
        importBatches: {
          totalRows: importBatchStats.rows,
          referencedRows: batchOwners.size,
          sharedAcrossAccounts: sharedImportBatchIds,
        },
      },
      quarantine: {
        count: quarantineRows.length,
        rows: quarantineRows,
      },
      unassignableEvidence,
      manualMapping: {
        required: unresolvedRows.length > 0,
        unresolvedCount: unresolvedRows.length,
        guidance: [
          'This preview never writes, creates account databases, or changes registry mappings.',
          'Every unresolved row needs an explicit manual account assignment before a split can run.',
          'NO_ACCOUNT rows have no account_id and no parent account; choose the target account manually.',
          'CONFLICTING_PARENTS rows reference parents in different accounts; resolve the parent chain first.',
          'ORPHAN_PARENT and ORPHAN_ACCOUNT rows reference missing records; repair or remove them first.',
          'Shared catalogue and integration tables are replicated or kept with the workspace owner, not guessed.',
        ],
      },
      checks: {
        readOnly: true,
        deterministic: true,
        sourceUnchanged: true,
        countsReconcile: reconciliation.every((table) => table.matches),
      },
    };
  } finally {
    if (db.open) db.close();
    prepared.cleanup();
  }
}
