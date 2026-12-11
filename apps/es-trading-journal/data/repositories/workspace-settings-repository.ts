import type { JournalDatabase } from '../db/connection';

interface WorkspaceSettingRow {
  key: string;
  value_json: string;
  updated_at_utc: string;
}

export interface WorkspaceSettingRecord {
  key: string;
  valueJson: string;
  updatedAtUtc: string;
}

export class WorkspaceSettingsRepository {
  constructor(private readonly db: JournalDatabase) {}

  list(): WorkspaceSettingRecord[] {
    const rows = this.db
      .prepare(
        `SELECT key, value_json, updated_at_utc FROM workspace_settings
         ORDER BY key`,
      )
      .all() as WorkspaceSettingRow[];
    return rows.map((row) => ({
      key: row.key,
      valueJson: row.value_json,
      updatedAtUtc: row.updated_at_utc,
    }));
  }

  snapshot(): Map<string, string> {
    const rows = this.db
      .prepare('SELECT key, value_json FROM workspace_settings ORDER BY key')
      .all() as { key: string; value_json: string }[];
    return new Map(rows.map((row) => [row.key, row.value_json]));
  }

  get(key: string): string | null {
    const row = this.db
      .prepare('SELECT value_json FROM workspace_settings WHERE key = ?')
      .get(key) as { value_json: string } | undefined;
    return row?.value_json ?? null;
  }

  insert(key: string, valueJson: string): void {
    this.db
      .prepare(
        `INSERT INTO workspace_settings (key, value_json, updated_at_utc)
         VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      )
      .run(key, valueJson);
  }

  upsert(key: string, valueJson: string): void {
    this.db
      .prepare(
        `INSERT INTO workspace_settings (key, value_json, updated_at_utc)
         VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at_utc = excluded.updated_at_utc`,
      )
      .run(key, valueJson);
  }
}
