import { existsSync } from 'node:fs';
import type {
  AnalyticsFilter,
  AnalyticsOptions,
  AnalyticsPosition,
  AnalyticsReport,
  AnalyticsReportInput,
  EquityPercentageBlockedReason,
} from '@domain/analytics/types';
import { buildAnalyticsReport } from '@domain/analytics/report';
import { resolveAnalyticsScope } from '@domain/analytics/scope';
import type {
  AnalyticsReportResult,
  CombinedStartingEquity,
  CrossAccountAccountSummary,
  CrossAccountDiagnostic,
  CrossAccountDiagnosticCode,
} from '@shared/analytics-ipc';
import { METRIC_DEFINITION_VERSION } from '@shared/constants';
import { analyticsQuerySchema, normalizeAnalyticsFilter } from '@shared/analytics-schemas';
import { formatZodIssues } from '@shared/trade-schemas';
import { openReadOnlyDatabase, type JournalDatabase } from '../db/connection';
import { AccountDatabaseMetaRepository } from '../repositories/account-database-meta-repository';
import type {
  AccountDatabasePathRecord,
  AccountDatabasePathRepository,
} from '../repositories/account-database-path-repository';
import { AccountRepository } from '../repositories/account-repository';
import { AnalyticsRepository } from '../repositories/analytics-repository';
import { InstrumentRepository } from '../repositories/instrument-repository';
import { SessionRepository } from '../repositories/session-repository';
import { SetupTypeRepository } from '../repositories/setup-type-repository';
import { buildAnalyticsOptions, type AnalyticsOptionSource } from './analytics-options';
import {
  groupPsychologyByPosition,
  groupSpecsByInstrument,
  toAnalyticsPosition,
} from './analytics-position-mapper';
import { ServiceError } from './service-errors';

export type { CrossAccountAccountSummary, CrossAccountDiagnostic, CrossAccountDiagnosticCode };
export type CrossAccountAnalyticsResult = AnalyticsReportResult;

export interface CrossAccountAnalyticsDeps {
  paths: AccountDatabasePathRepository;
  /** Test seam for the read-only connection. Defaults to the shared read-only opener. */
  openReadOnly?: (filename: string) => JournalDatabase;
  /** Test seam proving the report pipeline runs once. Defaults to buildAnalyticsReport. */
  buildReport?: (input: AnalyticsReportInput) => AnalyticsReport;
  /**
   * Explicitly configured combined starting equity. Missing or invalid values block
   * percentage drawdown instead of summing account balances.
   */
  combinedStartingEquity?: () => CombinedStartingEquity | null;
  now?: () => Date;
}

type ScopeCountKey = 'all' | 'futures' | 'index_cfd';

interface AccountCounts {
  all: { open: number; partiallyClosed: number };
  futures: { open: number; partiallyClosed: number };
  index_cfd: { open: number; partiallyClosed: number };
}

interface AccountFacts {
  positions: AnalyticsPosition[];
  optionsSource: AnalyticsOptionSource;
  counts: AccountCounts;
  startingBalanceMicros: number;
  baseCurrency: string | null;
  accountAlias: string | null;
}

class CrossAccountDatabaseError extends Error {
  constructor(
    readonly code: CrossAccountDiagnosticCode,
    message: string,
  ) {
    super(message);
    this.name = 'CrossAccountDatabaseError';
  }
}

function emptyDistinct() {
  return {
    sessions: [] as string[],
    entryLocations: [] as string[],
    marketConditions: [] as string[],
    sources: [] as AnalyticsOptionSource['distinct']['sources'],
    assetClasses: [] as AnalyticsOptionSource['distinct']['assetClasses'],
    currencies: [] as string[],
  };
}

