import type { AccountStorageStatus } from '@shared/account-storage-types';
import type { JournalDatabase } from '../db/connection';

export interface AccountDatabasePathRecord {
  accountId: string;
  databasePath: string;
  status: AccountStorageStatus;
  accountDbUuid: string | null;
  accountFingerprint: string | null;
  schemaVersion: number | null;
  lastVerifiedAtUtc: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

interface AccountDatabasePathRow {
  account_id: string;
  database_path: string;
  status: AccountStorageStatus;
  account_db_uuid: string | null;
  account_fingerprint: string | null;
  schema_version: number | null;
  last_verified_at_utc: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

const SELECT_COLUMNS = `account_id, database_path, status, account_db_uuid, account_fingerprint,
  schema_version, last_verified_at_utc, last_error_code, last_error_message,
  created_at_utc, updated_at_utc`;

function mapRow(row: AccountDatabasePathRow): AccountDatabasePathRecord {
  return {
    accountId: row.account_id,
    databasePath: row.database_path,
    status: row.status,
    accountDbUuid: row.account_db_uuid,
    accountFingerprint: row.account_fingerprint,
    schemaVersion: row.schema_version,
    lastVerifiedAtUtc: row.last_verified_at_utc,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: row.last_error_message,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export interface SaveAccountDatabasePathInput {
  accountId: string;
  databasePath: string;
  status: AccountStorageStatus;
  accountDbUuid: string | null;
  accountFingerprint: string | null;
  schemaVersion: number | null;
  lastVerifiedAtUtc: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export class AccountDatabasePathRepository {
  constructor(private readonly db: JournalDatabase) {}

  get(accountId: string): AccountDatabasePathRecord | null {
    const row = this.db
      .prepare(`SELECT ${SELECT_COLUMNS} FROM account_database_paths WHERE account_id = ?`)
      .get(accountId) as AccountDatabasePathRow | undefined;
    return row ? mapRow(row) : null;
  }

  list(): AccountDatabasePathRecord[] {
    const rows = this.db
      .prepare(`SELECT ${SELECT_COLUMNS} FROM account_database_paths ORDER BY account_id`)
      .all() as AccountDatabasePathRow[];
    return rows.map(mapRow);
  }

  findByPath(databasePath: string, excludeAccountId?: string): AccountDatabasePathRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM account_database_paths
         WHERE database_path = ? AND (? IS NULL OR account_id <> ?)
         LIMIT 1`,
      )
      .get(databasePath, excludeAccountId ?? null, excludeAccountId ?? null) as
      AccountDatabasePathRow | undefined;
    return row ? mapRow(row) : null;
  }

  findByUuid(accountDbUuid: string, excludeAccountId?: string): AccountDatabasePathRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM account_database_paths
         WHERE account_db_uuid = ? AND (? IS NULL OR account_id <> ?)
         LIMIT 1`,
      )
      .get(accountDbUuid, excludeAccountId ?? null, excludeAccountId ?? null) as
      AccountDatabasePathRow | undefined;
    return row ? mapRow(row) : null;
  }

  save(input: SaveAccountDatabasePathInput): AccountDatabasePathRecord {
    this.db
      .prepare(
        `INSERT INTO account_database_paths
          (account_id, database_path, status, account_db_uuid, account_fingerprint,
           schema_version, last_verified_at_utc, last_error_code, last_error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           database_path = excluded.database_path,
           status = excluded.status,
           account_db_uuid = excluded.account_db_uuid,
           account_fingerprint = excluded.account_fingerprint,
           schema_version = excluded.schema_version,
           last_verified_at_utc = excluded.last_verified_at_utc,
           last_error_code = excluded.last_error_code,
           last_error_message = excluded.last_error_message,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
      .run(
        input.accountId,
        input.databasePath,
        input.status,
        input.accountDbUuid,
        input.accountFingerprint,
        input.schemaVersion,
        input.lastVerifiedAtUtc,
        input.lastErrorCode,
        input.lastErrorMessage,
      );
    const saved = this.get(input.accountId);
    if (!saved) throw new Error('The account database path was not saved.');
    return saved;
  }

  updateStatus(
    accountId: string,
    status: AccountStorageStatus,
    error: { code: string | null; message: string | null },
  ): AccountDatabasePathRecord {
    this.db
      .prepare(
        `UPDATE account_database_paths SET
           status = ?, last_error_code = ?, last_error_message = ?,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE account_id = ?`,
      )
      .run(status, error.code, error.message, accountId);
    const updated = this.get(accountId);
    if (!updated) throw new Error('The account database path was not found.');
    return updated;
  }
}
