import type { JournalDatabase } from '../db/connection';

export class WorkspaceMetaRepository {
  constructor(private readonly db: JournalDatabase) {}

  get(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM workspace_meta WHERE key = ?').get(key) as
      { value: string } | undefined;
    return row?.value ?? null;
  }

  set(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO workspace_meta (key, value, updated_at_utc)
         VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at_utc = excluded.updated_at_utc`,
      )
      .run(key, value);
  }

  syncVersionMetadata(values: Record<string, string>): void {
    const transaction = this.db.transaction((entries: [string, string][]) => {
      for (const [key, value] of entries) this.set(key, value);
    });
    transaction(Object.entries(values));
  }
}
