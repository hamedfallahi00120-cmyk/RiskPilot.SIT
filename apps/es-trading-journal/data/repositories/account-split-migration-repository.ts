import type { JournalDatabase } from '../db/connection';

export type AccountSplitMigrationStatus = 'in_progress' | 'completed' | 'failed' | 'rolled_back';

export interface AccountSplitMigrationRecord {
  id: string;
  accountId: string;
  status: AccountSplitMigrationStatus;
  legacyDatabasePath: string;
  legacySha256: string;
  previewFingerprint: string;
  backupFileName: string;
  backupSha256: string | null;
  targetPath: string;
  workPath: string;
  stagingPath: string;
  accountFingerprint: string | null;
  targetDbUuid: string | null;
  manifestJson: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

interface AccountSplitMigrationRow {
  id: string;
  account_id: string;
  status: AccountSplitMigrationStatus;
  legacy_database_path: string;
  legacy_sha256: string;
  preview_fingerprint: string;
  backup_file_name: string;
  backup_sha256: string | null;
  target_path: string;
  work_path: string;
  staging_path: string;
  account_fingerprint: string | null;
  target_db_uuid: string | null;
  manifest_json: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

const COLUMNS = `id, account_id, status, legacy_database_path, legacy_sha256,
  preview_fingerprint, backup_file_name, backup_sha256, target_path, work_path, staging_path,
  account_fingerprint, target_db_uuid, manifest_json, last_error_code, last_error_message,
  created_at_utc, updated_at_utc`;

function mapRow(row: AccountSplitMigrationRow): AccountSplitMigrationRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    status: row.status,
    legacyDatabasePath: row.legacy_database_path,
    legacySha256: row.legacy_sha256,
    previewFingerprint: row.preview_fingerprint,
    backupFileName: row.backup_file_name,
    backupSha256: row.backup_sha256,
    targetPath: row.target_path,
    workPath: row.work_path,
    stagingPath: row.staging_path,
    accountFingerprint: row.account_fingerprint,
    targetDbUuid: row.target_db_uuid,
    manifestJson: row.manifest_json,
    lastErrorCode: row.last_error_code,
    lastErrorMessage: row.last_error_message,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export type SaveAccountSplitMigrationInput = Omit<
  AccountSplitMigrationRecord,
  'createdAtUtc' | 'updatedAtUtc'
>;

export class AccountSplitMigrationRepository {
  constructor(private readonly db: JournalDatabase) {}

  save(input: SaveAccountSplitMigrationInput): AccountSplitMigrationRecord {
    this.db
      .prepare(
        `INSERT INTO account_split_migrations
          (id, account_id, status, legacy_database_path, legacy_sha256, preview_fingerprint,
           backup_file_name, backup_sha256, target_path, work_path, staging_path,
           account_fingerprint, target_db_uuid, manifest_json, last_error_code, last_error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           backup_sha256 = excluded.backup_sha256,
           account_fingerprint = excluded.account_fingerprint,
           target_db_uuid = excluded.target_db_uuid,
           manifest_json = excluded.manifest_json,
           last_error_code = excluded.last_error_code,
           last_error_message = excluded.last_error_message,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
      .run(
        input.id,
        input.accountId,
        input.status,
        input.legacyDatabasePath,
        input.legacySha256,
        input.previewFingerprint,
        input.backupFileName,
        input.backupSha256,
        input.targetPath,
        input.workPath,
        input.stagingPath,
        input.accountFingerprint,
        input.targetDbUuid,
        input.manifestJson,
        input.lastErrorCode,
        input.lastErrorMessage,
      );
    const saved = this.get(input.id);
    if (!saved) throw new Error('The account split migration was not saved.');
    return saved;
  }

  get(id: string): AccountSplitMigrationRecord | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM account_split_migrations WHERE id = ?`)
      .get(id) as AccountSplitMigrationRow | undefined;
    return row ? mapRow(row) : null;
  }

  latestInProgressForAccount(accountId: string): AccountSplitMigrationRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_split_migrations
         WHERE account_id = ? AND status = 'in_progress'
         ORDER BY created_at_utc DESC, id DESC
         LIMIT 1`,
      )
      .get(accountId) as AccountSplitMigrationRow | undefined;
    return row ? mapRow(row) : null;
  }

  listInProgress(): AccountSplitMigrationRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_split_migrations
         WHERE status = 'in_progress'
         ORDER BY created_at_utc, id`,
      )
      .all() as AccountSplitMigrationRow[];
    return rows.map(mapRow);
  }

  listForAccount(accountId: string): AccountSplitMigrationRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_split_migrations
         WHERE account_id = ?
         ORDER BY created_at_utc, id`,
      )
      .all(accountId) as AccountSplitMigrationRow[];
    return rows.map(mapRow);
  }
}
