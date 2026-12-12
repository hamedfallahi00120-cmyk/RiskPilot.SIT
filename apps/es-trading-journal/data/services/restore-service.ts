import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import Database from 'better-sqlite3';
import { isSafeArchivePath } from '@domain/data-management/paths';
import {
  BACKUP_EVIDENCE_PREFIX,
  DATA_FORMAT_VERSION,
  type BackupAccountIdentity,
  type BackupManifest,
  type RestoreRecoveryStatus,
  type RestoreScheduleResult,
} from '@domain/data-management/types';
import { backupManifestSchema } from '@shared/data-management-schemas';
import { ACCOUNT_DATABASE_META_KEYS } from '../repositories/account-database-meta-repository';
import { resolveInside, sha256File, writeFileAtomic } from './fs-utils';
import type { BackupService } from './backup-service';
import { ServiceError } from './service-errors';

interface PendingRestore {
  formatVersion: string;
  stagingId: string;
  stagingDir: string;
  safetyBackupPath: string;
  safetyBackupFileName: string;
  requestedAtUtc: string;
  account?: BackupAccountIdentity;
}

interface RestoreState {
  phase: 'swapping' | 'swapped' | 'rolled_back' | 'failed';
  stagingId: string;
  stagingDir: string;
  rollbackDir: string;
  liveDatabase: string;
  liveEvidence: string;
  safetyBackupFileName: string;
  startedAtUtc: string;
  account?: BackupAccountIdentity;
}

interface RestoreResult {
  status: 'applied' | 'failed' | 'rolled_back';
  completedAtUtc: string;
  stagingId: string | null;
  safetyBackupFileName: string | null;
  message: string | null;
}

/**
 * The storage a restore operates on. Workspace restores are built from the data root; an
 * account restore points `databasePath` and `dataRoot` at the selected account so no other
 * account file or evidence directory is touched.
 */
export interface RestoreTarget {
  /** Base directory that relative evidence paths resolve against (contains `evidence/`). */
  dataRoot: string;
  /** Directory holding staging folders, pending markers and rollback folders. */
  restoreRoot: string;
  /** Live database file that is replaced by the swap. */
  databasePath: string;
  /** When present, the restore refuses any archive for a different account. */
  account?: BackupAccountIdentity;
}

export type RestoreLocation = string | RestoreTarget;

const RESTORE_FORMAT_VERSION = DATA_FORMAT_VERSION;

export function workspaceRestoreTarget(dataRoot: string): RestoreTarget {
  return {
    dataRoot,
    restoreRoot: join(dataRoot, 'restore'),
    databasePath: join(dataRoot, 'journal.db'),
  };
}

export function resolveRestoreTarget(location: RestoreLocation): RestoreTarget {
  return typeof location === 'string' ? workspaceRestoreTarget(location) : location;
}

/** Kept for callers that only need the workspace restore directory. */
export function restoreRoot(dataRoot: string): string {
  return join(dataRoot, 'restore');
}

function pendingPath(target: RestoreTarget): string {
  return join(target.restoreRoot, 'pending-restore.json');
}

function statePath(target: RestoreTarget): string {
  return join(target.restoreRoot, 'restore-state.json');
}

function resultPath(target: RestoreTarget): string {
  return join(target.restoreRoot, 'last-restore-result.json');
}

