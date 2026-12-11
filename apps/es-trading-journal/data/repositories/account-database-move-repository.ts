import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

export type AccountDatabaseMoveEvent =
  | 'started'
  | 'destination_verified'
  | 'registry_unverified'
  | 'source_checkpointed'
  | 'staged'
  | 'verified'
  | 'safety_copied'
  | 'renamed'
  | 'mapping_switched'
  | 'reopened'
  | 'committed'
  | 'failed'
  | 'recovered'
  | 'reconnect_verified';

export type AccountDatabaseMoveState = 'in_progress' | 'completed' | 'failed' | 'interrupted';

export interface AccountDatabaseMoveEventRecord {
  id: string;
  moveId: string;
  accountId: string;
  event: AccountDatabaseMoveEvent;
  state: AccountDatabaseMoveState;
  sourcePath: string;
  targetPath: string;
  stagingPath: string | null;
  safetyCopyPath: string | null;
  detailsJson: string | null;
  createdAtUtc: string;
}

interface AccountDatabaseMoveEventRow {
  id: string;
  move_id: string;
  account_id: string;
  event: AccountDatabaseMoveEvent;
  state: AccountDatabaseMoveState;
  source_path: string;
  target_path: string;
  staging_path: string | null;
  safety_copy_path: string | null;
  details_json: string | null;
  created_at_utc: string;
}

export interface AppendAccountDatabaseMoveEventInput {
  id?: string;
  moveId: string;
  accountId: string;
  event: AccountDatabaseMoveEvent;
  state: AccountDatabaseMoveState;
  sourcePath: string;
  targetPath: string;
  stagingPath?: string | null;
  safetyCopyPath?: string | null;
  details?: unknown;
}

const COLUMNS = `id, move_id, account_id, event, state, source_path, target_path,
  staging_path, safety_copy_path, details_json, created_at_utc`;

function mapRow(row: AccountDatabaseMoveEventRow): AccountDatabaseMoveEventRecord {
  return {
    id: row.id,
    moveId: row.move_id,
    accountId: row.account_id,
    event: row.event,
    state: row.state,
    sourcePath: row.source_path,
    targetPath: row.target_path,
    stagingPath: row.staging_path,
    safetyCopyPath: row.safety_copy_path,
    detailsJson: row.details_json,
    createdAtUtc: row.created_at_utc,
  };
}

export class AccountDatabaseMoveRepository {
  constructor(private readonly db: JournalDatabase) {}

  append(input: AppendAccountDatabaseMoveEventInput): AccountDatabaseMoveEventRecord {
    const id = input.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO account_database_move_events
          (id, move_id, account_id, event, state, source_path, target_path,
           staging_path, safety_copy_path, details_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.moveId,
        input.accountId,
        input.event,
        input.state,
        input.sourcePath,
        input.targetPath,
        input.stagingPath ?? null,
        input.safetyCopyPath ?? null,
        input.details === undefined ? null : JSON.stringify(input.details),
      );
    const saved = this.get(id);
    if (!saved) throw new Error('The account database move event was not saved.');
    return saved;
  }

  get(id: string): AccountDatabaseMoveEventRecord | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM account_database_move_events WHERE id = ?`)
      .get(id) as AccountDatabaseMoveEventRow | undefined;
    return row ? mapRow(row) : null;
  }

  latestForAccount(accountId: string): AccountDatabaseMoveEventRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_database_move_events
         WHERE account_id = ?
         ORDER BY created_at_utc DESC, id DESC
         LIMIT 1`,
      )
      .get(accountId) as AccountDatabaseMoveEventRow | undefined;
    return row ? mapRow(row) : null;
  }

  latestCommittedForAccount(accountId: string): AccountDatabaseMoveEventRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_database_move_events
         WHERE account_id = ? AND event = 'committed' AND state = 'completed'
         ORDER BY created_at_utc DESC, id DESC
         LIMIT 1`,
      )
      .get(accountId) as AccountDatabaseMoveEventRow | undefined;
    return row ? mapRow(row) : null;
  }

  latestInProgress(): AccountDatabaseMoveEventRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_database_move_events e
         WHERE e.state = 'in_progress'
           AND e.id = (
             SELECT e2.id FROM account_database_move_events e2
             WHERE e2.account_id = e.account_id
             ORDER BY e2.created_at_utc DESC, e2.id DESC
             LIMIT 1
           )
         ORDER BY e.account_id`,
      )
      .all() as AccountDatabaseMoveEventRow[];
    return rows.map(mapRow);
  }

  listForAccount(accountId: string): AccountDatabaseMoveEventRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM account_database_move_events
         WHERE account_id = ?
         ORDER BY created_at_utc, id`,
      )
      .all(accountId) as AccountDatabaseMoveEventRow[];
    return rows.map(mapRow);
  }
}
