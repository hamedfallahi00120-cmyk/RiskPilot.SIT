import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { isSafeManagedFileName } from '@domain/data-management/paths';
import type {
  BackupCreateResult,
  BackupHistoryEntry,
  BackupValidationReport,
  RestoreRecoveryStatus,
  RestoreScheduleResult,
  RestoreStageResult,
} from '@domain/data-management/types';
import { isUuid } from '@domain/trading/uuid';
import { openReadOnlyDatabase, type JournalDatabase } from '../db/connection';
import {
  AccountDatabaseMetaRepository,
  type AccountDatabaseIdentity,
} from '../repositories/account-database-meta-repository';
import { BackupService } from './backup-service';
import {
  applyPendingRestoreIfAny,
  finalizePendingRestore as finalizeAccountRestore,
  readRestoreRecoveryStatus,
  recoverInterruptedRestore as recoverAccountRestore,
  scheduleRestore,
  type PendingRestoreOutcome,
  type RestoreTarget,
} from './restore-service';
import { ServiceError } from './service-errors';

export interface OpenAccountBackupOptions {
  /** Journal account UUID the database must belong to. */
  accountId: string;
  /** Absolute path to the registered account database. */
  databasePath: string;
  /** Workspace data root that owns managed backup and restore folders. */
  workspaceDataRoot: string;
  appVersion?: string;
  /**
   * Other registered account database paths. When two accounts share a directory they
   * also share an evidence root, so isolated per-account restore is refused.
   */
  otherAccountDatabasePaths?: readonly string[];
}

export interface OpenedAccountBackup {
  service: AccountBackupService;
  close(): void;
}

/**
 * Backup and restore limited to one account database and its evidence root. Every archive
 * carries the account identity, and a restore refuses an archive for another account.
 */
export class AccountBackupService {
  private readonly backups: BackupService;
  private readonly target: RestoreTarget;
  private readonly accountId: string;
  readonly identity: AccountDatabaseIdentity;

  constructor(input: {
    db: JournalDatabase;
    workspaceDataRoot: string;
    accountId: string;
    databasePath: string;
    identity: AccountDatabaseIdentity;
    schemaVersion: number;
    appVersion?: string;
  }) {
    this.accountId = input.accountId;
    this.identity = input.identity;
    const accountDataRoot = dirname(resolve(input.databasePath));
    const accountBackupRoot = join(input.workspaceDataRoot, 'backups', 'accounts', input.accountId);
    const accountRestoreRoot = join(
      input.workspaceDataRoot,
      'restore',
      'accounts',
      input.accountId,
    );
    const accountTmpRoot = join(input.workspaceDataRoot, 'tmp', 'accounts', input.accountId);
    const accountIdentity = {
      accountDbUuid: input.identity.accountDbUuid,
      accountId: input.identity.accountId,
      accountFingerprint: input.identity.accountFingerprint,
      catalogueRevision: input.identity.catalogueRevision,
    };
    this.backups = new BackupService({
      db: input.db,
      dataRoot: input.workspaceDataRoot,
      appVersion: input.appVersion,
      schemaVersion: input.schemaVersion,
      scope: {
        evidenceRoot: accountDataRoot,
        backupsRoot: accountBackupRoot,
        restoreRoot: accountRestoreRoot,
        tmpRoot: accountTmpRoot,
        account: accountIdentity,
      },
    });
    this.target = {
      dataRoot: accountDataRoot,
      restoreRoot: accountRestoreRoot,
      databasePath: resolve(input.databasePath),
      account: accountIdentity,
    };
  }

  backupsDirectory(): string {
    return this.backups.backupsDirectory();
  }

  restoreTarget(): RestoreTarget {
    return this.target;
  }

  createBackup(): BackupCreateResult {
    return this.backups.createManagedBackup();
  }

  listBackups(): { directory: string; entries: BackupHistoryEntry[] } {
    return this.backups.listBackups();
  }