function liveEvidencePath(target: RestoreTarget): string {
  return join(target.dataRoot, 'evidence');
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

function sameAccountIdentity(
  left: BackupAccountIdentity | undefined,
  right: BackupAccountIdentity | undefined,
): boolean {
  if (!left || !right) return left === right;
  return (
    left.accountDbUuid === right.accountDbUuid &&
    left.accountId === right.accountId &&
    left.accountFingerprint === right.accountFingerprint &&
    left.catalogueRevision === right.catalogueRevision
  );
}

function accountMismatch(): ServiceError {
  return new ServiceError(
    'ACCOUNT_BACKUP_IDENTITY_MISMATCH',
    'The backup belongs to a different account than the restore target. Nothing was changed.',
  );
}

export function scheduleRestore(
  backupService: BackupService,
  stagingId: string,
  confirmed: boolean,
  location: RestoreLocation,
): RestoreScheduleResult {
  const target = resolveRestoreTarget(location);
  if (!confirmed) {
    throw new ServiceError('RESTORE_NOT_CONFIRMED', 'The restore was not explicitly confirmed.');
  }
  if (existsSync(pendingPath(target))) {
    throw new ServiceError(
      'RESTORE_ALREADY_PENDING',
      'A restore is already waiting to be applied. Restart the app to complete it.',
    );
  }
  const stagingDir = backupService.stagingDirectory(stagingId);
  if (!existsSync(stagingDir)) {
    throw new ServiceError('STAGING_MISSING', 'The staged restore no longer exists.');
  }
  const manifest = readStagedManifest(stagingDir);
  verifyStagedFiles(stagingDir, manifest, target.account);
  const safety = backupService.createManagedBackup();
  const pending: PendingRestore = {
    formatVersion: RESTORE_FORMAT_VERSION,
    stagingId,
    stagingDir,
    safetyBackupPath: join(backupService.backupsDirectory(), safety.fileName),
    safetyBackupFileName: safety.fileName,
    requestedAtUtc: new Date().toISOString(),
    ...(target.account ? { account: { ...target.account } } : {}),
  };
  writeFileAtomic(pendingPath(target), `${JSON.stringify(pending, null, 2)}\n`);
  return {
    scheduled: true,
    stagingId,
    safetyBackupFileName: safety.fileName,
    safetyBackupPath: pending.safetyBackupPath,
    requestedAtUtc: pending.requestedAtUtc,
  };
}

export interface PendingRestoreOutcome {
  applied: boolean;
  message: string | null;
}

export function applyPendingRestoreIfAny(location: RestoreLocation): PendingRestoreOutcome {
  const target = resolveRestoreTarget(location);
  const pendingFile = pendingPath(target);
  const pending = readJson<PendingRestore>(pendingFile);
  if (!pending) {
    if (existsSync(pendingFile)) {
      const message = 'The pending restore marker was unreadable and was discarded.';
      writeResult(target, {
        status: 'failed',
        completedAtUtc: new Date().toISOString(),
        stagingId: null,
        safetyBackupFileName: null,
        message,
      });
      rmSync(pendingFile, { force: true });
      cleanupOrphanStaging(target, null);
      return { applied: false, message };
    }
    recoverInterruptedRestore(target);
    cleanupOrphanStaging(target, null);
    return { applied: false, message: null };
  }
  if (pending.formatVersion !== RESTORE_FORMAT_VERSION) {
    writeResult(target, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message: 'The pending restore format is not supported.',
    });
    rmSync(pendingFile, { force: true });
    cleanupOrphanStaging(target, null);
    return { applied: false, message: 'The pending restore format is not supported.' };
  }
  if (!sameAccountIdentity(pending.account, target.account)) {
    const message = accountMismatch().message;
    writeResult(target, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message,
    });
    rmSync(pendingFile, { force: true });
    cleanupOrphanStaging(target, null);
    return { applied: false, message };
  }
  const stagingDir = assertInside(target.restoreRoot, pending.stagingDir);
  if (!existsSync(stagingDir)) {
    if (existsSync(statePath(target))) {
      recoverInterruptedRestore(target);
      rmSync(pendingFile, { force: true });
      return {
        applied: false,
        message: 'The staged restore was missing; interrupted-restore recovery was attempted.',
      };
    }
    writeResult(target, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message: 'The staged restore was missing at startup.',
    });
    rmSync(pendingFile, { force: true });
    return { applied: false, message: 'The staged restore was missing at startup.' };
  }
  const rollbackDir = join(
    target.restoreRoot,
    `rollback-${timestampSlug(new Date())}-${randomUUID().slice(0, 8)}`,
  );
  const state: RestoreState = {
    phase: 'swapping',
    stagingId: pending.stagingId,
    stagingDir,
    rollbackDir,
    liveDatabase: target.databasePath,
    liveEvidence: liveEvidencePath(target),
    safetyBackupFileName: pending.safetyBackupFileName,
    startedAtUtc: new Date().toISOString(),
    ...(target.account ? { account: { ...target.account } } : {}),
  };
  try {
    const manifest = readStagedManifest(stagingDir);
    verifyStagedFiles(stagingDir, manifest, target.account);
    mkdirSync(rollbackDir, { recursive: true, mode: 0o700 });
    writeFileAtomic(statePath(target), `${JSON.stringify(state, null, 2)}\n`);
    swapIn(target, stagingDir, rollbackDir, manifest);
    state.phase = 'swapped';
    writeFileAtomic(statePath(target), `${JSON.stringify(state, null, 2)}\n`);
    rmSync(stagingDir, { recursive: true, force: true });
    return { applied: true, message: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The restore could not be applied.';
    rollbackSwap(target, rollbackDir);
    writeResult(target, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message,
    });
    rmSync(pendingFile, { force: true });
    rmSync(statePath(target), { force: true });
    return { applied: false, message };
  }
}