function mergeOptionSources(sources: readonly AnalyticsOptionSource[]): AnalyticsOptionSource {
  const accounts = new Map<string, AnalyticsOptions['accounts'][number]>();
  const instruments = new Map<string, AnalyticsOptions['instruments'][number]>();
  const setupTypes = new Map<string, AnalyticsOptions['setupTypes'][number]>();
  const sessions = new Set<string>();
  const distinct = emptyDistinct();

  for (const source of sources) {
    for (const account of source.accounts) accounts.set(account.id, account);
    for (const instrument of source.instruments) instruments.set(instrument.id, instrument);
    for (const setupType of source.setupTypes) setupTypes.set(setupType.id, setupType);
    for (const session of source.sessions) sessions.add(session);
    for (const session of source.distinct.sessions) sessions.add(session);
    for (const value of source.distinct.entryLocations) distinct.entryLocations.push(value);
    for (const value of source.distinct.marketConditions) distinct.marketConditions.push(value);
    for (const value of source.distinct.sources) distinct.sources.push(value);
    for (const value of source.distinct.assetClasses) distinct.assetClasses.push(value);
    for (const value of source.distinct.currencies) distinct.currencies.push(value);
  }

  return {
    accounts: [...accounts.values()].sort(
      (left, right) => left.alias.localeCompare(right.alias) || left.id.localeCompare(right.id),
    ),
    instruments: [...instruments.values()].sort(
      (left, right) => left.symbol.localeCompare(right.symbol) || left.id.localeCompare(right.id),
    ),
    setupTypes: [...setupTypes.values()].sort(
      (left, right) => left.nameEn.localeCompare(right.nameEn) || left.id.localeCompare(right.id),
    ),
    sessions: [...sessions].sort(),
    distinct: {
      sessions: [...new Set(distinct.sessions)].sort(),
      entryLocations: [...new Set(distinct.entryLocations)].sort(),
      marketConditions: [...new Set(distinct.marketConditions)].sort(),
      sources: [...new Set(distinct.sources)].sort(),
      assetClasses: [...new Set(distinct.assetClasses)].sort(),
      currencies: [...new Set(distinct.currencies)].sort(),
    },
  };
}

function readAccountFacts(
  db: JournalDatabase,
  record: AccountDatabasePathRecord,
  filter: AnalyticsFilter,
): AccountFacts {
  const analytics = new AnalyticsRepository(db);
  const rows = analytics.listClosedPositions(filter);
  const instrumentIds = [...new Set(rows.map((row) => row.instrument_id))];
  const specsByInstrument = groupSpecsByInstrument(analytics.listSpecs(instrumentIds));
  const psychologyByPosition = groupPsychologyByPosition(
    analytics.listPsychology(rows.map((row) => row.id)),
  );
  const positions = rows.map((row) =>
    toAnalyticsPosition(
      row,
      specsByInstrument.get(row.instrument_id) ?? [],
      psychologyByPosition.get(row.id) ?? [],
    ),
  );
  const counts: AccountCounts = {
    all: analytics.countOpenPositions({ ...filter, scope: 'all' }),
    futures: analytics.countOpenPositions({ ...filter, scope: 'futures' }),
    index_cfd: analytics.countOpenPositions({ ...filter, scope: 'index_cfd' }),
  };
  const account = new AccountRepository(db).get(record.accountId);
  const optionsSource: AnalyticsOptionSource = {
    accounts: account
      ? [
          {
            id: account.id,
            alias: account.accountAlias,
            currency: account.baseCurrency,
            isDemo: account.isDemo,
          },
        ]
      : [],
    instruments: new InstrumentRepository(db).list({ includeInactive: true }).map((instrument) => ({
      id: instrument.id,
      symbol: instrument.symbol,
      displayName: instrument.displayName,
      assetClass: instrument.assetClass,
      currency: instrument.currency,
    })),
    setupTypes: new SetupTypeRepository(db).list({ includeInactive: true }).map((setupType) => ({
      id: setupType.id,
      nameEn: setupType.nameEn,
      nameFa: setupType.nameFa,
    })),
    sessions: new SessionRepository(db)
      .list({ includeInactive: true })
      .map((session) => session.name),
    distinct: analytics.listDistinctValues(),
  };
  return {
    positions,
    optionsSource,
    counts,
    startingBalanceMicros: account?.startingBalanceMicros ?? 0,
    baseCurrency: account?.baseCurrency ?? null,
    accountAlias: account?.accountAlias ?? null,
  };
}

export class CrossAccountAnalyticsService {
  constructor(private readonly deps: CrossAccountAnalyticsDeps) {}

