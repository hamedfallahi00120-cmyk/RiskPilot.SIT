import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import {
  MAX_EVIDENCE_BYTES,
  detectImageMimeType,
  extensionForMimeType,
  isSafeRelativePath,
  slugifyFilename,
} from '@domain/evidence/files';
import { EVIDENCE_DIRECTORY } from '@shared/constants';
import {
  evidenceAttachMetaSchema,
  evidenceListQuerySchema,
  type EvidenceAttachMetaPayload,
} from '@shared/review-schemas';
import type {
  EvidenceAttachResult,
  EvidenceList,
  EvidencePreview,
  EvidenceRecord,
} from '@shared/review-types';
import { formatZodIssues, uuidSchema } from '@shared/trade-schemas';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';
import type { AuditRepository } from '../repositories/audit-repository';
import type { EvidenceRepository } from '../repositories/evidence-repository';
import type { TradeRepository } from '../repositories/trade-repository';
import { ServiceError } from './service-errors';

export interface EvidenceServiceDeps {
  db: JournalDatabase;
  evidence: EvidenceRepository;
  trades: TradeRepository;
  audit: AuditRepository;
  dataRoot: string;
}

function parseMeta(input: unknown): EvidenceAttachMetaPayload {
  const parsed = evidenceAttachMetaSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The evidence details are invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function parseId(id: unknown): string {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    throw new ServiceError('VALIDATION_FAILED', 'The evidence identifier is invalid.');
  }
  return parsed.data;
}

export class EvidenceService {
  constructor(private readonly deps: EvidenceServiceDeps) {}