export function finalizePendingRestore(location: RestoreLocation): void {
  const target = resolveRestoreTarget(location);
  const pending = readJson<PendingRestore>(pendingPath(target));
  const state = readJson<RestoreState>(statePath(target));
  if (!pending || !state || state.phase !== 'swapped') return;
  const rollbackDir = assertInside(target.restoreRoot, state.rollbackDir);
  writeResult(target, {
    status: 'applied',
    completedAtUtc: new Date().toISOString(),
    stagingId: pending.stagingId,
    safetyBackupFileName: pending.safetyBackupFileName,
    message: null,
  });
  rmSync(pendingPath(target), { force: true });
  rmSync(statePath(target), { force: true });
  rmSync(rollbackDir, { recursive: true, force: true });
}

export function recoverInterruptedRestore(location: RestoreLocation): void {
  const target = resolveRestoreTarget(location);
  const state = readJson<RestoreState>(statePath(target));
  if (!state) return;
  let rollbackDir: string;
  let stagingDir: string;
  try {
    rollbackDir = assertInside(target.restoreRoot, state.rollbackDir);
    stagingDir = assertInside(target.restoreRoot, state.stagingDir);
  } catch {
    writeResult(target, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: state.stagingId,
      safetyBackupFileName: state.safetyBackupFileName,
      message: 'The restore recovery state contained an unsafe path and was discarded.',
    });
    rmSync(statePath(target), { force: true });
    rmSync(pendingPath(target), { force: true });
    return;
  }
  if (state.phase === 'swapping') {
    rollbackSwap(target, rollbackDir);
    writeResult(target, {
      status: 'rolled_back',
      completedAtUtc: new Date().toISOString(),
      stagingId: state.stagingId,
      safetyBackupFileName: state.safetyBackupFileName,
      message: 'An interrupted restore was rolled back at startup.',
    });
    rmSync(statePath(target), { force: true });
    rmSync(pendingPath(target), { force: true });
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(rollbackDir, { recursive: true, force: true });
    return;
  }
  if (state.phase === 'swapped') {
    if (!existsSync(join(rollbackDir, 'journal.db'))) {
      writeResult(target, {
        status: 'failed',
        completedAtUtc: new Date().toISOString(),
        stagingId: state.stagingId,
        safetyBackupFileName: state.safetyBackupFileName,
        message: 'The rollback copy was missing; the live database was left in place.',
      });
      rmSync(statePath(target), { force: true });
      rmSync(pendingPath(target), { force: true });
      rmSync(stagingDir, { recursive: true, force: true });
      return;
    }
    rollbackSwap(target, rollbackDir);
    writeResult(target, {
      status: 'rolled_back',
      completedAtUtc: new Date().toISOString(),
      stagingId: state.stagingId,
      safetyBackupFileName: state.safetyBackupFileName,
      message: 'A restore that did not complete startup validation was rolled back.',
    });
    rmSync(statePath(target), { force: true });
    rmSync(pendingPath(target), { force: true });
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(rollbackDir, { recursive: true, force: true });
    return;
  }
  rmSync(statePath(target), { force: true });
}

export function cleanupOrphanStaging(
  location: RestoreLocation,
  keepStagingId: string | null,
): void {
  const target = resolveRestoreTarget(location);
  if (!existsSync(target.restoreRoot)) return;
  for (const name of readdirSync(target.restoreRoot)) {
    if (!name.startsWith('staging-')) continue;
    const id = name.slice('staging-'.length);
    if (keepStagingId && id === keepStagingId) continue;
    rmSync(join(target.restoreRoot, name), { recursive: true, force: true });
  }
}

export function readRestoreRecoveryStatus(location: RestoreLocation): RestoreRecoveryStatus {
  const target = resolveRestoreTarget(location);
  const last = readJson<RestoreResult>(resultPath(target));
  return {
    lastResult: last,
    pending: existsSync(pendingPath(target)),
  };
}

function readStagedManifest(stagingDir: string): BackupManifest {
  const manifestPath = join(stagingDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new ServiceError('STAGING_MISSING', 'The staged restore manifest is missing.');
  }
  const parsed = backupManifestSchema.safeParse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  if (!parsed.success) {
    throw new ServiceError('STAGING_MISSING', 'The staged restore manifest is invalid.');
  }
  return parsed.data;
}

