import { statSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { ACCOUNT_FINGERPRINT_PATTERN } from '@shared/integration-schemas';
import { isUuid, uuidv7 } from '@domain/trading/uuid';
import { AccountDatabaseError } from './account-errors';
import { bootstrapJournalDatabase, buildJournalRuntime, type JournalRuntime } from './database';
import { openReadOnlyDatabase, type JournalDatabase } from './connection';
import { MigrationError, MigrationRunner } from './migration-runner';
import {
  AccountDatabaseMetaRepository,
  type AccountDatabaseIdentity,
  type AccountDatabaseIdentityInput,
} from '../repositories/account-database-meta-repository';
import {
  SHARED_CATALOGUE_TABLES,
  replicateCatalogueSnapshot,
  verifyCatalogueSnapshot,
  type CatalogueSnapshot,
} from '../services/catalogue-replication';

export interface OpenAccountDatabaseOptions {
  /** Absolute path to the account database file. */
  filename: string;
  migrationsDir: string;
  identity: AccountDatabaseIdentityInput;
  /** Snapshot of the shared catalogue that must be replicated with identical UUIDs. */
  catalogue: CatalogueSnapshot;
  appVersion?: string;
  /** Create the file when it does not exist. Existing files are always opened, never replaced. */
  create?: boolean;
}

export interface AccountRuntime extends JournalRuntime {
  filename: string;
  identity: AccountDatabaseIdentity;
  close(): void;
}

function validateOptions(options: OpenAccountDatabaseOptions): void {
  if (!options.filename || !isAbsolute(options.filename)) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INVALID_OPTIONS',
      'The account database filename must be an absolute path.',
      { filename: options.filename },
    );
  }
  if (!options.migrationsDir) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INVALID_OPTIONS',
      'The migrations directory is required.',
    );
  }
  try {
    if (!statSync(options.migrationsDir).isDirectory()) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INVALID_OPTIONS',
        'The migrations path is not a directory.',
      );
    }
  } catch (error) {
    if (error instanceof AccountDatabaseError) throw error;
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INVALID_OPTIONS',
      'The migrations directory is unavailable.',
      { migrationsDir: options.migrationsDir },
      error,
    );
  }
  if (!isUuid(options.identity.accountId)) {
    throw new AccountDatabaseError('ACCOUNT_DB_INVALID_OPTIONS', 'The account ID must be a UUID.', {
      accountId: options.identity.accountId,
    });
  }
  if (!ACCOUNT_FINGERPRINT_PATTERN.test(options.identity.accountFingerprint)) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INVALID_OPTIONS',
      'The account fingerprint must be a canonical mt5fp1 value.',
    );
  }
  if (
    !Number.isInteger(options.identity.catalogueRevision) ||
    options.identity.catalogueRevision < 0
  ) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INVALID_OPTIONS',
      'The catalogue revision must be a non-negative integer.',
      { catalogueRevision: options.identity.catalogueRevision },
    );
  }
  if (!Array.isArray(options.catalogue.tables)) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INVALID_OPTIONS',
      'The catalogue snapshot is invalid.',
    );
  }
  const knownTables = new Set<string>(SHARED_CATALOGUE_TABLES);
  const seenTables = new Set<string>();
  for (const table of options.catalogue.tables) {
    if (!knownTables.has(table.table) || table.columns.length === 0) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INVALID_OPTIONS',
        'The catalogue snapshot contains an unsupported table.',
        { table: table.table },
      );
    }
    if (seenTables.has(table.table)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INVALID_OPTIONS',
        'The catalogue snapshot contains a duplicate table.',
        { table: table.table },
      );
    }
    seenTables.add(table.table);
  }
  for (const table of SHARED_CATALOGUE_TABLES) {
    if (!seenTables.has(table)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INVALID_OPTIONS',
        'The catalogue snapshot is missing a shared catalogue table.',
        { table },
      );
    }
  }
}

