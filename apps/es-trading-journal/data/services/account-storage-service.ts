import { existsSync, rmSync } from 'node:fs';
import { extname, isAbsolute, join, resolve } from 'node:path';
import type {
  AccountStorageAccountView,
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
import { isUuid } from '@domain/trading/uuid';
import { AccountDatabaseError } from '../db/account-errors';
import {
  verifyAccountDatabaseReadOnly,
  type AccountDatabaseVerification,
  type OpenAccountDatabaseOptions,
} from '../db/account-database';
import type { AccountRuntimeRegistry } from '../db/account-runtime-registry';
import type { JournalRuntime } from '../db/database';
import type { WorkspaceRuntime } from '../db/workspace';
import type { AccountDatabasePathRecord } from '../repositories/account-database-path-repository';
import { AccountDatabasePathRepository } from '../repositories/account-database-path-repository';
import type { IntegrationRepository } from '../repositories/integration-repository';
import { readCatalogueSnapshot } from './catalogue-replication';
import { ServiceError } from './service-errors';

export interface AccountStorageServiceDeps {
  journal: JournalRuntime;
  workspace: WorkspaceRuntime;
  migrationsDir: string;
  runtimeRegistry: AccountRuntimeRegistry;
  integration: IntegrationRepository;
}

interface Refusal {
  status: AccountStorageStatus;
  code: string;
  message: string;
}

export class AccountStorageService {
  private readonly paths: AccountDatabasePathRepository;

  constructor(private readonly deps: AccountStorageServiceDeps) {
    this.paths = new AccountDatabasePathRepository(deps.workspace.db);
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
    return this.persistVerified(account, resolved, verification);
  }

  attachExisting(accountId: string, filePath: string): AccountStorageAccountView {
    const account = this.account(accountId);
    const resolved = this.assertDatabasePath(filePath);
    this.assertNotRegistered(accountId);
    this.assertPathAvailable(resolved);

    const options = this.openOptions(accountId, resolved, null, false);
    try {
      const verification = verifyAccountDatabaseReadOnly(options);
      return this.persistVerified(account, resolved, verification);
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
      return this.persistVerified(account, record.databasePath, verification);
    } catch (error) {
      const refusal = this.statusFor(error);
      const updated = this.paths.updateStatus(accountId, refusal.status, {
        code: refusal.code,
        message: refusal.message,
      });
      return this.view(account, updated);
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
    const protectedPaths = new Set([
      resolve(join(this.deps.journal.dataRoot, DB_FILENAME)),
      resolve(join(this.deps.journal.dataRoot, WORKSPACE_DB_FILENAME)),
    ]);
    if (protectedPaths.has(resolved)) {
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
    account: AccountRecord,
    databasePath: string,
    verification: AccountDatabaseVerification,
  ): AccountStorageAccountView {
    const duplicate = this.paths.findByUuid(verification.identity.accountDbUuid, account.id);
    if (duplicate) {
      throw new ServiceError(
        'ACCOUNT_STORAGE_REFUSED',
        'The same account database is already registered to another account.',
        { status: 'wrong_account', filePath: databasePath },
      );
    }
    const saved = this.paths.save({
      accountId: account.id,
      databasePath,
      status: 'verified',
      accountDbUuid: verification.identity.accountDbUuid,
      accountFingerprint: verification.identity.accountFingerprint,
      schemaVersion: verification.schemaVersion,
      lastVerifiedAtUtc: new Date().toISOString(),
      lastErrorCode: null,
      lastErrorMessage: null,
    });
    return this.view(account, saved);
  }

  private view(
    account: AccountRecord,
    record: AccountDatabasePathRecord | null,
  ): AccountStorageAccountView {
    return {
      accountId: account.id,
      accountAlias: account.accountAlias,
      displayName: account.displayName,
      broker: account.broker,
      server: account.server,
      baseCurrency: account.baseCurrency,
      databasePath: record?.databasePath ?? null,
      status: record?.status ?? 'unverified',
      accountDbUuid: record?.accountDbUuid ?? null,
      accountFingerprint: record?.accountFingerprint ?? null,
      schemaVersion: record?.schemaVersion ?? null,
      lastVerifiedAtUtc: record?.lastVerifiedAtUtc ?? null,
      lastErrorCode: record?.lastErrorCode ?? null,
      lastErrorMessage: record?.lastErrorMessage ?? null,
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
