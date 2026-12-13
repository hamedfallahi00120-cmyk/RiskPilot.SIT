import { createHash, type Hash } from 'node:crypto';
import { accessSync, constants, existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { validateAccountEnvironmentMatch } from '@domain/integration/account-environment';
import {
  deriveIntegrationSourceHealth,
  sanitizeIntegrationHealthError,
} from '@domain/integration/health';
import type { DerivedPosition, ReconciliationIssue } from '@domain/integration/reconcile';
import {
  derivePositionFromDeals,
  derivePositionFromSnapshot,
  reconcileSnapshot,
} from '@domain/integration/reconcile';
import {
  containsSensitiveField,
  containsSensitiveText,
  redactSecrets,
  redactText,
} from '@domain/integration/redact';
import type {
  IntegrationAccountMappingRecord,
  IntegrationAccountSourceConfigInput,
  IntegrationAccountSourceView,
  IntegrationEventEnvelope,
  ImportRunMode,
  IntegrationReconcileResult,
  IntegrationScanControl,
  IntegrationScanProgress,
  IntegrationScanResult,
  IntegrationSequenceDiagnosticRecord,
  IntegrationSourceRecord,
  IntegrationStatus,
  IntegrationStatusSnapshot,
  IntegrationOutboxAccess,
} from '@domain/integration/types';
import type { AssetClass, InstrumentSpec, PositionSide } from '@domain/trading/types';
import { uuidv7 } from '@domain/trading/uuid';
import {
  ACCOUNT_FINGERPRINT_PATTERN,
  integrationEventQuerySchema,
  parseIntegrationEventLine,
} from '@shared/integration-schemas';
import { DB_FILENAME, EVIDENCE_DIRECTORY, WORKSPACE_DB_FILENAME } from '@shared/constants';
import type { InstrumentRecord, InstrumentSpecRecord } from '@shared/trade-types';
import type { JournalDatabase } from '../db/connection';
import type { AccountRepository } from '../repositories/account-repository';
import type { AuditRepository } from '../repositories/audit-repository';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import {
  IntegrationIdentityConflictError,
  IntegrationSourceBindingConflictError,
  type IntegrationRepository,
  type ImportedPositionRow,
} from '../repositories/integration-repository';
import type { TradeRepository } from '../repositories/trade-repository';
import type { TradingDayRepository } from '../repositories/trading-day-repository';
import { ensureDirectory, sha256Buffer, writeFileAtomic } from './fs-utils';
import { appendIntegrationLog } from './integration-log';
import { resolveLocalOutboxPath, type LocalOutboxPathResult } from './integration-paths';
import { detectFilePermissionWarning } from './local-permissions';
import {
  readOutboxChunks,
  readOutboxFirstLine,
  readOutboxRange,
  statOutboxFile,
} from './outbox-file-reader';
import { ServiceError } from './service-errors';

const MT5_SESSION_NAME = 'MT5 import';
const INTEGRATION_SCHEMA_PREFIX = 'mt5-riskpilot/1.';
const MAX_EVENT_LINE_BYTES = 256 * 1024;
const OUTBOX_ANCHOR_BYTES = 64;
const PROGRESS_EVENT_INTERVAL = 25;

type OutcomeStatus = 'applied' | 'reconciled' | 'rejected' | 'failed' | 'duplicate';

interface ProcessOutcome {
  status: OutcomeStatus;
  entityType?: string | null;
  entityId?: string | null;
  error?: string | null;
  result?: unknown;
}

interface ScanCounters {
  filesScanned: number;
  eventsRead: number;
  eventsApplied: number;
  eventsDuplicate: number;
  eventsRejected: number;
  eventsFailed: number;
  eventsSkipped: number;
}

interface OutboxScanCacheEntry {
  identity: string;
  offset: number;
  hash: Hash;
  digest: string;
  anchor: Buffer;
}

interface QueueDepthCacheEntry {
  size: number;
  offset: number;
  identity: string | null;
  depth: number;
  status: 'fresh' | 'stale';
}

function emptyCounters(): ScanCounters {
  return {
    filesScanned: 0,
    eventsRead: 0,
    eventsApplied: 0,
    eventsDuplicate: 0,
    eventsRejected: 0,
    eventsFailed: 0,
    eventsSkipped: 0,
  };
}

function dateFromUtc(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

function toDomainSpec(spec: InstrumentSpecRecord | null): InstrumentSpec | null {
  if (!spec) return null;
  return {
    tickSizeMicros: spec.tickSizeMicros,
    tickValueMicros: spec.tickValueMicros,
    contractMultiplierMicros: spec.contractMultiplierMicros,
    minQuantityMicros: spec.minQuantityMicros,
    quantityStepMicros: spec.quantityStepMicros,
  };
}

function sideFromEntry(entry: string, side: 'buy' | 'sell'): PositionSide | null {
  if (entry === 'in') return side === 'buy' ? 'long' : 'short';
  if (entry === 'out' || entry === 'out_by') return side === 'sell' ? 'long' : 'short';
  return null;
}

function eventExternalId(event: IntegrationEventEnvelope): string | null {
  return event.deal?.ticket ?? event.position?.externalPositionId ?? event.order?.ticket ?? null;
}

function rejected(code: string, message: string, result?: unknown): ProcessOutcome {
  return {
    status: 'rejected',
    error: `${code}: ${message}`,
    result: result ?? { code, message },
  };
}

function failed(code: string, message: string, result?: unknown): ProcessOutcome {
  return {
    status: 'failed',
    error: `${code}: ${message}`,
    result: result ?? { code, message },
  };
}

function issueSummary(issues: ReconciliationIssue[]): Array<Record<string, unknown>> {
  return issues.map((issue) => ({
    code: issue.code,
    message: issue.message,
    dealId: issue.dealId ?? null,
    expected: issue.expected ?? null,
    actual: issue.actual ?? null,
  }));
}

function issueError(issues: ReconciliationIssue[]): string | null {
  return issues.length > 0 ? issues.map((issue) => issue.message).join(' ') : null;
}

export interface IntegrationServiceDeps {
  db: JournalDatabase;
  dataRoot: string;
  audit: AuditRepository;
  integration: IntegrationRepository;
  accounts: AccountRepository;
  instruments: InstrumentRepository;
  tradingDays: TradingDayRepository;
  trades: TradeRepository;
  /** Additional paths that must stay separate from every outbox (for example account DBs). */
  protectedPaths?: () => string[];
}

export class IntegrationService {
  private protectedPathsProvider: () => string[];
  private readonly scanCache = new Map<string, OutboxScanCacheEntry>();
  private readonly queueDepthCache = new Map<string, QueueDepthCacheEntry>();

  constructor(private readonly deps: IntegrationServiceDeps) {
    this.protectedPathsProvider = deps.protectedPaths ?? (() => []);
  }

  setProtectedPathsProvider(provider: () => string[]): void {
    this.protectedPathsProvider = provider;
  }

  defaultOutboxPath(): string {
    return join(this.deps.dataRoot, 'integration', 'outbox');
  }

  defaultAccountOutboxPath(accountId: string): string {
    return join(this.deps.dataRoot, 'integration', 'outbox', accountId);
  }

  private protectedPaths(): string[] {
    return [
      join(this.deps.dataRoot, DB_FILENAME),
      join(this.deps.dataRoot, WORKSPACE_DB_FILENAME),
      join(this.deps.dataRoot, EVIDENCE_DIRECTORY),
      join(this.deps.dataRoot, 'backups'),
      ...this.protectedPathsProvider(),
    ];
  }

  /**
   * Revalidates a path that was already stored. The user may have selected a safe folder
   * once, but a later filesystem change (for example replacing the folder with a junction)
   * must not be trusted.
   */
  private resolveStoredOutboxPath(
    source: IntegrationSourceRecord | null,
    path: string,
  ): LocalOutboxPathResult {
    const otherOutboxPaths = this.deps.integration
      .listSources()
      .filter((candidate) => candidate.id !== source?.id && candidate.outboxPath !== null)
      .map((candidate) => candidate.outboxPath!);
    return resolveLocalOutboxPath(path, {
      fallback: this.defaultOutboxPath(),
      protectedPaths: this.protectedPaths(),
      otherOutboxPaths,
    });
  }

  private requireSafeOutboxPath(source: IntegrationSourceRecord | null, path: string): string {
    const resolved = this.resolveStoredOutboxPath(source, path);
    if (!resolved.ok) throw new ServiceError(resolved.code, resolved.message);
    return resolved.path;
  }

  outboxDirectory(): string {
    const source = this.deps.integration.ensureSource();
    return source.outboxPath ?? this.defaultOutboxPath();
  }

  /** Revalidates the stored folder before the shell opens it. */
  outboxDirectoryForOpen(): string {
    const source = this.deps.integration.ensureSource();
    return this.requireSafeOutboxPath(source, source.outboxPath ?? this.defaultOutboxPath());
  }

  status(): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    const configuredOutboxPath = source.outboxPath ?? this.defaultOutboxPath();
    const outbox = this.resolveStoredOutboxPath(source, configuredOutboxPath);
    const eventCounts = this.deps.integration.eventCounts(source.id);
    const totalEvents = this.deps.integration.totalEvents(source.id);
    const queue = outbox.ok
      ? this.queueDepth(outbox.path, source.id)
      : { depth: 0, status: 'stale' as const };
    return {
      source: { ...source, lastError: sanitizeIntegrationHealthError(source.lastError) },
      accountSources: this.accountSources(),
      queueDepth: queue.depth,
      queueDepthStatus: queue.status,
      outboxPermissionWarning: outbox.ok ? detectFilePermissionWarning(outbox.path) : null,
      queueFiles: this.deps.integration.getQueueFiles(source.id),
      accountMappings: this.deps.integration.listAccountMappings(source.id),
      instrumentMappings: this.deps.integration.listInstrumentMappings(source.id),
      unmappedAccounts: this.deps.integration.listUnmappedAccounts(source.id),
      unmappedInstruments: this.deps.integration.listUnmappedInstruments(source.id),
      recentEvents: this.deps.integration.listEvents(source.id, 20),
      recentRuns: this.deps.integration.listRuns(source.id, 10),
      sequenceDiagnostics: this.deps.integration.listSequenceDiagnostics(source.id, 20),
      eventCounts,
      totalEvents,
      lastSuccessfulImportAtUtc: source.lastImportAtUtc,
    };
  }

  configure(input: { outboxPath: string | null; isEnabled: boolean }): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    const outboxPath = this.resolveOutboxPath(input.outboxPath, source.id);
    if (input.isEnabled) {
      try {
        ensureDirectory(outboxPath);
      } catch {
        throw new ServiceError(
          'INTEGRATION_INVALID_PATH',
          'The outbox folder could not be created. Choose a writable local folder.',
        );
      }
    }
    const status: IntegrationStatus = input.isEnabled
      ? source.consecutiveFailures > 0
        ? 'error'
        : source.lastImportAtUtc
          ? 'connected'
          : 'offline'
      : 'disabled';
    this.deps.integration.updateSourceConfig(source.id, {
      outboxPath,
      isEnabled: input.isEnabled,
      status,
    });
    this.deps.audit.record({
      action: 'integration.configure',
      entityType: 'integration_source',
      entityId: source.id,
      after: { outboxPath, isEnabled: input.isEnabled },
    });
    appendIntegrationLog(this.deps.dataRoot, {
      level: 'info',
      event: 'source.configured',
      sourceId: source.id,
      status,
    });
    return this.status();
  }

  setEnabled(enabled: boolean): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    return this.configure({ outboxPath: source.outboxPath, isEnabled: enabled });
  }

  /**
   * Lists one row per configured account source. The account alias is descriptive; the P04
   * fingerprint is the stable binding, so renaming the alias keeps the same source. Health is
   * derived from source-scoped signals and never from the account database or outbox path.
   */
  accountSources(): IntegrationAccountSourceView[] {
    const views: IntegrationAccountSourceView[] = [];
    for (const source of this.deps.integration.listSources()) {
      const accountId = source.accountId;
      if (!accountId) continue;
      const mappings = this.deps.integration.listAccountMappings(source.id);
      const account = this.deps.accounts.get(accountId);
      const fingerprints = [
        ...new Set(
          mappings
            .map((mapping) => mapping.accountFingerprint)
            .filter((value): value is string => value !== null),
        ),
      ];
      const fingerprint = fingerprints.length === 1 ? fingerprints[0]! : source.accountFingerprint;
      const first = mappings[0];
      const latestRun = this.deps.integration.latestRun(source.id);
      const resolvedOutboxPath = source.outboxPath ?? this.defaultAccountOutboxPath(accountId);
      const safeOutbox = this.resolveStoredOutboxPath(source, resolvedOutboxPath);
      const outboxAccess = safeOutbox.ok ? this.outboxAccess(safeOutbox.path) : 'error';
      const health = deriveIntegrationSourceHealth({
        isEnabled: source.isEnabled,
        outboxAccess,
        accountDatabaseAvailable: account !== null,
        lastSuccessfulScanAtUtc: source.lastImportAtUtc,
        lastEventAtUtc: source.lastEventAtUtc,
        unreadBytes: safeOutbox.ok ? this.unreadBytesForSource(source.id, safeOutbox.path) : 0,
        sequenceGapCount: this.deps.integration.countSequenceDiagnostics(source.id, 'gap'),
        quarantineCount: this.quarantineCount(source.id),
        lastError: source.lastError,
      });
      views.push({
        sourceId: source.id,
        accountId,
        accountAlias: account?.accountAlias || account?.displayName || source.displayName,
        broker: first?.broker || account?.broker || null,
        server: first?.server || account?.server || null,
        fingerprintSuffix: fingerprint ? fingerprint.slice(-8) : null,
        outboxPath: source.outboxPath,
        permissionWarning: safeOutbox.ok ? detectFilePermissionWarning(safeOutbox.path) : null,
        isEnabled: source.isEnabled,
        status: source.status,
        lastScanAtUtc: source.lastImportAtUtc,
        lastScanStatus: latestRun?.status ?? null,
        lastError: health.lastError,
        health,
      });
    }
    return views.sort((left, right) =>
      left.accountAlias.localeCompare(right.accountAlias, undefined, { sensitivity: 'base' }),
    );
  }

  configureAccountSource(input: IntegrationAccountSourceConfigInput): IntegrationStatusSnapshot {
    const account = this.deps.accounts.get(input.accountId);
    if (!account) {
      throw new ServiceError('NOT_FOUND', 'The selected account was not found.', {
        accountId: 'Choose an existing account.',
      });
    }
    const fingerprints = this.deps.integration.findAccountFingerprintsByAccountId(account.id);
    if (fingerprints.length === 0) {
      throw new ServiceError(
        'INTEGRATION_FINGERPRINT_REQUIRED',
        'Map the MT5 account fingerprint to this journal account before configuring an outbox.',
        { accountId: 'Save the MT5 fingerprint mapping first.' },
      );
    }
    if (fingerprints.length > 1) {
      throw new ServiceError(
        'INTEGRATION_MAPPING_CONFLICT',
        'The account has more than one fingerprint mapping. Resolve the duplicate before configuring an outbox.',
        { accountId: 'Remove the extra fingerprint mapping first.' },
      );
    }
    const accountFingerprint = fingerprints[0]!;
    const existing = this.deps.integration.findSourceByAccountId(account.id);
    const otherOutboxPaths = this.deps.integration
      .listSources()
      .filter((candidate) => candidate.id !== existing?.id && candidate.outboxPath !== null)
      .map((candidate) => candidate.outboxPath!);
    const defaultPath = this.defaultAccountOutboxPath(account.id);
    const resolved = resolveLocalOutboxPath(input.outboxPath ?? defaultPath, {
      fallback: defaultPath,
      protectedPaths: this.protectedPaths(),
      otherOutboxPaths,
    });
    if (!resolved.ok) {
      throw new ServiceError(resolved.code, resolved.message);
    }
    if (input.isEnabled) {
      try {
        ensureDirectory(resolved.path);
      } catch {
        throw new ServiceError(
          'INTEGRATION_INVALID_PATH',
          'The outbox folder could not be created. Choose a writable local folder.',
        );
      }
    }
    let source: IntegrationSourceRecord;
    try {
      source = this.deps.integration.ensureAccountSource({
        accountId: account.id,
        accountFingerprint,
        displayName: account.displayName,
      });
    } catch (error) {
      if (error instanceof IntegrationSourceBindingConflictError) {
        throw new ServiceError('INTEGRATION_MAPPING_CONFLICT', error.message, {
          accountId: 'Resolve the conflicting source binding first.',
        });
      }
      throw error;
    }
    const status: IntegrationStatus = input.isEnabled
      ? source.consecutiveFailures > 0
        ? 'error'
        : source.lastImportAtUtc
          ? 'connected'
          : 'offline'
      : 'disabled';
    this.deps.integration.updateSourceConfig(source.id, {
      outboxPath: resolved.path,
      isEnabled: input.isEnabled,
      status,
    });
    this.deps.audit.record({
      action: 'integration.account-source.configure',
      entityType: 'integration_source',
      entityId: source.id,
      after: {
        accountId: account.id,
        outboxPath: resolved.path,
        isEnabled: input.isEnabled,
      },
    });
    appendIntegrationLog(this.deps.dataRoot, {
      level: 'info',
      event: 'account-source.configured',
      sourceId: source.id,
      status,
    });
    return this.status();
  }

  scanAccountSource(accountId: string, control?: IntegrationScanControl): IntegrationScanResult {
    const source = this.deps.integration.findSourceByAccountId(accountId);
    if (!source) {
      throw new ServiceError(
        'INTEGRATION_SOURCE_NOT_FOUND',
        'No outbox source is configured for this account.',
      );
    }
    return this.runScanForSource(source, 'scan', control);
  }

  accountSourceOutboxPath(accountId: string): string {
    const source = this.deps.integration.findSourceByAccountId(accountId);
    const candidate = source?.outboxPath ?? this.defaultAccountOutboxPath(accountId);
    return this.requireSafeOutboxPath(source ?? null, candidate);
  }

  saveAccountMapping(input: {
    broker: string;
    server: string;
    accountAlias: string;
    accountFingerprint?: string | null;
    accountId: string;
  }): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    const account = this.deps.accounts.get(input.accountId);
    if (!account) {
      throw new ServiceError('NOT_FOUND', 'The selected account was not found.', {
        accountId: 'Choose an existing account.',
      });
    }
    const accountFingerprint = input.accountFingerprint ?? null;
    if (accountFingerprint !== null && !ACCOUNT_FINGERPRINT_PATTERN.test(accountFingerprint)) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The account fingerprint is not a valid mt5fp1 value.',
        { accountFingerprint: 'Use the canonical mt5fp1_ fingerprint emitted by RiskPilot.' },
      );
    }
    const byFingerprint = accountFingerprint
      ? this.deps.integration.findAccountMappingsByFingerprint(source.id, accountFingerprint)
      : [];
    if (byFingerprint.length > 1) {
      throw new ServiceError(
        'INTEGRATION_MAPPING_CONFLICT',
        'The account fingerprint already resolves to more than one mapping.',
        { accountFingerprint: 'Resolve the duplicate mapping before saving.' },
      );
    }
    const byAlias = this.deps.integration.findAccountMapping(
      source.id,
      input.broker,
      input.server,
      input.accountAlias,
    );
    if (accountFingerprint && byFingerprint[0] && byAlias && byFingerprint[0].id !== byAlias.id) {
      throw new ServiceError(
        'INTEGRATION_MAPPING_CONFLICT',
        'The account alias is already mapped to a different fingerprint.',
        { accountAlias: 'Choose a different alias or remove the existing mapping.' },
      );
    }
    if (
      accountFingerprint &&
      byAlias?.accountFingerprint &&
      byAlias.accountFingerprint !== accountFingerprint
    ) {
      throw new ServiceError(
        'INTEGRATION_MAPPING_CONFLICT',
        'The account alias is already bound to a different fingerprint.',
        { accountAlias: 'Choose a different alias or remove the existing mapping.' },
      );
    }
    this.deps.integration.upsertAccountMapping(source.id, { ...input, accountFingerprint });
    this.deps.audit.record({
      action: 'integration.account-map.save',
      entityType: 'integration_source',
      entityId: source.id,
      details: { accountId: input.accountId, hasFingerprint: accountFingerprint !== null },
    });
    return this.status();
  }

  removeAccountMapping(id: string): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    this.deps.integration.removeAccountMapping(source.id, id);
    this.deps.audit.record({
      action: 'integration.account-map.remove',
      entityType: 'integration_source',
      entityId: source.id,
      details: { mappingId: id },
    });
    return this.status();
  }

  saveInstrumentMapping(input: {
    broker: string;
    server: string;
    rawSymbol: string;
    assetClass: AssetClass;
    instrumentId: string;
    confirmRepoint?: boolean;
  }): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    const instrument = this.deps.instruments.get(input.instrumentId);
    if (!instrument) {
      throw new ServiceError('NOT_FOUND', 'The selected instrument was not found.', {
        instrumentId: 'Choose an existing instrument.',
      });
    }
    if (instrument.assetClass !== input.assetClass) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The selected instrument asset class does not match the platform event.',
        { instrumentId: 'Choose an instrument with the same asset class.' },
      );
    }
    if (instrument.assetClass === 'futures') {
      throw new ServiceError(
        'INTEGRATION_UNSUPPORTED_INSTRUMENT',
        'The MT5/RiskPilot source must not be mapped to a futures instrument. Keep ES Futures and MT5 CFD datasets separate.',
      );
    }
    if (instrument.quantityUnit !== 'lot') {
      throw new ServiceError(
        'INTEGRATION_UNSUPPORTED_INSTRUMENT',
        'The MT5/RiskPilot source currently requires an instrument measured in lots.',
      );
    }
    const existing = this.deps.integration.findInstrumentMapping(
      source.id,
      input.broker,
      input.server,
      input.rawSymbol,
    );
    if (existing) {
      const previous = this.deps.instruments.get(existing.instrumentId);
      const specificationChanged =
        existing.assetClass !== input.assetClass ||
        previous === null ||
        previous.assetClass !== instrument.assetClass ||
        previous.currency !== instrument.currency ||
        previous.spec?.contractMultiplierMicros !== instrument.spec?.contractMultiplierMicros ||
        previous.spec?.tickValueMicros !== instrument.spec?.tickValueMicros;
      if (specificationChanged && input.confirmRepoint !== true) {
        throw new ServiceError(
          'INTEGRATION_MAPPING_CONFIRMATION_REQUIRED',
          'The existing mapping points to an instrument with a different contract specification. Confirm the change explicitly.',
          {
            instrumentId:
              'Confirm that the target instrument specification should replace the existing mapping.',
          },
        );
      }
    }
    this.deps.integration.upsertInstrumentMapping(source.id, {
      broker: input.broker,
      server: input.server,
      rawSymbol: input.rawSymbol,
      assetClass: input.assetClass,
      instrumentId: input.instrumentId,
    });
    this.deps.audit.record({
      action: 'integration.instrument-map.save',
      entityType: 'integration_source',
      entityId: source.id,
      details: {
        broker: input.broker,
        server: input.server,
        rawSymbol: input.rawSymbol,
        instrumentId: input.instrumentId,
        repointed: existing !== null,
      },
    });
    return this.status();
  }

  removeInstrumentMapping(id: string): IntegrationStatusSnapshot {
    const source = this.deps.integration.ensureSource();
    this.deps.integration.removeInstrumentMapping(source.id, id);
    this.deps.audit.record({
      action: 'integration.instrument-map.remove',
      entityType: 'integration_source',
      entityId: source.id,
      details: { mappingId: id },
    });
    return this.status();
  }

  events(query: unknown) {
    const parsed = integrationEventQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new ServiceError('VALIDATION_FAILED', 'The integration event filter is invalid.');
    }
    const source = this.deps.integration.ensureSource();
    return this.deps.integration.listEvents(source.id, parsed.data.limit, parsed.data.status);
  }

  /** True when the default outbox source is enabled; reads one row and touches no files. */
  isEnabled(): boolean {
    return this.deps.integration.ensureSource().isEnabled;
  }

  scan(control?: IntegrationScanControl): IntegrationScanResult {
    return this.runScan('scan', control);
  }

  retryRejected(control?: IntegrationScanControl): IntegrationScanResult {
    return this.runScan('manual_sync', control);
  }

  backfill(control?: IntegrationScanControl): IntegrationScanResult {
    return this.runScan('backfill', control);
  }

  reconcile(): IntegrationReconcileResult {
    const source = this.deps.integration.ensureSource();
    const counters = emptyCounters();
    const run = this.deps.integration.createRun(source.id, 'reconcile');
    let firstError: string | null = null;
    const issues: string[] = [];
    let positionsChecked = 0;
    let positionsWithIssues = 0;
    try {
      firstError = this.reprocessRejected(source, counters);
      const positions = this.deps.integration.listImportedPositions(source.id);
      for (const position of positions) {
        positionsChecked += 1;
        const accountId = position.account_id;
        if (!accountId) {
          positionsWithIssues += 1;
          issues.push(
            `${position.external_position_id}: no provable account association; quarantined.`,
          );
          continue;
        }
        const deals = this.deps.integration.dealsForPosition(
          source.id,
          accountId,
          position.external_position_id,
        );
        if (deals.length === 0) {
          positionsWithIssues += 1;
          issues.push(`${position.external_position_id}: no deals have been received.`);
          continue;
        }
        const instrument = this.deps.instruments.get(position.instrument_id);
        const specRecord =
          this.deps.instruments.getSpecAt(
            position.instrument_id,
            position.opened_at_utc ?? new Date().toISOString(),
          ) ??
          instrument?.spec ??
          null;
        const derived = derivePositionFromDeals(deals, {
          stopLossPriceMicros: position.initial_stop_price_micros,
          spec: toDomainSpec(specRecord),
        });
        const snapshot = this.deps.integration.latestPositionSnapshot(
          source.id,
          accountId,
          position.external_position_id,
        );
        let snapshotGap: string | null = null;
        if (snapshot) {
          const parsedSnapshot = parseIntegrationEventLine(snapshot.rawPayloadJson);
          if (parsedSnapshot.ok && parsedSnapshot.event.position) {
            const sourceClosed = parsedSnapshot.event.position.volumeClosedMicros;
            if (sourceClosed !== null && sourceClosed > derived.quantityClosedMicros) {
              snapshotGap = `position snapshot reports ${sourceClosed} closed but deals total ${derived.quantityClosedMicros}; a close deal may be missing.`;
            } else if (
              parsedSnapshot.event.position.status === 'closed' &&
              derived.status !== 'closed'
            ) {
              snapshotGap =
                'position snapshot reports closed but the deal history is incomplete; a close deal may be missing.';
            }
          }
        }
        const fatal = derived.issues.filter(
          (issue) => issue.code === 'OVER_CLOSED' || issue.code === 'NO_ENTRY',
        );
        if (fatal.length > 0 || !derived.side) {
          positionsWithIssues += 1;
          issues.push(
            `${position.external_position_id}: ${fatal.map((issue) => issue.message).join(' ') || 'side is unknown.'}`,
          );
          continue;
        }
        const account = this.deps.accounts.get(accountId);
        const currencyMismatch = Boolean(account && account.baseCurrency !== position.currency);
        this.deps.integration.updatePositionFromDerived(position.id, {
          openedAtUtc: derived.openedAtUtc,
          closedAtUtc: derived.closedAtUtc,
          quantityOpenedMicros: derived.quantityOpenedMicros,
          quantityClosedMicros: derived.quantityClosedMicros,
          averageEntryPriceMicros: derived.averageEntryPriceMicros,
          averageExitPriceMicros: derived.averageExitPriceMicros,
          initialStopPriceMicros: position.initial_stop_price_micros,
          initialRiskMicros: derived.initialRiskMicros,
          grossPnlMicros: currencyMismatch ? null : derived.grossPnlMicros,
          commissionMicros: currencyMismatch ? null : derived.commissionMicros,
          feeMicros: currencyMismatch ? null : derived.feeMicros,
          swapMicros: currencyMismatch ? null : derived.swapMicros,
          netPnlMicros: currencyMismatch ? null : derived.netPnlMicros,
          status: derived.status,
          sourceRevision: this.deps.integration.latestDealRevision(
            source.id,
            accountId,
            position.external_position_id,
          ),
        });
        const derivedHasIssues = derived.issues.length > 0;
        if (derivedHasIssues) {
          positionsWithIssues += 1;
          issues.push(
            `${position.external_position_id}: ${derived.issues.map((issue) => issue.message).join(' ')}`,
          );
        }
        if (snapshotGap) {
          if (!derivedHasIssues) positionsWithIssues += 1;
          issues.push(`${position.external_position_id}: ${snapshotGap}`);
        }
      }
      const runStatus =
        counters.eventsFailed > 0
          ? 'failed'
          : issues.length > 0 || counters.eventsRejected > 0
            ? 'partial'
            : 'completed';
      const completed = this.deps.integration.finishRun(run.id, {
        status: runStatus,
        ...counters,
        error: firstError,
        details: { positionsChecked, positionsWithIssues, issues },
      });
      const completedAt = new Date().toISOString();
      const healthy = runStatus !== 'failed';
      this.deps.integration.updateSourceHealth(source.id, {
        status: source.isEnabled ? (healthy ? 'connected' : 'error') : 'disabled',
        lastSeenAtUtc: completedAt,
        lastImportAtUtc: healthy ? completedAt : source.lastImportAtUtc,
        lastError: firstError ? redactText(firstError) : (issues[0] ?? null),
        consecutiveFailures: healthy ? 0 : source.consecutiveFailures + 1,
      });
      this.deps.audit.record({
        action: 'integration.reconcile',
        entityType: 'integration_source',
        entityId: source.id,
        details: { runId: run.id, positionsChecked, positionsWithIssues },
      });
      appendIntegrationLog(this.deps.dataRoot, {
        level: runStatus === 'completed' ? 'info' : 'warn',
        event: 'reconcile.completed',
        sourceId: source.id,
        runId: run.id,
        status: runStatus,
        details: { positionsChecked, positionsWithIssues },
      });
      return {
        run: completed,
        status: this.status(),
        positionsChecked,
        positionsWithIssues,
        issues,
      };
    } catch (error) {
      const message = redactText(error instanceof Error ? error.message : String(error));
      const completed = this.deps.integration.finishRun(run.id, {
        status: 'failed',
        ...counters,
        error: message,
        details: { positionsChecked, positionsWithIssues, issues },
      });
      this.deps.integration.updateSourceHealth(source.id, {
        status: source.isEnabled ? 'error' : 'disabled',
        lastSeenAtUtc: new Date().toISOString(),
        lastError: message,
        consecutiveFailures: source.consecutiveFailures + 1,
      });
      appendIntegrationLog(this.deps.dataRoot, {
        level: 'error',
        event: 'reconcile.failed',
        sourceId: source.id,
        runId: run.id,
        status: 'failed',
        message,
      });
      return {
        run: completed,
        status: this.status(),
        positionsChecked,
        positionsWithIssues,
        issues: [...issues, message],
      };
    }
  }

  private runScan(mode: ImportRunMode, control?: IntegrationScanControl): IntegrationScanResult {
    return this.runScanForSource(this.deps.integration.ensureSource(), mode, control);
  }

  private runScanForSource(
    source: IntegrationSourceRecord,
    mode: ImportRunMode,
    control: IntegrationScanControl = {},
  ): IntegrationScanResult {
    if (!source.isEnabled) {
      throw new ServiceError(
        'INTEGRATION_DISABLED',
        'The read-only MT5/RiskPilot integration is disabled.',
      );
    }
    const configuredOutboxPath = source.outboxPath ?? this.defaultOutboxPath();
    const safeOutbox = this.resolveStoredOutboxPath(source, configuredOutboxPath);
    if (!safeOutbox.ok) {
      const message =
        sanitizeIntegrationHealthError(safeOutbox.message) ??
        'The configured outbox folder is not safe to use.';
      this.deps.integration.updateSourceHealth(source.id, {
        status: 'error',
        lastError: message,
      });
      appendIntegrationLog(this.deps.dataRoot, {
        level: 'error',
        event: 'outbox.path-rejected',
        sourceId: source.id,
        status: 'error',
        errorCode: safeOutbox.code,
        message,
      });
      throw new ServiceError(safeOutbox.code, safeOutbox.message);
    }
    const outboxPath = safeOutbox.path;
    if (!existsSync(outboxPath)) {
      if (source.outboxPath) {
        this.deps.integration.updateSourceHealth(source.id, {
          status: 'offline',
          lastError: 'The configured outbox folder does not exist.',
        });
        throw new ServiceError(
          'INTEGRATION_OUTBOX_UNAVAILABLE',
          'The configured outbox folder does not exist.',
        );
      }
      ensureDirectory(outboxPath);
    }
    const counters = emptyCounters();
    const run = this.deps.integration.createRun(source.id, mode);
    let firstError: string | null = null;
    const fileResets: Array<{ fileName: string; reason: string }> = [];
    const scanSequenceDiagnostics: IntegrationSequenceDiagnosticRecord[] = [];
    let cancelled = false;
    let bytesRead = 0;
    const isCancelled = (): boolean => {
      if (!cancelled && control.shouldCancel?.()) cancelled = true;
      return cancelled;
    };
    const reportProgress = (): void => {
      if (!control.onProgress) return;
      const progress: IntegrationScanProgress = {
        filesScanned: counters.filesScanned,
        eventsRead: counters.eventsRead,
        eventsApplied: counters.eventsApplied,
        eventsDuplicate: counters.eventsDuplicate,
        eventsRejected: counters.eventsRejected,
        eventsFailed: counters.eventsFailed,
        eventsSkipped: counters.eventsSkipped,
        bytesRead,
        cancelled,
        atUtc: new Date().toISOString(),
      };
      try {
        control.onProgress(progress);
      } catch {
        // A progress listener must never interrupt the committed scan loop.
      }
    };
    try {
      reportProgress();
      if (mode === 'manual_sync') {
        firstError = this.reprocessRejected(source, counters);
      }
      const files = this.listJsonlFiles(outboxPath);
      for (const fileName of files) {
        if (isCancelled()) break;
        counters.filesScanned += 1;
        const filePath = join(outboxPath, fileName);
        const stats = statOutboxFile(filePath);
        if (!stats) continue;
        const firstLine = readOutboxFirstLine(filePath);
        const identity = firstLine ? this.computeFileIdentity(firstLine) : null;
        const queue = this.deps.integration.getQueueFileState(source.id, fileName);
        const cacheKey = `${source.id}\0${fileName}`;
        let offset = queue?.lastOffset ?? 0;
        let resetReason: 'replaced' | 'truncated' | 'rewritten' | null = null;
        if (!identity) {
          // No complete first line yet. A stale offset can never be trusted without an identity.
          this.scanCache.delete(cacheKey);
          this.deps.integration.upsertQueueFile(source.id, {
            fileName,
            sizeBytes: stats.size,
            lastOffset: 0,
            fileIdentity: null,
            processedSha256: sha256Buffer(Buffer.alloc(0)),
            producerId: null,
            status: 'pending',
          });
          continue;
        }
        let consumed: Hash;
        let anchor: Buffer;
        if (!queue) {
          offset = 0;
          consumed = createHash('sha256');
          anchor = Buffer.alloc(0);
        } else if (queue.fileIdentity !== identity.identity) {
          if (queue.fileIdentity !== null || queue.lastOffset > 0) resetReason = 'replaced';
          offset = 0;
          consumed = createHash('sha256');
          anchor = Buffer.alloc(0);
        } else if (offset > stats.size) {
          resetReason = 'truncated';
          offset = 0;
          consumed = createHash('sha256');
          anchor = Buffer.alloc(0);
        } else if (queue.processedSha256 === null) {
          resetReason = 'rewritten';
          offset = 0;
          consumed = createHash('sha256');
          anchor = Buffer.alloc(0);
        } else {
          const cached = this.scanCache.get(cacheKey);
          if (
            cached &&
            cached.identity === identity.identity &&
            cached.offset === offset &&
            cached.digest === queue.processedSha256
          ) {
            if (this.matchesConsumedAnchor(filePath, offset, cached.anchor)) {
              // The file only grew past the committed offset, or changed after it. The bounded
              // anchor proves the committed boundary is intact, so the prefix is not reread.
              consumed = cached.hash.copy();
              anchor = Buffer.from(cached.anchor);
            } else {
              resetReason = 'rewritten';
              offset = 0;
              consumed = createHash('sha256');
              anchor = Buffer.alloc(0);
            }
          } else {
            // Cold process or an externally changed offset: verify the stored consumed-prefix
            // digest once, then keep the hash state so later appends extend it incrementally.
            consumed = createHash('sha256');
            anchor = Buffer.alloc(0);
            readOutboxChunks(filePath, 0, offset, (chunk) => {
              consumed.update(chunk);
              anchor = this.appendAnchor(anchor, chunk);
            });
            const prefixDigest = consumed.copy().digest('hex');
            if (prefixDigest !== queue.processedSha256) {
              resetReason = 'rewritten';
              offset = 0;
              consumed = createHash('sha256');
              anchor = Buffer.alloc(0);
            }
          }
        }
        if (resetReason) fileResets.push({ fileName, reason: resetReason });

        let fileError: string | null = null;
        let cursor = offset;
        let carry: Buffer = Buffer.alloc(0);
        const processLine = (lineBytes: Buffer, lineStart: number): void => {
          const rawLine = lineBytes.subarray(0, lineBytes.length - 1).toString('utf8');
          const line = rawLine.replace(/\r$/, '').trim();
          if (!line) {
            // Blank line: no record to process, but its bytes are still consumed.
            return;
          }
          counters.eventsRead += 1;
          if (Buffer.byteLength(line, 'utf8') > MAX_EVENT_LINE_BYTES) {
            counters.eventsRejected += 1;
            fileError ??= 'An event line exceeds the maximum accepted size.';
            this.quarantineLine(source.id, fileName, lineStart, line, 'EVENT_TOO_LARGE');
            return;
          }
          const parsed = parseIntegrationEventLine(line);
          if (!parsed.ok) {
            counters.eventsRejected += 1;
            fileError ??= parsed.message;
            firstError ??= parsed.message;
            this.quarantineLine(source.id, fileName, lineStart, line, parsed.message);
            appendIntegrationLog(this.deps.dataRoot, {
              level: 'warn',
              event: 'event.invalid',
              sourceId: source.id,
              runId: run.id,
              status: 'rejected',
              errorCode: 'INVALID_EVENT',
              message: parsed.message,
              details: { fileName, offset: lineStart },
            });
            return;
          }
          if (
            identity.producerId !== null &&
            parsed.event.producerId !== null &&
            parsed.event.producerId !== identity.producerId
          ) {
            // One outbox file must come from one producer installation. A mixed file is
            // quarantined before any DB transaction so it cannot inherit the file identity.
            counters.eventsRejected += 1;
            fileError ??= 'The event producer does not match the producer of the outbox file.';
            firstError ??= fileError;
            this.quarantineLine(source.id, fileName, lineStart, line, 'PRODUCER_IDENTITY_MISMATCH');
            appendIntegrationLog(this.deps.dataRoot, {
              level: 'warn',
              event: 'event.producer-mismatch',
              sourceId: source.id,
              runId: run.id,
              eventId: parsed.event.eventId,
              status: 'rejected',
              errorCode: 'PRODUCER_IDENTITY_MISMATCH',
              details: { fileName, offset: lineStart },
            });
            return;
          }
          const event = parsed.event;
          // Insert, apply, and record the processing outcome in one transaction. The byte
          // offset is advanced only after this transaction commits, so a crash either
          // replays the whole line or skips an already applied one through idempotency.
          const applied = this.deps.db.transaction(() => {
            const inserted = this.deps.integration.insertEvent(source.id, {
              eventId: event.eventId,
              eventType: event.eventType,
              schemaVersion: event.schemaVersion,
              sourceVersion: `${event.eaName} ${event.eaVersion}`,
              externalId: eventExternalId(event),
              occurredAtUtc: event.occurredAtUtc,
              idempotencyKey: event.idempotencyKey,
              rawPayloadJson: line,
              broker: event.account.broker,
              server: event.account.server,
              accountAlias: event.account.accountAlias,
              accountFingerprint: event.account.accountFingerprint,
              symbol: event.instrument.symbol,
              assetClass: event.instrument.assetClass,
              revision: event.revision,
              supersedesEventId: event.supersedesEventId,
              producerId: event.producerId,
              producerSequence: event.producerSequence,
            });
            if (inserted.status !== 'inserted') {
              return { inserted, outcome: null as ProcessOutcome | null };
            }
            const outcome = this.processEvent(source, inserted.id, event, line, source.accountId);
            this.deps.integration.updateProcessing(inserted.id, {
              status: outcome.status,
              error: outcome.error ?? null,
              result: outcome.result,
              appliedEntityType: outcome.entityType ?? null,
              appliedEntityId: outcome.entityId ?? null,
              incrementAttempts: true,
            });
            return { inserted, outcome };
          })();
          const { inserted, outcome } = applied;
          if (inserted.status === 'conflict') {
            counters.eventsFailed += 1;
            fileError ??= 'An event identity was reused with a different payload.';
            firstError ??= fileError;
            appendIntegrationLog(this.deps.dataRoot, {
              level: 'error',
              event: 'event.identity-conflict',
              sourceId: source.id,
              runId: run.id,
              eventId: event.eventId,
              status: 'failed',
              errorCode: 'EVENT_IDENTITY_CONFLICT',
            });
          } else if (inserted.status === 'duplicate') {
            counters.eventsDuplicate += 1;
            appendIntegrationLog(this.deps.dataRoot, {
              level: 'info',
              event: 'event.duplicate',
              sourceId: source.id,
              runId: run.id,
              eventId: event.eventId,
              eventType: event.eventType,
              status: 'duplicate',
            });
          } else if (outcome) {
            this.logSequenceDiagnostics(source, run.id, inserted.sequenceDiagnostics);
            scanSequenceDiagnostics.push(...inserted.sequenceDiagnostics);
            if (outcome.status === 'applied' || outcome.status === 'reconciled') {
              counters.eventsApplied += 1;
              this.deps.integration.updateSourceHealth(source.id, {
                status: 'connected',
                lastEventAtUtc: event.occurredAtUtc,
              });
            } else if (outcome.status === 'duplicate') {
              counters.eventsDuplicate += 1;
            } else if (outcome.status === 'rejected') {
              counters.eventsRejected += 1;
              fileError ??= outcome.error ?? 'An event was rejected.';
              firstError ??= outcome.error ?? firstError;
            } else {
              counters.eventsFailed += 1;
              fileError ??= outcome.error ?? 'An event failed.';
              firstError ??= outcome.error ?? firstError;
            }
            appendIntegrationLog(this.deps.dataRoot, {
              level:
                outcome.status === 'failed'
                  ? 'error'
                  : outcome.status === 'rejected'
                    ? 'warn'
                    : 'info',
              event: 'event.processed',
              sourceId: source.id,
              runId: run.id,
              eventId: event.eventId,
              eventType: event.eventType,
              status: outcome.status,
              errorCode: outcome.error ? outcome.error.split(':')[0] : null,
            });
          }
        };

        readOutboxChunks(
          filePath,
          offset,
          stats.size,
          (chunk) => {
            if (cancelled) return;
            const combined = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
            let searchFrom = 0;
            let newline = combined.indexOf(0x0a, searchFrom);
            while (newline >= 0) {
              if (isCancelled()) break;
              const lineStart = cursor;
              const lineBytes = combined.subarray(searchFrom, newline + 1);
              cursor = lineStart + lineBytes.length;
              bytesRead += lineBytes.length;
              consumed.update(lineBytes);
              anchor = this.appendAnchor(anchor, lineBytes);
              processLine(lineBytes, lineStart);
              this.deps.integration.upsertQueueFile(source.id, {
                fileName,
                sizeBytes: stats.size,
                lastOffset: cursor,
                fileIdentity: identity.identity,
                processedSha256: consumed.copy().digest('hex'),
                producerId: identity.producerId,
                status: 'pending',
              });
              if (counters.eventsRead % PROGRESS_EVENT_INTERVAL === 0) reportProgress();
              searchFrom = newline + 1;
              newline = combined.indexOf(0x0a, searchFrom);
            }
            if (!cancelled) carry = combined.subarray(searchFrom);
          },
          undefined,
          isCancelled,
        );
        const digest = consumed.copy().digest('hex');
        this.scanCache.set(cacheKey, {
          identity: identity.identity,
          offset: cursor,
          hash: consumed,
          digest,
          anchor,
        });
        if (!cancelled) {
          this.deps.integration.upsertQueueFile(source.id, {
            fileName,
            sizeBytes: stats.size,
            lastOffset: cursor,
            fileIdentity: identity.identity,
            processedSha256: digest,
            producerId: identity.producerId,
            status: fileError ? 'error' : 'processed',
            error: fileError,
          });
          // A completed scan consumes every newline up to the cursor, so any remaining tail is
          // partial and contributes zero queue depth until it is completed.
          this.queueDepthCache.set(cacheKey, {
            size: stats.size,
            offset: cursor,
            identity: identity.identity,
            depth: 0,
            status: 'fresh',
          });
        }
        reportProgress();
      }
      const runStatus =
        counters.eventsFailed > 0
          ? 'failed'
          : counters.eventsRejected > 0
            ? 'partial'
            : 'completed';
      const completed = this.deps.integration.finishRun(run.id, {
        status: runStatus,
        ...counters,
        error: firstError,
        details: {
          outboxPath,
          fileResets,
          sequenceDiagnostics: scanSequenceDiagnostics.slice(0, 50),
          cancelled,
        },
      });
      const completedAt = new Date().toISOString();
      this.deps.integration.updateSourceHealth(source.id, {
        status: runStatus === 'failed' ? 'error' : 'connected',
        lastSeenAtUtc: completedAt,
        lastImportAtUtc: runStatus === 'failed' ? source.lastImportAtUtc : completedAt,
        lastError: firstError ? redactText(firstError) : null,
        consecutiveFailures: runStatus === 'failed' ? source.consecutiveFailures + 1 : 0,
      });
      this.deps.audit.record({
        action: 'integration.scan',
        entityType: 'integration_source',
        entityId: source.id,
        details: { runId: run.id, mode, ...counters, status: runStatus, cancelled },
      });
      appendIntegrationLog(this.deps.dataRoot, {
        level: runStatus === 'failed' ? 'error' : runStatus === 'partial' ? 'warn' : 'info',
        event: cancelled ? 'scan.cancelled' : 'scan.completed',
        sourceId: source.id,
        runId: run.id,
        status: runStatus,
        details: { ...counters },
      });
      reportProgress();
      return { run: completed, status: this.status(), cancelled };
    } catch (error) {
      const message = redactText(error instanceof Error ? error.message : String(error));
      const completed = this.deps.integration.finishRun(run.id, {
        status: 'failed',
        ...counters,
        error: message,
        details: { outboxPath },
      });
      this.deps.integration.updateSourceHealth(source.id, {
        status: source.isEnabled ? 'error' : 'disabled',
        lastSeenAtUtc: new Date().toISOString(),
        lastError: message,
        consecutiveFailures: source.consecutiveFailures + 1,
      });
      appendIntegrationLog(this.deps.dataRoot, {
        level: 'error',
        event: 'scan.failed',
        sourceId: source.id,
        runId: run.id,
        status: 'failed',
        message,
      });
      this.invalidateQueueDepth(source.id);
      return { run: completed, status: this.status() };
    }
  }

  private reprocessRejected(
    source: IntegrationSourceRecord,
    counters: ScanCounters,
  ): string | null {
    let firstError: string | null = null;
    const ids = this.deps.integration.listRejectedEventIds(source.id);
    for (const id of ids) {
      const row = this.deps.integration.getEventRow(id);
      if (!row) continue;
      counters.eventsRead += 1;
      const parsed = parseIntegrationEventLine(row.rawPayloadJson);
      if (!parsed.ok) {
        counters.eventsFailed += 1;
        firstError ??= parsed.message;
        this.deps.integration.updateProcessing(id, {
          status: 'failed',
          error: parsed.message,
          incrementAttempts: true,
        });
        continue;
      }
      const outcome = this.processEvent(
        source,
        id,
        parsed.event,
        row.rawPayloadJson,
        source.accountId,
      );
      this.deps.integration.updateProcessing(id, {
        status: outcome.status,
        error: outcome.error ?? null,
        result: outcome.result,
        appliedEntityType: outcome.entityType ?? null,
        appliedEntityId: outcome.entityId ?? null,
        incrementAttempts: true,
      });
      if (outcome.status === 'applied' || outcome.status === 'reconciled') {
        counters.eventsApplied += 1;
        this.deps.integration.updateSourceHealth(source.id, {
          status: 'connected',
          lastEventAtUtc: parsed.event.occurredAtUtc,
        });
      } else if (outcome.status === 'duplicate') {
        counters.eventsDuplicate += 1;
      } else if (outcome.status === 'rejected') {
        counters.eventsRejected += 1;
        firstError ??= outcome.error ?? null;
      } else {
        counters.eventsFailed += 1;
        firstError ??= outcome.error ?? null;
      }
    }
    return firstError;
  }

  /**
   * A per-account source is already bound to one journal account. The event fingerprint must
   * match that binding exactly; an event from another terminal can never be applied to this
   * account through the wrong folder.
   */
  private resolveBoundAccount(
    source: IntegrationSourceRecord,
    event: IntegrationEventEnvelope,
    boundAccountId: string,
  ): { accountId: string } | { errorCode: string; message: string } {
    if (!source.accountFingerprint) {
      return {
        errorCode: 'SOURCE_BINDING_INVALID',
        message: 'The account source has no fingerprint binding.',
      };
    }
    const eventFingerprint = event.account.accountFingerprint;
    if (!eventFingerprint) {
      return {
        errorCode: 'SOURCE_FINGERPRINT_REQUIRED',
        message: 'An account-bound outbox only accepts events with an account fingerprint.',
      };
    }
    if (eventFingerprint !== source.accountFingerprint) {
      return {
        errorCode: 'SOURCE_ACCOUNT_MISMATCH',
        message: 'The event fingerprint does not match the account bound to this outbox.',
      };
    }
    const boundFingerprints =
      this.deps.integration.findAccountFingerprintsByAccountId(boundAccountId);
    if (!boundFingerprints.includes(source.accountFingerprint)) {
      return {
        errorCode: 'SOURCE_BINDING_INVALID',
        message: 'The account fingerprint is no longer mapped to the account bound to this outbox.',
      };
    }
    return { accountId: boundAccountId };
  }

  private resolveAccountMapping(
    sourceId: string,
    event: IntegrationEventEnvelope,
  ): { mapping: IntegrationAccountMappingRecord } | { errorCode: string; message: string } {
    const fingerprint = event.account.accountFingerprint;
    if (fingerprint) {
      const matches = this.deps.integration.findAccountMappingsByFingerprint(sourceId, fingerprint);
      if (matches.length === 0) {
        return {
          errorCode: 'UNMAPPED_ACCOUNT',
          message: 'The MT5 account fingerprint is not mapped to a journal account.',
        };
      }
      if (matches.length > 1) {
        return {
          errorCode: 'AMBIGUOUS_ACCOUNT_FINGERPRINT',
          message: 'The MT5 account fingerprint resolves to more than one journal account mapping.',
        };
      }
      return { mapping: matches[0]! };
    }
    const matches = this.deps.integration.findAccountMappingsByAlias(
      sourceId,
      event.account.accountAlias,
    );
    const accountIds = new Set(matches.map((mapping) => mapping.accountId));
    if (accountIds.size === 0) {
      return {
        errorCode: 'UNMAPPED_ACCOUNT',
        message: 'The MT5 account alias is not mapped to a journal account.',
      };
    }
    if (accountIds.size > 1) {
      return {
        errorCode: 'AMBIGUOUS_LEGACY_ACCOUNT',
        message:
          'The legacy MT5 account alias maps to more than one journal account; add an account fingerprint mapping.',
      };
    }
    return { mapping: matches[0]! };
  }

  private processEvent(
    source: IntegrationSourceRecord,
    eventRowId: string,
    event: IntegrationEventEnvelope,
    rawPayloadJson: string,
    boundAccountId: string | null = null,
  ): ProcessOutcome {
    try {
      if (!event.schemaVersion.startsWith(INTEGRATION_SCHEMA_PREFIX)) {
        return rejected(
          'UNSUPPORTED_SCHEMA_VERSION',
          `Unsupported schema version ${event.schemaVersion}.`,
        );
      }
      const resolved = boundAccountId
        ? this.resolveBoundAccount(source, event, boundAccountId)
        : this.resolveAccountMapping(source.id, event);
      if ('errorCode' in resolved) {
        return rejected(resolved.errorCode, resolved.message);
      }
      const accountId = 'mapping' in resolved ? resolved.mapping.accountId : resolved.accountId;
      const account = this.deps.accounts.get(accountId);
      if (!account) {
        return rejected('ACCOUNT_NOT_FOUND', 'The mapped journal account no longer exists.');
      }
      if (account.baseCurrency !== event.account.currency) {
        return rejected(
          'ACCOUNT_CURRENCY_MISMATCH',
          'The mapped account currency differs from the event account currency.',
        );
      }
      // Fail closed before any journal row is created. This is the only account
      // environment gate in the MT5 import path.
      const environment = validateAccountEnvironmentMatch(event.account.accountKind, {
        isDemo: account.isDemo,
        environment: account.environment,
      });
      if (!environment.ok) {
        return rejected(environment.code, environment.message);
      }
      this.deps.integration.assignEventAccount(
        eventRowId,
        account.id,
        eventExternalId(event) ?? event.eventId,
      );
      let instrumentMap = this.deps.integration.findInstrumentMapping(
        source.id,
        event.account.broker,
        event.account.server,
        event.instrument.symbol,
      );
      if (!instrumentMap) {
        const candidates = this.deps.integration.findInstrumentMappingsAnySource(
          event.account.broker,
          event.account.server,
          event.instrument.symbol,
        );
        if (candidates.length > 1) {
          return rejected(
            'AMBIGUOUS_INSTRUMENT_MAPPING',
            'The MT5 symbol resolves to more than one journal instrument mapping.',
          );
        }
        instrumentMap = candidates[0] ?? null;
      }
      if (!instrumentMap) {
        return rejected(
          'UNMAPPED_INSTRUMENT',
          'The MT5 symbol is not mapped to a journal instrument.',
        );
      }
      const instrument = this.deps.instruments.get(instrumentMap.instrumentId);
      if (!instrument) {
        return rejected('INSTRUMENT_NOT_FOUND', 'The mapped journal instrument no longer exists.');
      }
      if (instrument.assetClass !== event.instrument.assetClass) {
        return rejected(
          'ASSET_CLASS_MISMATCH',
          'The mapped instrument asset class differs from the event asset class.',
        );
      }
      if (instrument.assetClass === 'futures') {
        return rejected(
          'FUTURES_SOURCE_MISMATCH',
          'MT5/RiskPilot data must not be merged into a futures instrument dataset.',
        );
      }
      if (instrument.quantityUnit !== 'lot') {
        return rejected(
          'UNSUPPORTED_QUANTITY_UNIT',
          'The mapped instrument must use lots for MT5 volume data.',
        );
      }
      if (instrument.currency !== event.instrument.currency) {
        return rejected(
          'INSTRUMENT_CURRENCY_MISMATCH',
          'The mapped instrument currency differs from the event instrument currency.',
        );
      }
      if (event.eventType === 'deal.executed' || event.eventType === 'deal.corrected') {
        return this.applyDealEvent(
          source,
          eventRowId,
          event,
          rawPayloadJson,
          account.id,
          instrument,
          environment.isDemo,
        );
      }
      if (event.eventType.startsWith('position.')) {
        return this.applyPositionEvent(
          source,
          eventRowId,
          event,
          account.id,
          instrument,
          environment.isDemo,
        );
      }
      if (event.eventType.startsWith('order.')) {
        return this.applyOrderEvent(source, eventRowId, event, account.id);
      }
      if (event.eventType === 'account.snapshot') {
        return {
          status: 'applied',
          entityType: 'integration_source',
          entityId: source.id,
          result: { accountSnapshot: true },
        };
      }
      return rejected('UNSUPPORTED_EVENT_TYPE', `Unsupported event type ${event.eventType}.`);
    } catch (error) {
      if (error instanceof IntegrationIdentityConflictError) {
        return rejected(error.code, error.message);
      }
      const message = redactText(error instanceof Error ? error.message : String(error));
      return failed('EVENT_PROCESSING_FAILED', message);
    }
  }

  private applyDealEvent(
    source: IntegrationSourceRecord,
    eventRowId: string,
    event: IntegrationEventEnvelope,
    rawPayloadJson: string,
    accountId: string,
    instrument: InstrumentRecord,
    isDemo: boolean,
  ): ProcessOutcome {
    const deal = event.deal;
    if (!deal) return rejected('MISSING_DEAL', 'A deal event requires the deal object.');
    if (deal.entry === 'inout') {
      return rejected(
        'UNSUPPORTED_REVERSAL',
        'A raw DEAL_ENTRY_INOUT deal must be decomposed into distinct close and open parts.',
      );
    }
    if (deal.entry === 'unknown') {
      return rejected('UNSUPPORTED_DEAL_ENTRY', 'The deal entry type is unknown.');
    }
    if (deal.volumeMicros <= 0 || deal.priceMicros <= 0) {
      return rejected('INVALID_DEAL', 'Deal volume and price must be positive.');
    }
    const position = this.ensureImportedPosition(
      source,
      event,
      accountId,
      instrument,
      deal.positionTicket,
      deal.entry,
      deal.side,
      deal.occurredAtUtc,
      isDemo,
    );
    if (!position) {
      return rejected('POSITION_SIDE_UNKNOWN', 'The position side could not be inferred.');
    }
    const dealResult = this.deps.integration.upsertDeal({
      sourceId: source.id,
      accountId,
      positionId: position.id,
      externalDealId: deal.ticket,
      externalOrderId: deal.orderTicket,
      externalPositionId: deal.positionTicket,
      side: deal.side,
      entryType: deal.entry,
      quantityMicros: deal.volumeMicros,
      priceMicros: deal.priceMicros,
      commissionMicros: deal.commissionMicros,
      feeMicros: deal.feeMicros,
      swapMicros: deal.swapMicros,
      realizedPnlMicros: deal.profitMicros,
      occurredAtUtc: deal.occurredAtUtc,
      sourceRevision: event.revision,
      rawPayloadJson,
      sourceEventId: eventRowId,
    });
    if (dealResult.status === 'conflict') {
      return failed(
        'DEAL_REVISION_CONFLICT',
        'The same deal revision arrived with different values.',
      );
    }
    if (dealResult.status === 'stale') {
      return {
        status: 'duplicate',
        entityType: 'deal',
        entityId: dealResult.id,
        result: { reason: 'STALE_DEAL_REVISION' },
      };
    }
    if (dealResult.status === 'duplicate') {
      // The deal is already present. Recompute the position so a corrected or late
      // sibling deal still reconciles without counting this event twice.
      const existingDeals = this.deps.integration.dealsForPosition(
        source.id,
        accountId,
        deal.positionTicket,
      );
      const specRecord =
        this.deps.instruments.getSpecAt(instrument.id, deal.occurredAtUtc) ?? instrument.spec;
      const stop =
        position.initial_stop_price_micros ?? event.position?.stopLossPriceMicros ?? null;
      const derived = derivePositionFromDeals(existingDeals, {
        stopLossPriceMicros: stop,
        spec: toDomainSpec(specRecord),
      });
      if (derived.side && derived.issues.every((issue) => issue.code !== 'OVER_CLOSED')) {
        this.updatePositionFromDerivedRow(
          position,
          derived,
          instrument,
          accountId,
          this.deps.integration.latestDealRevision(source.id, accountId, deal.positionTicket),
        );
      }
      return {
        status: 'duplicate',
        entityType: 'deal',
        entityId: dealResult.id,
        error: issueError(derived.issues),
        result: { reason: 'DUPLICATE_DEAL', issues: issueSummary(derived.issues) },
      };
    }
    const executionResult = this.deps.integration.upsertExecutionForDeal({
      sourceId: source.id,
      accountId,
      positionId: position.id,
      externalDealId: deal.ticket,
      externalOrderId: deal.orderTicket,
      externalPositionId: deal.positionTicket,
      side: deal.side,
      entryType: deal.entry,
      quantityMicros: deal.volumeMicros,
      priceMicros: deal.priceMicros,
      commissionMicros: deal.commissionMicros,
      feeMicros: deal.feeMicros,
      swapMicros: deal.swapMicros,
      realizedPnlMicros: deal.profitMicros,
      occurredAtUtc: deal.occurredAtUtc,
      sourceRevision: event.revision,
      rawPayloadJson,
      sourceEventId: eventRowId,
    });
    if (executionResult.status === 'conflict') {
      return failed(
        'EXECUTION_REVISION_CONFLICT',
        'The same execution revision arrived with different values.',
      );
    }
    if (event.position?.stopLossPriceMicros) {
      this.deps.integration.updatePositionStops(position.id, {
        initialStopPriceMicros: event.position.stopLossPriceMicros,
        finalStopPriceMicros: event.position.stopLossPriceMicros,
      });
    }
    const deals = this.deps.integration.dealsForPosition(source.id, accountId, deal.positionTicket);
    const specRecord =
      this.deps.instruments.getSpecAt(instrument.id, deal.occurredAtUtc) ?? instrument.spec;
    const stop = position.initial_stop_price_micros ?? event.position?.stopLossPriceMicros ?? null;
    const derived = derivePositionFromDeals(deals, {
      stopLossPriceMicros: stop,
      spec: toDomainSpec(specRecord),
    });
    const hasEntry = deals.some((item) => item.entry === 'in');
    const fatal = derived.issues.filter((issue) => issue.code === 'OVER_CLOSED' && hasEntry);
    if (!hasEntry) {
      return {
        status: 'applied',
        entityType: 'position',
        entityId: position.id,
        error: issueError(derived.issues),
        result: { awaitingEntry: true, issues: issueSummary(derived.issues) },
      };
    }
    if (fatal.length > 0) {
      return {
        status: 'reconciled',
        entityType: 'position',
        entityId: position.id,
        error: issueError(derived.issues),
        result: { positionUpdated: false, issues: issueSummary(derived.issues) },
      };
    }
    const currencyMismatch = event.account.currency !== event.instrument.currency;
    this.deps.integration.updatePositionFromDerived(position.id, {
      openedAtUtc: derived.openedAtUtc,
      closedAtUtc: derived.closedAtUtc,
      quantityOpenedMicros: derived.quantityOpenedMicros,
      quantityClosedMicros: derived.quantityClosedMicros,
      averageEntryPriceMicros: derived.averageEntryPriceMicros,
      averageExitPriceMicros: derived.averageExitPriceMicros,
      initialStopPriceMicros: stop,
      initialRiskMicros: derived.initialRiskMicros,
      grossPnlMicros: currencyMismatch ? null : derived.grossPnlMicros,
      commissionMicros: currencyMismatch ? null : derived.commissionMicros,
      feeMicros: currencyMismatch ? null : derived.feeMicros,
      swapMicros: currencyMismatch ? null : derived.swapMicros,
      netPnlMicros: currencyMismatch ? null : derived.netPnlMicros,
      status: derived.status,
      sourceRevision: this.deps.integration.latestDealRevision(
        source.id,
        accountId,
        deal.positionTicket,
      ),
    });
    return {
      status: 'reconciled',
      entityType: 'position',
      entityId: position.id,
      error: issueError(derived.issues),
      result: {
        issues: issueSummary(derived.issues),
        currencyMismatch,
      },
    };
  }

  private applyPositionEvent(
    source: IntegrationSourceRecord,
    _eventRowId: string,
    event: IntegrationEventEnvelope,
    accountId: string,
    instrument: InstrumentRecord,
    isDemo: boolean,
  ): ProcessOutcome {
    const snapshot = event.position;
    if (!snapshot) {
      return rejected('MISSING_POSITION', 'A position event requires the position object.');
    }
    let position = this.deps.integration.findPositionByExternal(
      source.id,
      accountId,
      snapshot.externalPositionId,
    );
    if (!position) {
      if (!snapshot.side) {
        return rejected('POSITION_SIDE_UNKNOWN', 'The position snapshot has no side.');
      }
      const derivedSnapshot = derivePositionFromSnapshot(snapshot);
      if (derivedSnapshot.issues.some((issue) => issue.code === 'SNAPSHOT_INCOMPLETE')) {
        return rejected(
          'SNAPSHOT_INCOMPLETE',
          'The position snapshot does not contain enough information to create a position.',
        );
      }
      position = this.ensureImportedPosition(
        source,
        event,
        accountId,
        instrument,
        snapshot.externalPositionId,
        'in',
        snapshot.side === 'long' ? 'buy' : 'sell',
        snapshot.occurredAtUtc,
        isDemo,
      );
      if (!position) {
        return rejected('POSITION_SIDE_UNKNOWN', 'The position side could not be inferred.');
      }
      this.updatePositionFromSnapshot(
        position,
        derivedSnapshot,
        instrument,
        accountId,
        event.revision,
      );
      if (snapshot.stopLossPriceMicros) {
        this.deps.integration.updatePositionStops(position.id, {
          initialStopPriceMicros: snapshot.stopLossPriceMicros,
          finalStopPriceMicros: snapshot.stopLossPriceMicros,
        });
      }
      return {
        status: 'applied',
        entityType: 'position',
        entityId: position.id,
        error: issueError(derivedSnapshot.issues),
        result: { snapshotOnly: true, issues: issueSummary(derivedSnapshot.issues) },
      };
    }
    if (snapshot.stopLossPriceMicros) {
      this.deps.integration.updatePositionStops(position.id, {
        initialStopPriceMicros: snapshot.stopLossPriceMicros,
        finalStopPriceMicros: snapshot.stopLossPriceMicros,
      });
    }
    const deals = this.deps.integration.dealsForPosition(
      source.id,
      accountId,
      snapshot.externalPositionId,
    );
    if (deals.length > 0) {
      const specRecord =
        this.deps.instruments.getSpecAt(
          position.instrument_id,
          position.opened_at_utc ?? snapshot.occurredAtUtc,
        ) ?? instrument.spec;
      const derived = derivePositionFromDeals(deals, {
        stopLossPriceMicros: snapshot.stopLossPriceMicros ?? position.initial_stop_price_micros,
        spec: toDomainSpec(specRecord),
      });
      if (derived.side && !derived.issues.some((issue) => issue.code === 'OVER_CLOSED')) {
        this.updatePositionFromDerivedRow(position, derived, instrument, accountId, event.revision);
      }
      const snapshotIssues = reconcileSnapshot(derived, snapshot);
      const issues = [...derived.issues, ...snapshotIssues];
      return {
        status: 'reconciled',
        entityType: 'position',
        entityId: position.id,
        error: issueError(issues),
        result: {
          issues: issueSummary(issues),
          snapshotReconciled: true,
        },
      };
    }
    const derivedSnapshot = derivePositionFromSnapshot(snapshot);
    if (derivedSnapshot.issues.some((issue) => issue.code === 'SNAPSHOT_INCOMPLETE')) {
      return {
        status: 'applied',
        entityType: 'position',
        entityId: position.id,
        result: { stopsUpdated: Boolean(snapshot.stopLossPriceMicros), snapshotIncomplete: true },
      };
    }
    this.updatePositionFromSnapshot(
      position,
      derivedSnapshot,
      instrument,
      accountId,
      event.revision,
    );
    return {
      status: 'applied',
      entityType: 'position',
      entityId: position.id,
      error: issueError(derivedSnapshot.issues),
      result: { snapshotOnly: true, issues: issueSummary(derivedSnapshot.issues) },
    };
  }

  private applyOrderEvent(
    source: IntegrationSourceRecord,
    eventRowId: string,
    event: IntegrationEventEnvelope,
    accountId: string,
  ): ProcessOutcome {
    const order = event.order;
    if (!order) return rejected('MISSING_ORDER', 'An order event requires the order object.');
    if (!order.positionTicket) {
      return rejected('ORDER_WITHOUT_POSITION', 'The order is not linked to a position ticket.');
    }
    const position = this.deps.integration.findPositionByExternal(
      source.id,
      accountId,
      order.positionTicket,
    );
    if (!position) {
      const otherAccount = this.deps.integration.findPositionByExternalInAnyAccount(
        source.id,
        order.positionTicket,
      );
      if (otherAccount) {
        return rejected(
          'ACCOUNT_IDENTITY_CONFLICT',
          `External position ${order.positionTicket} is already bound to a different journal account.`,
        );
      }
      return rejected(
        'POSITION_NOT_FOUND',
        'The order position has not been imported yet. Retry after the position or deal event arrives.',
      );
    }
    if (order.orderType === 'stop_limit') {
      return rejected(
        'UNSUPPORTED_ORDER_TYPE',
        'Stop-limit orders need separate trigger and limit prices, which the current contract does not carry.',
      );
    }
    const isLimit = order.orderType === 'limit';
    const isStop = order.orderType === 'stop';
    this.deps.integration.upsertOrder({
      sourceId: source.id,
      accountId,
      positionId: position.id,
      externalOrderId: order.ticket,
      side: order.side,
      orderType: order.orderType,
      quantityMicros: order.volumeInitialMicros,
      limitPriceMicros: isLimit ? order.priceMicros : null,
      stopPriceMicros: isStop ? order.priceMicros : null,
      status: order.status,
      sourceState: order.sourceState,
      submittedAtUtc: order.submittedAtUtc,
      sourceRevision: event.revision,
      sourceEventId: eventRowId,
    });
    return {
      status: 'applied',
      entityType: 'order',
      entityId: order.ticket,
      result: { positionId: position.id },
    };
  }

  private ensureImportedPosition(
    source: IntegrationSourceRecord,
    event: IntegrationEventEnvelope,
    accountId: string,
    instrument: InstrumentRecord,
    externalPositionId: string,
    entry: string,
    side: 'buy' | 'sell',
    occurredAtUtc: string,
    isDemo: boolean,
  ): ImportedPositionRow | null {
    const existing = this.deps.integration.findPositionByExternal(
      source.id,
      accountId,
      externalPositionId,
    );
    if (existing) return existing;
    const positionSide = sideFromEntry(entry, side);
    if (!positionSide) return null;
    const tradingDate = dateFromUtc(occurredAtUtc);
    const tradingDay = this.deps.tradingDays.ensure({
      tradingDate,
      sessionName: MT5_SESSION_NAME,
      accountId,
      instrumentId: instrument.id,
      sessionDefinitionId: null,
      isDemo,
    });
    const setupId = this.deps.trades.insertSetup({
      tradingDayId: tradingDay.id,
      instrumentId: instrument.id,
      accountId,
      setupTypeId: null,
      directionThesis: positionSide,
      entryLocation: null,
      contextQuality: 'not_recorded',
      marketCondition: null,
      thesisText: `Imported from ${event.eaName} ${event.eaVersion} (read-only).`,
      invalidationText: null,
      plannedEntryPriceMicros: null,
      plannedStopPriceMicros: null,
      plannedRiskMicros: null,
      status: 'active',
      source: 'mt5_riskpilot',
      isDemo,
    });
    const id = uuidv7();
    this.deps.trades.insertPosition({
      id,
      setupId,
      accountId,
      instrumentId: instrument.id,
      externalPositionId,
      side: positionSide,
      tradingDate,
      openedAtUtc: null,
      closedAtUtc: null,
      quantityOpenedMicros: 0,
      quantityClosedMicros: 0,
      averageEntryPriceMicros: null,
      averageExitPriceMicros: null,
      initialStopPriceMicros: null,
      initialRiskMicros: null,
      grossPnlMicros: null,
      commissionMicros: null,
      feeMicros: null,
      swapMicros: null,
      netPnlMicros: null,
      currency: instrument.currency,
      status: 'draft',
      source: 'mt5_riskpilot',
      isDemo,
    });
    this.deps.integration.assignPositionSourceId(id, source.id);
    return this.deps.integration.findPositionByExternal(source.id, accountId, externalPositionId);
  }

  private updatePositionFromSnapshot(
    position: ImportedPositionRow,
    derived: DerivedPosition,
    instrument: InstrumentRecord,
    accountId: string,
    revision: number,
  ): void {
    const account = this.deps.accounts.get(accountId);
    const currencyMismatch = Boolean(account && account.baseCurrency !== instrument.currency);
    this.deps.integration.updatePositionFromDerived(position.id, {
      openedAtUtc: derived.openedAtUtc,
      closedAtUtc: derived.closedAtUtc,
      quantityOpenedMicros: derived.quantityOpenedMicros,
      quantityClosedMicros: derived.quantityClosedMicros,
      averageEntryPriceMicros: derived.averageEntryPriceMicros,
      averageExitPriceMicros: derived.averageExitPriceMicros,
      initialStopPriceMicros: position.initial_stop_price_micros,
      initialRiskMicros: derived.initialRiskMicros,
      grossPnlMicros: currencyMismatch ? null : derived.grossPnlMicros,
      commissionMicros: currencyMismatch ? null : derived.commissionMicros,
      feeMicros: currencyMismatch ? null : derived.feeMicros,
      swapMicros: currencyMismatch ? null : derived.swapMicros,
      netPnlMicros: currencyMismatch ? null : derived.netPnlMicros,
      status: derived.status,
      sourceRevision: revision,
    });
  }

  private updatePositionFromDerivedRow(
    position: ImportedPositionRow,
    derived: DerivedPosition,
    instrument: InstrumentRecord,
    accountId: string,
    revision: number,
  ): void {
    const account = this.deps.accounts.get(accountId);
    const currencyMismatch = Boolean(account && account.baseCurrency !== instrument.currency);
    this.deps.integration.updatePositionFromDerived(position.id, {
      openedAtUtc: derived.openedAtUtc,
      closedAtUtc: derived.closedAtUtc,
      quantityOpenedMicros: derived.quantityOpenedMicros,
      quantityClosedMicros: derived.quantityClosedMicros,
      averageEntryPriceMicros: derived.averageEntryPriceMicros,
      averageExitPriceMicros: derived.averageExitPriceMicros,
      initialStopPriceMicros: position.initial_stop_price_micros,
      initialRiskMicros: derived.initialRiskMicros,
      grossPnlMicros: currencyMismatch ? null : derived.grossPnlMicros,
      commissionMicros: currencyMismatch ? null : derived.commissionMicros,
      feeMicros: currencyMismatch ? null : derived.feeMicros,
      swapMicros: currencyMismatch ? null : derived.swapMicros,
      netPnlMicros: currencyMismatch ? null : derived.netPnlMicros,
      status: derived.status,
      sourceRevision: revision,
    });
  }

  private resolveOutboxPath(input: string | null, excludeSourceId?: string): string {
    const fallback = this.defaultOutboxPath();
    const otherOutboxPaths = this.deps.integration
      .listSources()
      .filter((candidate) => candidate.id !== excludeSourceId && candidate.outboxPath !== null)
      .map((candidate) => candidate.outboxPath!);
    const resolved = resolveLocalOutboxPath(input, {
      fallback,
      protectedPaths: this.protectedPaths(),
      otherOutboxPaths,
    });
    if (!resolved.ok) {
      throw new ServiceError(resolved.code, resolved.message);
    }
    return resolved.path;
  }

  /**
   * Identifies a file by its first complete line plus producer and first-event metadata. A
   * different file therefore cannot inherit a byte offset that belonged to another file.
   */
  private computeFileIdentity(
    buffer: Buffer,
  ): { identity: string; producerId: string | null } | null {
    const newline = buffer.indexOf(0x0a);
    if (newline < 0) return null;
    const firstLine = buffer.subarray(0, newline + 1);
    let producerId: string | null = null;
    let eventId: string | null = null;
    try {
      const parsed = JSON.parse(firstLine.toString('utf8').replace(/\r?\n$/, '')) as Record<
        string,
        unknown
      >;
      if (typeof parsed.producer_id === 'string') producerId = parsed.producer_id;
      if (typeof parsed.event_id === 'string') eventId = parsed.event_id;
    } catch {
      // Invalid first lines still get a content identity; they are rejected when processed.
    }
    const identity = createHash('sha256')
      .update(firstLine)
      .update('\n')
      .update(producerId ?? '')
      .update('\n')
      .update(eventId ?? '')
      .digest('hex');
    return { identity, producerId };
  }

  /** Keeps only the last few consumed bytes so a warm append can verify its boundary. */
  private appendAnchor(anchor: Buffer, bytes: Buffer): Buffer {
    if (bytes.length >= OUTBOX_ANCHOR_BYTES) {
      return Buffer.from(bytes.subarray(bytes.length - OUTBOX_ANCHOR_BYTES));
    }
    const combined = Buffer.concat([anchor, bytes]);
    return combined.length > OUTBOX_ANCHOR_BYTES
      ? Buffer.from(combined.subarray(combined.length - OUTBOX_ANCHOR_BYTES))
      : combined;
  }

  private matchesConsumedAnchor(filePath: string, offset: number, anchor: Buffer): boolean {
    if (anchor.length === 0) return offset === 0;
    if (offset < anchor.length) return false;
    try {
      return readOutboxRange(filePath, offset - anchor.length, anchor.length).equals(anchor);
    } catch {
      return false;
    }
  }

  private logSequenceDiagnostics(
    source: IntegrationSourceRecord,
    runId: string,
    diagnostics: readonly IntegrationSequenceDiagnosticRecord[],
  ): void {
    for (const diagnostic of diagnostics) {
      const code =
        diagnostic.kind === 'gap'
          ? 'PRODUCER_SEQUENCE_GAP'
          : diagnostic.kind === 'regression'
            ? 'PRODUCER_SEQUENCE_REGRESSION'
            : 'PRODUCER_SEQUENCE_DUPLICATE';
      const message =
        diagnostic.kind === 'gap'
          ? `Producer ${diagnostic.producerId} skipped ${diagnostic.missingCount} sequence value(s) before ${diagnostic.actualSequence}; the file may be missing events or need a re-export.`
          : diagnostic.kind === 'regression'
            ? `Producer ${diagnostic.producerId} emitted sequence ${diagnostic.actualSequence} after a higher value; the producer counter may have reset.`
            : `Producer ${diagnostic.producerId} reused sequence ${diagnostic.actualSequence} for a different event.`;
      appendIntegrationLog(this.deps.dataRoot, {
        level: diagnostic.kind === 'duplicate' ? 'info' : 'warn',
        event: 'producer.sequence-diagnostic',
        sourceId: source.id,
        runId,
        status: 'received',
        errorCode: code,
        message,
        details: {
          producerId: diagnostic.producerId,
          kind: diagnostic.kind,
          expectedSequence: diagnostic.expectedSequence,
          actualSequence: diagnostic.actualSequence,
          missingCount: diagnostic.missingCount,
          eventRowId: diagnostic.eventRowId,
        },
      });
    }
  }

  private listJsonlFiles(outboxPath: string): string[] {
    if (!existsSync(outboxPath)) return [];
    return readdirSync(outboxPath, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.endsWith('.jsonl') &&
          !entry.name.startsWith('.') &&
          !entry.name.endsWith('.tmp'),
      )
      .map((entry) => entry.name)
      .sort();
  }

  private queueDepth(
    outboxPath: string,
    sourceId: string,
  ): { depth: number; status: 'fresh' | 'cached' | 'stale' } {
    if (!existsSync(outboxPath)) return { depth: 0, status: 'fresh' };
    let depth = 0;
    let fresh = false;
    let stale = false;
    let files: string[];
    try {
      files = this.listJsonlFiles(outboxPath);
    } catch {
      return { depth: 0, status: 'stale' };
    }
    if (files.length === 0) return { depth: 0, status: 'fresh' };
    for (const fileName of files) {
      const cacheKey = `${sourceId}\0${fileName}`;
      const filePath = join(outboxPath, fileName);
      const stats = statOutboxFile(filePath);
      if (!stats) {
        stale = true;
        continue;
      }
      const queue = this.deps.integration.getQueueFile(sourceId, fileName);
      const offset = queue?.lastOffset ?? 0;
      const identity = queue?.fileIdentity ?? null;
      const cached = this.queueDepthCache.get(cacheKey);
      if (
        cached &&
        cached.size === stats.size &&
        cached.offset === offset &&
        cached.identity === identity
      ) {
        depth += cached.depth;
        if (cached.status === 'stale') stale = true;
        continue;
      }
      if (offset > stats.size) {
        const fallback = cached?.depth ?? 0;
        depth += fallback;
        stale = true;
        this.queueDepthCache.set(cacheKey, {
          size: stats.size,
          offset,
          identity,
          depth: fallback,
          status: 'stale',
        });
        continue;
      }
      if (queue && identity !== null) {
        const firstLine = readOutboxFirstLine(filePath);
        const computed = firstLine ? this.computeFileIdentity(firstLine) : null;
        if (!computed || computed.identity !== identity) {
          const fallback = cached?.depth ?? 0;
          depth += fallback;
          stale = true;
          this.queueDepthCache.set(cacheKey, {
            size: stats.size,
            offset,
            identity,
            depth: fallback,
            status: 'stale',
          });
          continue;
        }
      }
      let count = 0;
      try {
        readOutboxChunks(filePath, offset, stats.size, (chunk) => {
          for (const byte of chunk) {
            if (byte === 0x0a) count += 1;
          }
        });
      } catch {
        const fallback = cached?.depth ?? 0;
        depth += fallback;
        stale = true;
        this.queueDepthCache.set(cacheKey, {
          size: stats.size,
          offset,
          identity,
          depth: fallback,
          status: 'stale',
        });
        continue;
      }
      depth += count;
      fresh = true;
      this.queueDepthCache.set(cacheKey, {
        size: stats.size,
        offset,
        identity,
        depth: count,
        status: 'fresh',
      });
    }
    return { depth, status: stale ? 'stale' : fresh ? 'fresh' : 'cached' };
  }

  private invalidateQueueDepth(sourceId: string): void {
    const prefix = `${sourceId}\0`;
    for (const key of this.queueDepthCache.keys()) {
      if (key.startsWith(prefix)) this.queueDepthCache.delete(key);
    }
  }

  private outboxAccess(path: string): IntegrationOutboxAccess {
    let stats: ReturnType<typeof statSync>;
    try {
      stats = statSync(path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM') return 'permission_denied';
      if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing';
      return 'error';
    }
    if (!stats.isDirectory()) return 'error';
    try {
      accessSync(path, constants.R_OK | constants.X_OK);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM') return 'permission_denied';
      return 'error';
    }
    return 'ok';
  }

  /** Counts bytes after the committed offset without reading any file content. */
  private unreadBytesForSource(sourceId: string, outboxPath: string): number {
    if (!existsSync(outboxPath)) return 0;
    let files: string[];
    try {
      files = this.listJsonlFiles(outboxPath);
    } catch {
      return 0;
    }
    let total = 0;
    for (const fileName of files) {
      try {
        const size = statSync(join(outboxPath, fileName)).size;
        const offset = this.deps.integration.getQueueFile(sourceId, fileName)?.lastOffset ?? 0;
        total += offset > size ? size : Math.max(0, size - offset);
      } catch {
        // A file that disappears or is unreadable contributes no unread bytes.
      }
    }
    return total;
  }

  private quarantineDirectory(sourceId: string): string {
    return join(this.deps.dataRoot, 'integration', 'quarantine', sourceId);
  }

  private quarantineCount(sourceId: string): number {
    try {
      return readdirSync(this.quarantineDirectory(sourceId), { withFileTypes: true }).filter(
        (entry) => entry.isFile() && entry.name.endsWith('.json'),
      ).length;
    } catch {
      return 0;
    }
  }

  private quarantineLine(
    sourceId: string,
    fileName: string,
    offset: number,
    line: string,
    reason: string,
  ): void {
    try {
      const directory = this.quarantineDirectory(sourceId);
      ensureDirectory(directory);
      const safeName = `${basename(fileName)}.${offset}.json`;
      let payload: string | null = null;
      try {
        const parsed: unknown = JSON.parse(line);
        if (!containsSensitiveField(parsed) && !containsSensitiveText(parsed)) {
          payload = JSON.stringify(redactSecrets(parsed));
        }
      } catch {
        // Invalid JSON is hashed but not copied; it may contain unknown secrets.
      }
      writeFileAtomic(
        join(directory, safeName),
        `${JSON.stringify(
          {
            fileName,
            offset,
            reason: redactText(reason),
            receivedAtUtc: new Date().toISOString(),
            payloadSha256: sha256Buffer(line),
            payload,
          },
          null,
          2,
        )}\n`,
      );
    } catch {
      // Quarantine is best-effort; the event is still counted as rejected.
    }
  }
}
