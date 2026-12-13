import type { AccountInput, AccountRecord } from '@shared/trade-types';
import type { TradingEnvironment } from '@domain/trading/types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

interface AccountRow {
  id: string;
  display_name: string;
  broker: string | null;
  server: string | null;
  platform: string;
  environment: TradingEnvironment;
  account_alias: string;
  base_currency: string;
  starting_balance_micros: number;
  is_active: number;
  is_demo: number;
  created_at_utc: string;
  updated_at_utc: string;
}

const SELECT_COLUMNS = `id, display_name, broker, server, platform, environment, account_alias,
  base_currency, starting_balance_micros, is_active, is_demo, created_at_utc, updated_at_utc`;

function mapAccount(row: AccountRow): AccountRecord {
  return {
    id: row.id,
    displayName: row.display_name,
    broker: row.broker,
    server: row.server,
    platform: row.platform,
    environment: row.environment,
    accountAlias: row.account_alias,
    baseCurrency: row.base_currency,
    startingBalanceMicros: row.starting_balance_micros,
    isActive: row.is_active === 1,
    isDemo: row.is_demo === 1,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export interface InsertAccountOptions {
  id?: string;
  isDemo?: boolean;
}

export class AccountRepository {
  constructor(private readonly db: JournalDatabase) {}

  list(options: { includeDemo?: boolean; includeInactive?: boolean } = {}): AccountRecord[] {
    const where = ['deleted_at_utc IS NULL'];
    if (!options.includeDemo) where.push('is_demo = 0');
    if (!options.includeInactive) where.push('is_active = 1');
    const rows = this.db
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM trading_accounts WHERE ${where.join(' AND ')} ORDER BY display_name COLLATE NOCASE`,
      )
      .all() as AccountRow[];
    return rows.map(mapAccount);
  }

  get(id: string): AccountRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM trading_accounts WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .get(id) as AccountRow | undefined;
    return row ? mapAccount(row) : null;
  }

  findByAlias(alias: string): AccountRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM trading_accounts WHERE account_alias = ? AND deleted_at_utc IS NULL`,
      )
      .get(alias) as AccountRow | undefined;
    return row ? mapAccount(row) : null;
  }

  insert(input: AccountInput, options: InsertAccountOptions = {}): AccountRecord {
    const id = options.id ?? uuidv7();
    this.db
      .prepare(
        `INSERT INTO trading_accounts
          (id, display_name, broker, server, platform, environment, account_alias,
           base_currency, starting_balance_micros, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.displayName,
        input.broker ?? null,
        input.server ?? null,
        input.platform ?? 'manual',
        input.environment ?? 'unknown',
        input.accountAlias,
        input.baseCurrency,
        input.startingBalanceMicros ?? 0,
        input.isActive === false ? 0 : 1,
        (options.isDemo ?? input.isDemo) ? 1 : 0,
      );
    const created = this.get(id);
    if (!created) throw new Error('Account insert failed.');
    return created;
  }

  update(id: string, input: AccountInput): AccountRecord {
    this.db
      .prepare(
        `UPDATE trading_accounts SET
           display_name = ?, broker = ?, server = ?, platform = ?, environment = ?,
           account_alias = ?, base_currency = ?, starting_balance_micros = ?,
           is_active = ?, is_demo = COALESCE(?, is_demo),
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(
        input.displayName,
        input.broker ?? null,
        input.server ?? null,
        input.platform ?? 'manual',
        input.environment ?? 'unknown',
        input.accountAlias,
        input.baseCurrency,
        input.startingBalanceMicros ?? 0,
        input.isActive === false ? 0 : 1,
        input.isDemo === undefined ? null : input.isDemo ? 1 : 0,
        id,
      );
    const updated = this.get(id);
    if (!updated) throw new Error('Account update failed.');
    return updated;
  }

  softDelete(id: string): void {
    this.db
      .prepare(
        `UPDATE trading_accounts SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
           is_active = 0, updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .run(id);
  }

  countPositions(id: string): number {
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS count FROM positions WHERE account_id = ? AND deleted_at_utc IS NULL',
      )
      .get(id) as { count: number };
    return row.count;
  }
}