  validateManagedBackup(fileName: string): BackupValidationReport {
    return this.backups.validateManagedBackup(fileName);
  }

  validateArchive(archivePath: string): BackupValidationReport {
    return this.backups.validateArchive(archivePath);
  }

  stageManagedRestore(fileName: string): RestoreStageResult {
    if (!isSafeManagedFileName(fileName)) {
      throw new ServiceError('INVALID_PATH', 'The backup file name is not safe.');
    }
    return this.backups.stageRestore(join(this.backups.backupsDirectory(), fileName));
  }

  stageRestoreFromPath(archivePath: string): RestoreStageResult {
    return this.backups.stageRestore(archivePath);
  }

  discardStaging(stagingId: string): void {
    this.backups.discardStaging(stagingId);
  }

  scheduleRestore(stagingId: string): RestoreScheduleResult {
    return scheduleRestore(this.backups, stagingId, true, this.target);
  }

  applyPendingRestore(): PendingRestoreOutcome {
    return applyPendingRestoreIfAny(this.target);
  }

  finalizePendingRestore(): void {
    finalizeAccountRestore(this.target);
  }

  recoverInterruptedRestore(): void {
    recoverAccountRestore(this.target);
  }

  recoveryStatus(): RestoreRecoveryStatus {
    return readRestoreRecoveryStatus(this.target);
  }

  /** Account UUID this service is bound to. */
  get boundAccountId(): string {
    return this.accountId;
  }
}

/**
 * Opens a registered account database read/write, reads its identity and returns a service
 * bound to that account. The caller owns the connection and must close it before applying a
 * pending restore (the swap replaces the file).
 */
export function openAccountBackup(options: OpenAccountBackupOptions): OpenedAccountBackup {
  if (!isUuid(options.accountId)) {
    throw new ServiceError('VALIDATION_FAILED', 'The account ID is invalid.');
  }
  if (!isAbsolute(options.databasePath)) {
    throw new ServiceError('INVALID_PATH', 'The account database path must be absolute.');
  }
  const databasePath = resolve(options.databasePath);
  const workspaceDataRoot = resolve(options.workspaceDataRoot);
  if (databasePath === resolve(join(workspaceDataRoot, 'journal.db'))) {
    throw new ServiceError(
      'INVALID_PATH',
      'The workspace journal database cannot be backed up as an account database.',
    );
  }
  if (!existsSync(databasePath)) {
    throw new ServiceError('NOT_FOUND', 'The account database was not found.');
  }
  const evidenceRoot = dirname(databasePath);
  for (const other of options.otherAccountDatabasePaths ?? []) {
    const otherPath = resolve(other);
    if (otherPath !== databasePath && dirname(otherPath) === evidenceRoot) {
      throw new ServiceError(
        'ACCOUNT_EVIDENCE_ROOT_SHARED',
        'Two account databases share one folder, so their evidence roots cannot be isolated.',
        { databasePath: 'Move one account database to its own folder first.' },
      );
    }
  }

  const db = openReadOnlyDatabase({ filename: databasePath });
  try {
    const identity = new AccountDatabaseMetaRepository(db).read();
    if (!identity) {
      throw new ServiceError(
        'ACCOUNT_BACKUP_IDENTITY_MISMATCH',
        'The database has no account identity and cannot be backed up as an account.',
      );
    }
    if (identity.accountId !== options.accountId) {
      throw new ServiceError(
        'ACCOUNT_BACKUP_IDENTITY_MISMATCH',
        'The database belongs to a different account than the requested one.',
      );
    }
    const row = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
      .get() as { version: number };
    const service = new AccountBackupService({
      db,
      workspaceDataRoot,
      accountId: options.accountId,
      databasePath,
      identity,
      schemaVersion: row.version,
      appVersion: options.appVersion,
    });
    return {
      service,
      close: () => {
        if (db.open) db.close();
      },
    };
  } catch (error) {
    if (db.open) db.close();
    throw error;
  }
}
