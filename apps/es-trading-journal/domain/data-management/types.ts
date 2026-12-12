export const ARCHIVAL_EXPORT_FORMAT = 'es-trading-journal-export';
export const BACKUP_FORMAT = 'es-trading-journal-backup';
export const DATA_FORMAT_VERSION = '1.0';
export const BACKUP_ARCHIVE_EXTENSION = '.esjournal-backup.tar.gz';
export const BACKUP_MANIFEST_ENTRY = 'manifest.json';
export const BACKUP_DATABASE_ENTRY = 'database/journal.db';
export const BACKUP_EVIDENCE_PREFIX = 'evidence/';

export type BackupIssueSeverity = 'error' | 'warning';

export type BackupIssueCode =
  | 'ARCHIVE_UNREADABLE'
  | 'ARCHIVE_TOO_LARGE'
  | 'ARCHIVE_ENTRY_UNSAFE'
  | 'ARCHIVE_ENTRY_DUPLICATE'
  | 'ARCHIVE_EXTRA_ENTRY'
  | 'MANIFEST_MISSING'
  | 'MANIFEST_INVALID'
  | 'FORMAT_UNSUPPORTED'
  | 'SCHEMA_TOO_NEW'
  | 'SCHEMA_MANIFEST_MISMATCH'
  | 'DATABASE_MISSING'
  | 'DATABASE_SIZE_MISMATCH'
  | 'DATABASE_HASH_MISMATCH'
  | 'DATABASE_INTEGRITY_FAILED'
  | 'EVIDENCE_MISSING_IN_ARCHIVE'
  | 'EVIDENCE_SIZE_MISMATCH'
  | 'EVIDENCE_HASH_MISMATCH'
  | 'EVIDENCE_ROW_MISSING_FILE'
  | 'EVIDENCE_FILE_MISSING_AT_BACKUP'
  | 'DISK_SPACE_INSUFFICIENT'
  | 'STAGING_MISSING'
  | 'RESTORE_NOT_CONFIRMED'
  | 'RESTORE_ALREADY_PENDING'
  | 'IMPORT_FILE_INVALID'
  | 'IMPORT_FORMAT_UNSUPPORTED'
  | 'IMPORT_SECRET_DETECTED'
  | 'EXPORT_SECRET_DETECTED'
  | 'RECOVERY_INCOMPLETE'
  | 'ACCOUNT_IDENTITY_MISSING'
  | 'ACCOUNT_IDENTITY_MISMATCH'
  | 'ACCOUNT_DB_UUID_MISMATCH'
  | 'ACCOUNT_FINGERPRINT_MISMATCH'
  | 'ACCOUNT_CATALOGUE_REVISION_MISMATCH'
  | 'ACCOUNT_EVIDENCE_ROOT_SHARED';

export interface BackupValidationIssue {
  code: BackupIssueCode;
  severity: BackupIssueSeverity;
  message: string;
  path?: string;
}

export interface BackupEvidenceEntry {
  evidenceId: string;
  relativePath: string;
  archivePath: string;
  bytes: number;
  sha256: string;
  mimeType: string;
}

export interface BackupMissingEvidenceEntry {
  evidenceId: string;
  relativePath: string;
  reason: 'file_missing';
}

export interface BackupAccountIdentity {
  /** Stable UUID of the account database file. */
  accountDbUuid: string;
  accountId: string;
  /** Opaque MT5 fingerprint exactly as stored; never interpreted or normalised. */
  accountFingerprint: string;
  catalogueRevision: number;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: string;
  appVersion: string;
  dbSchemaVersion: number;
  exportVersion: string;
  metricDefinitionVersion: string;
  createdAtUtc: string;
  generator: string;
  /** Present only for account-scoped backups. Workspace backups omit it. */
  account?: BackupAccountIdentity;
  database: {
    path: string;
    bytes: number;
    sha256: string;
  };
  evidence: BackupEvidenceEntry[];
  missingEvidence: BackupMissingEvidenceEntry[];
  tables: string[];
  recordCounts: Record<string, number>;
  fileCount: number;
  totalBytes: number;
}

export interface BackupValidationReport {
  archivePath: string;
  archiveBytes: number;
  archiveSha256: string | null;
  formatVersion: string | null;
  appVersion: string | null;
  dbSchemaVersion: number | null;
  currentSchemaVersion: number;
  createdAtUtc: string | null;
  compatible: boolean;
  canRestore: boolean;
  migrationsPending: boolean;
  databaseBytes: number | null;
  evidenceCount: number;
  missingEvidenceCount: number;
  /** Account identity recorded in the archive, when this is an account backup. */
  account: BackupAccountIdentity | null;
  issues: BackupValidationIssue[];
  inspectedAtUtc: string;
  simulated?: boolean;
}

