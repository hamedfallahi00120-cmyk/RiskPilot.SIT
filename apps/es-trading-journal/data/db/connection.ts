import Database from 'better-sqlite3';

export type JournalDatabase = Database.Database;

export interface OpenDatabaseOptions {
  readonly filename: string;
}

export function openDatabase({ filename }: OpenDatabaseOptions): JournalDatabase {
  const db = new Database(filename);
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = FULL');
  db.pragma('busy_timeout = 5000');
  if (filename !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  return db;
}
