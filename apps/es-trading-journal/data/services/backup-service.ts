import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import {
  evaluateFormatCompatibility,
  evaluateSchemaCompatibility,
} from '@domain/data-management/manifest';
import { isSafeArchivePath, isSafeManagedFileName } from '@domain/data-management/paths';
import { findSensitiveKeys, findSensitiveText } from '@domain/data-management/sensitive';
import {
  BACKUP_ARCHIVE_EXTENSION,
  BACKUP_DATABASE_ENTRY,
  BACKUP_EVIDENCE_PREFIX,
  BACKUP_FORMAT,
  BACKUP_MANIFEST_ENTRY,
  DATA_FORMAT_VERSION,
  type BackupAccountIdentity,
  type BackupCreateResult,
  type BackupEvidenceEntry,
  type BackupHistoryEntry,
  type BackupManifest,
  type BackupMissingEvidenceEntry,
  type BackupValidationIssue,
  type BackupValidationReport,
  type RestoreStageResult,
} from '@domain/data-management/types';
import { backupManifestSchema } from '@shared/data-management-schemas';
import { APP_VERSION, EXPORT_VERSION, METRIC_DEFINITION_VERSION } from '@shared/constants';
import type { JournalDatabase } from '../db/connection';
import { ACCOUNT_DATABASE_META_KEYS } from '../repositories/account-database-meta-repository';
import { MetaRepository } from '../repositories/meta-repository';
import { ArchiveError, createTarGz, readTarGz } from './tar-archive';
import {
  ensureDirectory,
  fileExists,
  resolveInside,
  sha256Buffer,
  writeFileAtomic,
} from './fs-utils';
import { dumpExportTables } from './journal-data';
import { ServiceError } from './service-errors';

/**
 * Describes the storage roots a backup/restore operates on. Workspace backups use the
 * defaults derived from `dataRoot`; account backups point every root at the selected
 * account so one account can be moved without touching another.
 */
export interface BackupScope {
  /** Base directory that relative evidence paths resolve against (contains `evidence/`). */
  evidenceRoot: string;
  backupsRoot: string;
  restoreRoot: string;
  tmpRoot: string;
  /** Present only for account-scoped backups. */
  account?: BackupAccountIdentity;
}

interface BackupServiceDeps {
  db: JournalDatabase;
  dataRoot: string;
  appVersion?: string;
  schemaVersion: number;
  /** Overrides the workspace defaults derived from `dataRoot`. */
  scope?: BackupScope;
}

interface EvidenceRow {
  id: string;
  relative_path: string;
  mime_type: string;
  file_size_bytes: number;
  sha256: string | null;
}

const MIN_FREE_BYTES = 64 * 1024 * 1024;

export class BackupService {
  private readonly db: JournalDatabase;
  private readonly dataRoot: string;
  private readonly scope: BackupScope;
  private readonly appVersion: string;
  private readonly schemaVersion: number;
  private readonly meta: MetaRepository;

  constructor(deps: BackupServiceDeps) {
    this.db = deps.db;
    this.dataRoot = deps.dataRoot;
    this.scope = deps.scope ?? {
      evidenceRoot: deps.dataRoot,
      backupsRoot: join(deps.dataRoot, 'backups'),
      restoreRoot: join(deps.dataRoot, 'restore'),
      tmpRoot: join(deps.dataRoot, 'tmp'),
    };
    this.appVersion = deps.appVersion ?? APP_VERSION;
    this.schemaVersion = deps.schemaVersion;
    this.meta = new MetaRepository(deps.db);
  }

  backupsDirectory(): string {
    return this.scope.backupsRoot;
  }

  stagingRoot(): string {
    return this.scope.restoreRoot;
  }

