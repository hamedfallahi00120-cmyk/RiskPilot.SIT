import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

export interface TradingDayIdentity {
  tradingDate: string;
  sessionName: string;
  accountId: string | null;
  instrumentId: string;
  sessionDefinitionId?: string | null;
  isDemo?: boolean;
}

export interface TradingDayRecord {
  id: string;
  tradingDate: string;
  sessionName: string;
  accountId: string | null;
  instrumentId: string;
  status: string;
  marketCondition: string | null;
  isDemo: boolean;
}

interface TradingDayRow {
  id: string;
  trading_date: string;
  session_name: string;
  account_id: string | null;
  instrument_id: string;
  status: string;
  market_condition: string | null;
  is_demo: number;
}

function mapTradingDay(row: TradingDayRow): TradingDayRecord {
  return {
    id: row.id,
    tradingDate: row.trading_date,
    sessionName: row.session_name,
    accountId: row.account_id,
    instrumentId: row.instrument_id,
    status: row.status,
    marketCondition: row.market_condition,
    isDemo: row.is_demo === 1,
  };
}

export class TradingDayRepository {
  constructor(private readonly db: JournalDatabase) {}

  ensure(identity: TradingDayIdentity): TradingDayRecord {
    const existing = this.db
      .prepare(
        `SELECT id, trading_date, session_name, account_id, instrument_id, status,
                market_condition, is_demo
         FROM trading_days
         WHERE trading_date = ? AND session_name = ? AND instrument_id = ?
           AND account_id IS ? AND deleted_at_utc IS NULL`,
      )
      .get(
        identity.tradingDate,
        identity.sessionName,
        identity.instrumentId,
        identity.accountId,
      ) as TradingDayRow | undefined;
    if (existing) return mapTradingDay(existing);

    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO trading_days
          (id, trading_date, session_name, session_definition_id, account_id, instrument_id,
           status, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`,
      )
      .run(
        id,
        identity.tradingDate,
        identity.sessionName,
        identity.sessionDefinitionId ?? null,
        identity.accountId,
        identity.instrumentId,
        identity.isDemo ? 1 : 0,
      );
    const created = this.get(id);
    if (!created) throw new Error('Trading day insert failed.');
    return created;
  }

  get(id: string): TradingDayRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, trading_date, session_name, account_id, instrument_id, status,
                market_condition, is_demo
         FROM trading_days WHERE id = ?`,
      )
      .get(id) as TradingDayRow | undefined;
    return row ? mapTradingDay(row) : null;
  }
}
