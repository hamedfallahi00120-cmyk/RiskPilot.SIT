import { DB_SCHEMA_VERSION } from '@shared/constants';
import type {
  AccountStorageAccountView,
  AccountStorageBridge,
  AccountStorageSnapshot,
} from '@shared/account-storage-types';
import type { AccountRecord } from '@shared/trade-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import { uuidv7 } from '@domain/trading/uuid';

const PREVIEW_LOCATIONS = {
  evidenceRoot: 'preview://in-memory/evidence (not persisted)',
  backupRoot: 'preview://in-memory/backups (not persisted)',
  outboxPath: 'preview://in-memory/outbox (not persisted)',
};

export function createPreviewAccountStorage(accounts: AccountRecord[]): AccountStorageBridge {
  const registry = new Map<string, AccountStorageAccountView>();

  const findAccount = (accountId: string): AccountRecord => {
    const account = accounts.find((candidate) => candidate.id === accountId && !candidate.isDemo);
    if (!account) {
      throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The account was not found.' });
    }
    return account;
  };

  const viewFor = (account: AccountRecord): AccountStorageAccountView => {
    const registered = registry.get(account.id);
    return (
      registered ?? {
        accountId: account.id,
        accountAlias: account.accountAlias,
        displayName: account.displayName,
        broker: account.broker,
        server: account.server,
        baseCurrency: account.baseCurrency,
        databasePath: null,
        permissionWarning: null,
        status: 'unverified',
        accountDbUuid: null,
        accountFingerprint: null,
        schemaVersion: null,
        lastVerifiedAtUtc: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        retainedSourcePath: null,
      }
    );
  };

  const register = (accountId: string, prefix: string): AccountStorageAccountView => {
    const account = findAccount(accountId);
    if (registry.has(accountId)) {
      throw new TradeBridgeError({
        code: 'ACCOUNT_STORAGE_ALREADY_REGISTERED',
        message: 'This account already has a registered database. Use Verify now instead.',
      });
    }
    const safeAlias = account.accountAlias.replace(/[^A-Za-z0-9._-]+/g, '-');
    const registered: AccountStorageAccountView = {
      ...viewFor(account),
      databasePath: `preview://in-memory/${prefix}/${safeAlias}.db`,
      status: 'verified',
      accountDbUuid: uuidv7(),
      schemaVersion: DB_SCHEMA_VERSION,
      lastVerifiedAtUtc: new Date().toISOString(),
    };
    registry.set(accountId, registered);
    return registered;
  };

  return {
    snapshot: async (): Promise<AccountStorageSnapshot> => ({
      accounts: accounts.filter((account) => !account.isDemo).map((account) => viewFor(account)),
      locations: { ...PREVIEW_LOCATIONS },
    }),
    createNew: async (accountId) => register(accountId, 'created'),
    attachExisting: async (accountId) => register(accountId, 'attached'),
    verify: async (accountId) => {
      findAccount(accountId);
      const registered = registry.get(accountId);
      if (!registered) {
        throw new TradeBridgeError({
          code: 'ACCOUNT_STORAGE_NOT_REGISTERED',
          message: 'No database is registered for this account yet.',
        });
      }
      const verified: AccountStorageAccountView = {
        ...registered,
        status: 'verified',
        schemaVersion: DB_SCHEMA_VERSION,
        lastVerifiedAtUtc: new Date().toISOString(),
        lastErrorCode: null,
        lastErrorMessage: null,
      };
      registry.set(accountId, verified);
      return verified;
    },
    move: async (accountId) => {
      const account = findAccount(accountId);
      const registered = registry.get(accountId);
      if (!registered || !registered.databasePath) {
        throw new TradeBridgeError({
          code: 'ACCOUNT_STORAGE_NOT_REGISTERED',
          message: 'No database is registered for this account yet.',
        });
      }
      const safeAlias = account.accountAlias.replace(/[^A-Za-z0-9._-]+/g, '-');
      const sourcePath = registered.databasePath;
      const targetPath = `preview://in-memory/moved/${safeAlias}.db`;
      const safetyCopyPath = `preview://in-memory/safety/${safeAlias}.db`;
      const moved: AccountStorageAccountView = {
        ...registered,
        databasePath: targetPath,
        status: 'verified',
        lastVerifiedAtUtc: new Date().toISOString(),
        lastErrorCode: null,
        lastErrorMessage: null,
        retainedSourcePath: sourcePath,
      };
      registry.set(accountId, moved);
      return {
        account: moved,
        moveId: uuidv7(),
        sourcePath,
        targetPath,
        safetyCopyPath,
        retainedSourcePath: sourcePath,
      };
    },
  };
}
