import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { APP_VERSION, WORKSPACE_DB_FILENAME } from '@shared/constants';
import { openDatabase, type JournalDatabase } from './connection';
import { MigrationRunner } from './migration-runner';
import { WorkspaceMetaRepository } from '../repositories/workspace-meta-repository';
import { WorkspaceSettingsRepository } from '../repositories/workspace-settings-repository';
import { AccountStorageRepository } from '../repositories/account-storage-repository';
import {
  WorkspacePreferencesService,
  type LegacyPreferenceEntry,
  type PreferenceImportResult,
} from '../services/workspace-preferences-service';
import { WorkspaceAccountRegistryService } from '../services/workspace-account-registry-service';

export interface WorkspaceRuntime {
  db: JournalDatabase;
  meta: WorkspaceMetaRepository;
  settings: WorkspaceSettingsRepository;
  preferences: WorkspacePreferencesService;
  accounts: WorkspaceAccountRegistryService;
  schemaVersion: number;
  appliedMigrations: number[];
  preferenceImport: PreferenceImportResult;
  dataRoot: string;
  appVersion: string;
  close(): void;
}

export interface InitializeWorkspaceOptions {
  dataRoot: string;
  migrationsDir: string;
  appVersion?: string;
  legacyPreferences?: readonly LegacyPreferenceEntry[];
}

export function initializeWorkspace(options: InitializeWorkspaceOptions): WorkspaceRuntime {
  const appVersion = options.appVersion ?? APP_VERSION;
  mkdirSync(options.dataRoot, { recursive: true, mode: 0o700 });
  try {
    chmodSync(options.dataRoot, 0o700);
  } catch {
    // Windows ACLs do not use POSIX modes; the user profile protects the folder there.
  }

  const db = openDatabase({ filename: join(options.dataRoot, WORKSPACE_DB_FILENAME) });
  try {
    const runner = new MigrationRunner(db, options.migrationsDir, appVersion);
    const appliedMigrations = runner.run();
    const schemaVersion = runner.schemaVersion();

    const meta = new WorkspaceMetaRepository(db);
    const createdAtUtc = meta.get('workspace_created_at_utc') ?? new Date().toISOString();
    meta.syncVersionMetadata({
      app_version: appVersion,
      workspace_schema_version: String(schemaVersion),
      workspace_db_filename: WORKSPACE_DB_FILENAME,
      workspace_created_at_utc: createdAtUtc,
    });

    const settings = new WorkspaceSettingsRepository(db);
    const preferences = new WorkspacePreferencesService(db, settings, meta);
    const accounts = new WorkspaceAccountRegistryService(db, new AccountStorageRepository(db));
    const preferenceImport = preferences.importLegacy(options.legacyPreferences ?? []);

    return {
      db,
      meta,
      settings,
      preferences,
      accounts,
      schemaVersion,
      appliedMigrations,
      preferenceImport,
      dataRoot: options.dataRoot,
      appVersion,
      close: () => {
        if (db.open) db.close();
      },
    };
  } catch (error) {
    if (db.open) db.close();
    throw error;
  }
}
