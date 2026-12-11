import { resolve } from 'node:path';
import { AccountDatabaseError } from './account-errors';
import {
  openAccountRuntime,
  type AccountRuntime,
  type OpenAccountDatabaseOptions,
} from './account-database';

/**
 * Keeps account runtimes explicitly owned and observable. One runtime per account and one
 * runtime per database file are enforced so two services never race on the same account.
 */
export class AccountRuntimeRegistry {
  private readonly byAccount = new Map<string, AccountRuntime>();
  private readonly byPath = new Map<string, AccountRuntime>();

  open(options: OpenAccountDatabaseOptions): AccountRuntime {
    if (this.byAccount.has(options.identity.accountId)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_ALREADY_OPEN',
        'The account database is already open.',
        { accountId: options.identity.accountId },
      );
    }
    const pathKey = resolve(options.filename);
    if (this.byPath.has(pathKey)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_PATH_IN_USE',
        'Another account runtime already owns this database file.',
        { filename: options.filename },
      );
    }

    const runtime = openAccountRuntime(options);
    const managed: AccountRuntime = {
      ...runtime,
      close: () => {
        this.byAccount.delete(runtime.identity.accountId);
        this.byPath.delete(pathKey);
        runtime.close();
      },
    };
    this.byAccount.set(runtime.identity.accountId, managed);
    this.byPath.set(pathKey, managed);
    return managed;
  }

  get(accountId: string): AccountRuntime | null {
    return this.byAccount.get(accountId) ?? null;
  }

  has(accountId: string): boolean {
    return this.byAccount.has(accountId);
  }

  list(): AccountRuntime[] {
    return [...this.byAccount.values()];
  }

  close(accountId: string): boolean {
    const runtime = this.byAccount.get(accountId);
    if (!runtime) return false;
    runtime.close();
    return true;
  }

  closeAll(): void {
    for (const runtime of [...this.byAccount.values()]) runtime.close();
  }
}
