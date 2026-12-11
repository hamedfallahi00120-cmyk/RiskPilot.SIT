import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JournalDatabase } from './connection';

const MIGRATION_FILE = /^(\d+)_(.+)\.up\.sql$/;

interface MigrationFile {
  version: number;
  name: string;
  filename: string;
  sql: string;
  checksum: string;
}

interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export class MigrationRunner {
  constructor(
    private readonly db: JournalDatabase,
    private readonly migrationsDir: string,
    private readonly appVersion: string,
  ) {}

  run(): number[] {
    this.ensureRegistry();
    const files = this.readMigrations();
    const applied = this.appliedMigrations();
    const appliedByVersion = new Map(applied.map((row) => [row.version, row]));
    const userVersion = Number(this.db.pragma('user_version', { simple: true }));
    const newestApplied = Math.max(
      applied.reduce((max, row) => Math.max(max, row.version), 0),
      Number.isInteger(userVersion) ? userVersion : 0,
    );
    const newestFile = files.reduce((max, file) => Math.max(max, file.version), 0);

    if (newestApplied > newestFile) {
      throw new MigrationError(
        `Database schema ${newestApplied} is newer than the bundled schema ${newestFile}.`,
      );
    }

    const appliedNow: number[] = [];
    for (const file of files) {
      const existing = appliedByVersion.get(file.version);
      if (existing) {
        if (existing.checksum !== file.checksum) {
          throw new MigrationError(
            `Checksum mismatch for migration ${file.filename}. The file changed after it was applied.`,
          );
        }
        continue;
      }
      this.apply(file);
      appliedNow.push(file.version);
    }

    this.db.pragma(`user_version = ${newestFile}`);
    return appliedNow;
  }

  /**
   * Inspects the applied migration state without applying, rolling back or writing anything.
   * Returns the bundled schema version when the file matches this build exactly.
   */
  verifyOnly(): number {
    const files = this.readMigrations();
    const applied = this.appliedMigrations();
    const appliedByVersion = new Map(applied.map((row) => [row.version, row]));
    const userVersion = Number(this.db.pragma('user_version', { simple: true }));
    const newestApplied = Math.max(
      applied.reduce((max, row) => Math.max(max, row.version), 0),
      Number.isInteger(userVersion) ? userVersion : 0,
    );
    const newestFile = files.reduce((max, file) => Math.max(max, file.version), 0);

    if (newestApplied > newestFile) {
      throw new MigrationError(
        `Database schema ${newestApplied} is newer than the bundled schema ${newestFile}.`,
      );
    }
    for (const file of files) {
      const existing = appliedByVersion.get(file.version);
      if (!existing) {
        throw new MigrationError(`Database schema is older than the bundled schema ${newestFile}.`);
      }
      if (existing.checksum !== file.checksum) {
        throw new MigrationError(
          `Checksum mismatch for migration ${file.filename}. The file changed after it was applied.`,
        );
      }
    }
    if (applied.length !== files.length) {
      throw new MigrationError(
        `Database schema contains an unknown migration version at ${newestApplied}.`,
      );
    }
    if (userVersion !== newestFile) {
      throw new MigrationError(
        `Database user_version ${userVersion} does not match the bundled schema ${newestFile}.`,
      );
    }
    return newestFile;
  }

  schemaVersion(): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
      .get() as { version: number };
    return row.version;
  }

  private ensureRegistry(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        app_version TEXT NOT NULL,
        notes TEXT
      ) STRICT;
    `);
  }

  private readMigrations(): MigrationFile[] {
    const entries = readdirSync(this.migrationsDir, { withFileTypes: true });
    const files: MigrationFile[] = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const match = MIGRATION_FILE.exec(entry.name);
      if (!match) continue;
      const version = Number.parseInt(match[1] ?? '', 10);
      const name = match[2] ?? '';
      if (!Number.isInteger(version) || version <= 0) {
        throw new MigrationError(`Invalid migration version in ${entry.name}.`);
      }
      const sql = readFileSync(join(this.migrationsDir, entry.name), 'utf8');
      files.push({
        version,
        name,
        filename: entry.name,
        sql,
        checksum: createHash('sha256').update(sql, 'utf8').digest('hex'),
      });
    }
    files.sort((left, right) => left.version - right.version);
    const versions = new Set<number>();
    for (const file of files) {
      if (versions.has(file.version)) {
        throw new MigrationError(`Duplicate migration version ${file.version}.`);
      }
      versions.add(file.version);
    }
    return files;
  }

  private appliedMigrations(): AppliedMigration[] {
    return this.db
      .prepare('SELECT version, name, checksum FROM schema_migrations ORDER BY version')
      .all() as AppliedMigration[];
  }

  private apply(file: MigrationFile): void {
    const insert = this.db.prepare(
      `INSERT INTO schema_migrations (version, name, checksum, app_version)
       VALUES (?, ?, ?, ?)`,
    );
    const transaction = this.db.transaction(() => {
      this.db.exec(file.sql);
      insert.run(file.version, file.name, file.checksum, this.appVersion);
    });
    try {
      transaction();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new MigrationError(`Migration ${file.filename} failed: ${reason}`);
    }
  }
}
