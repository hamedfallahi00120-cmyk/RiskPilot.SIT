import type { FilePermissionWarningCode } from '@domain/security/permissions';

export type AccountStorageStatus =
  'verified' | 'unverified' | 'unavailable' | 'schema_mismatch' | 'wrong_account' | 'locked';

export interface AccountStorageAccountView {
  accountId: string;
  accountAlias: string;
  displayName: string;
  broker: string | null;
  server: string | null;
  baseCurrency: string;
  databasePath: string | null;
  /** Set when the database filesystem cannot enforce the app's owner-only modes. */
  permissionWarning: FilePermissionWarningCode | null;
  status: AccountStorageStatus;
  accountDbUuid: string | null;
  accountFingerprint: string | null;
  schemaVersion: number | null;
  lastVerifiedAtUtc: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  /**
   * The original file retained after the most recent completed move. It is never deleted by
   * the application; the owner removes it explicitly.
   */
  retainedSourcePath: string | null;
}

export interface AccountStorageMoveResult {
  account: AccountStorageAccountView;
  moveId: string;
  sourcePath: string;
  targetPath: string;
  safetyCopyPath: string;
  retainedSourcePath: string;
}

export interface AccountStorageRecoveryEntry {
  accountId: string;
  moveId: string;
  action: 'completed' | 'rolled_back' | 'abandoned';
  message: string;
}

export interface AccountStorageRecoveryReport {
  recovered: AccountStorageRecoveryEntry[];
}

/**
 * The account database path is stored per account. Evidence, backup and outbox locations stay
 * independent settings and are only reported here for transparency.
 */
export interface AccountStorageLocations {
  evidenceRoot: string;
  backupRoot: string;
  outboxPath: string;
}

export interface AccountStorageSnapshot {
  accounts: AccountStorageAccountView[];
  locations: AccountStorageLocations;
}

export interface AccountStorageBridge {
  snapshot(): Promise<AccountStorageSnapshot>;
  /** Opens a native save dialog, then creates and registers a new database. */
  createNew(accountId: string): Promise<AccountStorageAccountView | null>;
  /** Opens a native open dialog, then verifies and registers an existing database. */
  attachExisting(accountId: string): Promise<AccountStorageAccountView | null>;
  /** Verifies the already registered database without replacing it. */
  verify(accountId: string): Promise<AccountStorageAccountView>;
  /** Opens a native save dialog, then moves one account database and retains the source. */
  move(accountId: string): Promise<AccountStorageMoveResult | null>;
}
