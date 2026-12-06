import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { evaluateFormatCompatibility } from '@domain/data-management/manifest';
import { findSensitiveKeys } from '@domain/data-management/sensitive';
import type {
  ImportApplyResult,
  ImportConflict,
  ImportIncompleteRecord,
  ImportPreview,
  ImportTableSummary,
} from '@domain/data-management/types';
import { isSafeRelativePath } from '@domain/evidence/files';
import { archivalExportEnvelopeSchema } from '@shared/data-management-schemas';
import type { JournalDatabase } from '../db/connection';
import { AuditRepository } from '../repositories/audit-repository';
import { sha256Buffer, sha256File } from './fs-utils';
import {
  foreignKeys,
  isKnownTable,
  orderTablesForImport,
  quoteIdentifier,
  tableColumns,
  tableSpec,
} from './journal-data';
import { ServiceError } from './service-errors';

type RowStatus = 'insertable' | 'duplicate' | 'conflict' | 'incomplete' | 'invalid';

interface AnalyzedRow {
  row: Record<string, unknown> | null;
  id: string | null;
  status: RowStatus;
  reason: string | null;
}

interface TablePlan {
  table: string;
  primaryKey: string;
  rows: AnalyzedRow[];
}

interface Analysis {
  preview: ImportPreview;
  plans: TablePlan[];
}

const NON_IMPORTABLE_TABLES = new Set(['app_settings']);