  createManagedBackup(): BackupCreateResult {
    ensureDirectory(this.backupsDirectory());
    const createdAt = new Date();
    const fileName = `es-journal-backup-${timestampSlug(createdAt)}-${randomUUID().slice(0, 8)}${BACKUP_ARCHIVE_EXTENSION}`;
    const destination = join(this.backupsDirectory(), fileName);
    return this.createBackupAt(destination, createdAt);
  }

  createBackupAt(destination: string, createdAt = new Date()): BackupCreateResult {
    const databaseBytes = this.snapshotDatabase();
    const manifest = this.buildManifest(createdAt, databaseBytes);
    try {
      const entries = [
        {
          name: BACKUP_MANIFEST_ENTRY,
          data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'),
        },
        { name: BACKUP_DATABASE_ENTRY, data: databaseBytes },
        ...this.evidenceArchiveEntries(manifest),
      ];
      const archive = createTarGz(entries, createdAt);
      writeFileAtomic(destination, archive);
      const digest = sha256Buffer(archive);
      // Account databases are opened read-only for backup, so backup history is not written
      // into the account itself. The archive and the managed backup folder are the record.
      if (!this.scope.account) {
        this.meta.syncVersionMetadata({
          last_backup_at_utc: manifest.createdAtUtc,
          last_backup_file: basename(destination),
          last_backup_sha256: digest,
          last_backup_schema_version: String(manifest.dbSchemaVersion),
        });
      }
      return {
        fileName: basename(destination),
        bytes: archive.byteLength,
        sha256: digest,
        createdAtUtc: manifest.createdAtUtc,
        manifest,
      };
    } finally {
      // The snapshot buffer is held in memory; no temporary database file remains.
    }
  }

