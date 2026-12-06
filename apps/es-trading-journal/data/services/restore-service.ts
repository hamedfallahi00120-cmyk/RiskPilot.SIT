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
  type BackupManifest,
  type RestoreRecoveryStatus,
  type RestoreScheduleResult,
} from '@domain/data-management/types';
import { backupManifestSchema } from '@shared/data-management-schemas';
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
}

interface RestoreResult {
  status: 'applied' | 'failed' | 'rolled_back';
  completedAtUtc: string;
  stagingId: string | null;
  safetyBackupFileName: string | null;
  message: string | null;
}

const RESTORE_FORMAT_VERSION = DATA_FORMAT_VERSION;

export function restoreRoot(dataRoot: string): string {
  return join(dataRoot, 'restore');
}

function pendingPath(dataRoot: string): string {
  return join(restoreRoot(dataRoot), 'pending-restore.json');
}

function statePath(dataRoot: string): string {
  return join(restoreRoot(dataRoot), 'restore-state.json');
}

function resultPath(dataRoot: string): string {
  return join(restoreRoot(dataRoot), 'last-restore-result.json');
}

function liveDatabasePath(dataRoot: string): string {
  return join(dataRoot, 'journal.db');
}

function liveEvidencePath(dataRoot: string): string {
  return join(dataRoot, 'evidence');
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function scheduleRestore(
  backupService: BackupService,
  stagingId: string,
  confirmed: boolean,
  dataRoot: string,
): RestoreScheduleResult {
  if (!confirmed) {
    throw new ServiceError('RESTORE_NOT_CONFIRMED', 'The restore was not explicitly confirmed.');
  }
  if (existsSync(pendingPath(dataRoot))) {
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
  verifyStagedFiles(stagingDir, manifest);
  const safety = backupService.createManagedBackup();
  const pending: PendingRestore = {
    formatVersion: RESTORE_FORMAT_VERSION,
    stagingId,
    stagingDir,
    safetyBackupPath: join(backupService.backupsDirectory(), safety.fileName),
    safetyBackupFileName: safety.fileName,
    requestedAtUtc: new Date().toISOString(),
  };
  writeFileAtomic(pendingPath(dataRoot), `${JSON.stringify(pending, null, 2)}\n`);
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

export function applyPendingRestoreIfAny(dataRoot: string): PendingRestoreOutcome {
  const pendingFile = pendingPath(dataRoot);
  const pending = readJson<PendingRestore>(pendingFile);
  if (!pending) {
    if (existsSync(pendingFile)) {
      const message = 'The pending restore marker was unreadable and was discarded.';
      writeResult(dataRoot, {
        status: 'failed',
        completedAtUtc: new Date().toISOString(),
        stagingId: null,
        safetyBackupFileName: null,
        message,
      });
      rmSync(pendingFile, { force: true });
      cleanupOrphanStaging(dataRoot, null);
      return { applied: false, message };
    }
    recoverInterruptedRestore(dataRoot);
    cleanupOrphanStaging(dataRoot, null);
    return { applied: false, message: null };
  }
  if (pending.formatVersion !== RESTORE_FORMAT_VERSION) {
    writeResult(dataRoot, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message: 'The pending restore format is not supported.',
    });
    rmSync(pendingPath(dataRoot), { force: true });
    cleanupOrphanStaging(dataRoot, null);
    return { applied: false, message: 'The pending restore format is not supported.' };
  }
  const stagingDir = assertInside(restoreRoot(dataRoot), pending.stagingDir);
  if (!existsSync(stagingDir)) {
    if (existsSync(statePath(dataRoot))) {
      recoverInterruptedRestore(dataRoot);
      rmSync(pendingPath(dataRoot), { force: true });
      return {
        applied: false,
        message: 'The staged restore was missing; interrupted-restore recovery was attempted.',
      };
    }
    writeResult(dataRoot, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message: 'The staged restore was missing at startup.',
    });
    rmSync(pendingPath(dataRoot), { force: true });
    return { applied: false, message: 'The staged restore was missing at startup.' };
  }
  const rollbackDir = join(
    restoreRoot(dataRoot),
    `rollback-${timestampSlug(new Date())}-${randomUUID().slice(0, 8)}`,
  );
  const state: RestoreState = {
    phase: 'swapping',
    stagingId: pending.stagingId,
    stagingDir,
    rollbackDir,
    liveDatabase: liveDatabasePath(dataRoot),
    liveEvidence: liveEvidencePath(dataRoot),
    safetyBackupFileName: pending.safetyBackupFileName,
    startedAtUtc: new Date().toISOString(),
  };
  try {
    const manifest = readStagedManifest(stagingDir);
    verifyStagedFiles(stagingDir, manifest);
    mkdirSync(rollbackDir, { recursive: true, mode: 0o700 });
    writeFileAtomic(statePath(dataRoot), `${JSON.stringify(state, null, 2)}\n`);
    swapIn(dataRoot, stagingDir, rollbackDir, manifest);
    state.phase = 'swapped';
    writeFileAtomic(statePath(dataRoot), `${JSON.stringify(state, null, 2)}\n`);
    rmSync(stagingDir, { recursive: true, force: true });
    return { applied: true, message: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The restore could not be applied.';
    rollbackSwap(dataRoot, rollbackDir);
    writeResult(dataRoot, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: pending.stagingId,
      safetyBackupFileName: pending.safetyBackupFileName,
      message,
    });
    rmSync(pendingPath(dataRoot), { force: true });
    rmSync(statePath(dataRoot), { force: true });
    return { applied: false, message };
  }
}

export function finalizePendingRestore(dataRoot: string): void {
  const pending = readJson<PendingRestore>(pendingPath(dataRoot));
  const state = readJson<RestoreState>(statePath(dataRoot));
  if (!pending || !state || state.phase !== 'swapped') return;
  const rollbackDir = assertInside(restoreRoot(dataRoot), state.rollbackDir);
  writeResult(dataRoot, {
    status: 'applied',
    completedAtUtc: new Date().toISOString(),
    stagingId: pending.stagingId,
    safetyBackupFileName: pending.safetyBackupFileName,
    message: null,
  });
  rmSync(pendingPath(dataRoot), { force: true });
  rmSync(statePath(dataRoot), { force: true });
  rmSync(rollbackDir, { recursive: true, force: true });
}

export function recoverInterruptedRestore(dataRoot: string): void {
  const state = readJson<RestoreState>(statePath(dataRoot));
  if (!state) return;
  let rollbackDir: string;
  let stagingDir: string;
  try {
    rollbackDir = assertInside(restoreRoot(dataRoot), state.rollbackDir);
    stagingDir = assertInside(restoreRoot(dataRoot), state.stagingDir);
  } catch {
    writeResult(dataRoot, {
      status: 'failed',
      completedAtUtc: new Date().toISOString(),
      stagingId: state.stagingId,
      safetyBackupFileName: state.safetyBackupFileName,
      message: 'The restore recovery state contained an unsafe path and was discarded.',
    });
    rmSync(statePath(dataRoot), { force: true });
    rmSync(pendingPath(dataRoot), { force: true });
    return;
  }
  if (state.phase === 'swapping') {
    rollbackSwap(dataRoot, rollbackDir);
    writeResult(dataRoot, {
      status: 'rolled_back',
      completedAtUtc: new Date().toISOString(),
      stagingId: state.stagingId,
      safetyBackupFileName: state.safetyBackupFileName,
      message: 'An interrupted restore was rolled back at startup.',
    });
    rmSync(statePath(dataRoot), { force: true });
    rmSync(pendingPath(dataRoot), { force: true });
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(rollbackDir, { recursive: true, force: true });
    return;
  }
  if (state.phase === 'swapped') {
    if (!existsSync(join(rollbackDir, 'journal.db'))) {
      writeResult(dataRoot, {
        status: 'failed',
        completedAtUtc: new Date().toISOString(),
        stagingId: state.stagingId,
        safetyBackupFileName: state.safetyBackupFileName,
        message: 'The rollback copy was missing; the live database was left in place.',
      });
      rmSync(statePath(dataRoot), { force: true });
      rmSync(pendingPath(dataRoot), { force: true });
      rmSync(stagingDir, { recursive: true, force: true });
      return;
    }
    rollbackSwap(dataRoot, rollbackDir);
    writeResult(dataRoot, {
      status: 'rolled_back',
      completedAtUtc: new Date().toISOString(),
      stagingId: state.stagingId,
      safetyBackupFileName: state.safetyBackupFileName,
      message: 'A restore that did not complete startup validation was rolled back.',
    });
    rmSync(statePath(dataRoot), { force: true });
    rmSync(pendingPath(dataRoot), { force: true });
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(rollbackDir, { recursive: true, force: true });
    return;
  }
  rmSync(statePath(dataRoot), { force: true });
}

export function cleanupOrphanStaging(dataRoot: string, keepStagingId: string | null): void {
  const root = restoreRoot(dataRoot);
  if (!existsSync(root)) return;
  for (const name of readdirSync(root)) {
    if (!name.startsWith('staging-')) continue;
    const id = name.slice('staging-'.length);
    if (keepStagingId && id === keepStagingId) continue;
    rmSync(join(root, name), { recursive: true, force: true });
  }
}

export function readRestoreRecoveryStatus(dataRoot: string): RestoreRecoveryStatus {
  const last = readJson<RestoreResult>(resultPath(dataRoot));
  return {
    lastResult: last,
    pending: existsSync(pendingPath(dataRoot)),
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

function verifyStagedFiles(stagingDir: string, manifest: BackupManifest): void {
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
  dataRoot: string,
  stagingDir: string,
  rollbackDir: string,
  manifest: BackupManifest,
): void {
  const liveDb = liveDatabasePath(dataRoot);
  const liveEvidence = liveEvidencePath(dataRoot);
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
    const target = resolveInside(dataRoot, entry.relativePath);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    renameSync(source, target);
  }
}

function rollbackSwap(dataRoot: string, rollbackDir: string): void {
  const liveDb = liveDatabasePath(dataRoot);
  const liveEvidence = liveEvidencePath(dataRoot);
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

function writeResult(dataRoot: string, result: RestoreResult): void {
  writeFileAtomic(resultPath(dataRoot), `${JSON.stringify(result, null, 2)}\n`);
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
