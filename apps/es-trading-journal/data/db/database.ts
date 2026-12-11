import { chmodSync, mkdirSync } from 'node:fs';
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
import { AccountRepository } from '../repositories/account-repository';
import { InstrumentRepository } from '../repositories/instrument-repository';
import { SetupTypeRepository } from '../repositories/setup-type-repository';
import { SessionRepository } from '../repositories/session-repository';
import { TradingDayRepository } from '../repositories/trading-day-repository';
import { CatalogTermRepository } from '../repositories/catalog-term-repository';
import { DailyPlanRepository } from '../repositories/daily-plan-repository';
import { TradeRepository } from '../repositories/trade-repository';
import { EvidenceRepository } from '../repositories/evidence-repository';
import { PsychologyRepository } from '../repositories/psychology-repository';
import { AnalyticsRepository } from '../repositories/analytics-repository';
import { AuditRepository } from '../repositories/audit-repository';
import { IntegrationRepository } from '../repositories/integration-repository';
import { PreferencesService } from '../services/preferences-service';
import { AccountService } from '../services/account-service';
import { InstrumentService } from '../services/instrument-service';
import { SetupTypeService } from '../services/setup-type-service';
import { TradeService } from '../services/trade-service';
import { CatalogueService } from '../services/catalogue-service';
import { DailyPlanService } from '../services/daily-plan-service';
import { EvidenceService } from '../services/evidence-service';
import { PsychologyService } from '../services/psychology-service';
import { ReviewService } from '../services/review-service';
import { AnalyticsService } from '../services/analytics-service';
import { DataManagementService } from '../services/data-management-service';
import { IntegrationService } from '../services/integration-service';
import { ensureReferenceCatalog } from '../services/catalog-bootstrap';

export interface JournalRuntime {
  db: JournalDatabase;
  preferences: PreferencesService;
  accounts: AccountService;
  instruments: InstrumentService;
  setupTypes: SetupTypeService;
  trades: TradeService;
  catalogue: CatalogueService;
  preparation: DailyPlanService;
  review: ReviewService;
  psychology: PsychologyService;
  evidence: EvidenceService;
  analytics: AnalyticsService;
  data: DataManagementService;
  integration: IntegrationService;
  audit: AuditRepository;
  schemaVersion: number;
  appliedMigrations: number[];
  dataRoot: string;
  appVersion: string;
}

export interface InitializeDatabaseOptions {
  dataRoot: string;
  migrationsDir: string;
  appVersion?: string;
  /** Explicit database file. Defaults to `<dataRoot>/journal.db`. */
  filename?: string;
  /** Runs after the connection opens and before any migration is applied. */
  beforeMigrate?: (db: JournalDatabase) => void;
}

export interface JournalDatabaseBootstrap {
  db: JournalDatabase;
  filename: string;
  schemaVersion: number;
  appliedMigrations: number[];
  dataRoot: string;
  appVersion: string;
}

export interface BuildJournalRuntimeOptions {
  /** Account databases replicate the shared catalogue and must not seed their own. */
  seedReferenceCatalogue?: boolean;
}

export function bootstrapJournalDatabase(
  options: InitializeDatabaseOptions,
): JournalDatabaseBootstrap {
  const appVersion = options.appVersion ?? APP_VERSION;
  mkdirSync(options.dataRoot, { recursive: true, mode: 0o700 });
  try {
    chmodSync(options.dataRoot, 0o700);
  } catch {
    // Windows ACLs do not use POSIX modes; the user profile protects the folder there.
  }
  const filename = options.filename ?? join(options.dataRoot, DB_FILENAME);
  const db = openDatabase({ filename });
  try {
    options.beforeMigrate?.(db);
    const runner = new MigrationRunner(db, options.migrationsDir, appVersion);
    const appliedMigrations = runner.run();
    const schemaVersion = runner.schemaVersion();
    return {
      db,
      filename,
      schemaVersion,
      appliedMigrations,
      dataRoot: options.dataRoot,
      appVersion,
    };
  } catch (error) {
    if (db.open) db.close();
    throw error;
  }
}