  listBackups(): { directory: string; entries: BackupHistoryEntry[] } {
    const directory = this.backupsDirectory();
    if (!fileExists(directory)) return { directory, entries: [] };
    const entries: BackupHistoryEntry[] = [];
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(BACKUP_ARCHIVE_EXTENSION)) continue;
      const path = join(directory, name);
      const stats = statSync(path);
      try {
        const report = this.validateArchive(path);
        const firstError = report.issues.find((entry) => entry.severity === 'error');
        entries.push({
          fileName: name,
          bytes: stats.size,
          createdAtUtc: report.createdAtUtc,
          appVersion: report.appVersion,
          dbSchemaVersion: report.dbSchemaVersion,
          formatVersion: report.formatVersion,
          status: report.canRestore ? 'ok' : 'invalid',
          issue: report.canRestore ? null : (firstError?.message ?? 'The backup did not validate.'),
        });
      } catch {
        entries.push({
          fileName: name,
          bytes: stats.size,
          createdAtUtc: null,
          appVersion: null,
          dbSchemaVersion: null,
          formatVersion: null,
          status: 'unreadable',
          issue: 'The backup archive could not be read.',
        });
      }
    }
    entries.sort((left, right) => {
      const leftTime = left.createdAtUtc ?? '';
      const rightTime = right.createdAtUtc ?? '';
      return rightTime.localeCompare(leftTime);
    });
    return { directory, entries };
  }

  validateManagedBackup(fileName: string): BackupValidationReport {
    if (!isSafeManagedFileName(fileName)) {
      throw new ServiceError('INVALID_PATH', 'The backup file name is not safe.');
    }
    const path = join(this.backupsDirectory(), fileName);
    if (!fileExists(path)) throw new ServiceError('NOT_FOUND', 'The backup file was not found.');
    return this.validateArchive(path);
  }

  validateArchive(archivePath: string): BackupValidationReport {
    const inspectedAtUtc = new Date().toISOString();
    const base: BackupValidationReport = {
      archivePath,
      archiveBytes: 0,
      archiveSha256: null,
      formatVersion: null,
      appVersion: null,
      dbSchemaVersion: null,
      currentSchemaVersion: this.schemaVersion,
      createdAtUtc: null,
      compatible: false,
      canRestore: false,
      migrationsPending: false,
      databaseBytes: null,
      evidenceCount: 0,
      missingEvidenceCount: 0,
      account: null,
      issues: [],
      inspectedAtUtc,
    };
    if (!fileExists(archivePath)) {
      return finishReport({
        ...base,
        issues: [issue('ARCHIVE_UNREADABLE', 'error', 'The backup file was not found.')],
      });
    }
    const archive = readFileSync(archivePath);
    base.archiveBytes = archive.byteLength;
    base.archiveSha256 = sha256Buffer(archive);
    let files: Map<string, Buffer>;
    try {
      files = readTarGz(archive);
    } catch (error) {
      const archiveError = error as ArchiveError;
      return finishReport({
        ...base,
        issues: [
          issue(
            archiveError.code ?? 'ARCHIVE_UNREADABLE',
            'error',
            archiveError.message ?? 'The backup archive could not be read.',
          ),
        ],
      });
    }
    const manifestBuffer = files.get(BACKUP_MANIFEST_ENTRY);
    if (!manifestBuffer) {
      return finishReport({
        ...base,
        issues: [issue('MANIFEST_MISSING', 'error', 'The backup manifest is missing.')],
      });
    }
    let manifestJson: unknown;
    try {
      manifestJson = JSON.parse(manifestBuffer.toString('utf8'));
    } catch {
      return finishReport({
        ...base,
        issues: [issue('MANIFEST_INVALID', 'error', 'The backup manifest is not valid JSON.')],
      });
    }
    const parsed = backupManifestSchema.safeParse(manifestJson);
    if (!parsed.success) {
      return finishReport({
        ...base,
        issues: [
          issue(
            'MANIFEST_INVALID',
            'error',
            'The backup manifest does not match the supported format.',
          ),
        ],
      });
    }
    const manifest = parsed.data;
    const issues: BackupValidationIssue[] = [];
    if (manifest.database.path !== BACKUP_DATABASE_ENTRY) {
      issues.push(
        issue('MANIFEST_INVALID', 'error', 'The manifest database path is not the approved path.'),
      );
    }
    const seenRelativePaths = new Set<string>();
    const seenArchivePaths = new Set<string>();
    for (const entry of manifest.evidence) {
      if (
        !isSafeArchivePath(entry.relativePath) ||
        !entry.relativePath.startsWith(BACKUP_EVIDENCE_PREFIX)
      ) {
        issues.push(
          issue(
            'ARCHIVE_ENTRY_UNSAFE',
            'error',
            'The manifest contains an unsafe evidence path.',
            entry.relativePath,
          ),
        );
      }
      if (
        !isSafeArchivePath(entry.archivePath) ||
        !entry.archivePath.startsWith(BACKUP_EVIDENCE_PREFIX)
      ) {
        issues.push(
          issue(
            'ARCHIVE_ENTRY_UNSAFE',
            'error',
            'The manifest contains an unsafe archive entry path.',
            entry.archivePath,
          ),
        );
      }
      if (seenRelativePaths.has(entry.relativePath) || seenArchivePaths.has(entry.archivePath)) {
        issues.push(
          issue(
            'MANIFEST_INVALID',
            'error',
            'The manifest contains a duplicate evidence path.',
            entry.relativePath,
          ),
        );
      }
      seenRelativePaths.add(entry.relativePath);
      seenArchivePaths.add(entry.archivePath);
    }
    for (const entry of manifest.missingEvidence) {
      if (
        !isSafeArchivePath(entry.relativePath) ||
        !entry.relativePath.startsWith(BACKUP_EVIDENCE_PREFIX)
      ) {
        issues.push(
          issue(
            'ARCHIVE_ENTRY_UNSAFE',
            'error',
            'The manifest contains an unsafe missing-evidence path.',
            entry.relativePath,
          ),
        );
      }
    }
    if (
      manifest.fileCount !== 1 + manifest.evidence.length ||
      manifest.totalBytes !==
        manifest.database.bytes + manifest.evidence.reduce((sum, entry) => sum + entry.bytes, 0)
    ) {
      issues.push(
        issue(
          'MANIFEST_INVALID',
          'error',
          'The manifest file inventory does not match its database and evidence entries.',
        ),
      );
    }
    const format = evaluateFormatCompatibility(manifest.formatVersion);
    const schema = evaluateSchemaCompatibility(manifest.dbSchemaVersion, this.schemaVersion);
    issues.push(...format.issues, ...schema.issues);

    const databaseEntry = files.get(manifest.database.path);
    if (!databaseEntry) {
      issues.push(
        issue('DATABASE_MISSING', 'error', 'The database file is missing from the archive.'),
      );
    } else {
      if (databaseEntry.byteLength !== manifest.database.bytes) {
        issues.push(
          issue(
            'DATABASE_SIZE_MISMATCH',
            'error',
            'The database size does not match the manifest.',
          ),
        );
      }
      if (sha256Buffer(databaseEntry) !== manifest.database.sha256) {
        issues.push(
          issue(
            'DATABASE_HASH_MISMATCH',
            'error',
            'The database hash does not match the manifest.',
          ),
        );
      }
      const integrity = inspectDatabase(databaseEntry);
      if (!integrity.ok) {
        issues.push(
          issue(
            'DATABASE_INTEGRITY_FAILED',
            'error',
            integrity.message ?? 'Database integrity check failed.',
          ),
        );
      } else if (integrity.schemaVersion === null) {
        issues.push(
          issue(
            'SCHEMA_MANIFEST_MISMATCH',
            'error',
            'The database does not report a schema version.',
          ),
        );
      } else if (integrity.schemaVersion !== manifest.dbSchemaVersion) {
        issues.push(
          issue(
            'SCHEMA_MANIFEST_MISMATCH',
            'error',
            `The database schema ${integrity.schemaVersion} does not match the manifest schema ${manifest.dbSchemaVersion}.`,
          ),
        );
      }
      issues.push(
        ...verifyAccountIdentity(manifest.account, integrity.identity, this.scope.account),
      );
      if (integrity.evidencePaths) {
        const knownPaths = new Set(manifest.evidence.map((entry) => entry.relativePath));
        const missingAtBackup = new Set(
          manifest.missingEvidence.map((entry) => entry.relativePath),
        );
        for (const path of integrity.evidencePaths) {
          if (!knownPaths.has(path) && !missingAtBackup.has(path)) {
            issues.push(
              issue(
                'EVIDENCE_ROW_MISSING_FILE',
                'error',
                'An evidence record references a file that is not included in the backup.',
                path,
              ),
            );
          } else if (missingAtBackup.has(path)) {
            issues.push(
              issue(
                'EVIDENCE_FILE_MISSING_AT_BACKUP',
                'warning',
                'An evidence file was already missing when this backup was created.',
                path,
              ),
            );
          }
        }
      }
    }

    for (const entry of manifest.evidence) {
      const data = files.get(entry.archivePath);
      if (!data) {
        issues.push(
          issue(
            'EVIDENCE_MISSING_IN_ARCHIVE',
            'error',
            'An evidence file listed in the manifest is missing from the archive.',
            entry.archivePath,
          ),
        );
        continue;
      }
      if (data.byteLength !== entry.bytes) {
        issues.push(
          issue(
            'EVIDENCE_SIZE_MISMATCH',
            'error',
            'An evidence file size does not match the manifest.',
            entry.archivePath,
          ),
        );
      }
      if (sha256Buffer(data) !== entry.sha256) {
        issues.push(
          issue(
            'EVIDENCE_HASH_MISMATCH',
            'error',
            'An evidence file hash does not match the manifest.',
            entry.archivePath,
          ),
        );
      }
    }

    const expected = new Set([
      BACKUP_MANIFEST_ENTRY,
      manifest.database.path,
      ...manifest.evidence.map((entry) => entry.archivePath),
    ]);
    for (const name of files.keys()) {
      if (!expected.has(name)) {
        issues.push(
          issue('ARCHIVE_EXTRA_ENTRY', 'warning', 'The archive contains an unexpected file.', name),
        );
      }
    }

    return finishReport({
      ...base,
      formatVersion: manifest.formatVersion,
      appVersion: manifest.appVersion,
      dbSchemaVersion: manifest.dbSchemaVersion,
      createdAtUtc: manifest.createdAtUtc,
      compatible: format.compatible && schema.compatible,
      migrationsPending: schema.migrationsPending,
      databaseBytes: databaseEntry?.byteLength ?? manifest.database.bytes,
      evidenceCount: manifest.evidence.length,
      missingEvidenceCount: manifest.missingEvidence.length,
      account: manifest.account ?? null,
      issues,
    });
  }

  stageRestore(archivePath: string): RestoreStageResult {
    const report = this.validateArchive(archivePath);
    if (!report.canRestore) {
      throw new ServiceError(
        'RESTORE_INVALID',
        'The backup did not pass validation. Existing data was not changed.',
        { issues: report.issues.map((entry) => entry.message).join(' | ') },
      );
    }
    const archive = readFileSync(archivePath);
    const files = readTarGz(archive);
    const manifest = backupManifestSchema.parse(
      JSON.parse(files.get(BACKUP_MANIFEST_ENTRY)!.toString('utf8')),
    );
    const available = freeDiskBytes(this.dataRoot);
    if (available !== null && available < manifest.totalBytes * 2 + MIN_FREE_BYTES) {
      throw new ServiceError(
        'RESTORE_NO_SPACE',
        'There is not enough free disk space to stage this restore safely.',
      );
    }
    const stagingId = randomUUID();
    const stagingDir = this.stagingDirectory(stagingId);
    ensureDirectory(stagingDir);
    try {
      const databaseBytes = files.get(manifest.database.path);
      if (!databaseBytes)
        throw new ServiceError('RESTORE_INVALID', 'The database file is missing.');
      writeFileSync(join(stagingDir, 'journal.db'), databaseBytes, { mode: 0o600 });
      for (const entry of manifest.evidence) {
        const data = files.get(entry.archivePath);
        if (!data) throw new ServiceError('RESTORE_INVALID', 'An evidence file is missing.');
        if (
          !isSafeArchivePath(entry.relativePath) ||
          !entry.relativePath.startsWith(BACKUP_EVIDENCE_PREFIX)
        ) {
          throw new ServiceError('RESTORE_INVALID', 'An evidence path in the backup is not safe.');
        }
        const target = resolveInside(stagingDir, entry.relativePath);
        ensureDirectory(dirname(target));
        writeFileSync(target, data, { mode: 0o600 });
      }
      writeFileSync(join(stagingDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, {
        mode: 0o600,
      });
      writeFileSync(join(stagingDir, 'validation.json'), `${JSON.stringify(report, null, 2)}\n`, {
        mode: 0o600,
      });
      return { stagingId, stagedAtUtc: new Date().toISOString(), report };
    } catch (error) {
      rmSync(stagingDir, { recursive: true, force: true });
      throw error;
    }
  }

  stagingDirectory(stagingId: string): string {
    if (!/^[0-9a-f-]{36}$/i.test(stagingId)) {
      throw new ServiceError('INVALID_PATH', 'The restore staging identifier is invalid.');
    }
    return join(this.stagingRoot(), `staging-${stagingId}`);
  }

  stagingManifest(stagingId: string): BackupManifest {
    const directory = this.stagingDirectory(stagingId);
    const manifestPath = join(directory, 'manifest.json');
    if (!fileExists(manifestPath)) {
      throw new ServiceError('STAGING_MISSING', 'The staged restore no longer exists.');
    }
    const parsed = backupManifestSchema.safeParse(JSON.parse(readFileSync(manifestPath, 'utf8')));
    if (!parsed.success) {
      throw new ServiceError('STAGING_MISSING', 'The staged restore manifest is invalid.');
    }
    return parsed.data;
  }

  discardStaging(stagingId: string): void {
    const directory = this.stagingDirectory(stagingId);
    rmSync(directory, { recursive: true, force: true });
  }

  private buildManifest(createdAt: Date, databaseBytes: Buffer): BackupManifest {
    const { recordCounts, tables } = dumpExportTables(this.db);
    const sensitive = findSensitiveKeys(tables);
    const sensitiveText = findSensitiveText(tables);
    if (sensitive.length > 0 || sensitiveText.length > 0) {
      throw new ServiceError(
        'EXPORT_SECRET_DETECTED',
        'The backup was blocked because a record appears to contain a credential field or value.',
        { fields: [...sensitive, ...sensitiveText].join(', ') },
      );
    }
    const evidenceRows = this.db
      .prepare(
        `SELECT id, relative_path, mime_type, file_size_bytes, sha256
         FROM evidence_files
         WHERE purged_at_utc IS NULL`,
      )
      .all() as EvidenceRow[];
    const evidence: BackupEvidenceEntry[] = [];
    const missingEvidence: BackupMissingEvidenceEntry[] = [];
    for (const row of evidenceRows) {
      if (
        !isSafeArchivePath(row.relative_path) ||
        !row.relative_path.startsWith(BACKUP_EVIDENCE_PREFIX)
      ) {
        throw new ServiceError('INVALID_PATH', 'An evidence path in the database is not safe.');
      }
      const target = resolveInside(this.scope.evidenceRoot, row.relative_path);
      if (!fileExists(target)) {
        missingEvidence.push({
          evidenceId: row.id,
          relativePath: row.relative_path,
          reason: 'file_missing',
        });
        continue;
      }
      const bytes = readFileSync(target);
      evidence.push({
        evidenceId: row.id,
        relativePath: row.relative_path,
        archivePath: `${BACKUP_EVIDENCE_PREFIX}${String(evidence.length + 1).padStart(5, '0')}-${safeBasename(row.relative_path)}`,
        bytes: bytes.byteLength,
        sha256: sha256Buffer(bytes),
        mimeType: row.mime_type,
      });
    }
    const totalEvidenceBytes = evidence.reduce((sum, entry) => sum + entry.bytes, 0);
    return {
      format: BACKUP_FORMAT,
      formatVersion: DATA_FORMAT_VERSION,
      appVersion: this.appVersion,
      dbSchemaVersion: this.schemaVersion,
      exportVersion: EXPORT_VERSION,
      metricDefinitionVersion: METRIC_DEFINITION_VERSION,
      createdAtUtc: createdAt.toISOString(),
      generator: 'ES Trading Journal',
      ...(this.scope.account ? { account: { ...this.scope.account } } : {}),
      database: {
        path: BACKUP_DATABASE_ENTRY,
        bytes: databaseBytes.byteLength,
        sha256: sha256Buffer(databaseBytes),
      },
      evidence,
      missingEvidence,
      tables: Object.keys(tables),
      recordCounts,
      fileCount: 1 + evidence.length,
      totalBytes: databaseBytes.byteLength + totalEvidenceBytes,
    };
  }

  private snapshotDatabase(): Buffer {
    const temporaryDir = this.scope.tmpRoot;
    ensureDirectory(temporaryDir);
    const snapshotPath = join(temporaryDir, `snapshot-${randomUUID()}.db`);
    try {
      const escaped = snapshotPath.replaceAll("'", "''");
      this.db.exec(`VACUUM INTO '${escaped}'`);
      return readFileSync(snapshotPath);
    } finally {
      rmSync(snapshotPath, { force: true });
    }
  }

  private evidenceArchiveEntries(manifest: BackupManifest): Array<{ name: string; data: Buffer }> {
    const entries: Array<{ name: string; data: Buffer }> = [];
    for (const entry of manifest.evidence) {
      const target = resolveInside(this.scope.evidenceRoot, entry.relativePath);
      const data = readFileSync(target);
      if (data.byteLength !== entry.bytes || sha256Buffer(data) !== entry.sha256) {
        throw new ServiceError(
          'BACKUP_FAILED',
          'An evidence file changed while the backup was being created. Try again.',
        );
      }
      entries.push({ name: entry.archivePath, data });
    }
    return entries;
  }
}

