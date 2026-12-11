import type { JournalDatabase } from '../db/connection';
import { AccountDatabaseError } from '../db/account-errors';

export const SHARED_CATALOGUE_TABLES = [
  'instruments',
  'instrument_specs',
  'setup_types',
  'session_definitions',
  'catalog_terms',
] as const;

export type SharedCatalogueTable = (typeof SHARED_CATALOGUE_TABLES)[number];

export type SqlValue = string | number | bigint | Uint8Array | null;

export interface CatalogueTableSnapshot {
  table: SharedCatalogueTable;
  columns: string[];
  rows: Record<string, SqlValue>[];
}

export interface CatalogueSnapshot {
  tables: CatalogueTableSnapshot[];
}

function quoteIdentifier(identifier: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Unsafe SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

function readColumns(db: JournalDatabase, table: SharedCatalogueTable): string[] {
  const rows = db.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as {
    name: string;
  }[];
  if (rows.length === 0) {
    throw new AccountDatabaseError(
      'ACCOUNT_DB_CATALOGUE_MISMATCH',
      `The shared catalogue table ${table} is missing.`,
      { table },
    );
  }
  return rows.map((row) => row.name);
}

export function readCatalogueSnapshot(source: JournalDatabase): CatalogueSnapshot {
  return {
    tables: SHARED_CATALOGUE_TABLES.map((table) => {
      const columns = readColumns(source, table);
      const rows = source
        .prepare(`SELECT ${columns.map(quoteIdentifier).join(', ')} FROM ${quoteIdentifier(table)}`)
        .all() as Record<string, SqlValue>[];
      return { table, columns, rows };
    }),
  };
}

export function replicateCatalogueSnapshot(
  target: JournalDatabase,
  snapshot: CatalogueSnapshot,
): void {
  for (const { table, columns, rows } of snapshot.tables) {
    if (rows.length === 0) continue;
    const insert = target.prepare(
      `INSERT INTO ${quoteIdentifier(table)}
        (${columns.map(quoteIdentifier).join(', ')})
       VALUES (${columns.map(() => '?').join(', ')})`,
    );
    for (const row of rows) {
      insert.run(...columns.map((column) => row[column] ?? null));
    }
  }
}

function sameSqlValue(left: SqlValue | undefined, right: SqlValue | undefined): boolean {
  const a = left ?? null;
  const b = right ?? null;
  if (a === b) return true;
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    return Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
  }
  if (typeof a === 'bigint' || typeof b === 'bigint') {
    if (a === null || b === null) return false;
    try {
      return BigInt(String(a)) === BigInt(String(b));
    } catch {
      return false;
    }
  }
  return false;
}

export function verifyCatalogueSnapshot(
  target: JournalDatabase,
  snapshot: CatalogueSnapshot,
): void {
  for (const { table, columns, rows } of snapshot.tables) {
    if (!columns.includes('id')) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_CATALOGUE_MISMATCH',
        `The shared catalogue table ${table} has no id column.`,
        { table },
      );
    }
    const select = target.prepare(
      `SELECT ${columns.map(quoteIdentifier).join(', ')}
       FROM ${quoteIdentifier(table)} WHERE "id" = ?`,
    );
    for (const sourceRow of rows) {
      const id = sourceRow.id;
      if (id === undefined || id === null) {
        throw new AccountDatabaseError(
          'ACCOUNT_DB_CATALOGUE_MISMATCH',
          `The shared catalogue table ${table} contains a row without an id.`,
          { table },
        );
      }
      const targetRow = select.get(id) as Record<string, SqlValue> | undefined;
      if (!targetRow) {
        throw new AccountDatabaseError(
          'ACCOUNT_DB_CATALOGUE_MISMATCH',
          `The account database is missing shared catalogue row ${String(id)} in ${table}.`,
          { table, id },
        );
      }
      for (const column of columns) {
        if (!sameSqlValue(targetRow[column], sourceRow[column])) {
          throw new AccountDatabaseError(
            'ACCOUNT_DB_CATALOGUE_MISMATCH',
            `The account database has a different ${column} for shared catalogue row ${String(id)} in ${table}.`,
            { table, id, column },
          );
        }
      }
    }
  }
}
