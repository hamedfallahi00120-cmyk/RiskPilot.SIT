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
  status: AccountStorageStatus;
  accountDbUuid: string | null;
  accountFingerprint: string | null;
  schemaVersion: number | null;
  lastVerifiedAtUtc: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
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
}
