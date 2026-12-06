import {
  BACKUP_DATABASE_ENTRY,
  BACKUP_FORMAT,
  DATA_FORMAT_VERSION,
  type BackupHistoryEntry,
  type BackupManifest,
  type BackupValidationReport,
  type ImportPreview,
} from '@domain/data-management/types';
import { uuidv7 } from '@domain/trading/uuid';
import { APP_VERSION, EXPORT_VERSION, METRIC_DEFINITION_VERSION } from '@shared/constants';
import type { DataManagementBridge } from '@shared/data-management-types';

const PREVIEW_DIRECTORY = 'preview://in-memory-backups (not persisted)';

function fakeManifest(createdAtUtc: string): BackupManifest {
  return {
    format: BACKUP_FORMAT,
    formatVersion: DATA_FORMAT_VERSION,
    appVersion: APP_VERSION,
    dbSchemaVersion: 4,
    exportVersion: EXPORT_VERSION,
    metricDefinitionVersion: METRIC_DEFINITION_VERSION,
    createdAtUtc,
    generator: 'ES Trading Journal preview',
    database: {
      path: BACKUP_DATABASE_ENTRY,
      bytes: 0,
      sha256: '0'.repeat(64),
    },
    evidence: [],
    missingEvidence: [],
    tables: [],
    recordCounts: {},
    fileCount: 1,
    totalBytes: 0,
  };
}

function fakeReport(canRestore = true): BackupValidationReport {
  return {
    archivePath: 'preview://backup',
    archiveBytes: 0,
    archiveSha256: null,
    formatVersion: DATA_FORMAT_VERSION,
    appVersion: APP_VERSION,
    dbSchemaVersion: 4,
    currentSchemaVersion: 4,
    createdAtUtc: new Date().toISOString(),
    compatible: canRestore,
    canRestore,
    migrationsPending: false,
    databaseBytes: 0,
    evidenceCount: 0,
    missingEvidenceCount: 0,
    issues: canRestore
      ? []
      : [
          {
            code: 'MANIFEST_INVALID',
            severity: 'error',
            message: 'Preview backups cannot be restored.',
          },
        ],
    inspectedAtUtc: new Date().toISOString(),
  };
}

function fakePreview(): ImportPreview {
  return {
    fileName: 'preview-export.json',
    fileSha256: '0'.repeat(64),
    formatVersion: DATA_FORMAT_VERSION,
    appVersion: APP_VERSION,
    dbSchemaVersion: 4,
    createdAtUtc: new Date().toISOString(),
    tables: [
      {
        table: 'positions',
        total: 3,
        insertable: 3,
        duplicate: 0,
        conflict: 0,
        incomplete: 0,
        invalid: 0,
      },
    ],
    totals: { rows: 3, insertable: 3, duplicate: 0, conflict: 0, incomplete: 0, invalid: 0 },
    conflicts: [],
    incomplete: [],
    requiresConflictConfirmation: false,
    canApply: true,
  };
}

export function createPreviewDataManagement(): DataManagementBridge {
  const history: BackupHistoryEntry[] = [];

  return {
    exportJson: async () => ({
      path: 'preview://es-journal-export.json',
      formatVersion: DATA_FORMAT_VERSION,
      bytes: 0,
      contentSha256: '0'.repeat(64),
      recordCounts: {},
      demoDataIncluded: false,
      createdAtUtc: new Date().toISOString(),
    }),
    exportCsv: async () => ({
      path: 'preview://es-journal-trades.csv',
      bytes: 0,
      rows: 0,
      columns: [],
      createdAtUtc: new Date().toISOString(),
    }),
    createBackup: async () => {
      const createdAtUtc = new Date().toISOString();
      const fileName = `preview-backup-${history.length + 1}.esjournal-backup.tar.gz`;
      history.unshift({
        fileName,
        bytes: 0,
        createdAtUtc,
        appVersion: APP_VERSION,
        dbSchemaVersion: 4,
        formatVersion: DATA_FORMAT_VERSION,
        status: 'ok',
        issue: null,
      });
      return {
        fileName,
        bytes: 0,
        sha256: '0'.repeat(64),
        createdAtUtc,
        manifest: fakeManifest(createdAtUtc),
      };
    },
    listBackups: async () => ({ directory: PREVIEW_DIRECTORY, entries: [...history] }),
    copyBackup: async (fileName) => ({ path: `preview://${fileName}`, bytes: 0 }),
    validateBackup: async () => fakeReport(),
    pickAndValidateBackup: async () => fakeReport(),
    stageRestore: async () => ({
      stagingId: uuidv7(),
      stagedAtUtc: new Date().toISOString(),
      report: fakeReport(),
    }),
    stageRestoreFromPath: async () => ({
      stagingId: uuidv7(),
      stagedAtUtc: new Date().toISOString(),
      report: fakeReport(),
    }),
    pickAndStageRestore: async () => ({
      stagingId: uuidv7(),
      stagedAtUtc: new Date().toISOString(),
      report: fakeReport(),
    }),
    scheduleRestore: async (stagingId) => ({
      scheduled: true,
      stagingId,
      safetyBackupFileName: 'preview-safety-backup.esjournal-backup.tar.gz',
      safetyBackupPath: 'preview://preview-safety-backup.esjournal-backup.tar.gz',
      requestedAtUtc: new Date().toISOString(),
    }),
    cancelStaging: async () => undefined,
    pickAndPreviewImport: async () => ({ sessionId: uuidv7(), preview: fakePreview() }),
    applyImport: async () => ({
      fileName: 'preview-export.json',
      appliedAtUtc: new Date().toISOString(),
      inserted: 3,
      skippedDuplicate: 0,
      skippedConflict: 0,
      skippedIncomplete: 0,
      skippedInvalid: 0,
      tables: fakePreview().tables,
      conflicts: [],
      incomplete: [],
    }),
    cancelImport: async () => undefined,
    openBackupFolder: async () => ({ opened: false }),
    recoveryStatus: async () => ({ lastResult: null, pending: false }),
  };
}