  report(query: unknown): CrossAccountAnalyticsResult {
    const parsed = analyticsQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The analytics filter is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const filter = normalizeAnalyticsFilter(parsed.data.filter);

    const diagnostics: CrossAccountDiagnostic[] = [];
    const records = this.selectRecords(filter, diagnostics);

    const positions: AnalyticsPosition[] = [];
    const optionSources: AnalyticsOptionSource[] = [];
    const accounts: CrossAccountAccountSummary[] = [];
    const counts: AccountCounts = {
      all: { open: 0, partiallyClosed: 0 },
      futures: { open: 0, partiallyClosed: 0 },
      index_cfd: { open: 0, partiallyClosed: 0 },
    };
    const includedFacts: AccountFacts[] = [];

    for (const record of records) {
      if (record.status !== 'verified') {
        const diagnostic: CrossAccountDiagnostic = {
          accountId: record.accountId,
          accountAlias: null,
          code: 'ACCOUNT_DATABASE_NOT_VERIFIED',
          message:
            record.lastErrorMessage ??
            `The account database status is ${record.status} and it was not read.`,
        };
        diagnostics.push(diagnostic);
        accounts.push(this.summary(record, false, 0, 0, 0, diagnostic));
        continue;
      }

      const result = this.readAccount(record, filter);
      if (!result.ok) {
        diagnostics.push(result.diagnostic);
        accounts.push(this.summary(record, false, 0, 0, 0, result.diagnostic));
        continue;
      }

      positions.push(...result.facts.positions);
      optionSources.push(result.facts.optionsSource);
      includedFacts.push(result.facts);
      for (const key of ['all', 'futures', 'index_cfd'] as const) {
        counts[key].open += result.facts.counts[key].open;
        counts[key].partiallyClosed += result.facts.counts[key].partiallyClosed;
      }
      accounts.push(
        this.summary(
          record,
          true,
          result.facts.positions.length,
          result.facts.counts.all.open,
          result.facts.counts.all.partiallyClosed,
          null,
          result.facts.accountAlias,
        ),
      );
    }

    const psychologyFlag = filter.psychologyFlag;
    const scopedPositions = psychologyFlag
      ? positions.filter((position) => position.psychology?.flags[psychologyFlag] === true)
      : positions;

    const resolvedScope = resolveAnalyticsScope(filter.scope, scopedPositions);
    const scopeDefaulted = filter.scope === 'default';
    const scopedFilter: AnalyticsFilter = {
      ...filter,
      scope: resolvedScope === 'all' ? 'all' : resolvedScope,
    };
    const countKey: ScopeCountKey = resolvedScope;
    const options = buildAnalyticsOptions(mergeOptionSources(optionSources));
    const { startingBalanceMicros, equityPercentageBlockedReason } = this.resolveStartingEquity(
      records.length,
      includedFacts,
    );

    const buildReport = this.deps.buildReport ?? buildAnalyticsReport;
    const report = buildReport({
      filters: scopedFilter,
      resolvedScope,
      scopeDefaulted,
      positions: scopedPositions,
      startingBalanceMicros,
      openPositions: counts[countKey].open,
      partiallyClosedPositions: counts[countKey].partiallyClosed,
      demoIncluded: filter.demo !== 'exclude',
      options,
      metricDefinitionVersion: METRIC_DEFINITION_VERSION,
      generatedAtUtc: (this.deps.now?.() ?? new Date()).toISOString(),
      equityPercentageBlockedReason,
    });

    return { report, accounts, diagnostics };
  }

  /**
   * A single-account report keeps its configured account starting balance. For more than one
   * account in scope, percentage drawdown is only allowed when one same-currency combined
   * starting equity was explicitly configured. Account balances are never summed.
   */
  private resolveStartingEquity(
    accountScopeCount: number,
    includedFacts: readonly AccountFacts[],
  ): {
    startingBalanceMicros: number;
    equityPercentageBlockedReason: EquityPercentageBlockedReason | null;
  } {
    if (accountScopeCount <= 1) {
      return {
        startingBalanceMicros: includedFacts[0]?.startingBalanceMicros ?? 0,
        equityPercentageBlockedReason: null,
      };
    }

    const currencies = [
      ...new Set(
        includedFacts
          .map((facts) => facts.baseCurrency)
          .filter((currency): currency is string => currency !== null),
      ),
    ];
    const singleCurrency = currencies.length === 1 ? currencies[0]! : null;
    const configured = this.deps.combinedStartingEquity?.() ?? null;
    const validConfigured =
      configured !== null &&
      Number.isSafeInteger(configured.amountMicros) &&
      configured.amountMicros > 0 &&
      singleCurrency !== null &&
      configured.currency === singleCurrency;

    if (validConfigured) {
      return {
        startingBalanceMicros: configured.amountMicros,
        equityPercentageBlockedReason: null,
      };
    }

    return {
      startingBalanceMicros: 0,
      // More than one account is in scope, so an all-account starting equity cannot be
      // inferred. Mixed-currency datasets additionally block the whole equity series.
      equityPercentageBlockedReason: 'missing_combined_starting_equity',
    };
  }

  private selectRecords(
    filter: AnalyticsFilter,
    diagnostics: CrossAccountDiagnostic[],
  ): AccountDatabasePathRecord[] {
    if (filter.accountId) {
      const record = this.deps.paths.get(filter.accountId);
      if (record) return [record];
      diagnostics.push({
        accountId: filter.accountId,
        accountAlias: null,
        code: 'ACCOUNT_DATABASE_NOT_REGISTERED',
        message: 'No account database is registered for this account.',
      });
      return [];
    }
    return this.deps.paths.list();
  }

