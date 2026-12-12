import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import type {
  AccountStorageAccountView,
  AccountStorageMoveResult,
  AccountStorageRecoveryEntry,
  AccountStorageRecoveryReport,
  AccountStorageSnapshot,
  AccountStorageStatus,
} from '@shared/account-storage-types';
import {
  ACCOUNT_CATALOGUE_REVISION,
  DB_FILENAME,
  EVIDENCE_DIRECTORY,
  WORKSPACE_DB_FILENAME,
} from '@shared/constants';
import type { AccountRecord } from '@shared/trade-types';
import { isUuid, uuidv7 } from '@domain/trading/uuid';
import { AccountDatabaseError } from '../db/account-errors';
import {
  verifyAccountDatabaseReadOnly,
  type AccountDatabaseVerification,
  type OpenAccountDatabaseOptions,
} from '../db/account-database';
import type { AccountRuntimeRegistry } from '../db/account-runtime-registry';
import { openDatabase, openReadOnlyDatabase } from '../db/connection';
import type { JournalRuntime } from '../db/database';
import type { WorkspaceRuntime } from '../db/workspace';
import type { AccountDatabasePathRecord } from '../repositories/account-database-path-repository';
import { AccountDatabasePathRepository } from '../repositories/account-database-path-repository';
import {
  AccountDatabaseMoveRepository,
  type AccountDatabaseMoveEventRecord,
} from '../repositories/account-database-move-repository';
import type { IntegrationRepository } from '../repositories/integration-repository';
import { readCatalogueSnapshot } from './catalogue-replication';
import { canonicalizeLocalPath, pathComparisonKey } from './local-paths';
import { detectFilePermissionWarning } from './local-permissions';
import { ServiceError } from './service-errors';

export interface AccountStorageServiceDeps {
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  migrationsDir: string;
  runtimeRegistry: AccountRuntimeRegistry;
  integration: IntegrationRepository;
  /** Test seam for deterministic free-space refusal. Defaults to statfs. */
  freeSpaceBytes?: (path: string) => number | null;
}

export type AccountStorageMovePhase =
  | 'started'
  | 'destination_verified'
  | 'registry_unverified'
  | 'source_checkpointed'
  | 'staged'
  | 'verified'
  | 'safety_copied'
  | 'renamed'
  | 'mapping_switched'
  | 'reopened';

export interface AccountStorageMoveHooks {
  afterPhase?(phase: AccountStorageMovePhase): void;
}

interface DatabaseMetrics {
  rowCounts: Record<string, number>;
  evidenceCount: number;
  evidenceHash: string;
}

const MOVE_FREE_SPACE_HEADROOM_BYTES = 1024 * 1024;

