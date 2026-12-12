import type {
  AssetClass,
  ExecutionSide,
  PositionSide,
  PositionStatus,
} from '@domain/trading/types';
import type { FilePermissionWarningCode } from '@domain/security/permissions';

export const INTEGRATION_EVENT_TYPES = [
  'deal.executed',
  'deal.corrected',
  'position.opened',
  'position.modified',
  'position.partial_closed',
  'position.closed',
  'order.created',
  'order.updated',
  'order.cancelled',
  'account.snapshot',
] as const;

export type IntegrationEventType = (typeof INTEGRATION_EVENT_TYPES)[number];

export const DEAL_ENTRY_TYPES = ['in', 'out', 'inout', 'out_by', 'unknown'] as const;
export type DealEntryType = (typeof DEAL_ENTRY_TYPES)[number];

export type IntegrationAccountKind = 'real' | 'demo' | 'contest' | 'unknown';

export const INTEGRATION_SOURCE_TYPES = ['mt5_riskpilot'] as const;
export type IntegrationSourceType = (typeof INTEGRATION_SOURCE_TYPES)[number];

export const INTEGRATION_STATUSES = ['disabled', 'offline', 'connected', 'error'] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export const PROCESSING_STATUSES = [
  'received',
  'validated',
  'applied',
  'reconciled',
  'rejected',
  'duplicate',
  'failed',
] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export const IMPORT_RUN_MODES = ['scan', 'manual_sync', 'reconcile', 'backfill'] as const;
export type ImportRunMode = (typeof IMPORT_RUN_MODES)[number];

export const IMPORT_RUN_STATUSES = ['running', 'completed', 'partial', 'failed'] as const;
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];

export interface IntegrationAccountIdentity {
  broker: string;
  server: string;
  accountAlias: string;
  accountFingerprint: string | null;
  /** v1 account trade mode. Legacy 1.0 lines do not carry it. */
  accountKind?: IntegrationAccountKind | null;
  currency: string;
}

export interface DealPartEconomics {
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  profitMicros: number | null;
}

/**
 * Producer metadata for one half of a decomposed DEAL_ENTRY_INOUT. The raw parent values are
 * kept so the journal can verify that the close and open parts total the original deal.
 */
export interface DealPartPayload {
  parentTicket: string;
  role: 'close' | 'open';
  parentVolumeMicros: number;
  parentEconomics: DealPartEconomics;
}

export interface IntegrationInstrumentIdentity {
  symbol: string;
  assetClass: AssetClass;
  currency: string;
}

export interface DealPayload {
  ticket: string;
  orderTicket: string | null;
  positionTicket: string;
  symbol: string;
  side: ExecutionSide;
  entry: DealEntryType;
  volumeMicros: number;
  priceMicros: number;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  profitMicros: number | null;
  occurredAtUtc: string;
  comment: string | null;
  /** Present only on a producer-decomposed INOUT close/open part. */
  part?: DealPartPayload | null;
}

export interface PositionSnapshot {
  externalPositionId: string;
  side: PositionSide | null;
  status: PositionStatus | null;
  volumeInitialMicros: number | null;
  volumeCurrentMicros: number | null;
  volumeClosedMicros: number | null;
  entryPriceMicros: number | null;
  exitPriceMicros: number | null;
  stopLossPriceMicros: number | null;
  takeProfitPriceMicros: number | null;
  realizedPnlMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  occurredAtUtc: string;
}

export interface OrderPayload {
  ticket: string;
  positionTicket: string | null;
  symbol: string;
  side: ExecutionSide;
  orderType: 'market' | 'limit' | 'stop' | 'stop_limit' | 'other';
  sourceState: string;
  status:
    'pending' | 'submitted' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | 'unknown';
  volumeInitialMicros: number;
  volumeCurrentMicros: number | null;
  priceMicros: number | null;
  stopLossPriceMicros: number | null;
  takeProfitPriceMicros: number | null;
  submittedAtUtc: string | null;
}

export interface IntegrationEventEnvelope {
  schemaVersion: string;
  eventId: string;
  eventType: IntegrationEventType;
  source: string;
  /** Null for legacy 1.0 lines, which do not carry producer provenance. */
  producerId: string | null;
  producerSequence: number | null;
  eaName: string;
  eaVersion: string;
  occurredAtUtc: string;
  idempotencyKey: string;
  revision: number;
  supersedesEventId: string | null;
  account: IntegrationAccountIdentity;
  instrument: IntegrationInstrumentIdentity;
  deal: DealPayload | null;
  position: PositionSnapshot | null;
  order: OrderPayload | null;
}