function readStagedIdentity(db: Database.Database): BackupAccountIdentity | null {
  try {
    const rows = db
      .prepare('SELECT key, value FROM app_meta WHERE key IN (?, ?, ?, ?)')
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

function verifyStagedFiles(
  stagingDir: string,
  manifest: BackupManifest,
  expectedAccount?: BackupAccountIdentity,
): void {
  const databasePath = join(stagingDir, 'journal.db');
  if (!existsSync(databasePath)) {
    throw new ServiceError('STAGING_MISSING', 'The staged database is missing.');
  }
  const stats = statSync(databasePath);
  if (stats.size !== manifest.database.bytes) {
    throw new ServiceError('STAGING_MISSING', 'The staged database size changed after validation.');
  }
  if (sha256File(databasePath) !== manifest.database.sha256) {
    throw new ServiceError('STAGING_MISSING', 'The staged database hash changed after validation.');
  }
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new ServiceError('STAGING_MISSING', 'The staged database failed its integrity check.');
    }
    const foreignKeyIssues = db.pragma('foreign_key_check') as unknown[];
    if (foreignKeyIssues.length > 0) {
      throw new ServiceError(
        'STAGING_MISSING',
        'The staged database contains broken foreign-key relationships.',
      );
    }
    if (expectedAccount) {
      if (!manifest.account) {
        throw new ServiceError(
          'ACCOUNT_BACKUP_IDENTITY_MISMATCH',
          'The staged backup has no account identity and cannot restore this account.',
        );
      }
      if (!sameAccountIdentity(manifest.account, expectedAccount)) throw accountMismatch();
      const stored = readStagedIdentity(db);
      if (!sameAccountIdentity(stored ?? undefined, expectedAccount)) throw accountMismatch();
    } else if (manifest.account) {
      const stored = readStagedIdentity(db);
      if (stored && !sameAccountIdentity(stored, manifest.account)) {
        throw new ServiceError(
          'ACCOUNT_BACKUP_IDENTITY_MISMATCH',
          'The staged database identity does not match its manifest.',
        );
      }
    }
  } finally {
    db.close();
  }
  for (const entry of manifest.evidence) {
    if (
      !isSafeArchivePath(entry.relativePath) ||
      !entry.relativePath.startsWith(BACKUP_EVIDENCE_PREFIX)
    ) {
      throw new ServiceError('INVALID_PATH', 'A staged evidence path is not safe.');
    }
    const target = resolveInside(stagingDir, entry.relativePath);
    if (!existsSync(target)) {
      throw new ServiceError('STAGING_MISSING', 'A staged evidence file is missing.');
    }
    const evidenceStats = statSync(target);
    if (evidenceStats.size !== entry.bytes || sha256File(target) !== entry.sha256) {
      throw new ServiceError('STAGING_MISSING', 'A staged evidence file changed after validation.');
    }
  }
}

function swapIn(
  target: RestoreTarget,
  stagingDir: string,
  rollbackDir: string,
  manifest: BackupManifest,
): void {
  const liveDb = target.databasePath;
  const liveEvidence = liveEvidencePath(target);
  if (existsSync(liveDb)) renameSync(liveDb, join(rollbackDir, 'journal.db'));
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${liveDb}${suffix}`;
    if (existsSync(sidecar)) renameSync(sidecar, join(rollbackDir, `journal.db${suffix}`));
  }
  if (existsSync(liveEvidence)) renameSync(liveEvidence, join(rollbackDir, 'evidence'));

  const stagedDb = join(stagingDir, 'journal.db');
  if (!existsSync(stagedDb)) {
    throw new Error('The staged database disappeared before the swap.');
  }
  renameSync(stagedDb, liveDb);
  for (const entry of manifest.evidence) {
    const source = resolveInside(stagingDir, entry.relativePath);
    const targetPath = resolveInside(target.dataRoot, entry.relativePath);
    mkdirSync(dirname(targetPath), { recursive: true, mode: 0o700 });
    renameSync(source, targetPath);
  }
}

function rollbackSwap(target: RestoreTarget, rollbackDir: string): void {
  const liveDb = target.databasePath;
  const liveEvidence = liveEvidencePath(target);
  const rollbackDb = join(rollbackDir, 'journal.db');
  if (existsSync(rollbackDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(`${liveDb}${suffix}`, { force: true });
    }
    renameSync(rollbackDb, liveDb);
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = join(rollbackDir, `journal.db${suffix}`);
      if (existsSync(sidecar)) renameSync(sidecar, `${liveDb}${suffix}`);
    }
  }
  const rollbackEvidence = join(rollbackDir, 'evidence');
  if (existsSync(rollbackEvidence)) {
    rmSync(liveEvidence, { recursive: true, force: true });
    renameSync(rollbackEvidence, liveEvidence);
  }
}

function writeResult(target: RestoreTarget, result: RestoreResult): void {
  writeFileAtomic(resultPath(target), `${JSON.stringify(result, null, 2)}\n`);
}

function assertInside(root: string, target: string): string {
  const base = resolve(root);
  const resolved = resolve(target);
  if (resolved !== base && !resolved.startsWith(`${base}${sep}`)) {
    throw new ServiceError('INVALID_PATH', 'The restore staging path escapes managed storage.');
  }
  return resolved;
}

function timestampSlug(date: Date): string {
  return date
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
    .replace('T', '-');
}