function issue(
  code: BackupValidationIssue['code'],
  severity: BackupValidationIssue['severity'],
  message: string,
  path?: string,
): BackupValidationIssue {
  return path ? { code, severity, message, path } : { code, severity, message };
}

function finishReport(report: BackupValidationReport): BackupValidationReport {
  const hasError = report.issues.some((entry) => entry.severity === 'error');
  return {
    ...report,
    compatible: report.compatible && !hasError,
    canRestore: report.compatible && !hasError,
  };
}

function inspectDatabase(data: Buffer): {
  ok: boolean;
  message?: string;
  schemaVersion: number | null;
  evidencePaths: string[] | null;
  identity: BackupAccountIdentity | null;
} {
  let db: Database.Database | null = null;
  try {
    db = new Database(data);
    const integrity = db.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      return {
        ok: false,
        message: String(integrity),
        schemaVersion: null,
        evidencePaths: null,
        identity: null,
      };
    }
    const foreignKeyIssues = db.pragma('foreign_key_check') as unknown[];
    if (foreignKeyIssues.length > 0) {
      return {
        ok: false,
        message: 'The database contains broken foreign-key relationships.',
        schemaVersion: null,
        evidencePaths: null,
        identity: null,
      };
    }
    let schemaVersion: number | null = null;
    try {
      const row = db
        .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
        .get() as { version: number };
      schemaVersion = row.version;
    } catch {
      schemaVersion = null;
    }
    let evidencePaths: string[] | null = null;
    try {
      const rows = db
        .prepare('SELECT relative_path FROM evidence_files WHERE purged_at_utc IS NULL')
        .all() as Array<{ relative_path: string }>;
      evidencePaths = rows.map((row) => row.relative_path);
    } catch {
      evidencePaths = null;
    }
    return { ok: true, schemaVersion, evidencePaths, identity: readAccountIdentity(db) };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Database integrity check failed.',
      schemaVersion: null,
      evidencePaths: null,
      identity: null,
    };
  } finally {
    db?.close();
  }
}

