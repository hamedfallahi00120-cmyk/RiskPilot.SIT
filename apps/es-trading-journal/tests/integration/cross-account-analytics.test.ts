import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { initializeWorkspace, type WorkspaceRuntime } from '@data/db/workspace';
import { openAccountRuntime } from '@data/db/account-database';
import { AccountDatabasePathRepository } from '@data/repositories/account-database-path-repository';
import { AccountRepository } from '@data/repositories/account-repository';
import {
  readCatalogueSnapshot,
  type CatalogueSnapshot,
} from '@data/services/catalogue-replication';
import { CrossAccountAnalyticsService } from '@data/services/cross-account-analytics-service';
import { ServiceError } from '@data/services/service-errors';
import { buildAnalyticsReport } from '@domain/analytics/report';
import type { AnalyticsReport } from '@domain/analytics/types';
import { uuidv7 } from '@domain/trading/uuid';
import type { TradeInputPayload } from '@shared/trade-schemas';
import type { TradeLegInput } from '@shared/trade-types';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const workspaceMigrationsDir = join(migrationsDir, 'workspace');
const FINGERPRINT_A = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;
const FINGERPRINT_C = `mt5fp1_${'c'.repeat(43)}`;

const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (units: number) => Math.round(units * 1_000_000);
const at = (date: string, minute: number, hour = 14) =>
  `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;

type TradeKind = 'winner' | 'loser';

interface TradeSeed {
  date: string;
  kind: TradeKind;
  hour: number;
  minute: number;
}

interface AccountFixture {
  accountId: string;
  alias: string;
  baseCurrency: string;
  startingBalanceMicros: number;
  trades: readonly TradeSeed[];
}

function leg(
  date: string,
  side: 'buy' | 'sell',
  units: number,
  dollars: number,
  minute: number,
  executionType: TradeLegInput['executionType'] = 'entry',
  hour = 14,
): TradeLegInput {
  return {
    executionType,
    side,
    quantityMicros: qty(units),
    priceMicros: price(dollars),
    occurredAtUtc: at(date, minute, hour),
    commissionMicros: null,
    feeMicros: null,
    externalOrderId: null,
    externalDealId: null,
    notes: null,
  };
}

function tradeInput(
  accountId: string,
  instrumentId: string,
  setupTypeId: string,
  seed: TradeSeed,
): TradeInputPayload {
  const winner = seed.kind === 'winner';
  const entryMinute = seed.minute;
  const exitMinute = seed.minute + 5;
  return {
    tradingDate: seed.date,
    sessionName: 'New York Open',
    accountId,
    instrumentId,
    side: winner ? 'long' : 'short',
    setupTypeId,
    entryLocation: winner ? 'Daily VWAP' : 'P3',
    contextQuality: winner ? 'high' : 'low',
    marketCondition: winner ? 'Trend' : 'Range',
    thesisText: null,
    invalidationText: null,
    initialStopPriceMicros: winner ? price(4998) : price(5002),
    plannedEntryPriceMicros: null,
    plannedStopPriceMicros: null,
    externalPositionId: null,
    commissionMicros: 2_500_000,
    feeMicros: 0,
    swapMicros: null,
    legs: winner
      ? [
          leg(seed.date, 'buy', 1, 5000, entryMinute, 'entry', seed.hour),
          leg(seed.date, 'sell', 1, 5001, exitMinute, 'exit', seed.hour),
        ]
      : [
          leg(seed.date, 'sell', 1, 5000, entryMinute, 'entry', seed.hour),
          leg(seed.date, 'buy', 1, 5001, exitMinute, 'exit', seed.hour),
        ],
    context: {
      absorption: winner,
      damPressure: false,
      bigTrades: false,
      domConfirmation: false,
      footprintConfirmation: false,
      priceReaction: false,
      volumeProfileContext: null,
      vwapContext: null,
      auctionContext: null,
      notes: null,
    },
    review: {
      executionScore: winner ? 8 : 4,
      ruleAdherence: winner ? 'followed' : 'violated',
      setupQualityScore: null,
      contextAccuracyScore: null,
      exitReason: null,
      decisiveEvidence: null,
      whatHappened: null,
      lessonLearned: null,
      reviewNotes: null,
      whatWentWell: null,
      whatToImprove: null,
    },
  };
}

function seedAccount(
  runtime: JournalRuntime,
  fixture: AccountFixture,
  catalogueSource: JournalRuntime,
): void {
  new AccountRepository(runtime.db).insert(
    {
      displayName: fixture.alias,
      accountAlias: fixture.alias,
      broker: null,
      server: null,
      platform: 'manual',
      environment: 'live',
      baseCurrency: fixture.baseCurrency,
      startingBalanceMicros: fixture.startingBalanceMicros,
    },
    { id: fixture.accountId },
  );
  const instrumentId = catalogueSource.instruments
    .list()
    .find((instrument) => instrument.symbol === 'ES')!.id;
  const setupTypeId = catalogueSource.setupTypes.list()[0]!.id;
  for (const seed of fixture.trades) {
    runtime.trades.create(tradeInput(fixture.accountId, instrumentId, setupTypeId, seed));
  }
}

function hashFile(filename: string): string {
  return createHash('sha256').update(readFileSync(filename)).digest('hex');
}

function normalizeReport(report: AnalyticsReport) {
  return {
    resolvedScope: report.resolvedScope,
    scopeDefaulted: report.scopeDefaulted,
    filters: report.filters,
    datasets: report.datasets.map((dataset) => ({
      assetClass: dataset.assetClass,
      label: dataset.label,
      n: dataset.n,
      currencies: dataset.currencies,
      currency: dataset.currency,
      currencyLocked: dataset.currencyLocked,
      metrics: dataset.metrics,
      classification: dataset.classification,
      equity: {
        startingBalanceMicros: dataset.equity.startingBalanceMicros,
        maxDrawdownMicros: dataset.equity.maxDrawdownMicros,
        maxDrawdownPercent: dataset.equity.maxDrawdownPercent,
        includedCount: dataset.equity.includedCount,
        complete: dataset.equity.complete,
        blockedReason: dataset.equity.blockedReason,
        percentageBlockedReason: dataset.equity.percentageBlockedReason,
        points: dataset.equity.points.map(({ positionId: _positionId, ...point }) => point),
      },
      breakdowns: Object.fromEntries(
        Object.entries(dataset.breakdowns).map(([dimension, groups]) => [
          dimension,
          groups.map(({ positionIds: _positionIds, ...group }) => group),
        ]),
      ),
      qualityOutcome: dataset.qualityOutcome,
      psychology: {
        ...dataset.psychology,
        flags: dataset.psychology.flags.map(({ positionIdsYes: _positionIdsYes, ...flag }) => flag),
      },
      trace: dataset.trace
        .map(({ positionId: _positionId, ...row }) => row)
        .sort((left, right) => (left.closedAtUtc ?? '').localeCompare(right.closedAtUtc ?? '')),
      dataIssues: dataset.dataIssues.map(({ positionId: _positionId, ...issue }) => issue),
      dateRange: dataset.dateRange,
    })),
    openPositions: report.openPositions,
    partiallyClosedPositions: report.partiallyClosedPositions,
    demoIncluded: report.demoIncluded,
    noteCodes: [...report.noteCodes].sort(),
  };
}

function normalizeOptions(report: AnalyticsReport) {
  return {
    ...report.options,
    accounts: [...report.options.accounts].sort((left, right) => left.id.localeCompare(right.id)),
    instruments: [...report.options.instruments].sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
    setupTypes: [...report.options.setupTypes].sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
  };
}

let root: string;
let journal: JournalRuntime;
let workspace: WorkspaceRuntime;
let paths: AccountDatabasePathRepository;
let catalogue: CatalogueSnapshot;

const ACCOUNT_A_TRADES: readonly TradeSeed[] = [
  { date: '2026-12-01', kind: 'winner', hour: 14, minute: 10 },
  { date: '2026-12-02', kind: 'loser', hour: 14, minute: 20 },
];
const ACCOUNT_B_TRADES: readonly TradeSeed[] = [
  { date: '2026-12-03', kind: 'winner', hour: 14, minute: 30 },
];

function accountFixture(
  alias: string,
  baseCurrency: string,
  startingBalanceMicros: number,
  trades: readonly TradeSeed[],
): AccountFixture {
  return { accountId: uuidv7(), alias, baseCurrency, startingBalanceMicros, trades };
}

function openVerifiedAccount(
  fixture: AccountFixture,
  fingerprint: string,
): { filename: string; accountDbUuid: string; schemaVersion: number } {
  const runtime = openAccountRuntime({
    filename: join(root, 'accounts', `${fixture.alias}.db`),
    migrationsDir,
    identity: {
      accountId: fixture.accountId,
      accountFingerprint: fingerprint,
      catalogueRevision: 1,
    },
    catalogue,
    appVersion: 'test',
    create: true,
  });
  try {
    seedAccount(runtime, fixture, journal);
    return {
      filename: runtime.filename,
      accountDbUuid: runtime.identity.accountDbUuid,
      schemaVersion: runtime.schemaVersion,
    };
  } finally {
    runtime.close();
  }
}

function registerVerified(
  fixture: AccountFixture,
  fingerprint: string,
  opened: { filename: string; accountDbUuid: string; schemaVersion: number },
): void {
  paths.save({
    accountId: fixture.accountId,
    databasePath: opened.filename,
    status: 'verified',
    accountDbUuid: opened.accountDbUuid,
    accountFingerprint: fingerprint,
    schemaVersion: opened.schemaVersion,
    lastVerifiedAtUtc: new Date().toISOString(),
    lastErrorCode: null,
    lastErrorMessage: null,
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'es-journal-cross-analytics-'));
  mkdirSync(join(root, 'accounts'), { recursive: true, mode: 0o700 });
  journal = initializeDatabase({
    dataRoot: join(root, 'journal'),
    migrationsDir,
    appVersion: 'test',
  });
  catalogue = readCatalogueSnapshot(journal.db);
  workspace = initializeWorkspace({
    dataRoot: join(root, 'workspace'),
    migrationsDir: workspaceMigrationsDir,
    appVersion: 'test',
  });
  paths = new AccountDatabasePathRepository(workspace.db);
});

afterEach(() => {
  if (journal.db.open) journal.db.close();
  workspace.close();
  rmSync(root, { recursive: true, force: true });
});

describe('cross-account analytics service', () => {
  it('unions verified account facts once and matches a single-dataset report', () => {
    const accountA = accountFixture('account-a', 'USD', 10_000_000_000, ACCOUNT_A_TRADES);
    const accountB = accountFixture('account-b', 'USD', 5_000_000_000, ACCOUNT_B_TRADES);
    registerVerified(accountA, FINGERPRINT_A, openVerifiedAccount(accountA, FINGERPRINT_A));
    registerVerified(accountB, FINGERPRINT_B, openVerifiedAccount(accountB, FINGERPRINT_B));
    seedAccount(journal, accountA, journal);
    seedAccount(journal, accountB, journal);

    const accountFiles = [accountA.alias, accountB.alias].map((alias) =>
      join(root, 'accounts', `${alias}.db`),
    );
    const before = accountFiles.map(hashFile);

    let buildCalls = 0;
    const service = new CrossAccountAnalyticsService({
      paths,
      buildReport: (input) => {
        buildCalls += 1;
        return buildAnalyticsReport(input);
      },
      now: () => new Date('2026-12-12T00:00:00.000Z'),
    });

    const result = service.report({ filter: { scope: 'all' } });
    const reference = journal.analytics.report({ filter: { scope: 'all' } });

    expect(buildCalls).toBe(1);
    expect(result.diagnostics).toEqual([]);
    expect(result.accounts.map((account) => account.included)).toEqual([true, true]);
    expect(result.report.datasets).toHaveLength(1);
    expect(result.report.datasets[0]!.n).toBe(3);

    const actual = normalizeReport(result.report).datasets[0]!;
    const expected = normalizeReport(reference).datasets[0]!;
    expect(actual.metrics.netPnl).toEqual(expected.metrics.netPnl);
    expect(actual.metrics.winRate).toEqual(expected.metrics.winRate);
    expect(actual.breakdowns).toEqual(expected.breakdowns);
    expect(actual.trace).toEqual(expected.trace);
    expect(actual.qualityOutcome).toEqual(expected.qualityOutcome);
    expect(actual.psychology).toEqual(expected.psychology);
    expect(actual.classification).toEqual(expected.classification);
    expect(actual.equity.percentageBlockedReason).toBe('missing_combined_starting_equity');
    expect(actual.metrics.maxDrawdownPercent.value).toBeNull();
    expect(actual.metrics.maxDrawdownPercent.reason).toBe('missing_combined_starting_equity');
    expect(result.report.noteCodes).toContain('missing_combined_starting_equity');
    expect(normalizeOptions(result.report)).toEqual(normalizeOptions(reference));
    expect(accountFiles.map(hashFile)).toEqual(before);
  });

  it('uses an explicit same-currency combined starting equity for all-account percentages', () => {
    const accountA = accountFixture('account-a', 'USD', 10_000_000_000, ACCOUNT_A_TRADES);
    const accountB = accountFixture('account-b', 'USD', 5_000_000_000, ACCOUNT_B_TRADES);
    registerVerified(accountA, FINGERPRINT_A, openVerifiedAccount(accountA, FINGERPRINT_A));
    registerVerified(accountB, FINGERPRINT_B, openVerifiedAccount(accountB, FINGERPRINT_B));

    const service = new CrossAccountAnalyticsService({
      paths,
      combinedStartingEquity: () => ({ amountMicros: 15_000_000_000, currency: 'USD' }),
    });
    const result = service.report({ filter: { scope: 'all' } });
    const dataset = result.report.datasets[0]!;

    expect(dataset.equity.startingBalanceMicros).toBe(15_000_000_000);
    expect(dataset.equity.percentageBlockedReason).toBeNull();
    expect(dataset.metrics.maxDrawdownPercent.value).not.toBeNull();
    expect(dataset.metrics.maxDrawdownPercent.reason).toBeNull();
    expect(result.report.noteCodes).not.toContain('missing_combined_starting_equity');
  });

  it('keeps the single in-scope account starting balance instead of blocking percentages', () => {
    const account = accountFixture('only-account', 'USD', 10_000_000_000, ACCOUNT_A_TRADES);
    registerVerified(account, FINGERPRINT_A, openVerifiedAccount(account, FINGERPRINT_A));

    const service = new CrossAccountAnalyticsService({ paths });
    const result = service.report({ filter: { scope: 'all' } });
    const dataset = result.report.datasets[0]!;

    expect(dataset.equity.startingBalanceMicros).toBe(10_000_000_000);
    expect(dataset.equity.percentageBlockedReason).toBeNull();
    expect(dataset.metrics.maxDrawdownPercent.value).not.toBeNull();
    expect(result.report.noteCodes).not.toContain('missing_combined_starting_equity');
  });

  it('blocks money metrics for mixed account base currencies without averaging accounts', () => {
    const usdAccount = accountFixture('usd-account', 'USD', 10_000_000_000, [
      { date: '2026-12-01', kind: 'winner', hour: 14, minute: 10 },
    ]);
    const eurAccount = accountFixture('eur-account', 'EUR', 8_000_000_000, [
      { date: '2026-12-02', kind: 'loser', hour: 14, minute: 20 },
    ]);
    registerVerified(usdAccount, FINGERPRINT_A, openVerifiedAccount(usdAccount, FINGERPRINT_A));
    registerVerified(eurAccount, FINGERPRINT_C, openVerifiedAccount(eurAccount, FINGERPRINT_C));

    const service = new CrossAccountAnalyticsService({ paths });
    const result = service.report({ filter: { scope: 'all' } });
    const dataset = result.report.datasets[0]!;

    expect(result.diagnostics).toEqual([]);
    expect(dataset.n).toBe(2);
    expect(dataset.currencies).toEqual(['EUR', 'USD']);
    expect(dataset.currencyLocked).toBe(true);
    expect(dataset.metrics.netPnl.value).toBeNull();
    expect(dataset.metrics.netPnl.reason).toBe('mixed_currency');
    expect(dataset.metrics.profitFactor.value).toBeNull();
    expect(dataset.metrics.maxDrawdown.value).toBeNull();
    expect(dataset.equity.blockedReason).toBe('mixed_currency');
    expect(dataset.metrics.winRate.value).toBe(0.5);
    expect(dataset.metrics.expectancyR.value).not.toBeNull();
    expect(result.report.notes.join(' ')).toContain('Multiple currencies');
  });

  it('discloses unverified and unavailable account databases instead of inventing empty accounts', () => {
    const included = accountFixture('included-account', 'USD', 10_000_000_000, [
      { date: '2026-12-01', kind: 'winner', hour: 14, minute: 10 },
    ]);
    registerVerified(included, FINGERPRINT_A, openVerifiedAccount(included, FINGERPRINT_A));

    const unverified = accountFixture('unverified-account', 'USD', 1_000_000_000, []);
    paths.save({
      accountId: unverified.accountId,
      databasePath: join(root, 'accounts', 'unverified-account.db'),
      status: 'unverified',
      accountDbUuid: null,
      accountFingerprint: FINGERPRINT_B,
      schemaVersion: null,
      lastVerifiedAtUtc: null,
      lastErrorCode: 'ACCOUNT_DB_UNRECOGNIZED',
      lastErrorMessage: 'The account database was not verified.',
    });

    const missing = accountFixture('missing-account', 'USD', 1_000_000_000, []);
    paths.save({
      accountId: missing.accountId,
      databasePath: join(root, 'accounts', 'missing-account.db'),
      status: 'verified',
      accountDbUuid: uuidv7(),
      accountFingerprint: FINGERPRINT_C,
      schemaVersion: 11,
      lastVerifiedAtUtc: new Date().toISOString(),
      lastErrorCode: null,
      lastErrorMessage: null,
    });

    const service = new CrossAccountAnalyticsService({ paths });
    const result = service.report({ filter: { scope: 'all' } });

    expect(result.report.datasets[0]!.n).toBe(1);
    expect(result.accounts).toHaveLength(3);
    expect(result.accounts.filter((account) => account.included)).toHaveLength(1);
    expect(result.diagnostics.map((diagnostic) => diagnostic.code).sort()).toEqual([
      'ACCOUNT_DATABASE_MISSING',
      'ACCOUNT_DATABASE_NOT_VERIFIED',
    ]);
    expect(result.report.datasets[0]!.n).not.toBe(3);
    expect(result.report.datasets[0]!.n).not.toBe(0);
  });

  it('rejects an invalid filter without reading any account database', () => {
    const service = new CrossAccountAnalyticsService({
      paths,
      openReadOnly: () => {
        throw new Error('no account database should be opened');
      },
    });
    expect(() => service.report({ filter: { fromDate: 'not-a-date' } })).toThrow(ServiceError);
  });

  it('diagnoses an account filter with no registered database', () => {
    const service = new CrossAccountAnalyticsService({ paths });
    const accountId = uuidv7();
    const result = service.report({ filter: { scope: 'all', accountId } });

    expect(result.report.datasets[0]!.n).toBe(0);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ accountId, code: 'ACCOUNT_DATABASE_NOT_REGISTERED' }),
    ]);
  });
});