export class ImportService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly currentSchemaVersion: number,
    private readonly audit: AuditRepository,
    private readonly dataRoot: string,
  ) {}

  previewFromFile(filePath: string): ImportPreview {
    return this.analyze(filePath).preview;
  }

  applyFromFile(
    filePath: string,
    confirmConflicts: boolean,
    expectedSha256?: string,
  ): ImportApplyResult {
    const analysis = this.analyze(filePath);
    const preview = analysis.preview;
    if (expectedSha256 && preview.fileSha256 !== expectedSha256) {
      throw new ServiceError(
        'IMPORT_INVALID',
        'The import file changed after its preview. Choose the file again.',
      );
    }
    if (!preview.canApply) {
      throw new ServiceError(
        'IMPORT_INVALID',
        'The import file is not valid for this app version.',
      );
    }
    if (preview.requiresConflictConfirmation && !confirmConflicts) {
      throw new ServiceError(
        'IMPORT_CONFLICTS',
        'Some records already exist with different values. Confirm to import only non-conflicting records.',
      );
    }
    const appliedAtUtc = new Date().toISOString();
    const conflicts = [...preview.conflicts];
    const incomplete = [...preview.incomplete];
    const tableCounts = new Map<
      string,
      { inserted: number; conflict: number; incomplete: number; invalid: number }
    >();
    for (const plan of analysis.plans) {
      tableCounts.set(plan.table, { inserted: 0, conflict: 0, incomplete: 0, invalid: 0 });
    }

    const transaction = this.db.transaction(() => {
      const orderedTables = orderTablesForImport(
        this.db,
        analysis.plans.map((plan) => plan.table),
      );
      const plansByTable = new Map(analysis.plans.map((plan) => [plan.table, plan]));
      for (const table of orderedTables) {
        const plan = plansByTable.get(table);
        if (!plan) continue;
        const counts = tableCounts.get(table)!;
        for (const analyzed of plan.rows) {
          if (analyzed.status !== 'insertable' || !analyzed.row || !analyzed.id) continue;
          try {
            this.insertRow(plan.table, analyzed.row);
            counts.inserted += 1;
          } catch (error) {
            const code = sqliteCode(error);
            if (code.includes('CONSTRAINT_UNIQUE') || code.includes('CONSTRAINT_PRIMARYKEY')) {
              counts.conflict += 1;
              conflicts.push({
                table,
                id: analyzed.id,
                reason: 'A unique value in this record is already used by another record.',
              });
            } else if (code.includes('CONSTRAINT_FOREIGNKEY')) {
              counts.incomplete += 1;
              incomplete.push({
                table,
                id: analyzed.id,
                reason:
                  'A referenced parent record is missing from the database and the import file.',
              });
            } else {
              counts.invalid += 1;
            }
          }
        }
      }
      this.audit.record({
        action: 'data.import.apply',
        entityType: 'data_import',
        details: {
          fileName: basename(filePath),
          inserted: [...tableCounts.values()].reduce((sum, item) => sum + item.inserted, 0),
          conflicts: conflicts.length,
          incomplete: incomplete.length,
        },
      });
    });
    try {
      transaction();
    } catch {
      throw new ServiceError(
        'IMPORT_FAILED',
        'The import could not be applied. No records were changed.',
      );
    }

    const tables: ImportTableSummary[] = analysis.preview.tables.map((summary) => {
      const counts = tableCounts.get(summary.table);
      return {
        ...summary,
        insertable: counts?.inserted ?? 0,
        conflict: summary.conflict + (counts?.conflict ?? 0),
        incomplete: summary.incomplete + (counts?.incomplete ?? 0),
        invalid: summary.invalid + (counts?.invalid ?? 0),
      };
    });
    return {
      fileName: basename(filePath),
      appliedAtUtc,
      inserted: tables.reduce((sum, table) => sum + table.insertable, 0),
      skippedDuplicate: preview.totals.duplicate,
      skippedConflict: tables.reduce((sum, table) => sum + table.conflict, 0),
      skippedIncomplete: tables.reduce((sum, table) => sum + table.incomplete, 0),
      skippedInvalid: tables.reduce((sum, table) => sum + table.invalid, 0),
      tables,
      conflicts,
      incomplete,
    };
  }

  private analyze(filePath: string): Analysis {
    const raw = readFileSync(filePath);
    const fileSha256 = sha256Buffer(raw);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new ServiceError('IMPORT_INVALID', 'The selected file is not valid JSON.');
    }
    const envelope = archivalExportEnvelopeSchema.safeParse(parsedJson);
    if (!envelope.success) {
      throw new ServiceError(
        'IMPORT_FORMAT_UNSUPPORTED',
        'The selected file is not an ES Trading Journal archival export.',
      );
    }
    const data = envelope.data;
    const format = evaluateFormatCompatibility(data.formatVersion);
    if (!format.compatible) {
      throw new ServiceError(
        'IMPORT_FORMAT_UNSUPPORTED',
        format.issues[0]?.message ?? 'The export format is not supported by this app version.',
      );
    }
    if (data.dbSchemaVersion && data.dbSchemaVersion > this.currentSchemaVersion) {
      throw new ServiceError(
        'IMPORT_FORMAT_UNSUPPORTED',
        'The export was created by a newer database schema. Update the app before importing.',
      );
    }
    if (data.contentSha256) {
      if (!data.recordCounts) {
        throw new ServiceError('IMPORT_INVALID', 'The export integrity metadata is incomplete.');
      }
      const recomputed = sha256Buffer(
        JSON.stringify({ tables: data.tables, recordCounts: data.recordCounts }),
      );
      if (recomputed !== data.contentSha256) {
        throw new ServiceError(
          'IMPORT_INVALID',
          'The export failed its integrity check. The file may have been edited.',
        );
      }
    }
    for (const table of Object.keys(data.tables)) {
      if (!isKnownTable(table)) {
        throw new ServiceError(
          'IMPORT_FORMAT_UNSUPPORTED',
          `The export contains an unknown table: ${table}.`,
        );
      }
    }

    const plans: TablePlan[] = [];
    const previewTables: ImportTableSummary[] = [];
    const conflicts: ImportConflict[] = [];
    const incomplete: ImportIncompleteRecord[] = [];
    const existingIds = new Map<string, Set<string>>();
    const incomingIds = new Map<string, Set<string>>();

    const tablesToAnalyze = Object.keys(data.tables).filter(
      (table) => !NON_IMPORTABLE_TABLES.has(table),
    );
    for (const table of tablesToAnalyze) {
      const spec = tableSpec(table);
      if (!spec) continue;
      const rows = data.tables[table] ?? [];
      const columns = new Set(tableColumns(this.db, table));
      const existing = existingIdsFor(this.db, spec, existingIds);
      incomingIds.set(table, new Set<string>());
      const plan: TablePlan = { table, primaryKey: spec.primaryKey, rows: [] };
      const summary: ImportTableSummary = {
        table,
        total: rows.length,
        insertable: 0,
        duplicate: 0,
        conflict: 0,
        incomplete: 0,
        invalid: 0,
      };
      for (const candidate of rows) {
        const analyzed = this.analyzeRow(table, spec.primaryKey, columns, candidate, existing);
        if (analyzed.status === 'insertable' && analyzed.id) {
          incomingIds.get(table)?.add(analyzed.id);
        }
        plan.rows.push(analyzed);
        if (analyzed.status === 'invalid') summary.invalid += 1;
        else if (analyzed.status === 'duplicate') summary.duplicate += 1;
        else if (analyzed.status === 'incomplete') {
          summary.incomplete += 1;
          incomplete.push({
            table,
            id: analyzed.id ?? '',
            reason: analyzed.reason ?? 'The record is incomplete.',
          });
        } else if (analyzed.status === 'conflict') {
          summary.conflict += 1;
          conflicts.push({
            table,
            id: analyzed.id ?? '',
            reason: analyzed.reason ?? 'The record already exists with different values.',
          });
        }
      }
      plans.push(plan);
      previewTables.push(summary);
    }

    const ordered = orderTablesForImport(
      this.db,
      plans.map((plan) => plan.table),
    );
    const plansByTable = new Map(plans.map((plan) => [plan.table, plan]));
    for (const table of ordered) {
      const plan = plansByTable.get(table);
      if (!plan) continue;
      const summary = previewTables.find((entry) => entry.table === table);
      if (!summary) continue;
      for (const analyzed of plan.rows) {
        if (analyzed.status !== 'insertable' || !analyzed.row || !analyzed.id) continue;
        const missing = this.missingParent(table, analyzed.row, existingIds, incomingIds);
        if (missing) {
          analyzed.status = 'incomplete';
          analyzed.reason = missing;
          incomingIds.get(table)?.delete(analyzed.id);
          summary.incomplete += 1;
          incomplete.push({ table, id: analyzed.id, reason: missing });
        } else {
          summary.insertable += 1;
        }
      }
    }

    const totals = previewTables.reduce(
      (accumulator, table) => {
        accumulator.rows += table.total;
        accumulator.insertable += table.insertable;
        accumulator.duplicate += table.duplicate;
        accumulator.conflict += table.conflict;
        accumulator.incomplete += table.incomplete;
        accumulator.invalid += table.invalid;
        return accumulator;
      },
      { rows: 0, insertable: 0, duplicate: 0, conflict: 0, incomplete: 0, invalid: 0 },
    );
    const preview: ImportPreview = {
      fileName: basename(filePath),
      fileSha256,
      formatVersion: data.formatVersion,
      appVersion: data.appVersion ?? null,
      dbSchemaVersion: data.dbSchemaVersion ?? null,
      createdAtUtc: data.createdAtUtc ?? null,
      tables: previewTables,
      totals,
      conflicts,
      incomplete,
      requiresConflictConfirmation: totals.conflict > 0,
      canApply: totals.insertable > 0 || totals.duplicate > 0,
    };
    return { preview, plans };
  }

  private analyzeRow(
    table: string,
    primaryKey: string,
    columns: Set<string>,
    candidate: unknown,
    existing: Set<string>,
  ): AnalyzedRow {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return { row: null, id: null, status: 'invalid', reason: 'The record is not an object.' };
    }
    const row = candidate as Record<string, unknown>;
    if (findSensitiveKeys(row).length > 0) {
      return {
        row: null,
        id: null,
        status: 'invalid',
        reason: 'The record contains a credential-like field and was rejected.',
      };
    }
    for (const [key, value] of Object.entries(row)) {
      if (!columns.has(key)) {
        return { row: null, id: null, status: 'invalid', reason: `Unknown column: ${key}.` };
      }
      const type = typeof value;
      if (value !== null && type !== 'string' && type !== 'number' && type !== 'boolean') {
        return {
          row: null,
          id: null,
          status: 'invalid',
          reason: `Unsupported value type for ${key}.`,
        };
      }
    }
    const id = row[primaryKey];
    if (typeof id !== 'string' || id.length === 0) {
      return {
        row: null,
        id: null,
        status: 'invalid',
        reason: 'The record has no stable identifier.',
      };
    }
    if (table === 'evidence_files') {
      const problem = this.evidenceProblem(row);
      if (problem) return { row: null, id, status: 'incomplete', reason: problem };
    }
    if (!existing.has(id)) {
      return { row, id, status: 'insertable', reason: null };
    }
    const current = this.db
      .prepare(
        `SELECT * FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(primaryKey)} = ? LIMIT 1`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!current) return { row, id, status: 'insertable', reason: null };
    const keys = new Set([...Object.keys(current), ...Object.keys(row)]);
    const identical = [...keys].every(
      (key) => normalizeValue(current[key]) === normalizeValue(row[key]),
    );
    return identical
      ? { row, id, status: 'duplicate', reason: 'The record already exists with identical values.' }
      : {
          row,
          id,
          status: 'conflict',
          reason:
            'The record already exists with different values. Existing data is never overwritten.',
        };
  }

  private missingParent(
    table: string,
    row: Record<string, unknown>,
    existingIds: Map<string, Set<string>>,
    incomingIds: Map<string, Set<string>>,
  ): string | null {
    for (const key of foreignKeys(this.db, table)) {
      const value = row[key.from];
      if (value === null || value === undefined) continue;
      if (typeof value !== 'string') return `Invalid reference in ${key.from}.`;
      const parentSpec = tableSpec(key.table);
      if (!parentSpec) continue;
      const existing = existingIdsFor(this.db, parentSpec, existingIds);
      if (existing.has(value)) continue;
      if (incomingIds.get(key.table)?.has(value)) continue;
      return `Missing parent record in ${key.table} for ${key.from}.`;
    }
    return null;
  }

  private evidenceProblem(row: Record<string, unknown>): string | null {
    if (row.deleted_at_utc || row.purged_at_utc) return null;
    const relativePath = row.relative_path;
    if (
      typeof relativePath !== 'string' ||
      !isSafeRelativePath(relativePath) ||
      !relativePath.startsWith('evidence/')
    ) {
      return 'The evidence path is not safe.';
    }
    const target = join(this.dataRoot, relativePath);
    if (!existsSync(target)) {
      return 'The evidence file is missing from this installation. Use a full backup to move evidence files.';
    }
    const size = row.file_size_bytes;
    if (typeof size !== 'number' || statSync(target).size !== size) {
      return 'The evidence file size does not match the imported record.';
    }
    const sha256 = row.sha256;
    if (typeof sha256 === 'string' && sha256.length === 64 && sha256File(target) !== sha256) {
      return 'The evidence file hash does not match the imported record.';
    }
    return null;
  }

  private insertRow(table: string, row: Record<string, unknown>): void {
    const columns = Object.keys(row);
    if (columns.length === 0) return;
    const placeholders = columns.map(() => '?').join(', ');
    const statement = this.db.prepare(
      `INSERT INTO ${quoteIdentifier(table)} (${columns.map(quoteIdentifier).join(', ')})
       VALUES (${placeholders})`,
    );
    statement.run(...columns.map((column) => row[column]));
  }
}

function existingIdsFor(
  db: JournalDatabase,
  spec: { name: string; primaryKey: string },
  cache: Map<string, Set<string>>,
): Set<string> {
  const cached = cache.get(spec.name);
  if (cached) return cached;
  const rows = db
    .prepare(`SELECT ${quoteIdentifier(spec.primaryKey)} AS id FROM ${quoteIdentifier(spec.name)}`)
    .all() as Array<{ id: string }>;
  const set = new Set(rows.map((row) => row.id));
  cache.set(spec.name, set);
  return set;
}

function normalizeValue(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return `n:${value}`;
  if (typeof value === 'boolean') return `b:${value}`;
  return `s:${String(value)}`;
}

function sqliteCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '');
  }
  return '';
}