function readAccountIdentity(db: Database.Database): BackupAccountIdentity | null {
  try {
    const rows = db
      .prepare(`SELECT key, value FROM app_meta WHERE key IN (?, ?, ?, ?)`)
      .all(
        ACCOUNT_DATABASE_META_KEYS.accountDbUuid,
        ACCOUNT_DATABASE_META_KEYS.accountId,
        ACCOUNT_DATABASE_META_KEYS.accountFingerprint,
        ACCOUNT_DATABASE_META_KEYS.catalogueRevision,
      ) as Array<{ key: string; value: string }>;
    const values = new Map(rows.map((row) => [row.key, row.value]));
    const accountDbUuid = values.get(ACCOUNT_DATABASE_META_KEYS.accountDbUuid);
    const accountId = values.get(ACCOUNT_DATABASE_META_KEYS.accountId);
    const accountFingerprint = values.get(ACCOUNT_DATABASE_META_KEYS.accountFingerprint);
    const catalogueRevision = values.get(ACCOUNT_DATABASE_META_KEYS.catalogueRevision);
    if (!accountDbUuid || !accountId || !accountFingerprint || catalogueRevision === undefined) {
      return null;
    }
    const revision = Number(catalogueRevision);
    if (!Number.isInteger(revision) || revision < 0) return null;
    return { accountDbUuid, accountId, accountFingerprint, catalogueRevision: revision };
  } catch {
    return null;
  }
}

