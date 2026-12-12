import type {
  IntegrationAccountMappingRecord,
  IntegrationAccountSourceConfigInput,
  IntegrationAccountSourceView,
  IntegrationEventRecord,
  IntegrationImportRunRecord,
  IntegrationInstrumentMappingRecord,
  IntegrationSourceRecord,
  IntegrationStatus,
  IntegrationStatusSnapshot,
} from '@domain/integration/types';
import { deriveIntegrationSourceHealth } from '@domain/integration/health';
import { uuidv7 } from '@domain/trading/uuid';
import type { IntegrationBridge } from '@shared/integration-types';

const SOURCE_ID = 'preview-mt5-source';
const OUTBOX = 'preview://in-memory-outbox (not persisted)';
const PREVIEW_FINGERPRINT = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const PREVIEW_UNMAPPED_INSTRUMENTS = [
  { broker: 'BrokerName', server: 'BrokerServer', symbol: 'US500.i', assetClass: 'index_cfd' },
];

function source(): IntegrationSourceRecord {
  const now = new Date().toISOString();
  return {
    id: SOURCE_ID,
    sourceType: 'mt5_riskpilot',
    displayName: 'RiskPilot MT5 (read-only)',
    platform: 'MetaTrader5',
    status: 'disabled',
    isEnabled: false,
    outboxPath: OUTBOX,
    accountId: null,
    accountFingerprint: null,
    lastSeenAtUtc: null,
    lastEventAtUtc: null,
    lastImportAtUtc: null,
    lastError: null,
    consecutiveFailures: 0,
    createdAtUtc: now,
    updatedAtUtc: now,
  };
}

