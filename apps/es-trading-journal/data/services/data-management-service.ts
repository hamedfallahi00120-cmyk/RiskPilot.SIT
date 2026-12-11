import { copyFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { isSafeManagedFileName } from '@domain/data-management/paths';
import { WORKSPACE_DB_FILENAME } from '@shared/constants';
import type {
  BackupCreateResult,
  BackupHistoryEntry,
  BackupValidationReport,
  CsvExportSummary,
  ExportSummary,
  ImportApplyResult,
  ImportPreview,
  RestoreRecoveryStatus,
  RestoreScheduleResult,
  RestoreStageResult,
} from '@domain/data-management/types';
import type { JournalDatabase } from '../db/connection';
import { AuditRepository } from '../repositories/audit-repository';
import { BackupService } from './backup-service';
import { DataExportService } from './data-export-service';
import { ImportService } from './import-service';
import {
  readRestoreRecoveryStatus,
  scheduleRestore as schedulePendingRestore,
} from './restore-service';
import { ServiceError } from './service-errors';

interface DataManagementServiceDeps {
  db: JournalDatabase;
  dataRoot: string;
  appVersion: string;
  schemaVersion: number;
  audit: AuditRepository;
}

export class DataManagementService {
  private readonly backups: BackupService;
  private readonly exports: DataExportService;
  private readonly imports: ImportService;
  private readonly audit: AuditRepository;
  private readonly dataRoot: string;

  constructor(deps: DataManagementServiceDeps) {
    this.dataRoot = deps.dataRoot;
    this.audit = deps.audit;
    this.backups = new BackupService({
      db: deps.db,
      dataRoot: deps.dataRoot,
      appVersion: deps.appVersion,
      schemaVersion: deps.schemaVersion,
    });
    this.exports = new DataExportService(deps.db, deps.appVersion, deps.schemaVersion);
    this.imports = new ImportService(deps.db, deps.schemaVersion, deps.audit, deps.dataRoot);
  }

  backupsDirectory(): string {
    return this.backups.backupsDirectory();
  }

  exportJson(destinationPath: string): ExportSummary {
    assertSafeDestination(this.dataRoot, destinationPath);
    const summary = this.exports.exportJson(destinationPath);
    this.audit.record({
      action: 'data.export.json',
      entityType: 'data_export',
      details: {
        bytes: summary.bytes,
        contentSha256: summary.contentSha256,
        recordCounts: summary.recordCounts,
        demoDataIncluded: summary.demoDataIncluded,
      },
    });
    return summary;
  }

  exportCsv(destinationPath: string): CsvExportSummary {
    assertSafeDestination(this.dataRoot, destinationPath);
    const summary = this.exports.exportCsv(destinationPath);
    this.audit.record({
      action: 'data.export.csv',
      entityType: 'data_export',
      details: { bytes: summary.bytes, rows: summary.rows, columns: summary.columns.length },
    });
    return summary;
  }

  createBackup(): BackupCreateResult {
    const result = this.backups.createManagedBackup();
    this.audit.record({
      action: 'data.backup.create',
      entityType: 'data_backup',
      details: {
        fileName: result.fileName,
        bytes: result.bytes,
        sha256: result.sha256,
        schemaVersion: result.manifest.dbSchemaVersion,
        fileCount: result.manifest.fileCount,
        evidenceCount: result.manifest.evidence.length,
        missingEvidence: result.manifest.missingEvidence.length,
      },
    });
    return result;
  }

  listBackups(): { directory: string; entries: BackupHistoryEntry[] } {
    return this.backups.listBackups();
  }

  copyBackup(fileName: string, destinationPath: string): { path: string; bytes: number } {
    if (!isSafeManagedFileName(fileName)) {
      throw new ServiceError('INVALID_PATH', 'The backup file name is not safe.');
    }
    assertSafeDestination(this.dataRoot, destinationPath);
    const source = join(this.backups.backupsDirectory(), fileName);
    let size: number;
    try {
      size = statSync(source).size;
      copyFileSync(source, destinationPath);
    } catch {
      throw new ServiceError('NOT_FOUND', 'The backup file could not be copied.');
    }
    this.audit.record({
      action: 'data.backup.copy',
      entityType: 'data_backup',
      details: { fileName, bytes: size },
    });
    return { path: destinationPath, bytes: size };
  }

  validateManagedBackup(fileName: string): BackupValidationReport {
    return this.backups.validateManagedBackup(fileName);
  }

  stageManagedRestore(fileName: string): RestoreStageResult {
    if (!isSafeManagedFileName(fileName)) {
      throw new ServiceError('INVALID_PATH', 'The backup file name is not safe.');
    }
    const path = join(this.backups.backupsDirectory(), fileName);
    const result = this.backups.stageRestore(path);
    this.audit.record({
      action: 'data.restore.stage',
      entityType: 'data_backup',
      details: {
        fileName,
        stagingId: result.stagingId,
        canRestore: result.report.canRestore,
        issues: result.report.issues.length,
      },
    });
    return result;
  }

  stageRestoreFromPath(archivePath: string): RestoreStageResult {
    const result = this.backups.stageRestore(archivePath);
    this.audit.record({
      action: 'data.restore.stage',
      entityType: 'data_backup',
      details: { stagingId: result.stagingId, canRestore: result.report.canRestore },
    });
    return result;
  }

  validateArchive(archivePath: string): BackupValidationReport {
    return this.backups.validateArchive(archivePath);
  }

  scheduleRestore(stagingId: string): RestoreScheduleResult {
    const result = schedulePendingRestore(this.backups, stagingId, true, this.dataRoot);
    this.audit.record({
      action: 'data.restore.schedule',
      entityType: 'data_backup',
      details: {
        stagingId,
        safetyBackupFileName: result.safetyBackupFileName,
        requestedAtUtc: result.requestedAtUtc,
      },
    });
    return result;
  }

  discardStaging(stagingId: string): void {
    this.backups.discardStaging(stagingId);
  }

  previewImport(filePath: string): ImportPreview {
    return this.imports.previewFromFile(filePath);
  }

  applyImport(
    filePath: string,
    confirmConflicts: boolean,
    expectedSha256?: string,
  ): ImportApplyResult {
    return this.imports.applyFromFile(filePath, confirmConflicts, expectedSha256);
  }

  recoveryStatus(): RestoreRecoveryStatus {
    return readRestoreRecoveryStatus(this.dataRoot);
  }
}

function assertSafeDestination(dataRoot: string, destinationPath: string): void {
  const base = resolve(dataRoot);
  const target = resolve(destinationPath);
  const normalize = (value: string) => (process.platform === 'win32' ? value.toLowerCase() : value);
  const targetKey = normalize(target);
  const protectedPaths = [
    join(base, 'journal.db'),
    join(base, 'journal.db-wal'),
    join(base, 'journal.db-shm'),
    join(base, WORKSPACE_DB_FILENAME),
    join(base, `${WORKSPACE_DB_FILENAME}-wal`),
    join(base, `${WORKSPACE_DB_FILENAME}-shm`),
    join(base, `${WORKSPACE_DB_FILENAME}-journal`),
    join(base, 'evidence'),
    join(base, 'backups'),
    join(base, 'restore'),
    join(base, 'tmp'),
  ];
  if (
    protectedPaths.some((protectedPath) => {
      const key = normalize(protectedPath);
      return targetKey === key || targetKey.startsWith(`${key}${sep}`);
    })
  ) {
    throw new ServiceError(
      'INVALID_PATH',
      'Choose a destination outside the managed database, evidence, backup, restore, and temporary folders.',
    );
  }
}