export interface IntegrationSourceRecord {
  id: string;
  sourceType: IntegrationSourceType;
  displayName: string;
  platform: string;
  status: IntegrationStatus;
  isEnabled: boolean;
  outboxPath: string | null;
  accountId: string | null;
  accountFingerprint: string | null;
  lastSeenAtUtc: string | null;
  lastEventAtUtc: string | null;
  lastImportAtUtc: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export const INTEGRATION_SOURCE_HEALTH_STATES = [
  'healthy',
  'idle',
  'unavailable',
  'permission_error',
  'sequence_gap',
  'disabled',
] as const;
export type IntegrationSourceHealthState = (typeof INTEGRATION_SOURCE_HEALTH_STATES)[number];

/**
 * Result of checking the configured outbox folder. This is kept separate from the source
 * status so an unreadable folder never masquerades as a journal database problem.
 */
export type IntegrationOutboxAccess = 'ok' | 'missing' | 'permission_denied' | 'error';

/**
 * Sanitized, per-source diagnostics. It intentionally contains no raw login, fingerprint,
 * credential, or payload. The fingerprint remains available only as a short suffix on the
 * surrounding view.
 */
export interface IntegrationAccountSourceHealth {
  state: IntegrationSourceHealthState;
  lastSuccessfulScanAtUtc: string | null;
  lastEventAtUtc: string | null;
  unreadBytes: number;
  sequenceGapCount: number;
  quarantineCount: number;
  lastError: string | null;
  outboxAvailable: boolean;
  accountDatabaseAvailable: boolean;
}

/**
 * One configured MT5 terminal outbox bound to one journal account. The account identity is
 * resolved from the P04 fingerprint map, so an alias rename never rebinds the source.
 * The fingerprint is exposed only as a short suffix; a raw login is never displayed.
 */
export interface IntegrationAccountSourceView {
  sourceId: string;
  accountId: string;
  accountAlias: string;
  broker: string | null;
  server: string | null;
  fingerprintSuffix: string | null;
  outboxPath: string | null;
  /** Set when the outbox filesystem cannot enforce the app's owner-only modes. */
  permissionWarning: FilePermissionWarningCode | null;
  isEnabled: boolean;
  status: IntegrationStatus;
  lastScanAtUtc: string | null;
  lastScanStatus: ImportRunStatus | null;
  lastError: string | null;
  health: IntegrationAccountSourceHealth;
}

export interface IntegrationAccountMappingRecord {
  id: string;
  sourceId: string;
  broker: string;
  server: string;
  accountAlias: string;
  accountFingerprint: string | null;
  accountId: string;
  createdAtUtc: string;
}

export interface IntegrationInstrumentMappingRecord {
  id: string;
  sourceId: string;
  broker: string;
  server: string;
  rawSymbol: string;
  assetClass: AssetClass;
  instrumentId: string;
  createdAtUtc: string;
}

export interface IntegrationEventRecord {
  id: string;
  eventId: string;
  eventType: IntegrationEventType;
  schemaVersion: string;
  revision: number;
  sourceVersion: string | null;
  broker: string | null;
  server: string | null;
  accountAlias: string | null;
  accountFingerprint: string | null;
  symbol: string | null;
  assetClass: AssetClass | null;
  externalId: string | null;
  occurredAtUtc: string;
  receivedAtUtc: string;
  idempotencyKey: string;
  payloadSha256: string | null;
  processingStatus: ProcessingStatus;
  processingError: string | null;
  attempts: number;
  appliedEntityType: string | null;
  appliedEntityId: string | null;
}

export interface IntegrationImportRunRecord {
  id: string;
  sourceId: string;
  mode: ImportRunMode;
  status: ImportRunStatus;
  startedAtUtc: string;
  completedAtUtc: string | null;
  filesScanned: number;
  eventsRead: number;
  eventsApplied: number;
  eventsDuplicate: number;
  eventsRejected: number;
  eventsFailed: number;
  eventsSkipped: number;
  error: string | null;
  details: Record<string, unknown> | null;
}

export interface IntegrationQueueFileRecord {
  id: string;
  sourceId: string;
  fileName: string;
  sizeBytes: number;
  lastOffset: number;
  fileIdentity: string | null;
  producerId: string | null;
  firstSeenAtUtc: string;
  lastReadAtUtc: string | null;
  status: 'pending' | 'processed' | 'error';
  error: string | null;
}

/**
 * Fresh means the depth was counted from current file bytes. Cached means the last count is
 * still valid for the same size, offset, and identity. Stale means the file changed in a way
 * that invalidates the offset, so the count must not be treated as authoritative.
 */
export type IntegrationQueueDepthStatus = 'fresh' | 'cached' | 'stale';

export const SEQUENCE_DIAGNOSTIC_KINDS = ['gap', 'regression', 'duplicate'] as const;
export type SequenceDiagnosticKind = (typeof SEQUENCE_DIAGNOSTIC_KINDS)[number];

/**
 * A producer sequence observation that needs operator attention. A gap means a line between
 * the previous and the current sequence was never seen; the line itself is still processed.
 */
export interface IntegrationSequenceDiagnosticRecord {
  id: string;
  sourceId: string;
  producerId: string;
  kind: SequenceDiagnosticKind;
  expectedSequence: number | null;
  actualSequence: number;
  missingCount: number;
  eventRowId: string | null;
  detectedAtUtc: string;
}

export interface IntegrationStatusSnapshot {
  source: IntegrationSourceRecord | null;
  accountSources: IntegrationAccountSourceView[];
  queueDepth: number;
  queueDepthStatus: IntegrationQueueDepthStatus;
  /** Set when the default outbox filesystem cannot enforce the app's owner-only modes. */
  outboxPermissionWarning: FilePermissionWarningCode | null;
  queueFiles: IntegrationQueueFileRecord[];
  accountMappings: IntegrationAccountMappingRecord[];
  instrumentMappings: IntegrationInstrumentMappingRecord[];
  unmappedAccounts: Array<{
    broker: string;
    server: string;
    accountAlias: string;
    accountFingerprint: string | null;
    count: number;
  }>;
  unmappedInstruments: Array<{
    broker: string;
    server: string;
    symbol: string;
    assetClass: string;
    count: number;
  }>;
  recentEvents: IntegrationEventRecord[];
  recentRuns: IntegrationImportRunRecord[];
  sequenceDiagnostics: IntegrationSequenceDiagnosticRecord[];
  eventCounts: Record<ProcessingStatus, number>;
  totalEvents: number;
  lastSuccessfulImportAtUtc: string | null;
}

export interface IntegrationScanResult {
  run: IntegrationImportRunRecord;
  status: IntegrationStatusSnapshot;
  /** True when the scan stopped early on request; committed offsets let the next run resume. */
  cancelled?: boolean;
}

/** Counters reported while a scan is still running. */
export interface IntegrationScanProgress {
  filesScanned: number;
  eventsRead: number;
  eventsApplied: number;
  eventsDuplicate: number;
  eventsRejected: number;
  eventsFailed: number;
  eventsSkipped: number;
  bytesRead: number;
  cancelled: boolean;
  atUtc: string;
}

/**
 * Cooperative control for a scan. Cancellation is only observed between committed event
 * transactions, so the queue offset never runs ahead of applied work.
 */
export interface IntegrationScanControl {
  shouldCancel?: () => boolean;
  onProgress?: (progress: IntegrationScanProgress) => void;
}

export interface IntegrationReconcileResult {
  run: IntegrationImportRunRecord;
  status: IntegrationStatusSnapshot;
  positionsChecked: number;
  positionsWithIssues: number;
  issues: string[];
}

export interface IntegrationConfigInput {
  outboxPath: string | null;
  isEnabled: boolean;
}

export interface IntegrationAccountSourceConfigInput {
  accountId: string;
  outboxPath: string | null;
  isEnabled: boolean;
}

export interface IntegrationAccountMappingInput {
  broker: string;
  server: string;
  accountAlias: string;
  accountFingerprint?: string | null;
  accountId: string;
}

export interface IntegrationInstrumentMappingInput {
  broker: string;
  server: string;
  rawSymbol: string;
  assetClass: AssetClass;
  instrumentId: string;
  confirmRepoint?: boolean;
}

export interface IntegrationEventQuery {
  limit?: number;
  status?: ProcessingStatus | 'all';
}
