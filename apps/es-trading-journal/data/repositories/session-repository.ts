import type { SessionDefinitionRecord } from '@shared/trade-types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

interface SessionRow {
  id: string;
  name: string;
  timezone: string;
  start_local_time: string | null;
  end_local_time: string | null;
  is_active: number;
  sort_order: number;
}

const COLUMNS = `id, name, timezone, start_local_time, end_local_time, is_active, sort_order`;

function mapSession(row: SessionRow): SessionDefinitionRecord {
  return {
    id: row.id,
    name: row.name,
    timezone: row.timezone,
    startLocalTime: row.start_local_time,
    endLocalTime: row.end_local_time,
    isActive: row.is_active === 1,
    sortOrder: row.sort_order,
  };
}

export interface SessionSeed {
  id?: string;
  name: string;
  timezone: string;
  startLocalTime?: string | null;
  endLocalTime?: string | null;
  sortOrder: number;
}

export class SessionRepository {
  constructor(private readonly db: JournalDatabase) {}

  list(options: { includeInactive?: boolean } = {}): SessionDefinitionRecord[] {
    const where = ['deleted_at_utc IS NULL'];
    if (!options.includeInactive) where.push('is_active = 1');
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM session_definitions WHERE ${where.join(' AND ')} ORDER BY sort_order, name COLLATE NOCASE`)
      .all() as SessionRow[];
    return rows.map(mapSession);
  }

  findByName(name: string): SessionDefinitionRecord | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM session_definitions WHERE name = ? AND deleted_at_utc IS NULL`)
      .get(name) as SessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  findById(id: string): SessionDefinitionRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM session_definitions WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .get(id) as SessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  archive(id: string): void {
    this.db
      .prepare(
        `UPDATE session_definitions
         SET is_active = 0,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  insert(input: SessionSeed): SessionDefinitionRecord {
    const id = input.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO session_definitions
          (id, name, timezone, start_local_time, end_local_time, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.timezone,
        input.startLocalTime ?? null,
        input.endLocalTime ?? null,
        input.sortOrder,
      );
    const created = this.findByName(input.name);
    if (!created) throw new Error('Session insert failed.');
    return created;
  }

  count(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM session_definitions WHERE deleted_at_utc IS NULL')
      .get() as { count: number };
    return row.count;
  }
}