export function buildJournalRuntime(
  bootstrap: JournalDatabaseBootstrap,
  options: BuildJournalRuntimeOptions = {},
): JournalRuntime {
  const { db, schemaVersion, appliedMigrations, dataRoot, appVersion } = bootstrap;
  const meta = new MetaRepository(db);
  meta.syncVersionMetadata({
    app_version: appVersion,
    db_schema_version: String(schemaVersion),
    export_version: EXPORT_VERSION,
    metric_definition_version: METRIC_DEFINITION_VERSION,
    ea_adapter_version: EA_ADAPTER_VERSION ?? 'not_installed',
  });

  const accounts = new AccountRepository(db);
  const instruments = new InstrumentRepository(db);
  const setupTypeRepository = new SetupTypeRepository(db);
  const sessions = new SessionRepository(db);
  const tradingDays = new TradingDayRepository(db);
  const tradeRepository = new TradeRepository(db);
  const evidenceRepository = new EvidenceRepository(db);
  const psychologyRepository = new PsychologyRepository(db);
  const analyticsRepository = new AnalyticsRepository(db);
  const catalogTerms = new CatalogTermRepository(db);
  const dailyPlans = new DailyPlanRepository(db);
  const integrationRepository = new IntegrationRepository(db);
  const audit = new AuditRepository(db);

  if (options.seedReferenceCatalogue !== false) {
    ensureReferenceCatalog({
      db,
      meta,
      instruments,
      setupTypes: setupTypeRepository,
      sessions,
      terms: catalogTerms,
    });
  }

  const evidenceService = new EvidenceService({
    db,
    evidence: evidenceRepository,
    trades: tradeRepository,
    audit,
    dataRoot,
  });

  return {
    db,
    preferences: new PreferencesService(new PreferencesRepository(db)),
    accounts: new AccountService(db, accounts, audit),
    instruments: new InstrumentService(db, instruments, audit),
    setupTypes: new SetupTypeService(db, setupTypeRepository, audit),
    trades: new TradeService({
      db,
      accounts,
      instruments,
      setupTypes: setupTypeRepository,
      sessions,
      tradingDays,
      trades: tradeRepository,
      audit,
      evidence: evidenceService,
    }),
    catalogue: new CatalogueService({
      db,
      terms: catalogTerms,
      sessions,
      audit,
    }),
    preparation: new DailyPlanService({
      db,
      plans: dailyPlans,
      instruments,
      accounts,
      sessions,
      terms: catalogTerms,
      audit,
    }),
    review: new ReviewService({
      db,
      trades: tradeRepository,
      psychology: psychologyRepository,
      evidence: evidenceRepository,
      audit,
    }),
    psychology: new PsychologyService({
      db,
      trades: tradeRepository,
      psychology: psychologyRepository,
      audit,
    }),
    evidence: evidenceService,
    analytics: new AnalyticsService({
      analytics: analyticsRepository,
      accounts,
      instruments,
      setupTypes: setupTypeRepository,
      sessions,
    }),
    data: new DataManagementService({
      db,
      dataRoot,
      appVersion,
      schemaVersion,
      audit,
    }),
    integration: new IntegrationService({
      db,
      dataRoot,
      audit,
      integration: integrationRepository,
      accounts,
      instruments,
      tradingDays,
      trades: tradeRepository,
    }),
    audit,
    schemaVersion,
    appliedMigrations,
    dataRoot,
    appVersion,
  };
}

export function initializeDatabase(options: InitializeDatabaseOptions): JournalRuntime {
  const bootstrap = bootstrapJournalDatabase(options);
  try {
    return buildJournalRuntime(bootstrap);
  } catch (error) {
    if (bootstrap.db.open) bootstrap.db.close();
    throw error;
  }
}
