import Database from 'better-sqlite3';
import { chmodSync } from 'node:fs';

export type JournalDatabase = Database.Database;

export interface OpenDatabaseOptions {
  readonly filename: string;
}

/**
 * Opens an existing database for inspection only. No pragma that can write to the file is
 * applied, and a missing file is never created.
 */
export function openReadOnlyDatabase({ filename }: OpenDatabaseOptions): JournalDatabase {
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  db.pragma('busy_timeout = 5000');
  return db;
}

export function openDatabase({ filename }: OpenDatabaseOptions): JournalDatabase {
  const db = new Database(filename);
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = FULL');
  db.pragma('busy_timeout = 5000');
  db.pragma('secure_delete = ON');
  if (filename !== ':memory:') {
    db.pragma('journal_mode = WAL');
    try {
      chmodSync(filename, 0o600);
    } catch {
      // Windows ACLs do not use POSIX modes; the user profile protects the file there.
    }
  }
  return db;
}