function defaultFreeSpaceBytes(path: string): number | null {
  try {
    const stats = statfsSync(path);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

function samePath(left: string, right: string): boolean {
  return resolve(left) === resolve(right);
}

interface Refusal {
  status: AccountStorageStatus;
  code: string;
  message: string;
}

export class AccountStorageService {
  private readonly paths: AccountDatabasePathRepository;
  private readonly moves: AccountDatabaseMoveRepository;
  private readonly freeSpaceBytes: (path: string) => number | null;

  constructor(private readonly deps: AccountStorageServiceDeps) {
    this.paths = new AccountDatabasePathRepository(deps.workspace.db);
    this.moves = new AccountDatabaseMoveRepository(deps.workspace.db);
    this.freeSpaceBytes = deps.freeSpaceBytes ?? defaultFreeSpaceBytes;
  }

  snapshot(): AccountStorageSnapshot {
    const records = new Map(this.paths.list().map((record) => [record.accountId, record]));
    const accounts = this.deps.journal.accounts
      .list()
      .filter((account) => !account.isDemo)
      .map((account) => this.view(account, records.get(account.id) ?? null));
    return { accounts, locations: this.locations() };
  }

  createNew(accountId: string, filePath: string): AccountStorageAccountView {
    const account = this.account(accountId);
    const resolved = this.assertDatabasePath(filePath);
    this.assertNotRegistered(accountId);
    this.assertPathAvailable(resolved);

    if (existsSync(resolved)) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_PATH_EXISTS',
        'The selected file already exists. Choose a new file name; existing files are never replaced.',
        { filePath: resolved },
      );
    }

    const options = this.openOptions(accountId, resolved, null, true);
    try {
      const runtime = this.deps.runtimeRegistry.open(options);
      runtime.close();
    } catch (error) {
      this.removeFailedCreate(resolved);
      throw this.refusal(error, resolved);
    }

    let verification: AccountDatabaseVerification;
    try {
      verification = verifyAccountDatabaseReadOnly(options);
    } catch (error) {
      this.removeFailedCreate(resolved);
      throw this.refusal(error, resolved);
    }
    return this.view(account, this.persistVerified(account.id, resolved, verification));
  }

  attachExisting(accountId: string, filePath: string): AccountStorageAccountView {
    const account = this.account(accountId);
    const resolved = this.assertDatabasePath(filePath);
    this.assertNotRegistered(accountId);
    this.assertPathAvailable(resolved);

    const options = this.openOptions(accountId, resolved, null, false);
    try {
      const verification = verifyAccountDatabaseReadOnly(options);
      return this.view(account, this.persistVerified(account.id, resolved, verification));
    } catch (error) {
      throw this.refusal(error, resolved);
    }
  }

  verify(accountId: string): AccountStorageAccountView {
    const account = this.account(accountId);
    const record = this.paths.get(accountId);
    if (!record) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_NOT_REGISTERED',
        'No database is registered for this account yet.',
        { accountId },
      );
    }
    if (this.deps.runtimeRegistry.has(accountId)) {
      const updated = this.paths.updateStatus(accountId, 'locked', {
        code: 'ACCOUNT_DB_LOCKED',
        message: 'The account database is open in another runtime.',
      });
      return this.view(account, updated);
    }

    const options = this.openOptions(accountId, record.databasePath, record, false);
    try {
      const verification = verifyAccountDatabaseReadOnly(options);
      if (record.accountDbUuid && record.accountDbUuid !== verification.identity.accountDbUuid) {
        const updated = this.paths.updateStatus(accountId, 'wrong_account', {
          code: 'ACCOUNT_DB_IDENTITY_MISMATCH',
          message: 'The database file no longer matches the registered account identity.',
        });
        return this.view(account, updated);
      }
      const saved = this.persistVerified(accountId, record.databasePath, verification);
      if (record.status === 'unavailable') {
        this.moves.append({
          moveId: uuidv7(),
          accountId,
          event: 'reconnect_verified',
          state: 'completed',
          sourcePath: record.databasePath,
          targetPath: record.databasePath,
          details: { previousStatus: record.status },
        });
      }
      return this.view(account, saved);
    } catch (error) {
      const refusal = this.statusFor(error);
      const updated = this.paths.updateStatus(accountId, refusal.status, {
        code: refusal.code,
        message: refusal.message,
      });
      return this.view(account, updated);
    }
  }

  /**
   * Moves one account database using a staged copy on the target volume. The source file is
   * never deleted; the workspace mapping changes only after the staged copy is verified.
   */
  move(
    accountId: string,
    targetPath: string,
    hooks: AccountStorageMoveHooks = {},
  ): AccountStorageMoveResult {
    const account = this.account(accountId);
    const record = this.paths.get(accountId);
    if (!record) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_NOT_REGISTERED',
        'No database is registered for this account yet.',
        { accountId },
      );
    }
    const previousMove = this.moves.latestForAccount(accountId);
    if (previousMove?.state === 'in_progress') {
      throw new ServiceError(
        'ACCOUNT_STORAGE_MOVE_IN_PROGRESS',
        'A move is already in progress for this account. Restart the app to recover it.',
        { accountId },
      );
    }

    const sourcePath = record.databasePath;
    if (!existsSync(sourcePath)) {
      throw this.refusal(
        new AccountDatabaseError(
          'ACCOUNT_DB_MISSING',
          'The account database is missing and cannot be moved.',
          { filename: sourcePath },
        ),
        sourcePath,
      );
    }
    const target = this.assertMoveTarget(accountId, targetPath, sourcePath);
    const sourceSize = statSync(sourcePath).size;
    this.assertFreeSpace(target, sourceSize);

    if (this.deps.runtimeRegistry.has(accountId)) {
      this.deps.runtimeRegistry.close(accountId);
    }

    const moveId = uuidv7();
    const stagingPath = join(dirname(target), `.${basename(target)}.${moveId}.tmp`);
    const safetyDirectory = join(this.deps.journal.dataRoot, 'account-storage', 'safety');
    const safetyPath = join(
      safetyDirectory,
      `${accountId}-${moveId.slice(-12)}-${basename(target)}`,
    );
    let targetCreated = false;
    let mappingSwitched = false;
    let restored = true;
    const previous = record;

    const append = (
      event: AccountDatabaseMoveEventRecord['event'],
      state: AccountDatabaseMoveEventRecord['state'],
      details?: unknown,
    ): void => {
      this.moves.append({
        moveId,
        accountId,
        event,
        state,
        sourcePath,
        targetPath: target,
        stagingPath,
        safetyCopyPath: safetyPath,
        details,
      });
    };

    try {
      append('started', 'in_progress');
      hooks.afterPhase?.('started');

      this.assertFreeSpace(target, sourceSize);
      append('destination_verified', 'in_progress', { sourceBytes: sourceSize });
      hooks.afterPhase?.('destination_verified');

      this.paths.updateStatus(accountId, 'unverified', {
        code: null,
        message: 'A move is in progress.',
      });
      append('registry_unverified', 'in_progress');
      hooks.afterPhase?.('registry_unverified');

      this.checkpointSource(sourcePath);
      append('source_checkpointed', 'in_progress');
      hooks.afterPhase?.('source_checkpointed');

      this.vacuumInto(sourcePath, stagingPath);
      append('staged', 'in_progress');
      hooks.afterPhase?.('staged');

      const verification = verifyAccountDatabaseReadOnly(
        this.openOptions(accountId, stagingPath, record, false),
      );
      if (record.accountDbUuid && record.accountDbUuid !== verification.identity.accountDbUuid) {
        throw new AccountDatabaseError(
          'ACCOUNT_DB_IDENTITY_MISMATCH',
          'The staged copy does not match the registered account identity.',
          { filename: stagingPath },
        );
      }
      const sourceMetrics = this.collectMetrics(sourcePath);
      const stagedMetrics = this.collectMetrics(stagingPath);
      this.assertMetricsMatch(sourceMetrics, stagedMetrics, stagingPath);
      append('verified', 'in_progress', {
        schemaVersion: verification.schemaVersion,
        accountDbUuid: verification.identity.accountDbUuid,
        rowCounts: stagedMetrics.rowCounts,
        evidenceCount: stagedMetrics.evidenceCount,
        evidenceHash: stagedMetrics.evidenceHash,
      });
      hooks.afterPhase?.('verified');

      mkdirSync(dirname(safetyPath), { recursive: true, mode: 0o700 });
      copyFileSync(stagingPath, safetyPath);
      this.restrictFile(safetyPath);
      append('safety_copied', 'in_progress', { safetyCopyPath: safetyPath });
      hooks.afterPhase?.('safety_copied');

      if (existsSync(target)) {
        throw new ServiceError(
          'ACCOUNT_STORAGE_PATH_EXISTS',
          'The destination file appeared during the move. Nothing was replaced.',
          { filePath: target },
        );
      }
      renameSync(stagingPath, target);
      targetCreated = true;
      this.restrictFile(target);
      append('renamed', 'in_progress');
      hooks.afterPhase?.('renamed');

      const saved = this.persistVerified(accountId, target, verification);
      mappingSwitched = true;
      append('mapping_switched', 'in_progress');
      hooks.afterPhase?.('mapping_switched');

      const reopened = verifyAccountDatabaseReadOnly(
        this.openOptions(accountId, target, record, false),
      );
      if (reopened.identity.accountDbUuid !== verification.identity.accountDbUuid) {
        throw new AccountDatabaseError(
          'ACCOUNT_DB_IDENTITY_MISMATCH',
          'The moved database changed identity before it was reopened.',
          { filename: target },
        );
      }
      append('reopened', 'in_progress', { schemaVersion: reopened.schemaVersion });
      hooks.afterPhase?.('reopened');

      append('committed', 'completed', {
        schemaVersion: reopened.schemaVersion,
        accountDbUuid: reopened.identity.accountDbUuid,
        rowCounts: stagedMetrics.rowCounts,
        evidenceCount: stagedMetrics.evidenceCount,
        evidenceHash: stagedMetrics.evidenceHash,
        safetyCopyPath: safetyPath,
      });

      const savedRecord = this.paths.get(accountId) ?? saved;
      return {
        account: this.view(account, savedRecord),
        moveId,
        sourcePath,
        targetPath: target,
        safetyCopyPath: safetyPath,
        retainedSourcePath: sourcePath,
      };
    } catch (error) {
      try {
        if (targetCreated) rmSync(target, { force: true });
      } catch {
        // The failure below is the primary error; an orphan copy is reported by history.
      }
      try {
        rmSync(stagingPath, { force: true });
      } catch {
        // Best effort: the source remains untouched.
      }
      try {
        this.restoreRecord(previous);
      } catch {
        restored = false;
        // The registry error is reported; startup recovery can still inspect the event.
      }
      const refusal = this.statusFor(error);
      try {
        append('failed', mappingSwitched && !restored ? 'in_progress' : 'failed', {
          code: refusal.code,
          message: refusal.message,
          mappingSwitched,
          targetCreated,
        });
      } catch {
        // The original error is more useful than a secondary history write failure.
      }
      throw this.refusal(error, sourcePath);
    }
  }

  /**
   * Inspects the newest move event per account and recovers or reports interrupted moves.
   * Staging and uncommitted target files are never adopted or deleted.
   */
  recoverInterruptedMoves(): AccountStorageRecoveryReport {
    const recovered: AccountStorageRecoveryEntry[] = [];
    for (const event of this.moves.latestInProgress()) {
      const record = this.paths.get(event.accountId);
      if (!record) {
        this.appendRecovery(event, 'abandoned', 'The account path registry entry is missing.');
        recovered.push({
          accountId: event.accountId,
          moveId: event.moveId,
          action: 'abandoned',
          message: 'The account path registry entry is missing.',
        });
        continue;
      }

      if (samePath(record.databasePath, event.targetPath)) {
        try {
          const verification = verifyAccountDatabaseReadOnly(
            this.openOptions(event.accountId, event.targetPath, record, false),
          );
          if (
            record.accountDbUuid &&
            record.accountDbUuid !== verification.identity.accountDbUuid
          ) {
            throw new AccountDatabaseError(
              'ACCOUNT_DB_IDENTITY_MISMATCH',
              'The destination no longer matches the registered account identity.',
              { filename: event.targetPath },
            );
          }
          this.persistVerified(event.accountId, event.targetPath, verification);
          this.appendRecovery(event, 'completed', 'The destination was re-verified.');
          recovered.push({
            accountId: event.accountId,
            moveId: event.moveId,
            action: 'completed',
            message: 'The destination was re-verified.',
          });
          continue;
        } catch {
          try {
            const sourceVerification = verifyAccountDatabaseReadOnly(
              this.openOptions(event.accountId, event.sourcePath, record, false),
            );
            this.persistVerified(event.accountId, event.sourcePath, sourceVerification);
            this.appendRecovery(
              event,
              'rolled_back',
              'The destination failed verification; the mapping was restored to the source.',
            );
            recovered.push({
              accountId: event.accountId,
              moveId: event.moveId,
              action: 'rolled_back',
              message:
                'The destination failed verification; the mapping was restored to the source.',
            });
            continue;
          } catch {
            this.paths.updateStatus(event.accountId, 'unverified', {
              code: 'ACCOUNT_STORAGE_MOVE_INTERRUPTED',
              message: 'An interrupted move could not be verified automatically.',
            });
            this.appendRecovery(
              event,
              'abandoned',
              'Neither the destination nor the source could be verified.',
            );
            recovered.push({
              accountId: event.accountId,
              moveId: event.moveId,
              action: 'abandoned',
              message: 'Neither the destination nor the source could be verified.',
            });
            continue;
          }
        }
      }

      try {
        const sourceVerification = verifyAccountDatabaseReadOnly(
          this.openOptions(event.accountId, record.databasePath, record, false),
        );
        this.persistVerified(event.accountId, record.databasePath, sourceVerification);
        this.appendRecovery(event, 'abandoned', 'The move stopped before the mapping switched.');
        recovered.push({
          accountId: event.accountId,
          moveId: event.moveId,
          action: 'abandoned',
          message: 'The move stopped before the mapping switched.',
        });
      } catch {
        this.paths.updateStatus(event.accountId, 'unverified', {
          code: 'ACCOUNT_STORAGE_MOVE_INTERRUPTED',
          message: 'An interrupted move left the source unverified.',
        });
        this.appendRecovery(
          event,
          'abandoned',
          'The move stopped before the mapping switched and the source could not be verified.',
        );
        recovered.push({
          accountId: event.accountId,
          moveId: event.moveId,
          action: 'abandoned',
          message:
            'The move stopped before the mapping switched and the source could not be verified.',
        });
      }
    }
    return { recovered };
  }

  private appendRecovery(
    event: AccountDatabaseMoveEventRecord,
    action: AccountStorageRecoveryEntry['action'],
    message: string,
  ): void {
    this.moves.append({
      moveId: event.moveId,
      accountId: event.accountId,
      event: 'recovered',
      state: 'interrupted',
      sourcePath: event.sourcePath,
      targetPath: event.targetPath,
      stagingPath: event.stagingPath,
      safetyCopyPath: event.safetyCopyPath,
      details: { action, message },
    });
  }

  private assertMoveTarget(accountId: string, targetPath: string, sourcePath: string): string {
    const resolved = this.assertDatabasePath(targetPath);
    if (samePath(resolved, sourcePath)) {
      throw new ServiceError('INVALID_PATH', 'The destination must differ from the source file.', {
        filePath: 'Choose a different file name or folder.',
      });
    }
    const owner = this.paths.findByPath(resolved, accountId);
    if (owner) {
      throw new ServiceError(
        'DUPLICATE_STORAGE_PATH',
        'Another account already uses this database path.',
        { filePath: resolved },
      );
    }
    if (existsSync(resolved)) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_PATH_EXISTS',
        'The selected file already exists. Existing files are never replaced.',
        { filePath: resolved },
      );
    }
    let parent;
    try {
      parent = statSync(dirname(resolved));
    } catch {
      throw new ServiceError('ACCOUNT_STORAGE_REFUSED', 'The destination folder is unavailable.', {
        status: 'unavailable',
        filePath: resolved,
        code: 'ACCOUNT_DB_UNAVAILABLE',
      });
    }
    if (!parent.isDirectory()) {
      throw new ServiceError('INVALID_PATH', 'The destination folder is not a directory.', {
        filePath: resolved,
      });
    }
    return resolved;
  }

  private assertFreeSpace(targetPath: string, sourceSize: number): void {
    const available = this.freeSpaceBytes(dirname(targetPath));
    if (available === null) return;
    const required = sourceSize + MOVE_FREE_SPACE_HEADROOM_BYTES;
    if (available < required) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_INSUFFICIENT_SPACE',
        'The destination does not have enough free space for a verified copy.',
        {
          filePath: targetPath,
          availableBytes: String(available),
          requiredBytes: String(required),
        },
      );
    }
  }

  private checkpointSource(sourcePath: string): void {
    let db;
    try {
      db = openDatabase({ filename: sourcePath });
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (
        code === 'SQLITE_READONLY' ||
        code === 'SQLITE_CANTOPEN' ||
        code === 'EACCES' ||
        code === 'EPERM' ||
        code === 'EROFS'
      ) {
        return;
      }
      throw error;
    }
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      db.close();
    }
  }

  private vacuumInto(sourcePath: string, stagingPath: string): void {
    let db;
    try {
      db = openReadOnlyDatabase({ filename: sourcePath });
    } catch (error) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_UNAVAILABLE',
        'The source database is unavailable for a consistent copy.',
        { filename: sourcePath },
        error,
      );
    }
    try {
      const escaped = stagingPath.replaceAll("'", "''");
      db.exec(`VACUUM INTO '${escaped}'`);
    } catch (error) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_UNAVAILABLE',
        'The consistent staging copy could not be created on the destination.',
        { filename: stagingPath },
        error,
      );
    } finally {
      if (db.open) db.close();
    }
  }

  private collectMetrics(filename: string): DatabaseMetrics {
    let db;
    try {
      db = openReadOnlyDatabase({ filename });
    } catch (error) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_UNAVAILABLE',
        'The database could not be read for verification.',
        { filename },
        error,
      );
    }
    try {
      const tables = db
        .prepare(
          `SELECT name FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
           ORDER BY name`,
        )
        .all() as { name: string }[];
      const rowCounts: Record<string, number> = {};
      for (const table of tables) {
        const quoted = `"${table.name.replaceAll('"', '""')}"`;
        const row = db.prepare(`SELECT COUNT(*) AS count FROM ${quoted}`).get() as {
          count: number;
        };
        rowCounts[table.name] = row.count;
      }
      const evidence = db
        .prepare('SELECT id, sha256, relative_path FROM evidence_files ORDER BY id')
        .all() as { id: string; sha256: string | null; relative_path: string }[];
      const digest = createHash('sha256');
      for (const row of evidence) {
        digest.update(`${row.id}\0${row.sha256 ?? ''}\0${row.relative_path}\n`);
      }
      return {
        rowCounts,
        evidenceCount: evidence.length,
        evidenceHash: digest.digest('hex'),
      };
    } finally {
      if (db.open) db.close();
    }
  }

  private assertMetricsMatch(
    source: DatabaseMetrics,
    staged: DatabaseMetrics,
    filename: string,
  ): void {
    if (JSON.stringify(source.rowCounts) !== JSON.stringify(staged.rowCounts)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INTEGRITY_FAILED',
        'The staged copy does not contain the same rows as the source.',
        { filename, source: source.rowCounts, staged: staged.rowCounts },
      );
    }
    if (
      source.evidenceCount !== staged.evidenceCount ||
      source.evidenceHash !== staged.evidenceHash
    ) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INTEGRITY_FAILED',
        'The staged copy does not contain the same evidence hashes as the source.',
        { filename, source: source.evidenceHash, staged: staged.evidenceHash },
      );
    }
  }

  private restoreRecord(record: AccountDatabasePathRecord): void {
    this.paths.save({
      accountId: record.accountId,
      databasePath: record.databasePath,
      status: record.status,
      accountDbUuid: record.accountDbUuid,
      accountFingerprint: record.accountFingerprint,
      schemaVersion: record.schemaVersion,
      lastVerifiedAtUtc: record.lastVerifiedAtUtc,
      lastErrorCode: record.lastErrorCode,
      lastErrorMessage: record.lastErrorMessage,
    });
  }

  private restrictFile(filename: string): void {
    try {
      chmodSync(filename, 0o600);
    } catch {
      // Windows ACLs do not use POSIX modes; the user profile protects the file there.
    }
  }

  private account(accountId: string): AccountRecord {
    if (!isUuid(accountId)) {
      throw new ServiceError('VALIDATION_FAILED', 'The account ID is invalid.', {
        accountId: 'Use a UUID from the journal account registry.',
      });
    }
    const account = this.deps.journal.accounts
      .list()
      .find((candidate) => candidate.id === accountId && !candidate.isDemo);
    if (!account) throw new ServiceError('NOT_FOUND', 'The account was not found.');
    return account;
  }

  private assertDatabasePath(filePath: string): string {
    if (typeof filePath !== 'string' || filePath.length === 0 || !isAbsolute(filePath)) {
      throw new ServiceError('INVALID_PATH', 'Choose an absolute account database path.', {
        filePath: 'Select a location with the native file dialog.',
      });
    }
    if (extname(filePath).toLowerCase() !== '.db') {
      throw new ServiceError('INVALID_PATH', 'The account database must use a .db file.', {
        filePath: 'Choose a .db file.',
      });
    }
    const resolved = resolve(filePath);
    if (existsSync(resolved) && statSync(resolved).isDirectory()) {
      throw new ServiceError('INVALID_PATH', 'The account database path must be a file.', {
        filePath: 'Choose a .db file, not a folder.',
      });
    }
    // Account databases may live on a removable drive, so a link is not rejected here. The
    // canonical path is still compared so a link cannot alias the journal or workspace DB.
    const canonicalKey = pathComparisonKey(canonicalizeLocalPath(resolved).canonical);
    const protectedPaths = new Set([
      pathComparisonKey(
        canonicalizeLocalPath(join(this.deps.journal.dataRoot, DB_FILENAME)).canonical,
      ),
      pathComparisonKey(
        canonicalizeLocalPath(join(this.deps.journal.dataRoot, WORKSPACE_DB_FILENAME)).canonical,
      ),
    ]);
    if (protectedPaths.has(canonicalKey)) {
      throw new ServiceError(
        'INVALID_PATH',
        'The journal and workspace databases cannot be used as an account database.',
        { filePath: 'Choose a separate account database file.' },
      );
    }
    return resolved;
  }

  private assertNotRegistered(accountId: string): void {
    if (this.paths.get(accountId)) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_ALREADY_REGISTERED',
        'This account already has a registered database. Use Verify now instead.',
        { accountId },
      );
    }
  }

  private assertPathAvailable(resolved: string): void {
    const owner = this.paths.findByPath(resolved);
    if (owner) {
      throw new ServiceError(
        'DUPLICATE_STORAGE_PATH',
        'Another account already uses this database path.',
        { filePath: resolved },
      );
    }
  }

  private expectedFingerprint(accountId: string, stored: AccountDatabasePathRecord | null): string {
    const fingerprints = this.deps.integration.findAccountFingerprintsByAccountId(accountId);
    if (fingerprints.length > 1) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_FINGERPRINT_REQUIRED',
        'The account has more than one fingerprint mapping. Resolve the duplicate before storing its database.',
        { accountId },
      );
    }
    const fingerprint = fingerprints[0] ?? stored?.accountFingerprint ?? null;
    if (!fingerprint) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_FINGERPRINT_REQUIRED',
        'Register the MT5 account fingerprint before creating an account database.',
        { accountId: 'Map the MT5 account fingerprint in EA Integration first.' },
      );
    }
    return fingerprint;
  }

  private openOptions(
    accountId: string,
    filename: string,
    stored: AccountDatabasePathRecord | null,
    create: boolean,
  ): OpenAccountDatabaseOptions {
    return {
      filename,
      migrationsDir: this.deps.migrationsDir,
      identity: {
        accountId,
        accountFingerprint: this.expectedFingerprint(accountId, stored),
        catalogueRevision: ACCOUNT_CATALOGUE_REVISION,
      },
      catalogue: readCatalogueSnapshot(this.deps.journal.db),
      appVersion: this.deps.journal.appVersion,
      create,
    };
  }

  private persistVerified(
    accountId: string,
    databasePath: string,
    verification: AccountDatabaseVerification,
  ): AccountDatabasePathRecord {
    const duplicate = this.paths.findByUuid(verification.identity.accountDbUuid, accountId);
    if (duplicate) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_REFUSED',
        'The same account database is already registered to another account.',
        { status: 'wrong_account', filePath: databasePath },
      );
    }
    return this.paths.save({
      accountId,
      databasePath,
      status: 'verified',
      accountDbUuid: verification.identity.accountDbUuid,
      accountFingerprint: verification.identity.accountFingerprint,
      schemaVersion: verification.schemaVersion,
      lastVerifiedAtUtc: new Date().toISOString(),
      lastErrorCode: null,
      lastErrorMessage: null,
    });
  }

  private view(
    account: AccountRecord,
    record: AccountDatabasePathRecord | null,
  ): AccountStorageAccountView {
    const lastMove = record ? this.moves.latestCommittedForAccount(account.id) : null;
    const retainedSourcePath =
      lastMove &&
      record &&
      samePath(lastMove.targetPath, record.databasePath) &&
      !samePath(lastMove.sourcePath, lastMove.targetPath)
        ? lastMove.sourcePath
        : null;
    return {
      accountId: account.id,
      accountAlias: account.accountAlias,
      displayName: account.displayName,
      broker: account.broker,
      server: account.server,
      baseCurrency: account.baseCurrency,
      databasePath: record?.databasePath ?? null,
      permissionWarning: record?.databasePath
        ? detectFilePermissionWarning(record.databasePath)
        : null,
      status: record?.status ?? 'unverified',
      accountDbUuid: record?.accountDbUuid ?? null,
      accountFingerprint: record?.accountFingerprint ?? null,
      schemaVersion: record?.schemaVersion ?? null,
      lastVerifiedAtUtc: record?.lastVerifiedAtUtc ?? null,
      lastErrorCode: record?.lastErrorCode ?? null,
      lastErrorMessage: record?.lastErrorMessage ?? null,
      retainedSourcePath,
    };
  }

  private locations(): AccountStorageSnapshot['locations'] {
    return {
      evidenceRoot: join(this.deps.journal.dataRoot, EVIDENCE_DIRECTORY),
      backupRoot: this.deps.journal.data.backupsDirectory(),
      outboxPath: this.deps.journal.integration.outboxDirectory(),
    };
  }

  private removeFailedCreate(filePath: string): void {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        rmSync(`${filePath}${suffix}`, { force: true });
      } catch {
        // Best effort: the verification error remains the primary failure.
      }
    }
  }

  private refusal(error: unknown, filePath: string): ServiceError {
    if (error instanceof ServiceError) return error;
    const refusal = this.statusFor(error);
    return new ServiceError('ACCOUNT_STORAGE_REFUSED', refusal.message, {
      status: refusal.status,
      filePath,
      code: refusal.code,
    });
  }

  private statusFor(error: unknown): Refusal {
    if (error instanceof AccountDatabaseError) {
      if (
        error.code === 'ACCOUNT_DB_LOCKED' ||
        error.code === 'ACCOUNT_DB_ALREADY_OPEN' ||
        error.code === 'ACCOUNT_DB_PATH_IN_USE'
      ) {
        return { status: 'locked', code: error.code, message: error.message };
      }
      if (
        error.code === 'ACCOUNT_DB_IDENTITY_MISSING' ||
        error.code === 'ACCOUNT_DB_IDENTITY_INVALID' ||
        error.code === 'ACCOUNT_DB_IDENTITY_MISMATCH'
      ) {
        return { status: 'wrong_account', code: error.code, message: error.message };
      }
      if (
        error.code === 'ACCOUNT_DB_SCHEMA_NEWER' ||
        error.code === 'ACCOUNT_DB_SCHEMA_MISMATCH' ||
        error.code === 'ACCOUNT_DB_UNRECOGNIZED' ||
        error.code === 'ACCOUNT_DB_CATALOGUE_MISMATCH' ||
        error.code === 'ACCOUNT_DB_CATALOGUE_REVISION_MISMATCH' ||
        error.code === 'ACCOUNT_DB_MIGRATION_FAILED'
      ) {
        return { status: 'schema_mismatch', code: error.code, message: error.message };
      }
      return { status: 'unavailable', code: error.code, message: error.message };
    }
    return {
      status: 'unavailable',
      code: 'ACCOUNT_STORAGE_ERROR',
      message:
        error instanceof Error ? error.message : 'The account database could not be verified.',
    };
  }
}
