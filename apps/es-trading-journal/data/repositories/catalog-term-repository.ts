import type { CatalogKey } from '@domain/preparation/types';
import { uuidv7 } from '@domain/trading/uuid';
import type { CatalogTermRecord } from '@shared/preparation-types';
import type { JournalDatabase } from '../db/connection';

interface CatalogTermRow {
  id: string;
  catalog_key: CatalogKey;
  code: string;
  label_en: string;
  label_fa: string;
  description_en: string | null;
  description_fa: string | null;
  is_system: number;
  is_active: number;
  sort_order: number;
}

const COLUMNS = `id, catalog_key, code, label_en, label_fa, description_en, description_fa,
  is_system, is_active, sort_order`;

function mapTerm(row: CatalogTermRow): CatalogTermRecord {
  return {
    id: row.id,
    catalogKey: row.catalog_key,
    code: row.code,
    labelEn: row.label_en,
    labelFa: row.label_fa,
    descriptionEn: row.description_en,
    descriptionFa: row.description_fa,
    isSystem: row.is_system === 1,
    isActive: row.is_active === 1,
    sortOrder: row.sort_order,
  };
}

export interface CatalogTermWriteFields {
  catalogKey: CatalogKey;
  code: string;
  labelEn: string;
  labelFa: string;
  descriptionEn: string | null;
  descriptionFa: string | null;
  sortOrder: number;
}

export class CatalogTermRepository {
  constructor(private readonly db: JournalDatabase) {}

  list(options: { includeInactive?: boolean; catalogKey?: CatalogKey } = {}): CatalogTermRecord[] {
    const where = ['deleted_at_utc IS NULL'];
    const params: unknown[] = [];
    if (!options.includeInactive) where.push('is_active = 1');
    if (options.catalogKey) {
      where.push('catalog_key = ?');
      params.push(options.catalogKey);
    }
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM catalog_terms
         WHERE ${where.join(' AND ')}
         ORDER BY catalog_key, sort_order, label_en COLLATE NOCASE`,
      )
      .all(...params) as CatalogTermRow[];
    return rows.map(mapTerm);
  }

  get(id: string): CatalogTermRecord | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM catalog_terms WHERE id = ? AND deleted_at_utc IS NULL`)
      .get(id) as CatalogTermRow | undefined;
    return row ? mapTerm(row) : null;
  }

  findByCode(catalogKey: CatalogKey, code: string): CatalogTermRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM catalog_terms
         WHERE catalog_key = ? AND code = ? AND deleted_at_utc IS NULL`,
      )
      .get(catalogKey, code) as CatalogTermRow | undefined;
    return row ? mapTerm(row) : null;
  }

  insert(
    fields: CatalogTermWriteFields,
    options: { id?: string; isSystem?: boolean } = {},
  ): CatalogTermRecord {
    const id = options.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO catalog_terms
          (id, catalog_key, code, label_en, label_fa, description_en, description_fa,
           is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        fields.catalogKey,
        fields.code,
        fields.labelEn,
        fields.labelFa,
        fields.descriptionEn,
        fields.descriptionFa,
        options.isSystem ? 1 : 0,
        fields.sortOrder,
      );
    const created = this.get(id);
    if (!created) throw new Error('Catalog term insert failed.');
    return created;
  }

  archive(id: string): void {
    this.db
      .prepare(
        `UPDATE catalog_terms
         SET is_active = 0,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  count(catalogKey?: CatalogKey): number {
    const row = (
      catalogKey
        ? this.db
            .prepare(
              'SELECT COUNT(*) AS count FROM catalog_terms WHERE catalog_key = ? AND deleted_at_utc IS NULL',
            )
            .get(catalogKey)
        : this.db
            .prepare('SELECT COUNT(*) AS count FROM catalog_terms WHERE deleted_at_utc IS NULL')
            .get()
    ) as { count: number };
    return row.count;
  }
}
