import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP_VERSION,
  DB_FILENAME,
  EA_ADAPTER_VERSION,
  EXPORT_VERSION,
  METRIC_DEFINITION_VERSION,
} from '@shared/constants';
import { openDatabase, type JournalDatabase } from './connection';
import { MigrationRunner } from './migration-runner';
import { MetaRepository } from '../repositories/meta-repository';
import { PreferencesRepository } from '../repositories/preferences-repository';
import { PreferencesService } from '../services/preferences-service';

export interface JournalRuntime {
  db: JournalDatabase;
  preferences: PreferencesService;
  schemaVersion: number;
  appliedMigrations: number[];
  dataRoot: string;
  appVersion: string;
}

export interface InitializeDatabaseOptions {
  dataRoot: string;
  migrationsDir: string;
  appVersion?: string;
}

export function initializeDatabase(options: InitializeDatabaseOptions): JournalRuntime {
  const appVersion = options.appVersion ?? APP_VERSION;
  mkdirSync(options.dataRoot, { recursive: true });
  const db = openDatabase({ filename: join(options.dataRoot, DB_FILENAME) });
  try {
    const runner = new MigrationRunner(db, options.migrationsDir, appVersion);
    const appliedMigrations = runner.run();
    const schemaVersion = runner.schemaVersion();
    const meta = new MetaRepository(db);
    meta.syncVersionMetadata({
      app_version: appVersion,
      db_schema_version: String(schemaVersion),
      export_version: EXPORT_VERSION,
      metric_definition_version: METRIC_DEFINITION_VERSION,
      ea_adapter_version: EA_ADAPTER_VERSION ?? 'not_installed',
    });
    return {
      db,
      preferences: new PreferencesService(new PreferencesRepository(db)),
      schemaVersion,
      appliedMigrations,
      dataRoot: options.dataRoot,
      appVersion,
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
