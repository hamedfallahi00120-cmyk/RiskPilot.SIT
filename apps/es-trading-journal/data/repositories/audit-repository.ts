import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

export interface AuditEntryInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  details?: unknown;
  actor?: string;
  appVersion?: string | null;
}

export class AuditRepository {
  constructor(private readonly db: JournalDatabase) {}

  record(entry: AuditEntryInput): void {
    this.db
      .prepare(
        `INSERT INTO audit_log
          (id, actor, action, entity_type, entity_id, before_json, after_json, details_json, app_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uuidv7(),
        entry.actor ?? 'local_owner',
        entry.action,
        entry.entityType,
        entry.entityId ?? null,
        entry.before === undefined ? null : JSON.stringify(entry.before),
        entry.after === undefined ? null : JSON.stringify(entry.after),
        entry.details === undefined ? null : JSON.stringify(entry.details),
        entry.appVersion ?? null,
      );
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM audit_log').get() as {
      count: number;
    };
    return row.count;
  }
}
