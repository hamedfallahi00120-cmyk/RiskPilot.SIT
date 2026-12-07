import type { SetupTypeRecord } from '@shared/trade-types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

interface SetupTypeRow {
  id: string;
  name_en: string;
  name_fa: string;
  description_en: string | null;
  description_fa: string | null;
  is_system: number;
  is_active: number;
  sort_order: number;
}

const COLUMNS = `id, name_en, name_fa, description_en, description_fa, is_system, is_active, sort_order`;

function mapSetupType(row: SetupTypeRow): SetupTypeRecord {
  return {
    id: row.id,
    nameEn: row.name_en,
    nameFa: row.name_fa,
    descriptionEn: row.description_en,
    descriptionFa: row.description_fa,
    isSystem: row.is_system === 1,
    isActive: row.is_active === 1,
    sortOrder: row.sort_order,
  };
}

export interface SetupTypeSeed {
  id?: string;
  nameEn: string;
  nameFa: string;
  descriptionEn?: string | null;
  descriptionFa?: string | null;
  sortOrder: number;
}

export class SetupTypeRepository {
  constructor(private readonly db: JournalDatabase) {}

  list(options: { includeInactive?: boolean } = {}): SetupTypeRecord[] {
    const where = ['deleted_at_utc IS NULL'];
    if (!options.includeInactive) where.push('is_active = 1');
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM setup_types WHERE ${where.join(' AND ')} ORDER BY sort_order, name_en COLLATE NOCASE`,
      )
      .all() as SetupTypeRow[];
    return rows.map(mapSetupType);
  }

  get(id: string): SetupTypeRecord | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM setup_types WHERE id = ? AND deleted_at_utc IS NULL`)
      .get(id) as SetupTypeRow | undefined;
    return row ? mapSetupType(row) : null;
  }

  insert(
    input: {
      nameEn: string;
      nameFa: string;
      descriptionEn?: string | null;
      descriptionFa?: string | null;
      sortOrder?: number;
    },
    options: { id?: string; isSystem?: boolean } = {},
  ): SetupTypeRecord {
    const id = options.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO setup_types
          (id, name_en, name_fa, description_en, description_fa, is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.nameEn,
        input.nameFa,
        input.descriptionEn ?? null,
        input.descriptionFa ?? null,
        options.isSystem ? 1 : 0,
        input.sortOrder ?? 0,
      );
    const created = this.get(id);
    if (!created) throw new Error('Setup type insert failed.');
    return created;
  }

  update(
    id: string,
    fields: {
      nameEn: string;
      nameFa: string;
      descriptionEn: string | null;
      descriptionFa: string | null;
    },
  ): SetupTypeRecord {
    this.db
      .prepare(
        `UPDATE setup_types
         SET name_en = ?,
             name_fa = ?,
             description_en = ?,
             description_fa = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(fields.nameEn, fields.nameFa, fields.descriptionEn, fields.descriptionFa, id);
    const updated = this.get(id);
    if (!updated) throw new Error('Setup type update failed.');
    return updated;
  }

  archive(id: string): void {
    this.db
      .prepare(
        `UPDATE setup_types
         SET is_active = 0,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  count(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM setup_types WHERE deleted_at_utc IS NULL')
      .get() as { count: number };
    return row.count;
  }
}
