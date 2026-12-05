import type { EvidenceType } from '@domain/review/types';
import type { EvidenceRecord, EvidenceTypeCounts } from '@shared/review-types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

interface EvidenceRow {
  id: string;
  setup_id: string;
  position_id: string;
  trade_review_id: string | null;
  evidence_type: EvidenceType;
  original_filename: string;
  relative_path: string;
  mime_type: string;
  file_size_bytes: number;
  sha256: string | null;
  captured_at_utc: string | null;
  notes: string | null;
  archived_at_utc: string | null;
  purged_at_utc: string | null;
  deleted_at_utc: string | null;
  created_at_utc: string;
}

const COLUMNS = `
  id, setup_id, position_id, trade_review_id, evidence_type, original_filename,
  relative_path, mime_type, file_size_bytes, sha256, captured_at_utc, notes,
  archived_at_utc, purged_at_utc, deleted_at_utc, created_at_utc
`;

function mapRow(row: EvidenceRow): EvidenceRecord {
  const status =
    row.purged_at_utc !== null
      ? 'purged'
      : row.archived_at_utc !== null || row.deleted_at_utc !== null
        ? 'archived'
        : 'active';
  return {
    id: row.id,
    setupId: row.setup_id,
    positionId: row.position_id,
    tradeReviewId: row.trade_review_id,
    evidenceType: row.evidence_type,
    originalFilename: row.original_filename,
    relativePath: row.relative_path,
    mimeType: row.mime_type,
    fileSizeBytes: row.file_size_bytes,
    sha256: row.sha256,
    capturedAtUtc: row.captured_at_utc,
    notes: row.notes,
    status,
    integrity: 'not_checked',
    createdAtUtc: row.created_at_utc,
    archivedAtUtc: row.archived_at_utc,
    purgedAtUtc: row.purged_at_utc,
  };
}

export interface EvidenceInsert {
  id?: string;
  setupId: string;
  positionId: string;
  tradeReviewId?: string | null;
  evidenceType: EvidenceType;
  originalFilename: string;
  relativePath: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256: string;
  capturedAtUtc: string | null;
  notes: string | null;
}

export class EvidenceRepository {
  constructor(private readonly db: JournalDatabase) {}

  insert(input: EvidenceInsert): EvidenceRecord {
    const id = input.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO evidence_files
          (id, setup_id, position_id, trade_review_id, evidence_type, original_filename,
           relative_path, mime_type, file_size_bytes, sha256, captured_at_utc, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.setupId,
        input.positionId,
        input.tradeReviewId ?? null,
        input.evidenceType,
        input.originalFilename,
        input.relativePath,
        input.mimeType,
        input.fileSizeBytes,
        input.sha256,
        input.capturedAtUtc,
        input.notes,
      );
    const record = this.get(id);
    if (!record) throw new Error('The evidence record could not be read after insert.');
    return record;
  }

  get(id: string): EvidenceRecord | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM evidence_files WHERE id = ?`)
      .get(id) as EvidenceRow | undefined;
    return row ? mapRow(row) : null;
  }

  listForPosition(positionId: string, includeArchived = false): EvidenceRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM evidence_files
         WHERE position_id = ? AND purged_at_utc IS NULL
           ${includeArchived ? '' : 'AND deleted_at_utc IS NULL'}
         ORDER BY created_at_utc ASC`,
      )
      .all(positionId) as EvidenceRow[];
    return rows.map(mapRow);
  }

  findActiveByHash(positionId: string, sha256: string): EvidenceRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM evidence_files
         WHERE position_id = ? AND sha256 = ? AND deleted_at_utc IS NULL
         LIMIT 1`,
      )
      .get(positionId, sha256) as EvidenceRow | undefined;
    return row ? mapRow(row) : null;
  }

  archive(id: string): void {
    this.db
      .prepare(
        `UPDATE evidence_files SET archived_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND purged_at_utc IS NULL`,
      )
      .run(id);
  }

  restore(id: string): void {
    this.db
      .prepare(
        `UPDATE evidence_files SET archived_at_utc = NULL, deleted_at_utc = NULL,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND purged_at_utc IS NULL`,
      )
      .run(id);
  }

  markPurged(id: string): void {
    this.db
      .prepare(
        `UPDATE evidence_files SET purged_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(id);
  }

  countByType(positionId: string): EvidenceTypeCounts {
    const rows = this.db
      .prepare(
        `SELECT evidence_type, COUNT(*) AS count FROM evidence_files
         WHERE position_id = ? AND deleted_at_utc IS NULL
         GROUP BY evidence_type`,
      )
      .all(positionId) as Array<{ evidence_type: EvidenceType; count: number }>;
    const counts = {
      chart_context: 0,
      footprint_before: 0,
      footprint_entry: 0,
      dom_snapshot: 0,
      mbo_snapshot: 0,
      smart_tape: 0,
      big_trades: 0,
      trade_management: 0,
      post_trade_chart: 0,
      other: 0,
    } satisfies EvidenceTypeCounts;
    for (const row of rows) counts[row.evidence_type] = row.count;
    return counts;
  }

  listDemoEvidence(): EvidenceRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS.split(',').map((column) => `e.${column.trim()}`).join(', ')}
         FROM evidence_files e
         JOIN positions p ON p.id = e.position_id
         WHERE p.is_demo = 1 OR e.setup_id IN (SELECT id FROM setups WHERE is_demo = 1)`,
      )
      .all() as EvidenceRow[];
    return rows.map(mapRow);
  }

  deleteById(id: string): void {
    this.db.prepare('DELETE FROM evidence_files WHERE id = ?').run(id);
  }
}