export interface BackupHistoryEntry {
  fileName: string;
  bytes: number;
  createdAtUtc: string | null;
  appVersion: string | null;
  dbSchemaVersion: number | null;
  formatVersion: string | null;
  status: 'ok' | 'invalid' | 'unreadable' | 'simulated';
  issue: string | null;
  simulated?: boolean;
}

export interface BackupCreateResult {
  fileName: string;
  bytes: number;
  sha256: string;
  createdAtUtc: string;
  manifest: BackupManifest;
  simulated?: boolean;
}

export interface RestoreStageResult {
  stagingId: string;
  stagedAtUtc: string;
  report: BackupValidationReport;
  simulated?: boolean;
}

export interface RestoreScheduleResult {
  scheduled: true;
  stagingId: string;
  safetyBackupFileName: string;
  safetyBackupPath: string;
  requestedAtUtc: string;
  simulated?: boolean;
}

export interface RestoreRecoveryStatus {
  lastResult: {
    status: 'applied' | 'failed' | 'rolled_back';
    completedAtUtc: string;
    stagingId: string | null;
    safetyBackupFileName: string | null;
    message: string | null;
  } | null;
  pending: boolean;
}

export interface ExportSummary {
  path: string;
  formatVersion: string;
  bytes: number;
  contentSha256: string;
  recordCounts: Record<string, number>;
  demoDataIncluded: boolean;
  createdAtUtc: string;
  simulated?: boolean;
}

export interface CsvExportSummary {
  path: string;
  bytes: number;
  rows: number;
  columns: string[];
  createdAtUtc: string;
  simulated?: boolean;
}

export type ImportRowStatus = 'insertable' | 'duplicate' | 'conflict' | 'incomplete' | 'invalid';

export interface ImportTableSummary {
  table: string;
  total: number;
  insertable: number;
  duplicate: number;
  conflict: number;
  incomplete: number;
  invalid: number;
}

export interface ImportConflict {
  table: string;
  id: string;
  reason: string;
}

export interface ImportIncompleteRecord {
  table: string;
  id: string;
  reason: string;
}

export interface ImportPreview {
  fileName: string;
  fileSha256: string;
  formatVersion: string;
  appVersion: string | null;
  dbSchemaVersion: number | null;
  createdAtUtc: string | null;
  tables: ImportTableSummary[];
  totals: {
    rows: number;
    insertable: number;
    duplicate: number;
    conflict: number;
    incomplete: number;
    invalid: number;
  };
  conflicts: ImportConflict[];
  incomplete: ImportIncompleteRecord[];
  requiresConflictConfirmation: boolean;
  canApply: boolean;
  simulated?: boolean;
}

export interface ImportApplyResult {
  fileName: string;
  appliedAtUtc: string;
  inserted: number;
  skippedDuplicate: number;
  skippedConflict: number;
  skippedIncomplete: number;
  skippedInvalid: number;
  tables: ImportTableSummary[];
  conflicts: ImportConflict[];
  incomplete: ImportIncompleteRecord[];
  simulated?: boolean;
}

export interface ArchivalExportPayload {
  format: typeof ARCHIVAL_EXPORT_FORMAT;
  formatVersion: string;
  appVersion: string;
  dbSchemaVersion: number;
  exportVersion: string;
  metricDefinitionVersion: string;
  createdAtUtc: string;
  contentSha256: string;
  demoDataIncluded: boolean;
  tables: Record<string, Record<string, unknown>[]>;
  recordCounts: Record<string, number>;
}

export interface FlatTradeRow {
  position_id: string;
  trading_date: string;
  session_name: string;
  account_display_name: string;
  instrument_symbol: string;
  asset_class: string;
  market_venue: string;
  currency: string;
  side: string;
  status: string;
  quantity_opened: string;
  quantity_closed: string;
  average_entry_price: string;
  average_exit_price: string;
  initial_stop_price: string;
  initial_risk: string;
  gross_pnl: string;
  commission: string;
  fee: string;
  swap: string;
  net_pnl: string;
  setup_type: string;
  entry_location: string;
  context_quality: string;
  market_condition: string;
  rule_adherence: string;
  execution_score: string;
  quality_class: string;
  source: string;
  external_position_id: string;
  is_demo: string;
  opened_at_utc: string;
  closed_at_utc: string;
}
