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

export type {
  ArchivalExportPayload,
  BackupCreateResult,
  BackupEvidenceEntry,
  BackupHistoryEntry,
  BackupIssueCode,
  BackupManifest,
  BackupMissingEvidenceEntry,
  BackupValidationIssue,
  BackupValidationReport,
  CsvExportSummary,
  ExportSummary,
  FlatTradeRow,
  ImportApplyResult,
  ImportConflict,
  ImportIncompleteRecord,
  ImportPreview,
  ImportTableSummary,
  RestoreRecoveryStatus,
  RestoreScheduleResult,
  RestoreStageResult,
} from '@domain/data-management/types';

export interface BackupListResult {
  directory: string;
  entries: BackupHistoryEntry[];
  simulated?: boolean;
}

export interface BackupCopyResult {
  path: string;
  bytes: number;
  simulated?: boolean;
}

export interface ImportPickResult {
  sessionId: string;
  preview: ImportPreview;
}

export interface DataManagementBridge {
  exportJson(): Promise<ExportSummary | null>;
  exportCsv(): Promise<CsvExportSummary | null>;
  createBackup(): Promise<BackupCreateResult>;
  listBackups(): Promise<BackupListResult>;
  copyBackup(fileName: string): Promise<BackupCopyResult | null>;
  validateBackup(fileName: string): Promise<BackupValidationReport>;
  pickAndValidateBackup(): Promise<BackupValidationReport | null>;
  stageRestore(fileName: string): Promise<RestoreStageResult>;
  stageRestoreFromPath(archivePath: string): Promise<RestoreStageResult>;
  pickAndStageRestore(): Promise<RestoreStageResult | null>;
  scheduleRestore(stagingId: string): Promise<RestoreScheduleResult>;
  cancelStaging(stagingId: string): Promise<void>;
  pickAndPreviewImport(): Promise<ImportPickResult | null>;
  applyImport(sessionId: string, confirmConflicts?: boolean): Promise<ImportApplyResult>;
  cancelImport(sessionId: string): Promise<void>;
  openBackupFolder(): Promise<{ opened: boolean }>;
  recoveryStatus(): Promise<RestoreRecoveryStatus>;
}
