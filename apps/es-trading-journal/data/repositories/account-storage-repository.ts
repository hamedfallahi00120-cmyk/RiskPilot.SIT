import type { JournalDatabase } from '../db/connection';

export type AccountStorageMode = 'legacy_shared' | 'dedicated';

export type AccountStorageHistoryAction = 'registered' | 'storage_assigned' | 'storage_changed';

export interface AccountStorageRecord {
  accountId: string;
  storageMode: AccountStorageMode;
  storageRelpath: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface AccountStorageHistoryRecord {
  id: string;
  accountId: string;
  action: AccountStorageHistoryAction;
  previousStorageMode: AccountStorageMode | null;
  previousStorageRelpath: string | null;
  newStorageMode: AccountStorageMode;
  newStorageRelpath: string;
  detailsJson: string | null;
  createdAtUtc: string;
}

interface AccountStorageRow {
  account_id: string;
  storage_mode: AccountStorageMode;
  storage_relpath: string;
  created_at_utc: string;
  updated_at_utc: string;
}

interface AccountStorageHistoryRow {
  id: string;
  account_id: string;
  action: AccountStorageHistoryAction;
  previous_storage_mode: AccountStorageMode | null;
  previous_storage_relpath: string | null;
  new_storage_mode: AccountStorageMode;
  new_storage_relpath: string;
  details_json: string | null;
  created_at_utc: string;
}

export interface InsertAccountStorageOptions {
  accountId: string;
  storageMode: AccountStorageMode;
  storageRelpath: string;
}

export interface InsertAccountStorageHistoryOptions {
  id: string;
  accountId: string;
  action: AccountStorageHistoryAction;
  previousStorageMode: AccountStorageMode | null;
  previousStorageRelpath: string | null;
  newStorageMode: AccountStorageMode;
  newStorageRelpath: string;
  detailsJson?: string | null;
}

function mapStorage(row: AccountStorageRow): AccountStorageRecord {
  return {
    accountId: row.account_id,
    storageMode: row.storage_mode,
    storageRelpath: row.storage_relpath,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

function mapHistory(row: AccountStorageHistoryRow): AccountStorageHistoryRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    action: row.action,
    previousStorageMode: row.previous_storage_mode,
    previousStorageRelpath: row.previous_storage_relpath,
    newStorageMode: row.new_storage_mode,
    newStorageRelpath: row.new_storage_relpath,
    detailsJson: row.details_json,
    createdAtUtc: row.created_at_utc,
  };
}

export class AccountStorageRepository {
  constructor(private readonly db: JournalDatabase) {}

  get(accountId: string): AccountStorageRecord | null {
    const row = this.db
      .prepare(
        `SELECT account_id, storage_mode, storage_relpath, created_at_utc, updated_at_utc
         FROM account_storage WHERE account_id = ?`,
      )
      .get(accountId) as AccountStorageRow | undefined;
    return row ? mapStorage(row) : null;
  }

  list(): AccountStorageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT account_id, storage_mode, storage_relpath, created_at_utc, updated_at_utc
         FROM account_storage ORDER BY account_id`,
      )
      .all() as AccountStorageRow[];
    return rows.map(mapStorage);
  }

  findByDedicatedPath(
    storageRelpath: string,
    excludeAccountId?: string,
  ): AccountStorageRecord | null {
    const row = this.db
      .prepare(
        `SELECT account_id, storage_mode, storage_relpath, created_at_utc, updated_at_utc
         FROM account_storage
         WHERE storage_mode = 'dedicated' AND storage_relpath = ?
           AND (? IS NULL OR account_id <> ?)
         LIMIT 1`,
      )
      .get(storageRelpath, excludeAccountId ?? null, excludeAccountId ?? null) as
      AccountStorageRow | undefined;
    return row ? mapStorage(row) : null;
  }

  insert(options: InsertAccountStorageOptions): void {
    this.db
      .prepare(
        `INSERT INTO account_storage
          (account_id, storage_mode, storage_relpath)
         VALUES (?, ?, ?)`,
      )
      .run(options.accountId, options.storageMode, options.storageRelpath);
  }

  updateStorage(accountId: string, storageMode: AccountStorageMode, storageRelpath: string): void {
    this.db
      .prepare(
        `UPDATE account_storage SET
           storage_mode = ?, storage_relpath = ?,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE account_id = ?`,
      )
      .run(storageMode, storageRelpath, accountId);
  }

  insertHistory(options: InsertAccountStorageHistoryOptions): void {
    this.db
      .prepare(
        `INSERT INTO account_storage_history
          (id, account_id, action, previous_storage_mode, previous_storage_relpath,
           new_storage_mode, new_storage_relpath, details_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        options.id,
        options.accountId,
        options.action,
        options.previousStorageMode,
        options.previousStorageRelpath,
        options.newStorageMode,
        options.newStorageRelpath,
        options.detailsJson ?? null,
      );
  }

  history(accountId: string): AccountStorageHistoryRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, account_id, action, previous_storage_mode, previous_storage_relpath,
                new_storage_mode, new_storage_relpath, details_json, created_at_utc
         FROM account_storage_history
         WHERE account_id = ?
         ORDER BY created_at_utc, id`,
      )
      .all(accountId) as AccountStorageHistoryRow[];
    return rows.map(mapHistory);
  }
}
