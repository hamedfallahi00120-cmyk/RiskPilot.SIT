import { isSafeArchivePath } from '@domain/data-management/paths';
import { isUuid, uuidv7 } from '@domain/trading/uuid';
import { DB_FILENAME, WORKSPACE_DB_FILENAME } from '@shared/constants';
import type { JournalDatabase } from '../db/connection';
import type {
  AccountStorageHistoryRecord,
  AccountStorageMode,
  AccountStorageRecord,
  AccountStorageRepository,
} from '../repositories/account-storage-repository';
import { ServiceError } from './service-errors';

export interface RegisterAccountStorageInput {
  accountId: string;
  storageMode?: AccountStorageMode;
  storageRelpath?: string;
}

function assertAccountId(accountId: string): void {
  if (!isUuid(accountId)) {
    throw new ServiceError('VALIDATION_FAILED', 'The account ID is invalid.', {
      accountId: 'Use a UUID from the journal account registry.',
    });
  }
}

function assertStorageRelpath(storageRelpath: string, mode: AccountStorageMode): void {
  if (mode === 'legacy_shared') {
    if (storageRelpath !== DB_FILENAME) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'A legacy shared account must map to journal.db.',
        { storageRelpath: `Use ${DB_FILENAME} for legacy shared storage.` },
      );
    }
    return;
  }
  if (
    !isSafeArchivePath(storageRelpath) ||
    !storageRelpath.endsWith('.db') ||
    storageRelpath === DB_FILENAME ||
    storageRelpath === WORKSPACE_DB_FILENAME
  ) {
    throw new ServiceError('VALIDATION_FAILED', 'The account storage path is invalid.', {
      storageRelpath: 'Use a relative .db path outside journal.db and workspace.db.',
    });
  }
}

export class WorkspaceAccountRegistryService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly accounts: AccountStorageRepository,
  ) {}

  list(): AccountStorageRecord[] {
    return this.accounts.list();
  }

  get(accountId: string): AccountStorageRecord | null {
    return this.accounts.get(accountId);
  }

  history(accountId: string): AccountStorageHistoryRecord[] {
    assertAccountId(accountId);
    return this.accounts.history(accountId);
  }

  register(input: RegisterAccountStorageInput): AccountStorageRecord {
    assertAccountId(input.accountId);
    const storageMode = input.storageMode ?? 'legacy_shared';
    const storageRelpath = input.storageRelpath ?? DB_FILENAME;
    assertStorageRelpath(storageRelpath, storageMode);

    const transaction = this.db.transaction(() => {
      if (this.accounts.get(input.accountId)) {
        throw new ServiceError(
          'DUPLICATE_ACCOUNT_STORAGE',
          'The account is already registered in the workspace.',
          { accountId: 'This account already has a storage mapping.' },
        );
      }
      if (
        storageMode === 'dedicated' &&
        this.accounts.findByDedicatedPath(storageRelpath) !== null
      ) {
        throw new ServiceError(
          'DUPLICATE_STORAGE_PATH',
          'Another account already uses this storage path.',
          { storageRelpath: 'Choose a storage path that is not already registered.' },
        );
      }
      this.accounts.insert({
        accountId: input.accountId,
        storageMode,
        storageRelpath,
      });
      this.accounts.insertHistory({
        id: uuidv7(),
        accountId: input.accountId,
        action: 'registered',
        previousStorageMode: null,
        previousStorageRelpath: null,
        newStorageMode: storageMode,
        newStorageRelpath: storageRelpath,
      });
      const created = this.accounts.get(input.accountId);
      if (!created) {
        throw new ServiceError('DATABASE_ERROR', 'The account storage mapping was not saved.');
      }
      return created;
    });

    return transaction();
  }

  assignStorage(accountId: string, storageRelpath: string): AccountStorageRecord {
    assertAccountId(accountId);
    assertStorageRelpath(storageRelpath, 'dedicated');

    const transaction = this.db.transaction(() => {
      const existing = this.accounts.get(accountId);
      if (!existing) {
        throw new ServiceError('NOT_FOUND', 'The account is not registered in the workspace.');
      }
      if (existing.storageMode === 'dedicated' && existing.storageRelpath === storageRelpath) {
        return existing;
      }
      if (this.accounts.findByDedicatedPath(storageRelpath, accountId) !== null) {
        throw new ServiceError(
          'DUPLICATE_STORAGE_PATH',
          'Another account already uses this storage path.',
          { storageRelpath: 'Choose a storage path that is not already registered.' },
        );
      }
      this.accounts.updateStorage(accountId, 'dedicated', storageRelpath);
      this.accounts.insertHistory({
        id: uuidv7(),
        accountId,
        action: existing.storageMode === 'legacy_shared' ? 'storage_assigned' : 'storage_changed',
        previousStorageMode: existing.storageMode,
        previousStorageRelpath: existing.storageRelpath,
        newStorageMode: 'dedicated',
        newStorageRelpath: storageRelpath,
      });
      const updated = this.accounts.get(accountId);
      if (!updated) {
        throw new ServiceError('DATABASE_ERROR', 'The account storage mapping was not saved.');
      }
      return updated;
    });

    return transaction();
  }
}