/** Returns true when the file already existed, false when it is absent. */
function inspectDatabaseFile(filename: string): boolean {
  let parent;
  try {
    parent = statSync(dirname(filename));
  } catch (error) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_UNAVAILABLE',
      'The account database location is unavailable.',
      { filename },
      error,
    );
  }
  if (!parent.isDirectory()) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_UNAVAILABLE',
      'The account database location is not a directory.',
      { filename },
    );
  }
  try {
    const stat = statSync(filename);
    if (!stat.isFile()) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_UNAVAILABLE',
        'The account database path is not a regular file.',
        { filename },
      );
    }
    if (stat.size === 0) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_EMPTY',
        'The account database file is empty and will not be replaced.',
        { filename },
      );
    }
    return true;
  } catch (error) {
    if (error instanceof AccountDatabaseError) throw error;
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw new AccountDatabaseError(
      'ACCOUNT_DB_UNAVAILABLE',
      'The account database file cannot be inspected.',
      { filename },
      error,
    );
  }
}

function assertRecognizedAccountDatabase(db: JournalDatabase): void {
  const row = db
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
    )
    .get() as { present: number } | undefined;
  if (!row) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_UNRECOGNIZED',
      'The existing file is not a migrated journal database.',
    );
  }
  const applied = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as {
    count: number;
  };
  if (applied.count === 0) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_UNRECOGNIZED',
      'The existing file has no applied journal migrations.',
    );
  }
}

function assertForeignKeyIntegrity(db: JournalDatabase): void {
  const violations = db.pragma('foreign_key_check') as unknown[];
  if (violations.length > 0) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_INTEGRITY_FAILED',
      'The account database failed its local foreign-key check.',
      { violations: violations.length },
    );
  }
}

function assertIdentityMatches(
  stored: AccountDatabaseIdentity,
  expected: AccountDatabaseIdentityInput,
): void {
  if (
    stored.accountId !== expected.accountId ||
    stored.accountFingerprint !== expected.accountFingerprint
  ) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_IDENTITY_MISMATCH',
      'The account database belongs to a different account.',
      {
        storedAccountId: stored.accountId,
        expectedAccountId: expected.accountId,
      },
    );
  }
  if (stored.catalogueRevision !== expected.catalogueRevision) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_CATALOGUE_REVISION_MISMATCH',
      'The account database was built from a different catalogue revision.',
      {
        storedCatalogueRevision: stored.catalogueRevision,
        expectedCatalogueRevision: expected.catalogueRevision,
      },
    );
  }
}

function mapAccountError(error: unknown, filename: string): AccountDatabaseError {
  if (error instanceof AccountDatabaseError) return error;
  if (error instanceof MigrationError) {
    if (/newer than the bundled schema/i.test(error.message)) {
      return new AccountDatabaseError(
        'ACCOUNT_DB_SCHEMA_NEWER',
        error.message,
        { filename },
        error,
      );
    }
    if (
      /checksum mismatch|older than the bundled schema|unknown migration version|user_version/i.test(
        error.message,
      )
    ) {
      return new AccountDatabaseError(
        'ACCOUNT_DB_SCHEMA_MISMATCH',
        error.message,
        { filename },
        error,
      );
    }
    return new AccountDatabaseError(
      'ACCOUNT_DB_MIGRATION_FAILED',
      error.message,
      { filename },
      error,
    );
  }

  const code =
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : null;
  const message = error instanceof Error ? error.message : String(error);

  if (
    code === 'SQLITE_NOTADB' ||
    code === 'SQLITE_CORRUPT' ||
    /file is not a database/i.test(message)
  ) {
    return new AccountDatabaseError(
      'ACCOUNT_DB_CORRUPT',
      'The account database file is corrupt and was left untouched.',
      { filename },
      error,
    );
  }
  if (code === 'ENOENT') {
    return new AccountDatabaseError(
      'ACCOUNT_DB_MISSING',
      'The account database file disappeared before it could be opened.',
      { filename },
      error,
    );
  }
  if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') {
    return new AccountDatabaseError(
      'ACCOUNT_DB_LOCKED',
      'The account database is locked by another process.',
      { filename },
      error,
    );
  }
  if (
    code === 'SQLITE_CANTOPEN' ||
    code === 'SQLITE_READONLY' ||
    code === 'SQLITE_IOERR' ||
    code === 'SQLITE_FULL' ||
    code === 'SQLITE_PERM' ||
    code === 'EACCES' ||
    code === 'EPERM' ||
    code === 'EROFS' ||
    code === 'ENOSPC' ||
    code === 'ENOTDIR'
  ) {
    return new AccountDatabaseError(
      'ACCOUNT_DB_UNAVAILABLE',
      'The account database is unavailable.',
      { filename },
      error,
    );
  }
  return new AccountDatabaseError(
    'ACCOUNT_DB_OPEN_FAILED',
    'The account database could not be opened.',
    { filename },
    error,
  );
}