  list(query: unknown): EvidenceList {
    const parsed = evidenceListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The evidence filter is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const detail = this.deps.trades.getTradeDetail(parsed.data.positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    const records = this.deps.evidence
      .listForPosition(parsed.data.positionId, parsed.data.includeArchived ?? false)
      .map((record) => this.inspect(record));
    return {
      positionId: parsed.data.positionId,
      records,
      counts: this.deps.evidence.countByType(parsed.data.positionId),
    };
  }

  attachMany(metaInput: unknown, sourcePaths: readonly string[]): EvidenceAttachResult {
    const meta = parseMeta(metaInput);
    this.assertPosition(meta.positionId);
    const attached: EvidenceRecord[] = [];
    const skipped: Array<{ filename: string; reason: string }> = [];
    for (const sourcePath of sourcePaths) {
      try {
        attached.push(this.attachOne(meta, sourcePath));
      } catch (error) {
        const reason =
          error instanceof ServiceError ? error.message : 'The file could not be attached.';
        skipped.push({ filename: sourcePath.split(/[\\/]/).pop() ?? sourcePath, reason });
      }
    }
    return { attached, skipped };
  }

  attachOne(meta: EvidenceAttachMetaPayload, sourcePath: string): EvidenceRecord {
    const detail = this.assertPosition(meta.positionId);
    const source = resolve(sourcePath);
    let sourceStat;
    try {
      sourceStat = statSync(source);
    } catch {
      throw new ServiceError('NOT_FOUND', 'The selected file could not be read.');
    }
    if (!sourceStat.isFile()) {
      throw new ServiceError('VALIDATION_FAILED', 'The selected path is not a file.');
    }
    if (sourceStat.size <= 0) {
      throw new ServiceError('VALIDATION_FAILED', 'The selected file is empty.');
    }
    if (sourceStat.size > MAX_EVIDENCE_BYTES) {
      throw new ServiceError(
        'EVIDENCE_TOO_LARGE',
        'The selected image is larger than the 20 MB evidence limit.',
      );
    }
    const bytes = readFileSync(source);
    const mimeType = detectImageMimeType(bytes);
    if (!mimeType) {
      throw new ServiceError(
        'UNSUPPORTED_EVIDENCE_TYPE',
        'Only PNG, JPEG, and WebP images are supported.',
      );
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const duplicate = this.deps.evidence.findActiveByHash(meta.positionId, sha256);
    if (duplicate && !meta.allowDuplicate) {
      throw new ServiceError(
        'DUPLICATE_EVIDENCE',
        'This image is already attached to this trade.',
        { sourcePath: 'This image is already attached to this trade.' },
      );
    }

    const evidenceId = uuidv7();
    const originalFilename = source.split(/[\\/]/).pop() ?? 'evidence';
    const extension = extensionForMimeType(mimeType);
    const year = detail.tradingDate.slice(0, 4);
    const folder = `${detail.tradingDate}_${detail.id.slice(0, 8)}`;
    const relativePath = [
      EVIDENCE_DIRECTORY,
      year,
      folder,
      `${evidenceId}-${slugifyFilename(originalFilename)}.${extension}`,
    ].join('/');
    if (!isSafeRelativePath(relativePath)) {
      throw new ServiceError('INVALID_PATH', 'The evidence path could not be generated safely.');
    }
    const target = this.absolutePath(relativePath);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      copyFileSync(source, temporary);
      try {
        chmodSync(temporary, 0o600);
      } catch {
        // Windows ACLs do not use POSIX modes.
      }
      renameSync(temporary, target);
    } catch {
      rmSync(temporary, { force: true });
      throw new ServiceError(
        'EVIDENCE_WRITE_FAILED',
        'The image could not be copied into managed local storage.',
      );
    }

    try {
      const record = this.deps.evidence.insert({
        id: evidenceId,
        setupId: detail.setupId,
        positionId: detail.id,
        tradeReviewId: detail.review?.id ?? null,
        evidenceType: meta.evidenceType,
        originalFilename,
        relativePath,
        mimeType,
        fileSizeBytes: bytes.byteLength,
        sha256,
        capturedAtUtc: meta.capturedAtUtc,
        notes: meta.notes,
      });
      this.deps.audit.record({
        action: 'evidence.attach',
        entityType: 'evidence_file',
        entityId: record.id,
        details: {
          positionId: detail.id,
          evidenceType: meta.evidenceType,
          relativePath,
          sha256,
          bytes: bytes.byteLength,
        },
      });
      return { ...record, integrity: 'ok' };
    } catch (error) {
      rmSync(target, { force: true });
      if (error instanceof ServiceError) throw error;
      throw new ServiceError('DATABASE_ERROR', 'The evidence metadata could not be saved.');
    }
  }

  preview(id: unknown): EvidencePreview {
    const record = this.requireRecord(parseId(id));
    if (record.status === 'purged') {
      throw new ServiceError('EVIDENCE_MISSING', 'This evidence file was permanently removed.');
    }
    const target = this.absolutePath(record.relativePath);
    if (!existsSync(target)) {
      throw new ServiceError(
        'EVIDENCE_MISSING',
        'The evidence file is missing from managed local storage.',
      );
    }
    const bytes = readFileSync(target);
    const mimeType = detectImageMimeType(bytes);
    if (!mimeType) {
      throw new ServiceError(
        'UNSUPPORTED_EVIDENCE_TYPE',
        'The evidence file is not a valid image.',
      );
    }
    return { id: record.id, mimeType, base64: bytes.toString('base64') };
  }

  archive(id: unknown): EvidenceRecord {
    const record = this.requireRecord(parseId(id));
    if (record.status === 'purged') {
      throw new ServiceError('EVIDENCE_MISSING', 'This evidence file was permanently removed.');
    }
    const transaction = this.deps.db.transaction(() => {
      this.deps.evidence.archive(record.id);
      this.deps.audit.record({
        action: 'evidence.archive',
        entityType: 'evidence_file',
        entityId: record.id,
        details: { relativePath: record.relativePath, fileRetained: true },
      });
    });
    transaction();
    return this.inspect(this.requireRecord(record.id));
  }

  restore(id: unknown): EvidenceRecord {
    const record = this.requireRecord(parseId(id));
    if (record.status === 'purged') {
      throw new ServiceError('EVIDENCE_MISSING', 'This evidence file was permanently removed.');
    }
    const transaction = this.deps.db.transaction(() => {
      this.deps.evidence.restore(record.id);
      this.deps.audit.record({
        action: 'evidence.restore',
        entityType: 'evidence_file',
        entityId: record.id,
        details: { relativePath: record.relativePath },
      });
    });
    transaction();
    return this.inspect(this.requireRecord(record.id));
  }

  purge(id: unknown): EvidenceRecord {
    const record = this.requireRecord(parseId(id));
    if (record.status === 'purged') return record;
    const target = this.absolutePath(record.relativePath);
    let fileRemoved = false;
    if (existsSync(target)) {
      try {
        rmSync(target);
        fileRemoved = true;
      } catch {
        throw new ServiceError(
          'EVIDENCE_DELETE_FAILED',
          'The evidence file could not be removed. The record was kept.',
        );
      }
    }
    const transaction = this.deps.db.transaction(() => {
      this.deps.evidence.markPurged(record.id);
      this.deps.audit.record({
        action: 'evidence.purge',
        entityType: 'evidence_file',
        entityId: record.id,
        details: { relativePath: record.relativePath, fileRemoved },
      });
    });
    transaction();
    return this.requireRecord(record.id);
  }

  check(id: unknown): EvidenceRecord {
    const record = this.requireRecord(parseId(id));
    if (record.status === 'purged') return record;
    const target = this.absolutePath(record.relativePath);
    if (!existsSync(target)) return { ...record, integrity: 'missing' };
    const stat = statSync(target);
    if (stat.size !== record.fileSizeBytes) return { ...record, integrity: 'size_mismatch' };
    if (!record.sha256) return { ...record, integrity: 'not_checked' };
    const digest = createHash('sha256').update(readFileSync(target)).digest('hex');
    return {
      ...record,
      integrity: digest === record.sha256 ? 'ok' : 'hash_mismatch',
    };
  }

  purgeDemoEvidence(): { removed: number; failed: number } {
    let removed = 0;
    let failed = 0;
    for (const record of this.deps.evidence.listDemoEvidence()) {
      const target = this.absolutePath(record.relativePath);
      try {
        if (existsSync(target)) rmSync(target);
        this.deps.evidence.deleteById(record.id);
        removed += 1;
      } catch {
        failed += 1;
      }
    }
    if (removed > 0 || failed > 0) {
      this.deps.audit.record({
        action: 'evidence.purge.demo',
        entityType: 'demo_dataset',
        details: { removed, failed },
      });
    }
    return { removed, failed };
  }

  private assertPosition(positionId: string) {
    const detail = this.deps.trades.getTradeDetail(positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    if (this.deps.trades.isArchived(positionId)) {
      throw new ServiceError(
        'POSITION_ARCHIVED',
        'Restore this archived trade before attaching evidence.',
      );
    }
    return detail;
  }

  private requireRecord(id: string): EvidenceRecord {
    const record = this.deps.evidence.get(id);
    if (!record) throw new ServiceError('NOT_FOUND', 'The evidence record was not found.');
    return record;
  }

  private inspect(record: EvidenceRecord): EvidenceRecord {
    if (record.status === 'purged') return { ...record, integrity: 'not_checked' };
    const target = this.absolutePath(record.relativePath);
    if (!existsSync(target)) return { ...record, integrity: 'missing' };
    const stat = statSync(target);
    if (stat.size !== record.fileSizeBytes) return { ...record, integrity: 'size_mismatch' };
    return { ...record, integrity: 'ok' };
  }

  private absolutePath(relativePath: string): string {
    if (!isSafeRelativePath(relativePath)) {
      throw new ServiceError('INVALID_PATH', 'The stored evidence path is not safe.');
    }
    const root = resolve(join(this.deps.dataRoot, EVIDENCE_DIRECTORY));
    const target = resolve(join(this.deps.dataRoot, relativePath));
    if (!target.startsWith(`${root}${sep}`)) {
      throw new ServiceError('INVALID_PATH', 'The stored evidence path escapes managed storage.');
    }
    return target;
  }
}
