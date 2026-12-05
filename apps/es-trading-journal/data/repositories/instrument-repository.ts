import type {
  InstrumentInput,
  InstrumentRecord,
  InstrumentSpecInput,
  InstrumentSpecRecord,
} from '@shared/trade-types';
import type { AssetClass, QuantityUnit } from '@domain/trading/types';
import { divRoundHalfUp, MICROS_PER_UNIT_BIG } from '@domain/trading/units';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

interface InstrumentRow {
  id: string;
  symbol: string;
  display_name: string;
  asset_class: AssetClass;
  market_venue: string;
  currency: string;
  quantity_unit: QuantityUnit;
  is_active: number;
  created_at_utc: string;
  updated_at_utc: string;
}

interface SpecRow {
  id: string;
  instrument_id: string;
  tick_size_micros: number;
  tick_value_micros: number;
  point_value_micros: number;
  contract_multiplier_micros: number;
  min_quantity_micros: number;
  quantity_step_micros: number;
  max_quantity_micros: number | null;
  valid_from_utc: string;
  valid_to_utc: string | null;
  source: string;
  notes: string | null;
}

const INSTRUMENT_COLUMNS = `id, symbol, display_name, asset_class, market_venue, currency,
  quantity_unit, is_active, created_at_utc, updated_at_utc`;

const SPEC_COLUMNS = `id, instrument_id, tick_size_micros, tick_value_micros, point_value_micros,
  contract_multiplier_micros, min_quantity_micros, quantity_step_micros, max_quantity_micros,
  valid_from_utc, valid_to_utc, source, notes`;

function mapSpec(row: SpecRow): InstrumentSpecRecord {
  return {
    id: row.id,
    tickSizeMicros: row.tick_size_micros,
    tickValueMicros: row.tick_value_micros,
    pointValueMicros: row.point_value_micros,
    contractMultiplierMicros: row.contract_multiplier_micros,
    minQuantityMicros: row.min_quantity_micros,
    quantityStepMicros: row.quantity_step_micros,
    maxQuantityMicros: row.max_quantity_micros,
    validFromUtc: row.valid_from_utc,
    validToUtc: row.valid_to_utc,
    source: row.source,
    notes: row.notes,
  };
}

function pickCurrentSpec(specs: InstrumentSpecRecord[], at: Date): InstrumentSpecRecord | null {
  if (specs.length === 0) return null;
  const active = specs
    .filter((spec) => {
      const from = Date.parse(spec.validFromUtc);
      const to = spec.validToUtc ? Date.parse(spec.validToUtc) : Number.POSITIVE_INFINITY;
      return from <= at.getTime() && to > at.getTime();
    })
    .sort((left, right) => Date.parse(right.validFromUtc) - Date.parse(left.validFromUtc));
  if (active[0]) return active[0];
  const ascending = [...specs].sort(
    (left, right) => Date.parse(left.validFromUtc) - Date.parse(right.validFromUtc),
  );
  if (at.getTime() < Date.parse(ascending[0]!.validFromUtc)) return ascending[0]!;
  return ascending[ascending.length - 1]!;
}

export interface InsertInstrumentOptions {
  id?: string;
  specSource?: string;
}

export class InstrumentRepository {
  constructor(private readonly db: JournalDatabase) {}

  list(options: { includeInactive?: boolean } = {}): InstrumentRecord[] {
    const where = ['deleted_at_utc IS NULL'];
    if (!options.includeInactive) where.push('is_active = 1');
    const rows = this.db
      .prepare(
        `SELECT ${INSTRUMENT_COLUMNS} FROM instruments WHERE ${where.join(' AND ')} ORDER BY symbol COLLATE NOCASE`,
      )
      .all() as InstrumentRow[];
    const specRows = this.db
      .prepare(`SELECT ${SPEC_COLUMNS} FROM instrument_specs ORDER BY valid_from_utc DESC`)
      .all() as SpecRow[];
    const now = new Date();
    return rows.map((row) => {
      const specs = specRows.filter((spec) => spec.instrument_id === row.id).map(mapSpec);
      return {
        id: row.id,
        symbol: row.symbol,
        displayName: row.display_name,
        assetClass: row.asset_class,
        marketVenue: row.market_venue,
        currency: row.currency,
        quantityUnit: row.quantity_unit,
        isActive: row.is_active === 1,
        spec: pickCurrentSpec(specs, now),
        createdAtUtc: row.created_at_utc,
        updatedAtUtc: row.updated_at_utc,
      };
    });
  }