  private readAccount(
    record: AccountDatabasePathRecord,
    filter: AnalyticsFilter,
  ): { ok: true; facts: AccountFacts } | { ok: false; diagnostic: CrossAccountDiagnostic } {
    const open =
      this.deps.openReadOnly ?? ((filename: string) => openReadOnlyDatabase({ filename }));
    let db: JournalDatabase | null = null;
    try {
      if (!existsSync(record.databasePath)) {
        throw new CrossAccountDatabaseError(
          'ACCOUNT_DATABASE_MISSING',
          'The account database file is missing and was not read.',
        );
      }
      db = open(record.databasePath);
      db.pragma('query_only = ON');
      this.assertIdentity(db, record);
      return { ok: true, facts: readAccountFacts(db, record, filter) };
    } catch (error) {
      return { ok: false, diagnostic: this.diagnose(record, error) };
    } finally {
      if (db?.open) db.close();
    }
  }

  private assertIdentity(db: JournalDatabase, record: AccountDatabasePathRecord): void {
    const migrations = db
      .prepare(
        "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
      )
      .get() as { present: number } | undefined;
    if (!migrations) {
      throw new CrossAccountDatabaseError(
        'ACCOUNT_DATABASE_UNRECOGNIZED',
        'The account database has no journal schema and was not read.',
      );
    }
    const identity = new AccountDatabaseMetaRepository(db).read();
    if (!identity) {
      throw new CrossAccountDatabaseError(
        'ACCOUNT_DATABASE_UNRECOGNIZED',
        'The account database has no account identity and was not read.',
      );
    }
    if (identity.accountId !== record.accountId) {
      throw new CrossAccountDatabaseError(
        'ACCOUNT_DATABASE_IDENTITY_MISMATCH',
        'The account database belongs to a different account.',
      );
    }
    if (record.accountDbUuid && identity.accountDbUuid !== record.accountDbUuid) {
      throw new CrossAccountDatabaseError(
        'ACCOUNT_DATABASE_IDENTITY_MISMATCH',
        'The account database UUID no longer matches the registered database.',
      );
    }
    if (record.accountFingerprint && identity.accountFingerprint !== record.accountFingerprint) {
      throw new CrossAccountDatabaseError(
        'ACCOUNT_DATABASE_IDENTITY_MISMATCH',
        'The account database fingerprint no longer matches the registered account.',
      );
    }
    const version = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
      .get() as { version: number };
    if (record.schemaVersion !== null && version.version !== record.schemaVersion) {
      throw new CrossAccountDatabaseError(
        'ACCOUNT_DATABASE_SCHEMA_MISMATCH',
        'The account database schema version differs from the verified version.',
      );
    }
  }

  private diagnose(record: AccountDatabasePathRecord, error: unknown): CrossAccountDiagnostic {
    if (error instanceof CrossAccountDatabaseError) {
      return {
        accountId: record.accountId,
        accountAlias: null,
        code: error.code,
        message: error.message,
      };
    }
    const code =
      typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : null;
    const message = error instanceof Error ? error.message : String(error);
    let diagnosticCode: CrossAccountDiagnosticCode = 'ACCOUNT_DATABASE_UNREADABLE';
    if (code === 'ENOENT') {
      diagnosticCode = 'ACCOUNT_DATABASE_MISSING';
    } else if (
      code === 'SQLITE_CANTOPEN' ||
      code === 'SQLITE_READONLY' ||
      code === 'SQLITE_PERM' ||
      code === 'EACCES' ||
      code === 'EPERM' ||
      code === 'EROFS'
    ) {
      diagnosticCode = 'ACCOUNT_DATABASE_UNAVAILABLE';
    } else if (
      code === 'SQLITE_NOTADB' ||
      code === 'SQLITE_CORRUPT' ||
      /not a database/i.test(message)
    ) {
      diagnosticCode = 'ACCOUNT_DATABASE_UNRECOGNIZED';
    }
    return {
      accountId: record.accountId,
      accountAlias: null,
      code: diagnosticCode,
      message,
    };
  }

  private summary(
    record: AccountDatabasePathRecord,
    included: boolean,
    positionCount: number,
    openPositions: number,
    partiallyClosedPositions: number,
    diagnostic: CrossAccountDiagnostic | null,
    accountAlias: string | null = null,
  ): CrossAccountAccountSummary {
    return {
      accountId: record.accountId,
      accountAlias: diagnostic?.accountAlias ?? accountAlias,
      status: record.status,
      included,
      positionCount,
      openPositions,
      partiallyClosedPositions,
      diagnostic,
    };
  }
}
