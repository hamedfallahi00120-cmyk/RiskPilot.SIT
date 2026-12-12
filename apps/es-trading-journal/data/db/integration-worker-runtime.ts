import { join } from 'node:path';
import { DB_FILENAME } from '@shared/constants';
import { ServiceError } from '../services/service-errors';
import { IntegrationService } from '../services/integration-service';
import { AccountRepository } from '../repositories/account-repository';
import { AuditRepository } from '../repositories/audit-repository';
import { InstrumentRepository } from '../repositories/instrument-repository';
import { IntegrationRepository } from '../repositories/integration-repository';
import { MetaRepository } from '../repositories/meta-repository';
import { TradeRepository } from '../repositories/trade-repository';
import { TradingDayRepository } from '../repositories/trading-day-repository';
import { openDatabase, type JournalDatabase } from './connection';

export interface IntegrationWorkerRuntime {
  db: JournalDatabase;
  integration: IntegrationService;
  close(): void;
}

export interface OpenIntegrationWorkerRuntimeOptions {
  dataRoot: string;
  filename?: string;
  /** The main process owns migrations; a worker refuses to run against another schema. */
  expectedSchemaVersion?: number;
  busyTimeoutMs?: number;
  protectedPaths?: readonly string[];
}

/**
 * Opens the worker's own connection. A better-sqlite3 connection must never cross threads, so
 * the worker builds every repository and service from this connection and closes it on exit.
 */
export function openIntegrationWorkerRuntime(
  options: OpenIntegrationWorkerRuntimeOptions,
): IntegrationWorkerRuntime {
  const filename = options.filename ?? join(options.dataRoot, DB_FILENAME);
  const db = openDatabase({
    filename,
    fileMustExist: true,
    busyTimeoutMs: options.busyTimeoutMs,
  });
  try {
    if (options.expectedSchemaVersion !== undefined) {
      let schemaVersion: number;
      try {
        schemaVersion = Number(new MetaRepository(db).get('db_schema_version') ?? '0');
      } catch {
        throw new ServiceError(
          'INTEGRATION_WORKER_SCHEMA_MISMATCH',
          'The journal database schema could not be read by the integration worker.',
        );
      }
      if (schemaVersion !== options.expectedSchemaVersion) {
        throw new ServiceError(
          'INTEGRATION_WORKER_SCHEMA_MISMATCH',
          'The journal database schema changed while the integration worker was starting.',
        );
      }
    }
    const integration = new IntegrationService({
      db,
      dataRoot: options.dataRoot,
      audit: new AuditRepository(db),
      integration: new IntegrationRepository(db),
      accounts: new AccountRepository(db),
      instruments: new InstrumentRepository(db),
      tradingDays: new TradingDayRepository(db),
      trades: new TradeRepository(db),
      protectedPaths: () => [...(options.protectedPaths ?? [])],
    });
    return {
      db,
      integration,
      close: () => {
        if (db.open) db.close();
      },
    };
  } catch (error) {
    if (db.open) db.close();
    throw error;
  }
}