/**
 * Compares the identity recorded in the manifest, the identity stored inside the archived
 * database, and the identity expected by the target. Any disagreement is an error so a
 * wrong-account restore is refused before staging.
 */
function verifyAccountIdentity(
  manifestAccount: BackupAccountIdentity | undefined,
  databaseIdentity: BackupAccountIdentity | null,
  expected: BackupAccountIdentity | undefined,
): BackupValidationIssue[] {
  const issues: BackupValidationIssue[] = [];
  const reference = expected ?? manifestAccount;
  if (!reference) {
    // Workspace backup: an account block would be unexpected but harmless if consistent.
    if (manifestAccount && !databaseIdentity) {
      issues.push(
        issue(
          'ACCOUNT_IDENTITY_MISSING',
          'error',
          'The backup declares an account identity but the database has none.',
        ),
      );
    }
    return issues;
  }
  if (!manifestAccount) {
    issues.push(
      issue(
        'ACCOUNT_IDENTITY_MISSING',
        'error',
        'This backup has no account identity and cannot restore an account database.',
      ),
    );
    return issues;
  }
  if (!databaseIdentity) {
    issues.push(
      issue('ACCOUNT_IDENTITY_MISSING', 'error', 'The archived database has no account identity.'),
    );
  }
  const compare = (
    actual: string | number | null,
    wanted: string | number,
    code: BackupValidationIssue['code'],
    message: string,
  ): void => {
    if (actual !== wanted) issues.push(issue(code, 'error', message));
  };
  compare(
    manifestAccount.accountId,
    reference.accountId,
    'ACCOUNT_IDENTITY_MISMATCH',
    'The backup belongs to a different account than the restore target.',
  );
  compare(
    manifestAccount.accountDbUuid,
    reference.accountDbUuid,
    'ACCOUNT_DB_UUID_MISMATCH',
    'The backup account database UUID does not match the restore target.',
  );
  compare(
    manifestAccount.accountFingerprint,
    reference.accountFingerprint,
    'ACCOUNT_FINGERPRINT_MISMATCH',
    'The backup account fingerprint does not match the restore target.',
  );
  compare(
    manifestAccount.catalogueRevision,
    reference.catalogueRevision,
    'ACCOUNT_CATALOGUE_REVISION_MISMATCH',
    'The backup catalogue revision does not match the restore target.',
  );
  if (databaseIdentity) {
    compare(
      databaseIdentity.accountId,
      manifestAccount.accountId,
      'ACCOUNT_IDENTITY_MISMATCH',
      'The archived database belongs to a different account than its manifest.',
    );
    compare(
      databaseIdentity.accountDbUuid,
      manifestAccount.accountDbUuid,
      'ACCOUNT_DB_UUID_MISMATCH',
      'The archived database UUID does not match its manifest.',
    );
    compare(
      databaseIdentity.accountFingerprint,
      manifestAccount.accountFingerprint,
      'ACCOUNT_FINGERPRINT_MISMATCH',
      'The archived database fingerprint does not match its manifest.',
    );
    compare(
      databaseIdentity.catalogueRevision,
      manifestAccount.catalogueRevision,
      'ACCOUNT_CATALOGUE_REVISION_MISMATCH',
      'The archived database catalogue revision does not match its manifest.',
    );
  }
  return issues;
}

function freeDiskBytes(path: string): number | null {
  try {
    const stats = statfsSync(path);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

function safeBasename(relativePath: string): string {
  const name = basename(relativePath).replaceAll(/[^a-zA-Z0-9._-]/g, '_');
  return name.length > 80 ? name.slice(-80) : name;
}

function timestampSlug(date: Date): string {
  return date
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
    .replace('T', '-');
}