export function createPreviewIntegration(): IntegrationBridge {
  let current = source();
  let events: IntegrationEventRecord[] = [];
  let runs: IntegrationImportRunRecord[] = [];
  let accountMappings: IntegrationAccountMappingRecord[] = [];
  let instrumentMappings: IntegrationInstrumentMappingRecord[] = [];

  interface PreviewAccountSourceConfig {
    sourceId: string;
    outboxPath: string | null;
    isEnabled: boolean;
    status: IntegrationStatus;
    lastScanAtUtc: string | null;
    lastScanStatus: IntegrationImportRunRecord['status'] | null;
    lastError: string | null;
  }
  const accountSourceConfigs = new Map<string, PreviewAccountSourceConfig>();

  const accountSources = (): IntegrationAccountSourceView[] => {
    const byAccount = new Map<string, IntegrationAccountMappingRecord[]>();
    for (const mapping of accountMappings) {
      const list = byAccount.get(mapping.accountId) ?? [];
      list.push(mapping);
      byAccount.set(mapping.accountId, list);
    }
    const views: IntegrationAccountSourceView[] = [];
    for (const [accountId, mappings] of byAccount) {
      const first = mappings[0]!;
      const fingerprints = [
        ...new Set(
          mappings
            .map((mapping) => mapping.accountFingerprint)
            .filter((value): value is string => value !== null),
        ),
      ];
      const config = accountSourceConfigs.get(accountId);
      const lastScanAtUtc = config?.lastScanAtUtc ?? null;
      const lastScanStatus = config?.lastScanStatus ?? null;
      const health = deriveIntegrationSourceHealth({
        isEnabled: config?.isEnabled ?? false,
        outboxAccess: config?.isEnabled ? 'ok' : 'missing',
        accountDatabaseAvailable: true,
        lastSuccessfulScanAtUtc:
          lastScanStatus === 'completed' || lastScanStatus === 'partial' ? lastScanAtUtc : null,
        lastEventAtUtc: null,
        unreadBytes: 0,
        sequenceGapCount: 0,
        quarantineCount: 0,
        lastError: config?.lastError ?? null,
      });
      views.push({
        sourceId: config?.sourceId ?? '',
        accountId,
        accountAlias: first.accountAlias,
        broker: first.broker,
        server: first.server,
        fingerprintSuffix: fingerprints.length === 1 ? fingerprints[0]!.slice(-8) : null,
        outboxPath: config?.outboxPath ?? null,
        permissionWarning: null,
        isEnabled: config?.isEnabled ?? false,
        status: config?.status ?? 'disabled',
        lastScanAtUtc,
        lastScanStatus,
        lastError: config?.lastError ?? null,
        health,
      });
    }
    return views.sort((left, right) => left.accountAlias.localeCompare(right.accountAlias));
  };

  const snapshot = (): IntegrationStatusSnapshot => {
    const counts: IntegrationStatusSnapshot['eventCounts'] = {
      received: 0,
      validated: 0,
      applied: 0,
      reconciled: 0,
      rejected: 0,
      duplicate: 0,
      failed: 0,
    };
    for (const event of events) counts[event.processingStatus] += 1;
    const unmappedAccounts = accountMappings.length
      ? []
      : [
          {
            broker: 'BrokerName',
            server: 'BrokerServer',
            accountAlias: 'RiskPilot-Account',
            accountFingerprint: PREVIEW_FINGERPRINT,
            count: 1,
          },
        ];
    const unmappedInstruments = PREVIEW_UNMAPPED_INSTRUMENTS.filter(
      (unmapped) =>
        !instrumentMappings.some(
          (mapping) =>
            mapping.broker === unmapped.broker &&
            mapping.server === unmapped.server &&
            mapping.rawSymbol === unmapped.symbol,
        ),
    ).map((unmapped) => ({ ...unmapped, count: 1 }));
    return {
      source: { ...current },
      accountSources: accountSources(),
      queueDepth: 0,
      queueDepthStatus: 'fresh',
      outboxPermissionWarning: null,
      queueFiles: [],
      accountMappings: [...accountMappings],
      instrumentMappings: [...instrumentMappings],
      unmappedAccounts,
      unmappedInstruments,
      recentEvents: [...events].slice(0, 20),
      recentRuns: [...runs].slice(0, 10),
      sequenceDiagnostics: [],
      eventCounts: counts,
      totalEvents: events.length,
      lastSuccessfulImportAtUtc: current.lastImportAtUtc,
    };
  };

  const run = (
    mode: IntegrationImportRunRecord['mode'],
    status: IntegrationImportRunRecord['status'],
    counts: Partial<IntegrationImportRunRecord>,
  ): IntegrationImportRunRecord => {
    const startedAtUtc = new Date().toISOString();
    const record: IntegrationImportRunRecord = {
      id: uuidv7(),
      sourceId: SOURCE_ID,
      mode,
      status,
      startedAtUtc,
      completedAtUtc: startedAtUtc,
      filesScanned: 1,
      eventsRead: 1,
      eventsApplied: 0,
      eventsDuplicate: 0,
      eventsRejected: 0,
      eventsFailed: 0,
      eventsSkipped: 0,
      error: null,
      details: null,
      ...counts,
    };
    runs = [record, ...runs];
    return record;
  };

  const runScan = async (mode: 'scan' | 'backfill') => {
    const now = new Date().toISOString();
    const mapped = accountMappings.length > 0 && instrumentMappings.length > 0;
    const event: IntegrationEventRecord = {
      id: uuidv7(),
      eventId: `preview-${Date.now()}`,
      eventType: 'deal.executed',
      schemaVersion: 'mt5-riskpilot/1.0',
      revision: 0,
      sourceVersion: 'RiskPilot 2.x preview',
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Account',
      accountFingerprint: PREVIEW_FINGERPRINT,
      symbol: 'US500.i',
      assetClass: 'index_cfd',
      externalId: 'preview-deal-1',
      occurredAtUtc: now,
      receivedAtUtc: now,
      idempotencyKey: `preview-idem-${Date.now()}`,
      payloadSha256: '0'.repeat(64),
      processingStatus: mapped ? 'reconciled' : 'rejected',
      processingError: mapped
        ? null
        : 'UNMAPPED_ACCOUNT: The MT5 account alias is not mapped to a journal account.',
      attempts: 1,
      appliedEntityType: mapped ? 'position' : null,
      appliedEntityId: mapped ? 'preview-position-1' : null,
    };
    events = [event, ...events];
    current = {
      ...current,
      status: mapped ? 'connected' : 'error',
      lastSeenAtUtc: now,
      lastEventAtUtc: now,
      lastImportAtUtc: now,
      lastError: event.processingError,
      consecutiveFailures: mapped ? 0 : current.consecutiveFailures + 1,
    };
    return {
      run: run(mode, mapped ? 'completed' : 'partial', {
        eventsApplied: mapped ? 1 : 0,
        eventsRejected: mapped ? 0 : 1,
        error: event.processingError,
      }),
      status: snapshot(),
    };
  };

  return {
    status: async () => snapshot(),
    configure: async (input) => {
      current = {
        ...current,
        outboxPath: input.outboxPath ?? OUTBOX,
        isEnabled: input.isEnabled,
        status: input.isEnabled ? 'connected' : 'disabled',
        lastError: null,
      };
      return snapshot();
    },
    setEnabled: async (enabled) => {
      current = {
        ...current,
        isEnabled: enabled,
        status: enabled ? 'connected' : 'disabled',
      };
      return snapshot();
    },
    configureAccountSource: async (input: IntegrationAccountSourceConfigInput) => {
      const existing = accountSourceConfigs.get(input.accountId);
      accountSourceConfigs.set(input.accountId, {
        sourceId: existing?.sourceId ?? `preview-source-${input.accountId}`,
        outboxPath: input.outboxPath ?? `/preview/outbox/${input.accountId}`,
        isEnabled: input.isEnabled,
        status: input.isEnabled ? 'connected' : 'disabled',
        lastScanAtUtc: existing?.lastScanAtUtc ?? null,
        lastScanStatus: existing?.lastScanStatus ?? null,
        lastError: null,
      });
      return snapshot();
    },
    scanAccountSource: async (accountId) => {
      const now = new Date().toISOString();
      const record = run('scan', 'completed', { eventsRead: 0, eventsApplied: 0 });
      const existing = accountSourceConfigs.get(accountId);
      if (existing) {
        accountSourceConfigs.set(accountId, {
          ...existing,
          status: 'connected',
          lastScanAtUtc: now,
          lastScanStatus: record.status,
          lastError: null,
        });
      }
      return { run: record, status: snapshot() };
    },
    openAccountSourceOutbox: async () => ({ opened: true }),
    pickOutboxDirectory: async () => ({ path: '/preview/outbox' }),
    saveAccountMapping: async (input) => {
      const accountFingerprint = input.accountFingerprint ?? null;
      const existing = accountMappings.find(
        (mapping) =>
          (accountFingerprint !== null && mapping.accountFingerprint === accountFingerprint) ||
          (mapping.broker === input.broker &&
            mapping.server === input.server &&
            mapping.accountAlias === input.accountAlias),
      );
      if (existing) {
        accountMappings = accountMappings.map((mapping) =>
          mapping.id === existing.id
            ? {
                ...mapping,
                broker: input.broker,
                server: input.server,
                accountAlias: input.accountAlias,
                accountFingerprint: accountFingerprint ?? mapping.accountFingerprint,
                accountId: input.accountId,
              }
            : mapping,
        );
      } else {
        accountMappings = [
          ...accountMappings,
          {
            id: uuidv7(),
            sourceId: SOURCE_ID,
            broker: input.broker,
            server: input.server,
            accountAlias: input.accountAlias,
            accountFingerprint,
            accountId: input.accountId,
            createdAtUtc: new Date().toISOString(),
          },
        ];
      }
      return snapshot();
    },
    removeAccountMapping: async (id) => {
      accountMappings = accountMappings.filter((mapping) => mapping.id !== id);
      return snapshot();
    },
    saveInstrumentMapping: async (input) => {
      const existing = instrumentMappings.find(
        (mapping) =>
          mapping.broker === input.broker &&
          mapping.server === input.server &&
          mapping.rawSymbol === input.rawSymbol,
      );
      if (existing) {
        instrumentMappings = instrumentMappings.map((mapping) =>
          mapping.id === existing.id
            ? {
                ...mapping,
                assetClass: input.assetClass,
                instrumentId: input.instrumentId,
              }
            : mapping,
        );
      } else {
        instrumentMappings = [
          ...instrumentMappings,
          {
            id: uuidv7(),
            sourceId: SOURCE_ID,
            broker: input.broker,
            server: input.server,
            rawSymbol: input.rawSymbol,
            assetClass: input.assetClass,
            instrumentId: input.instrumentId,
            createdAtUtc: new Date().toISOString(),
          },
        ];
      }
      return snapshot();
    },
    removeInstrumentMapping: async (id) => {
      instrumentMappings = instrumentMappings.filter((mapping) => mapping.id !== id);
      return snapshot();
    },
    scan: () => runScan('scan'),
    backfill: () => runScan('backfill'),
    reconcile: async () => {
      const record = run('reconcile', 'completed', {
        eventsApplied: 0,
        eventsRead: events.length,
      });
      return {
        run: record,
        status: snapshot(),
        positionsChecked: 1,
        positionsWithIssues: 0,
        issues: [],
      };
    },
    retryRejected: async () => {
      const rejected = events.filter(
        (event) => event.processingStatus === 'rejected' || event.processingStatus === 'failed',
      );
      const mapped = accountMappings.length > 0 && instrumentMappings.length > 0;
      if (mapped) {
        events = events.map((event) =>
          event.processingStatus === 'rejected'
            ? { ...event, processingStatus: 'reconciled', processingError: null }
            : event,
        );
      }
      return {
        run: run('manual_sync', mapped ? 'completed' : 'partial', {
          eventsApplied: mapped ? rejected.length : 0,
          eventsRejected: mapped ? 0 : rejected.length,
        }),
        status: snapshot(),
      };
    },
    events: async (query) => {
      const status = query?.status ?? 'all';
      const filtered =
        status === 'all' ? events : events.filter((event) => event.processingStatus === status);
      return filtered.slice(0, query?.limit ?? 100);
    },
    openOutboxFolder: async () => ({ opened: true }),
    workerStatus: async () => ({
      state: 'idle',
      activeJobs: [],
      lastProgress: null,
      lastError: null,
      lastCompletedAtUtc: null,
      failureCount: 0,
    }),
    onWorkerProgress: () => () => undefined,
  };
}
