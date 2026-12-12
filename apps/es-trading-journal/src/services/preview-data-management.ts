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
import {
  APP_VERSION,
  DB_SCHEMA_VERSION,
  EXPORT_VERSION,
  METRIC_DEFINITION_VERSION,
} from '@shared/constants';
import type { DataManagementBridge } from '@shared/data-management-types';

const PREVIEW_DIRECTORY = 'preview://in-memory-backups (not persisted)';

// Deliberately not a 64-character hex digest so a simulated result can never
// be mistaken for a real SHA-256 integrity hash.
export const PREVIEW_SIMULATED_HASH = 'preview-simulation-no-integrity-hash';
export const PREVIEW_SIMULATED_RESTORE_ISSUE =
  'Preview backups are simulated and cannot be restored.';

function fakeManifest(createdAtUtc: string): BackupManifest {
  return {
    format: BACKUP_FORMAT,
    formatVersion: DATA_FORMAT_VERSION,
    appVersion: APP_VERSION,
    dbSchemaVersion: DB_SCHEMA_VERSION,
    exportVersion: EXPORT_VERSION,
    metricDefinitionVersion: METRIC_DEFINITION_VERSION,
    createdAtUtc,
    generator: 'ES Trading Journal preview (simulation)',
    database: {
      path: BACKUP_DATABASE_ENTRY,
      bytes: 0,
      sha256: PREVIEW_SIMULATED_HASH,
    },
    evidence: [],
    missingEvidence: [],
    tables: [],
    recordCounts: {},
    fileCount: 0,
    totalBytes: 0,
  };
}

function fakeReport(): BackupValidationReport {
  return {
    archivePath: 'preview://backup (simulation)',
    archiveBytes: 0,
    archiveSha256: null,
    formatVersion: DATA_FORMAT_VERSION,
    appVersion: APP_VERSION,
    dbSchemaVersion: DB_SCHEMA_VERSION,
    currentSchemaVersion: DB_SCHEMA_VERSION,
    createdAtUtc: new Date().toISOString(),
    compatible: false,
    canRestore: false,
    migrationsPending: false,
    databaseBytes: null,
    evidenceCount: 0,
    missingEvidenceCount: 0,
    account: null,
    issues: [
      {
        code: 'MANIFEST_INVALID',
        severity: 'error',
        message: PREVIEW_SIMULATED_RESTORE_ISSUE,
      },
    ],
    inspectedAtUtc: new Date().toISOString(),
    simulated: true,
  };
}

function fakePreview(): ImportPreview {
  return {
    fileName: 'preview-export.json (simulation)',
    fileSha256: PREVIEW_SIMULATED_HASH,
    formatVersion: DATA_FORMAT_VERSION,
    appVersion: APP_VERSION,
    dbSchemaVersion: DB_SCHEMA_VERSION,
    createdAtUtc: new Date().toISOString(),
    tables: [],
    totals: { rows: 0, insertable: 0, duplicate: 0, conflict: 0, incomplete: 0, invalid: 0 },
    conflicts: [],
    incomplete: [],
    requiresConflictConfirmation: false,
    canApply: false,
    simulated: true,
  };
}

export function createPreviewDataManagement(): DataManagementBridge {
  const history: BackupHistoryEntry[] = [];

  return {
    exportJson: async () => ({
      path: 'preview://es-journal-export.json (simulation)',
      formatVersion: DATA_FORMAT_VERSION,
      bytes: 0,
      contentSha256: PREVIEW_SIMULATED_HASH,
      recordCounts: {},
      demoDataIncluded: false,
      createdAtUtc: new Date().toISOString(),
      simulated: true,
    }),
    exportCsv: async () => ({
      path: 'preview://es-journal-trades.csv (simulation)',
      bytes: 0,
      rows: 0,
      columns: [],
      createdAtUtc: new Date().toISOString(),
      simulated: true,
    }),
    createBackup: async () => {
      const createdAtUtc = new Date().toISOString();
      const fileName = `preview-backup-${history.length + 1}.esjournal-backup.tar.gz`;
      history.unshift({
        fileName,
        bytes: 0,
        createdAtUtc,
        appVersion: APP_VERSION,
        dbSchemaVersion: DB_SCHEMA_VERSION,
        formatVersion: DATA_FORMAT_VERSION,
        status: 'simulated',
        issue: 'Preview simulation: no archive was written.',
        simulated: true,
      });
      return {
        fileName,
        bytes: 0,
        sha256: PREVIEW_SIMULATED_HASH,
        createdAtUtc,
        manifest: fakeManifest(createdAtUtc),
        simulated: true,
      };
    },
    listBackups: async () => ({
      directory: PREVIEW_DIRECTORY,
      entries: [...history],
      simulated: true,
    }),
    copyBackup: async (fileName) => ({
      path: `preview://${fileName} (simulation)`,
      bytes: 0,
      simulated: true,
    }),
    validateBackup: async () => fakeReport(),
    pickAndValidateBackup: async () => fakeReport(),
    stageRestore: async () => ({
      stagingId: uuidv7(),
      stagedAtUtc: new Date().toISOString(),
      report: fakeReport(),
      simulated: true,
    }),
    stageRestoreFromPath: async () => ({
      stagingId: uuidv7(),
      stagedAtUtc: new Date().toISOString(),
      report: fakeReport(),
      simulated: true,
    }),
    pickAndStageRestore: async () => ({
      stagingId: uuidv7(),
      stagedAtUtc: new Date().toISOString(),
      report: fakeReport(),
      simulated: true,
    }),
    scheduleRestore: async (stagingId) => ({
      scheduled: true,
      stagingId,
      safetyBackupFileName: 'preview-safety-backup.esjournal-backup.tar.gz',
      safetyBackupPath: 'preview://preview-safety-backup.esjournal-backup.tar.gz (simulation)',
      requestedAtUtc: new Date().toISOString(),
      simulated: true,
    }),
    cancelStaging: async () => undefined,
    pickAndPreviewImport: async () => ({
      sessionId: uuidv7(),
      preview: fakePreview(),
    }),
    applyImport: async () => ({
      fileName: 'preview-export.json (simulation)',
      appliedAtUtc: new Date().toISOString(),
      inserted: 0,
      skippedDuplicate: 0,
      skippedConflict: 0,
      skippedIncomplete: 0,
      skippedInvalid: 0,
      tables: [],
      conflicts: [],
      incomplete: [],
      simulated: true,
    }),
    cancelImport: async () => undefined,
    openBackupFolder: async () => ({ opened: false }),
    recoveryStatus: async () => ({ lastResult: null, pending: false }),
  };
}