export function openAccountRuntime(options: OpenAccountDatabaseOptions): AccountRuntime {
  validateOptions(options);
  const existed = inspectDatabaseFile(options.filename);
  if (!existed && options.create !== true) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_MISSING',
      'The account database does not exist and creation was not requested.',
      { filename: options.filename },
    );
  }

  let bootstrap;
  try {
    bootstrap = bootstrapJournalDatabase({
      dataRoot: dirname(options.filename),
      filename: options.filename,
      migrationsDir: options.migrationsDir,
      appVersion: options.appVersion,
      beforeMigrate: existed ? assertRecognizedAccountDatabase : undefined,
    });
  } catch (error) {
    throw mapAccountError(error, options.filename);
  }

  try {
    const meta = new AccountDatabaseMetaRepository(bootstrap.db);
    let identity: AccountDatabaseIdentity;
    if (existed) {
      const stored = meta.read();
      if (!stored) {
        throw new AccountDatabaseError(
          'ACCOUNT_DB_IDENTITY_MISSING',
          'The existing database has no account identity and was not adopted.',
          { filename: options.filename },
        );
      }
      assertIdentityMatches(stored, options.identity);
      verifyCatalogueSnapshot(bootstrap.db, options.catalogue);
      identity = stored;
    } else {
      identity = { accountDbUuid: uuidv7(), ...options.identity };
      const initialize = bootstrap.db.transaction(() => {
        replicateCatalogueSnapshot(bootstrap.db, options.catalogue);
        meta.write(identity);
      });
      initialize();
      verifyCatalogueSnapshot(bootstrap.db, options.catalogue);
    }
    assertForeignKeyIntegrity(bootstrap.db);

    const runtime = buildJournalRuntime(bootstrap, { seedReferenceCatalogue: false });
    return {
      ...runtime,
      filename: bootstrap.filename,
      identity,
      close: () => {
        if (bootstrap.db.open) bootstrap.db.close();
      },
    };
  } catch (error) {
    if (bootstrap.db.open) bootstrap.db.close();
    throw mapAccountError(error, options.filename);
  }
}

export interface AccountDatabaseVerification {
  identity: AccountDatabaseIdentity;
  schemaVersion: number;
}

/**
 * Verifies an existing account database without migrating, adopting or replacing it. The file
 * is opened read-only so a failed check can never mutate the user's data.
 */
export function verifyAccountDatabaseReadOnly(
  options: OpenAccountDatabaseOptions,
): AccountDatabaseVerification {
  validateOptions(options);
  const existed = inspectDatabaseFile(options.filename);
  if (!existed) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_MISSING',
      'The account database does not exist and was not created.',
      { filename: options.filename },
    );
  }

  let db: JournalDatabase;
  try {
    db = openReadOnlyDatabase({ filename: options.filename });
  } catch (error) {
    throw mapAccountError(error, options.filename);
  }

  try {
    assertRecognizedAccountDatabase(db);
    const integrity = db.pragma('integrity_check', { simple: true }) as string;
    if (integrity !== 'ok') {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_INTEGRITY_FAILED',
        'The account database failed its local integrity check.',
        { filename: options.filename, result: integrity },
      );
    }
    assertForeignKeyIntegrity(db);

    let schemaVersion: number;
    try {
      schemaVersion = new MigrationRunner(db, options.migrationsDir, 'verify').verifyOnly();
    } catch (error) {
      throw mapAccountError(error, options.filename);
    }

    const stored = new AccountDatabaseMetaRepository(db).read();
    if (!stored) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_IDENTITY_MISSING',
        'The existing database has no account identity and was not adopted.',
        { filename: options.filename },
      );
    }
    assertIdentityMatches(stored, options.identity);
    verifyCatalogueSnapshot(db, options.catalogue);

    return { identity: stored, schemaVersion };
  } catch (error) {
    throw mapAccountError(error, options.filename);
  } finally {
    if (db.open) db.close();
  }
}