  get(id: string): InstrumentRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${INSTRUMENT_COLUMNS} FROM instruments WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .get(id) as InstrumentRow | undefined;
    if (!row) return null;
    const specs = this.db
      .prepare(
        `SELECT ${SPEC_COLUMNS} FROM instrument_specs WHERE instrument_id = ? ORDER BY valid_from_utc DESC`,
      )
      .all(id) as SpecRow[];
    return {
      id: row.id,
      symbol: row.symbol,
      displayName: row.display_name,
      assetClass: row.asset_class,
      marketVenue: row.market_venue,
      currency: row.currency,
      quantityUnit: row.quantity_unit,
      isActive: row.is_active === 1,
      spec: pickCurrentSpec(specs.map(mapSpec), new Date()),
      createdAtUtc: row.created_at_utc,
      updatedAtUtc: row.updated_at_utc,
    };
  }

  getSpecAt(id: string, atUtc: string): InstrumentSpecRecord | null {
    const specs = this.db
      .prepare(
        `SELECT ${SPEC_COLUMNS} FROM instrument_specs WHERE instrument_id = ? ORDER BY valid_from_utc DESC`,
      )
      .all(id) as SpecRow[];
    return pickCurrentSpec(specs.map(mapSpec), new Date(atUtc));
  }

  findBySymbol(symbol: string): InstrumentRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${INSTRUMENT_COLUMNS} FROM instruments WHERE symbol = ? AND deleted_at_utc IS NULL`,
      )
      .get(symbol) as InstrumentRow | undefined;
    return row ? this.get(row.id) : null;
  }

  insert(input: InstrumentInput, options: InsertInstrumentOptions = {}): InstrumentRecord {
    const id = options.id ?? uuidv7();
    const transaction = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO instruments
            (id, symbol, display_name, asset_class, market_venue, currency, quantity_unit)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.symbol,
          input.displayName,
          input.assetClass,
          input.marketVenue,
          input.currency,
          input.quantityUnit ?? 'contract',
        );
      this.insertSpec(id, input.spec, new Date().toISOString(), options.specSource ?? 'manual');
    });
    transaction();
    const created = this.get(id);
    if (!created) throw new Error('Instrument insert failed.');
    return created;
  }

  update(id: string, input: InstrumentInput): InstrumentRecord {
    this.db
      .prepare(
        `UPDATE instruments SET
           symbol = ?, display_name = ?, asset_class = ?, market_venue = ?, currency = ?,
           quantity_unit = ?, updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(
        input.symbol,
        input.displayName,
        input.assetClass,
        input.marketVenue,
        input.currency,
        input.quantityUnit ?? 'contract',
        id,
      );
    const updated = this.get(id);
    if (!updated) throw new Error('Instrument update failed.');
    return updated;
  }

  versionSpec(id: string, input: InstrumentSpecInput): InstrumentRecord {
    const transaction = this.db.transaction(() => {
      const latest = this.db
        .prepare(
          'SELECT MAX(valid_from_utc) AS latest FROM instrument_specs WHERE instrument_id = ?',
        )
        .get(id) as { latest: string | null };
      const now = Date.now();
      const previous = latest.latest ? Date.parse(latest.latest) : 0;
      const validFrom = new Date(Math.max(now, previous + 1)).toISOString();
      this.db
        .prepare(
          `UPDATE instrument_specs SET valid_to_utc = ?
           WHERE instrument_id = ? AND valid_to_utc IS NULL`,
        )
        .run(validFrom, id);
      this.insertSpec(id, input, validFrom, 'manual');
    });
    transaction();
    const updated = this.get(id);
    if (!updated) throw new Error('Instrument specification versioning failed.');
    return updated;
  }

  softDelete(id: string): void {
    this.db
      .prepare(
        `UPDATE instruments SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           is_active = 0, updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  private insertSpec(
    instrumentId: string,
    input: InstrumentSpecInput,
    validFromUtc: string,
    source: string,
  ): void {
    const pointValueMicros =
      input.pointValueMicros ??
      Number(
        divRoundHalfUp(
          BigInt(input.tickValueMicros) * MICROS_PER_UNIT_BIG,
          BigInt(input.tickSizeMicros),
        ),
      );
    this.db
      .prepare(
        `INSERT INTO instrument_specs
          (id, instrument_id, tick_size_micros, tick_value_micros, point_value_micros,
           contract_multiplier_micros, min_quantity_micros, quantity_step_micros,
           max_quantity_micros, valid_from_utc, source, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uuidv7(),
        instrumentId,
        input.tickSizeMicros,
        input.tickValueMicros,
        pointValueMicros,
        input.contractMultiplierMicros,
        input.minQuantityMicros ?? 1_000_000,
        input.quantityStepMicros ?? 1_000_000,
        input.maxQuantityMicros ?? null,
        validFromUtc,
        source,
        input.notes ?? null,
      );
  }
}
