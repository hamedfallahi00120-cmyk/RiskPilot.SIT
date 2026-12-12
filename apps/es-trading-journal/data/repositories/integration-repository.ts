import { createHash } from 'node:crypto';
import type {
  AssetClass,
  ExecutionSide,
  PositionSide,
  PositionStatus,
} from '@domain/trading/types';
import type { DealFact } from '@domain/integration/reconcile';
import type {
  DealEntryType,
  ImportRunMode,
  ImportRunStatus,
  IntegrationAccountMappingRecord,
  IntegrationEventRecord,
  IntegrationEventType,
  IntegrationImportRunRecord,
  IntegrationInstrumentMappingRecord,
  IntegrationQueueFileRecord,
  IntegrationSequenceDiagnosticRecord,
  IntegrationSourceRecord,
  IntegrationStatus,
  ProcessingStatus,
  SequenceDiagnosticKind,
} from '@domain/integration/types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

const SOURCE_DISPLAY_NAME = 'RiskPilot MT5 (read-only)';
const SOURCE_PLATFORM = 'MetaTrader5';

interface SourceRow {
  id: string;
  source_type: 'mt5_riskpilot';
  display_name: string;
  platform: string;
  status: IntegrationStatus;
  is_enabled: number;
  outbox_path: string | null;
  account_id: string | null;
  account_fingerprint: string | null;
  last_seen_at_utc: string | null;
  last_event_at_utc: string | null;
  last_import_at_utc: string | null;
  last_error: string | null;
  consecutive_failures: number;
  created_at_utc: string;
  updated_at_utc: string;
}

interface AccountMapRow {
  id: string;
  source_id: string;
  broker: string;
  server: string;
  account_alias: string;
  account_fingerprint: string | null;
  account_id: string;
  created_at_utc: string;
}

interface InstrumentMapRow {
  id: string;
  source_id: string;
  broker: string;
  server: string;
  raw_symbol: string;
  asset_class: AssetClass;
  instrument_id: string;
  created_at_utc: string;
}

interface EventRow {
  id: string;
  event_id: string;
  event_type: IntegrationEventType;
  schema_version: string;
  revision: number;
  source_version: string | null;
  broker: string | null;
  server: string | null;
  account_alias: string | null;
  account_fingerprint: string | null;
  symbol: string | null;
  asset_class: AssetClass | null;
  external_id: string | null;
  occurred_at_utc: string;
  received_at_utc: string;
  idempotency_key: string;
  payload_sha256: string | null;
  status: ProcessingStatus;
  last_error: string | null;
  attempts: number;
  applied_entity_type: string | null;
  applied_entity_id: string | null;
}

interface RunRow {
  id: string;
  source_id: string;
  mode: ImportRunMode;
  status: ImportRunStatus;
  started_at_utc: string;
  completed_at_utc: string | null;
  files_scanned: number;
  events_read: number;
  events_applied: number;
  events_duplicate: number;
  events_rejected: number;
  events_failed: number;
  events_skipped: number;
  error: string | null;
  details_json: string | null;
}

interface QueueFileRow {
  id: string;
  source_id: string;
  file_name: string;
  size_bytes: number;
  last_offset: number;
  file_identity: string | null;
  processed_sha256: string | null;
  producer_id: string | null;
  first_seen_at_utc: string;
  last_read_at_utc: string | null;
  status: 'pending' | 'processed' | 'error';
  error: string | null;
}

interface SequenceDiagnosticRow {
  id: string;
  source_id: string;
  producer_id: string;
  kind: SequenceDiagnosticKind;
  expected_sequence: number | null;
  actual_sequence: number;
  missing_count: number;
  event_row_id: string | null;
  detected_at_utc: string;
}

interface DealRow {
  id: string;
  position_id: string | null;
  execution_id: string | null;
  external_deal_id: string;
  external_order_id: string | null;
  external_position_id: string | null;
  side: ExecutionSide;
  entry_type: DealEntryType | null;
  quantity_micros: number;
  price_micros: number;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  realized_pnl_micros: number | null;
  occurred_at_utc: string;
  source_revision: number;
}

export interface ImportedPositionRow {
  id: string;
  setup_id: string;
  account_id: string | null;
  instrument_id: string;
  external_position_id: string;
  side: PositionSide;
  trading_date: string;
  opened_at_utc: string | null;
  closed_at_utc: string | null;
  quantity_opened_micros: number;
  quantity_closed_micros: number;
  average_entry_price_micros: number | null;
  average_exit_price_micros: number | null;
  initial_stop_price_micros: number | null;
  final_stop_price_micros: number | null;
  initial_risk_micros: number | null;
  gross_pnl_micros: number | null;
  commission_micros: number | null;
  fee_micros: number | null;
  swap_micros: number | null;
  net_pnl_micros: number | null;
  currency: string;
  status: PositionStatus;
  source_revision: number;
  instrument_currency: string;
  instrument_asset_class: AssetClass;
  instrument_quantity_unit: string;
}

export interface InsertEventInput {
  eventId: string;
  eventType: IntegrationEventType;
  schemaVersion: string;
  sourceVersion: string | null;
  externalId: string | null;
  occurredAtUtc: string;
  idempotencyKey: string;
  rawPayloadJson: string;
  broker: string;
  server: string;
  accountAlias: string;
  accountFingerprint: string | null;
  symbol: string;
  assetClass: AssetClass;
  revision: number;
  supersedesEventId: string | null;
  producerId: string | null;
  producerSequence: number | null;
}

export type InsertEventResult =
  | {
      status: 'inserted';
      id: string;
      sequenceDiagnostics: IntegrationSequenceDiagnosticRecord[];
    }
  | { status: 'duplicate'; id: string; sequenceDiagnostics: [] }
  | { status: 'conflict'; id: string; sequenceDiagnostics: [] };

export interface UpsertDealInput {
  sourceId: string;
  accountId: string;
  positionId: string | null;
  externalDealId: string;
  externalOrderId: string | null;
  externalPositionId: string;
  side: ExecutionSide;
  entryType: DealEntryType;
  quantityMicros: number;
  priceMicros: number;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  realizedPnlMicros: number | null;
  occurredAtUtc: string;
  sourceRevision: number;
  rawPayloadJson: string;
  sourceEventId: string;
}

export type UpsertDealResult =
  | { status: 'inserted'; id: string }
  | { status: 'updated'; id: string }
  | { status: 'duplicate'; id: string }
  | { status: 'stale'; id: string }
  | { status: 'conflict'; id: string };

export interface UpsertOrderInput {
  sourceId: string;
  accountId: string;
  positionId: string;
  externalOrderId: string;
  side: ExecutionSide;
  orderType: 'market' | 'limit' | 'stop' | 'stop_limit' | 'other';
  quantityMicros: number;
  limitPriceMicros: number | null;
  stopPriceMicros: number | null;
  status:
    'pending' | 'submitted' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | 'unknown';
  sourceState: string;
  submittedAtUtc: string | null;
  sourceRevision: number;
  sourceEventId: string;
}

function sourceFromRow(row: SourceRow): IntegrationSourceRecord {
  return {
    id: row.id,
    sourceType: row.source_type,
    displayName: row.display_name,
    platform: row.platform,
    status: row.status,
    isEnabled: row.is_enabled === 1,
    outboxPath: row.outbox_path,
    accountId: row.account_id,
    accountFingerprint: row.account_fingerprint,
    lastSeenAtUtc: row.last_seen_at_utc,
    lastEventAtUtc: row.last_event_at_utc,
    lastImportAtUtc: row.last_import_at_utc,
    lastError: row.last_error,
    consecutiveFailures: row.consecutive_failures,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

function accountMapFromRow(row: AccountMapRow): IntegrationAccountMappingRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    broker: row.broker,
    server: row.server,
    accountAlias: row.account_alias,
    accountFingerprint: row.account_fingerprint,
    accountId: row.account_id,
    createdAtUtc: row.created_at_utc,
  };
}

function instrumentMapFromRow(row: InstrumentMapRow): IntegrationInstrumentMappingRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    broker: row.broker,
    server: row.server,
    rawSymbol: row.raw_symbol,
    assetClass: row.asset_class,
    instrumentId: row.instrument_id,
    createdAtUtc: row.created_at_utc,
  };
}

function eventFromRow(row: EventRow): IntegrationEventRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    eventType: row.event_type,
    schemaVersion: row.schema_version,
    revision: row.revision,
    sourceVersion: row.source_version,
    broker: row.broker,
    server: row.server,
    accountAlias: row.account_alias,
    accountFingerprint: row.account_fingerprint,
    symbol: row.symbol,
    assetClass: row.asset_class,
    externalId: row.external_id,
    occurredAtUtc: row.occurred_at_utc,
    receivedAtUtc: row.received_at_utc,
    idempotencyKey: row.idempotency_key,
    payloadSha256: row.payload_sha256,
    processingStatus: row.status,
    processingError: row.last_error,
    attempts: row.attempts,
    appliedEntityType: row.applied_entity_type,
    appliedEntityId: row.applied_entity_id,
  };
}

function runFromRow(row: RunRow): IntegrationImportRunRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    mode: row.mode,
    status: row.status,
    startedAtUtc: row.started_at_utc,
    completedAtUtc: row.completed_at_utc,
    filesScanned: row.files_scanned,
    eventsRead: row.events_read,
    eventsApplied: row.events_applied,
    eventsDuplicate: row.events_duplicate,
    eventsRejected: row.events_rejected,
    eventsFailed: row.events_failed,
    eventsSkipped: row.events_skipped,
    error: row.error,
    details: row.details_json ? (JSON.parse(row.details_json) as Record<string, unknown>) : null,
  };
}

function queueFileFromRow(row: QueueFileRow): IntegrationQueueFileRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    lastOffset: row.last_offset,
    fileIdentity: row.file_identity,
    producerId: row.producer_id,
    firstSeenAtUtc: row.first_seen_at_utc,
    lastReadAtUtc: row.last_read_at_utc,
    status: row.status,
    error: row.error,
  };
}

function sequenceDiagnosticFromRow(
  row: SequenceDiagnosticRow,
): IntegrationSequenceDiagnosticRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    producerId: row.producer_id,
    kind: row.kind,
    expectedSequence: row.expected_sequence,
    actualSequence: row.actual_sequence,
    missingCount: row.missing_count,
    eventRowId: row.event_row_id,
    detectedAtUtc: row.detected_at_utc,
  };
}

export class IntegrationSourceBindingConflictError extends Error {
  readonly code = 'INTEGRATION_SOURCE_BINDING_CONFLICT';

  constructor(message: string) {
    super(message);
    this.name = 'IntegrationSourceBindingConflictError';
  }
}

export class IntegrationIdentityConflictError extends Error {
  readonly code = 'ACCOUNT_IDENTITY_CONFLICT';

  constructor(
    readonly entity: string,
    readonly externalId: string,
  ) {
    super(`External ${entity} ${externalId} is already bound to a different journal account.`);
    this.name = 'IntegrationIdentityConflictError';
  }
}

function dealFactFromRow(row: DealRow): DealFact {
  return {
    dealId: row.external_deal_id,
    entry: row.entry_type ?? 'unknown',
    side: row.side,
    quantityMicros: row.quantity_micros,
    priceMicros: row.price_micros,
    profitMicros: row.realized_pnl_micros,
    commissionMicros: row.commission_micros,
    feeMicros: row.fee_micros,
    swapMicros: row.swap_micros,
    occurredAtUtc: row.occurred_at_utc,
    revision: row.source_revision,
  };
}

export class IntegrationRepository {
  constructor(private readonly db: JournalDatabase) {}

  private sourceById(id: string): IntegrationSourceRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_type, display_name, platform, status, is_enabled, outbox_path,
                account_id, account_fingerprint, last_seen_at_utc, last_event_at_utc,
                last_import_at_utc, last_error, consecutive_failures, created_at_utc,
                updated_at_utc
         FROM integration_sources WHERE id = ? AND deleted_at_utc IS NULL`,
      )
      .get(id) as SourceRow | undefined;
    return row ? sourceFromRow(row) : null;
  }

  /**
   * Returns the legacy unassigned source. Account-bound sources are configured separately so
   * the single-source ingestion path stays available for an existing installation.
   */
  ensureSource(): IntegrationSourceRecord {
    const existing = this.db
      .prepare(
        `SELECT id, source_type, display_name, platform, status, is_enabled, outbox_path,
                account_id, account_fingerprint, last_seen_at_utc, last_event_at_utc,
                last_import_at_utc, last_error, consecutive_failures, created_at_utc,
                updated_at_utc
         FROM integration_sources
         WHERE source_type = 'mt5_riskpilot' AND account_id IS NULL AND deleted_at_utc IS NULL
         ORDER BY created_at_utc LIMIT 1`,
      )
      .get() as SourceRow | undefined;
    if (existing) return sourceFromRow(existing);
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO integration_sources
          (id, source_type, display_name, platform, status, is_enabled, outbox_path)
         VALUES (?, 'mt5_riskpilot', ?, ?, 'disabled', 0, NULL)`,
      )
      .run(id, SOURCE_DISPLAY_NAME, SOURCE_PLATFORM);
    return this.sourceById(id)!;
  }

  getSource(id: string): IntegrationSourceRecord | null {
    return this.sourceById(id);
  }

  listSources(): IntegrationSourceRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_type, display_name, platform, status, is_enabled, outbox_path,
                account_id, account_fingerprint, last_seen_at_utc, last_event_at_utc,
                last_import_at_utc, last_error, consecutive_failures, created_at_utc,
                updated_at_utc
         FROM integration_sources
         WHERE source_type = 'mt5_riskpilot' AND deleted_at_utc IS NULL
         ORDER BY account_id IS NULL, created_at_utc`,
      )
      .all() as SourceRow[];
    return rows.map(sourceFromRow);
  }

  findSourceByAccountId(accountId: string): IntegrationSourceRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_type, display_name, platform, status, is_enabled, outbox_path,
                account_id, account_fingerprint, last_seen_at_utc, last_event_at_utc,
                last_import_at_utc, last_error, consecutive_failures, created_at_utc,
                updated_at_utc
         FROM integration_sources
         WHERE source_type = 'mt5_riskpilot' AND account_id = ? AND deleted_at_utc IS NULL`,
      )
      .get(accountId) as SourceRow | undefined;
    return row ? sourceFromRow(row) : null;
  }

  findSourceByFingerprint(accountFingerprint: string): IntegrationSourceRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_type, display_name, platform, status, is_enabled, outbox_path,
                account_id, account_fingerprint, last_seen_at_utc, last_event_at_utc,
                last_import_at_utc, last_error, consecutive_failures, created_at_utc,
                updated_at_utc
         FROM integration_sources
         WHERE source_type = 'mt5_riskpilot' AND account_fingerprint = ?
           AND deleted_at_utc IS NULL`,
      )
      .get(accountFingerprint) as SourceRow | undefined;
    return row ? sourceFromRow(row) : null;
  }

  findSourceByOutboxPath(outboxPath: string, excludeSourceId?: string): IntegrationSourceRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_type, display_name, platform, status, is_enabled, outbox_path,
                account_id, account_fingerprint, last_seen_at_utc, last_event_at_utc,
                last_import_at_utc, last_error, consecutive_failures, created_at_utc,
                updated_at_utc
         FROM integration_sources
         WHERE source_type = 'mt5_riskpilot' AND outbox_path = ?
           AND deleted_at_utc IS NULL AND (? IS NULL OR id <> ?)`,
      )
      .get(outboxPath, excludeSourceId ?? null, excludeSourceId ?? null) as
      | SourceRow
      | undefined;
    return row ? sourceFromRow(row) : null;
  }

  /**
   * Creates or updates the one source owned by an account. The fingerprint is the stable
   * binding; the caller has already proven it resolves to this account.
   */
  ensureAccountSource(input: {
    accountId: string;
    accountFingerprint: string;
    displayName: string;
  }): IntegrationSourceRecord {
    const byAccount = this.findSourceByAccountId(input.accountId);
    const byFingerprint = this.findSourceByFingerprint(input.accountFingerprint);
    if (byFingerprint && byFingerprint.accountId !== input.accountId) {
      throw new IntegrationSourceBindingConflictError(
        'The account fingerprint is already bound to a different source.',
      );
    }
    if (byAccount) {
      if (byAccount.accountFingerprint !== input.accountFingerprint) {
        this.db
          .prepare(
            `UPDATE integration_sources SET account_fingerprint = ?,
               updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
             WHERE id = ?`,
          )
          .run(input.accountFingerprint, byAccount.id);
      }
      return this.sourceById(byAccount.id)!;
    }
    if (byFingerprint) {
      return byFingerprint;
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO integration_sources
          (id, source_type, display_name, platform, status, is_enabled, outbox_path,
           account_id, account_fingerprint)
         VALUES (?, 'mt5_riskpilot', ?, ?, 'disabled', 0, NULL, ?, ?)`,
      )
      .run(id, input.displayName, SOURCE_PLATFORM, input.accountId, input.accountFingerprint);
    return this.sourceById(id)!;
  }

  updateSourceConfig(
    id: string,
    input: { outboxPath: string | null; isEnabled: boolean; status: IntegrationStatus },
  ): void {
    this.db
      .prepare(
        `UPDATE integration_sources
         SET outbox_path = ?, is_enabled = ?, status = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(input.outboxPath, input.isEnabled ? 1 : 0, input.status, id);
  }

  updateSourceHealth(
    id: string,
    input: {
      status: IntegrationStatus;
      lastSeenAtUtc?: string | null;
      lastEventAtUtc?: string | null;
      lastImportAtUtc?: string | null;
      lastError?: string | null;
      consecutiveFailures?: number;
    },
  ): void {
    const current = this.getSource(id);
    if (!current) return;
    this.db
      .prepare(
        `UPDATE integration_sources
         SET status = ?, last_seen_at_utc = ?, last_event_at_utc = ?, last_import_at_utc = ?,
             last_error = ?, consecutive_failures = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(
        input.status,
        input.lastSeenAtUtc === undefined ? current.lastSeenAtUtc : input.lastSeenAtUtc,
        input.lastEventAtUtc === undefined ? current.lastEventAtUtc : input.lastEventAtUtc,
        input.lastImportAtUtc === undefined ? current.lastImportAtUtc : input.lastImportAtUtc,
        input.lastError === undefined ? current.lastError : input.lastError,
        input.consecutiveFailures === undefined
          ? current.consecutiveFailures
          : input.consecutiveFailures,
        id,
      );
  }

  listAccountMappings(sourceId: string): IntegrationAccountMappingRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, broker, server, account_alias, account_fingerprint, account_id,
                created_at_utc
         FROM integration_account_maps WHERE source_id = ?
         ORDER BY account_alias COLLATE NOCASE, account_fingerprint`,
      )
      .all(sourceId) as AccountMapRow[];
    return rows.map(accountMapFromRow);
  }

  findAccountMapping(
    sourceId: string,
    broker: string,
    server: string,
    accountAlias: string,
  ): IntegrationAccountMappingRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_id, broker, server, account_alias, account_fingerprint, account_id,
                created_at_utc
         FROM integration_account_maps
         WHERE source_id = ? AND broker = ? AND server = ? AND account_alias = ?`,
      )
      .get(sourceId, broker, server, accountAlias) as AccountMapRow | undefined;
    return row ? accountMapFromRow(row) : null;
  }

  findAccountMappingsByFingerprint(
    sourceId: string,
    accountFingerprint: string,
  ): IntegrationAccountMappingRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, broker, server, account_alias, account_fingerprint, account_id,
                created_at_utc
         FROM integration_account_maps
         WHERE source_id = ? AND account_fingerprint = ?
         ORDER BY created_at_utc`,
      )
      .all(sourceId, accountFingerprint) as AccountMapRow[];
    return rows.map(accountMapFromRow);
  }

  findAccountMappingsByAlias(
    sourceId: string,
    accountAlias: string,
  ): IntegrationAccountMappingRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, broker, server, account_alias, account_fingerprint, account_id,
                created_at_utc
         FROM integration_account_maps
         WHERE source_id = ? AND account_alias = ?
         ORDER BY created_at_utc`,
      )
      .all(sourceId, accountAlias) as AccountMapRow[];
    return rows.map(accountMapFromRow);
  }

  /**
   * Returns the distinct fingerprints mapped to one journal account across every source.
   * Used to establish the expected account identity before an account database is created.
   */
  findAccountFingerprintsByAccountId(accountId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT account_fingerprint FROM integration_account_maps
         WHERE account_id = ? AND account_fingerprint IS NOT NULL
         ORDER BY account_fingerprint`,
      )
      .all(accountId) as { account_fingerprint: string }[];
    return rows.map((row) => row.account_fingerprint);
  }

  upsertAccountMapping(
    sourceId: string,
    input: {
      broker: string;
      server: string;
      accountAlias: string;
      accountFingerprint?: string | null;
      accountId: string;
    },
  ): IntegrationAccountMappingRecord {
    const accountFingerprint = input.accountFingerprint ?? null;
    const byFingerprint = accountFingerprint
      ? (this.findAccountMappingsByFingerprint(sourceId, accountFingerprint)[0] ?? null)
      : null;
    const byAlias = this.findAccountMapping(
      sourceId,
      input.broker,
      input.server,
      input.accountAlias,
    );
    const existing = byFingerprint ?? byAlias;
    if (existing) {
      const nextFingerprint = accountFingerprint ?? existing.accountFingerprint;
      this.db
        .prepare(
          `UPDATE integration_account_maps
           SET broker = ?, server = ?, account_alias = ?, account_fingerprint = ?, account_id = ?,
               updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(
          input.broker,
          input.server,
          input.accountAlias,
          nextFingerprint,
          input.accountId,
          existing.id,
        );
      return this.findAccountMapping(sourceId, input.broker, input.server, input.accountAlias)!;
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO integration_account_maps
          (id, source_id, broker, server, account_alias, account_fingerprint, account_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        sourceId,
        input.broker,
        input.server,
        input.accountAlias,
        accountFingerprint,
        input.accountId,
      );
    return this.findAccountMapping(sourceId, input.broker, input.server, input.accountAlias)!;
  }

  removeAccountMapping(sourceId: string, id: string): void {
    this.db
      .prepare('DELETE FROM integration_account_maps WHERE id = ? AND source_id = ?')
      .run(id, sourceId);
  }

  listInstrumentMappings(sourceId: string): IntegrationInstrumentMappingRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, broker, server, raw_symbol, asset_class, instrument_id,
                created_at_utc
         FROM integration_instrument_maps WHERE source_id = ?
         ORDER BY broker COLLATE NOCASE, server COLLATE NOCASE, raw_symbol COLLATE NOCASE`,
      )
      .all(sourceId) as InstrumentMapRow[];
    return rows.map(instrumentMapFromRow);
  }

  findInstrumentMapping(
    sourceId: string,
    broker: string,
    server: string,
    rawSymbol: string,
  ): IntegrationInstrumentMappingRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_id, broker, server, raw_symbol, asset_class, instrument_id,
                created_at_utc
         FROM integration_instrument_maps
         WHERE source_id = ? AND broker = ? AND server = ? AND raw_symbol = ?`,
      )
      .get(sourceId, broker, server, rawSymbol) as InstrumentMapRow | undefined;
    return row ? instrumentMapFromRow(row) : null;
  }

  /**
   * Instrument identity is broker + server + symbol, independent of which per-account
   * source row happened to be configured first. Returns every matching row so an ambiguous
   * multi-source result is never silently collapsed.
   */
  findInstrumentMappingsAnySource(
    broker: string,
    server: string,
    rawSymbol: string,
  ): IntegrationInstrumentMappingRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, broker, server, raw_symbol, asset_class, instrument_id,
                created_at_utc
         FROM integration_instrument_maps
         WHERE broker = ? AND server = ? AND raw_symbol = ?
         ORDER BY created_at_utc, id`,
      )
      .all(broker, server, rawSymbol) as InstrumentMapRow[];
    return rows.map(instrumentMapFromRow);
  }

  upsertInstrumentMapping(
    sourceId: string,
    input: {
      broker: string;
      server: string;
      rawSymbol: string;
      assetClass: AssetClass;
      instrumentId: string;
    },
  ): IntegrationInstrumentMappingRecord {
    const existing = this.findInstrumentMapping(
      sourceId,
      input.broker,
      input.server,
      input.rawSymbol,
    );
    if (existing) {
      this.db
        .prepare(
          `UPDATE integration_instrument_maps SET asset_class = ?, instrument_id = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        )
        .run(input.assetClass, input.instrumentId, existing.id);
      return this.findInstrumentMapping(sourceId, input.broker, input.server, input.rawSymbol)!;
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO integration_instrument_maps
          (id, source_id, broker, server, raw_symbol, asset_class, instrument_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        sourceId,
        input.broker,
        input.server,
        input.rawSymbol,
        input.assetClass,
        input.instrumentId,
      );
    return this.findInstrumentMapping(sourceId, input.broker, input.server, input.rawSymbol)!;
  }

  removeInstrumentMapping(sourceId: string, id: string): void {
    this.db
      .prepare('DELETE FROM integration_instrument_maps WHERE id = ? AND source_id = ?')
      .run(id, sourceId);
  }

  insertEvent(sourceId: string, input: InsertEventInput): InsertEventResult {
    const sha256 = createHash('sha256').update(input.rawPayloadJson, 'utf8').digest('hex');
    const existing = this.db
      .prepare(
        `SELECT id, payload_sha256 FROM ea_events
         WHERE event_id = ? OR idempotency_key = ?`,
      )
      .get(input.eventId, input.idempotencyKey) as
      { id: string; payload_sha256: string | null } | undefined;
    if (existing) {
      return {
        status: existing.payload_sha256 === sha256 ? 'duplicate' : 'conflict',
        id: existing.id,
        sequenceDiagnostics: [],
      };
    }
    const id = uuidv7();
    const receivedAtUtc = new Date().toISOString();
    let sequenceDiagnostics: IntegrationSequenceDiagnosticRecord[] = [];
    const transaction = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO ea_events
            (id, event_id, source_id, event_type, schema_version, external_id, occurred_at_utc,
             received_at_utc, idempotency_key, raw_payload_json, payload_sha256, source_version,
             broker, server, account_alias, account_fingerprint, symbol, asset_class, revision,
             supersedes_event_id, producer_id, producer_sequence)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.eventId,
          sourceId,
          input.eventType,
          input.schemaVersion,
          input.externalId,
          input.occurredAtUtc,
          receivedAtUtc,
          input.idempotencyKey,
          input.rawPayloadJson,
          sha256,
          input.sourceVersion,
          input.broker,
          input.server,
          input.accountAlias,
          input.accountFingerprint,
          input.symbol,
          input.assetClass,
          input.revision,
          input.supersedesEventId,
          input.producerId,
          input.producerSequence,
        );
      this.db
        .prepare(
          `INSERT INTO ea_event_processing (event_id, status, attempts)
           VALUES (?, 'received', 0)`,
        )
        .run(id);
      sequenceDiagnostics = this.recordProducerSequence(
        sourceId,
        id,
        input.producerId,
        input.producerSequence,
      );
    });
    transaction();
    return { status: 'inserted', id, sequenceDiagnostics };
  }

  /**
   * Records a producer sequence observation in the same transaction as the event insert, so a
   * crash cannot lose a gap diagnostic while keeping the event. A gap or regression never
   * blocks the event; it is only surfaced for a missing-event or re-export check.
   */
  private recordProducerSequence(
    sourceId: string,
    eventRowId: string,
    producerId: string | null,
    sequence: number | null,
  ): IntegrationSequenceDiagnosticRecord[] {
    if (producerId === null || sequence === null) return [];
    const state = this.db
      .prepare(
        `SELECT last_sequence FROM integration_producer_state
         WHERE source_id = ? AND producer_id = ?`,
      )
      .get(sourceId, producerId) as { last_sequence: number } | undefined;
    if (!state) {
      this.db
        .prepare(
          `INSERT INTO integration_producer_state (source_id, producer_id, last_sequence)
           VALUES (?, ?, ?)`,
        )
        .run(sourceId, producerId, sequence);
      return [];
    }
    const expected = state.last_sequence + 1;
    let kind: SequenceDiagnosticKind | null = null;
    let missingCount = 0;
    if (sequence > expected) {
      kind = 'gap';
      missingCount = sequence - expected;
    } else if (sequence < state.last_sequence) {
      kind = 'regression';
    } else if (sequence === state.last_sequence) {
      kind = 'duplicate';
    }
    this.db
      .prepare(
        `UPDATE integration_producer_state
         SET last_sequence = MAX(last_sequence, ?),
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE source_id = ? AND producer_id = ?`,
      )
      .run(sequence, sourceId, producerId);
    if (!kind) return [];
    const diagnosticId = uuidv7();
    this.db
      .prepare(
        `INSERT INTO integration_sequence_diagnostics
          (id, source_id, producer_id, kind, expected_sequence, actual_sequence, missing_count,
           event_row_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(diagnosticId, sourceId, producerId, kind, expected, sequence, missingCount, eventRowId);
    const row = this.db
      .prepare(
        `SELECT id, source_id, producer_id, kind, expected_sequence, actual_sequence,
                missing_count, event_row_id, detected_at_utc
         FROM integration_sequence_diagnostics WHERE id = ?`,
      )
      .get(diagnosticId) as SequenceDiagnosticRow;
    return [sequenceDiagnosticFromRow(row)];
  }

  listSequenceDiagnostics(sourceId: string, limit = 20): IntegrationSequenceDiagnosticRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, producer_id, kind, expected_sequence, actual_sequence,
                missing_count, event_row_id, detected_at_utc
         FROM integration_sequence_diagnostics
         WHERE source_id = ?
         ORDER BY detected_at_utc DESC, rowid DESC
         LIMIT ?`,
      )
      .all(sourceId, limit) as SequenceDiagnosticRow[];
    return rows.map(sequenceDiagnosticFromRow);
  }

  countSequenceDiagnostics(sourceId: string, kind?: SequenceDiagnosticKind): number {
    const row = kind
      ? (this.db
          .prepare(
            `SELECT COUNT(*) AS count FROM integration_sequence_diagnostics
             WHERE source_id = ? AND kind = ?`,
          )
          .get(sourceId, kind) as { count: number })
      : (this.db
          .prepare(
            'SELECT COUNT(*) AS count FROM integration_sequence_diagnostics WHERE source_id = ?',
          )
          .get(sourceId) as { count: number });
    return row.count;
  }

  updateProcessing(
    eventRowId: string,
    input: {
      status: ProcessingStatus;
      error?: string | null;
      result?: unknown;
      appliedEntityType?: string | null;
      appliedEntityId?: string | null;
      incrementAttempts?: boolean;
    },
  ): void {
    const existing = this.db
      .prepare('SELECT attempts FROM ea_event_processing WHERE event_id = ?')
      .get(eventRowId) as { attempts: number } | undefined;
    const attempts = (existing?.attempts ?? 0) + (input.incrementAttempts ? 1 : 0);
    this.db
      .prepare(
        `UPDATE ea_event_processing
         SET status = ?, last_error = ?, result_json = ?, applied_entity_type = ?,
             applied_entity_id = ?, attempts = ?, processed_at_utc = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE event_id = ?`,
      )
      .run(
        input.status,
        input.error ?? null,
        input.result === undefined ? null : JSON.stringify(input.result),
        input.appliedEntityType ?? null,
        input.appliedEntityId ?? null,
        attempts,
        input.status === 'received' || input.status === 'validated'
          ? null
          : new Date().toISOString(),
        eventRowId,
      );
  }

  assignEventAccount(eventRowId: string, accountId: string, externalId: string | null): void {
    const existing = this.db
      .prepare('SELECT account_id FROM ea_events WHERE id = ?')
      .get(eventRowId) as { account_id: string | null } | undefined;
    if (!existing) return;
    if (existing.account_id !== null && existing.account_id !== accountId) {
      throw new IntegrationIdentityConflictError('event', externalId ?? eventRowId);
    }
    if (existing.account_id === null) {
      this.db.prepare('UPDATE ea_events SET account_id = ? WHERE id = ?').run(accountId, eventRowId);
    }
  }

  getEventRow(eventRowId: string): {
    id: string;
    eventId: string;
    eventType: IntegrationEventType;
    schemaVersion: string;
    revision: number;
    rawPayloadJson: string;
    occurredAtUtc: string;
    status: ProcessingStatus;
  } | null {
    const row = this.db
      .prepare(
        `SELECT e.id, e.event_id, e.event_type, e.schema_version, e.revision,
                e.raw_payload_json, e.occurred_at_utc, p.status
         FROM ea_events e
         JOIN ea_event_processing p ON p.event_id = e.id
         WHERE e.id = ?`,
      )
      .get(eventRowId) as
      | {
          id: string;
          event_id: string;
          event_type: IntegrationEventType;
          schema_version: string;
          revision: number;
          raw_payload_json: string;
          occurred_at_utc: string;
          status: ProcessingStatus;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      eventId: row.event_id,
      eventType: row.event_type,
      schemaVersion: row.schema_version,
      revision: row.revision,
      rawPayloadJson: row.raw_payload_json,
      occurredAtUtc: row.occurred_at_utc,
      status: row.status,
    };
  }

  latestPositionSnapshot(
    sourceId: string,
    accountId: string,
    externalPositionId: string,
  ): { occurredAtUtc: string; rawPayloadJson: string } | null {
    const row = this.db
      .prepare(
        `SELECT occurred_at_utc, raw_payload_json
         FROM ea_events
         WHERE source_id = ? AND account_id = ? AND external_id = ?
           AND event_type LIKE 'position.%'
         ORDER BY occurred_at_utc DESC, revision DESC, received_at_utc DESC
         LIMIT 1`,
      )
      .get(sourceId, accountId, externalPositionId) as
      { occurred_at_utc: string; raw_payload_json: string } | undefined;
    return row
      ? { occurredAtUtc: row.occurred_at_utc, rawPayloadJson: row.raw_payload_json }
      : null;
  }

  listEvents(
    sourceId: string,
    limit: number,
    status?: ProcessingStatus | 'all',
  ): IntegrationEventRecord[] {
    const where = ['e.source_id = ?'];
    const params: unknown[] = [sourceId];
    if (status && status !== 'all') {
      where.push('p.status = ?');
      params.push(status);
    }
    const rows = this.db
      .prepare(
        `SELECT e.id, e.event_id, e.event_type, e.schema_version, e.revision, e.source_version,
                e.broker, e.server, e.account_alias, e.account_fingerprint, e.symbol,
                e.asset_class, e.external_id, e.occurred_at_utc, e.received_at_utc,
                e.idempotency_key, e.payload_sha256, p.status, p.last_error, p.attempts,
                p.applied_entity_type, p.applied_entity_id
         FROM ea_events e
         JOIN ea_event_processing p ON p.event_id = e.id
         WHERE ${where.join(' AND ')}
         ORDER BY e.received_at_utc DESC, e.id DESC
         LIMIT ?`,
      )
      .all(...params, limit) as EventRow[];
    return rows.map(eventFromRow);
  }

  eventCounts(sourceId: string): Record<ProcessingStatus, number> {
    const counts: Record<ProcessingStatus, number> = {
      received: 0,
      validated: 0,
      applied: 0,
      reconciled: 0,
      rejected: 0,
      duplicate: 0,
      failed: 0,
    };
    const rows = this.db
      .prepare(
        `SELECT p.status, COUNT(*) AS count
         FROM ea_event_processing p
         JOIN ea_events e ON e.id = p.event_id
         WHERE e.source_id = ?
         GROUP BY p.status`,
      )
      .all(sourceId) as Array<{ status: ProcessingStatus; count: number }>;
    for (const row of rows) counts[row.status] = row.count;
    return counts;
  }

  totalEvents(sourceId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM ea_events WHERE source_id = ?')
      .get(sourceId) as { count: number };
    return row.count;
  }

  listRejectedEventIds(sourceId: string, limit = 200): string[] {
    const rows = this.db
      .prepare(
        `SELECT e.id
         FROM ea_events e
         JOIN ea_event_processing p ON p.event_id = e.id
         WHERE e.source_id = ? AND p.status IN ('rejected','failed')
         ORDER BY e.received_at_utc, e.id
         LIMIT ?`,
      )
      .all(sourceId, limit) as Array<{ id: string }>;
    return rows.map((row) => row.id);
  }

  listUnmappedAccounts(sourceId: string): Array<{
    broker: string;
    server: string;
    accountAlias: string;
    accountFingerprint: string | null;
    count: number;
  }> {
    const rows = this.db
      .prepare(
        `SELECT e.broker, e.server, e.account_alias, e.account_fingerprint, COUNT(*) AS count
         FROM ea_events e
         LEFT JOIN integration_account_maps m
           ON m.source_id = e.source_id
          AND (
            (e.account_fingerprint IS NOT NULL AND m.account_fingerprint = e.account_fingerprint)
            OR (e.account_fingerprint IS NULL AND m.account_alias = e.account_alias)
          )
         WHERE e.source_id = ? AND e.broker IS NOT NULL AND e.server IS NOT NULL
           AND e.account_alias IS NOT NULL AND m.id IS NULL
         GROUP BY e.broker, e.server, e.account_alias, e.account_fingerprint
         ORDER BY e.account_alias COLLATE NOCASE, e.account_fingerprint`,
      )
      .all(sourceId) as Array<{
      broker: string;
      server: string;
      account_alias: string;
      account_fingerprint: string | null;
      count: number;
    }>;
    return rows.map((row) => ({
      broker: row.broker,
      server: row.server,
      accountAlias: row.account_alias,
      accountFingerprint: row.account_fingerprint,
      count: row.count,
    }));
  }

  listUnmappedInstruments(
    sourceId: string,
  ): Array<{ broker: string; server: string; symbol: string; assetClass: string; count: number }> {
    const rows = this.db
      .prepare(
        `SELECT e.broker, e.server, e.symbol, e.asset_class, COUNT(*) AS count
         FROM ea_events e
         LEFT JOIN integration_instrument_maps m
           ON m.source_id = e.source_id AND m.broker = e.broker
          AND m.server = e.server AND m.raw_symbol = e.symbol
         WHERE e.source_id = ? AND e.symbol IS NOT NULL
           AND e.broker IS NOT NULL AND e.server IS NOT NULL AND m.id IS NULL
         GROUP BY e.broker, e.server, e.symbol, e.asset_class
         ORDER BY e.broker COLLATE NOCASE, e.server COLLATE NOCASE, e.symbol COLLATE NOCASE`,
      )
      .all(sourceId) as Array<{
      broker: string;
      server: string;
      symbol: string;
      asset_class: string;
      count: number;
    }>;
    return rows.map((row) => ({
      broker: row.broker,
      server: row.server,
      symbol: row.symbol,
      assetClass: row.asset_class,
      count: row.count,
    }));
  }

  getQueueFiles(sourceId: string): IntegrationQueueFileRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, file_name, size_bytes, last_offset, file_identity,
                processed_sha256, producer_id, first_seen_at_utc, last_read_at_utc, status, error
         FROM integration_outbox_files WHERE source_id = ? ORDER BY file_name`,
      )
      .all(sourceId) as QueueFileRow[];
    return rows.map(queueFileFromRow);
  }

  getQueueFile(sourceId: string, fileName: string): IntegrationQueueFileRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_id, file_name, size_bytes, last_offset, file_identity,
                processed_sha256, producer_id, first_seen_at_utc, last_read_at_utc, status, error
         FROM integration_outbox_files WHERE source_id = ? AND file_name = ?`,
      )
      .get(sourceId, fileName) as QueueFileRow | undefined;
    return row ? queueFileFromRow(row) : null;
  }

  /** Internal read that also exposes the consumed-prefix digest used for rewrite detection. */
  getQueueFileState(
    sourceId: string,
    fileName: string,
  ): (IntegrationQueueFileRecord & { processedSha256: string | null }) | null {
    const row = this.db
      .prepare(
        `SELECT id, source_id, file_name, size_bytes, last_offset, file_identity,
                processed_sha256, producer_id, first_seen_at_utc, last_read_at_utc, status, error
         FROM integration_outbox_files WHERE source_id = ? AND file_name = ?`,
      )
      .get(sourceId, fileName) as QueueFileRow | undefined;
    return row ? { ...queueFileFromRow(row), processedSha256: row.processed_sha256 } : null;
  }

  upsertQueueFile(
    sourceId: string,
    input: {
      fileName: string;
      sizeBytes: number;
      lastOffset: number;
      fileIdentity: string | null;
      processedSha256: string | null;
      producerId: string | null;
      status: 'pending' | 'processed' | 'error';
      error?: string | null;
    },
  ): void {
    const existing = this.getQueueFile(sourceId, input.fileName);
    if (existing) {
      this.db
        .prepare(
          `UPDATE integration_outbox_files
           SET size_bytes = ?, last_offset = ?, file_identity = ?, processed_sha256 = ?,
               producer_id = ?, status = ?, error = ?, last_read_at_utc = ?,
               updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(
          input.sizeBytes,
          input.lastOffset,
          input.fileIdentity,
          input.processedSha256,
          input.producerId,
          input.status,
          input.error ?? null,
          new Date().toISOString(),
          existing.id,
        );
      return;
    }
    this.db
      .prepare(
        `INSERT INTO integration_outbox_files
          (id, source_id, file_name, size_bytes, last_offset, file_identity, processed_sha256,
           producer_id, last_read_at_utc, status, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uuidv7(),
        sourceId,
        input.fileName,
        input.sizeBytes,
        input.lastOffset,
        input.fileIdentity,
        input.processedSha256,
        input.producerId,
        new Date().toISOString(),
        input.status,
        input.error ?? null,
      );
  }

  createRun(sourceId: string, mode: ImportRunMode): IntegrationImportRunRecord {
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO integration_import_runs (id, source_id, mode, status, started_at_utc)
         VALUES (?, ?, ?, 'running', ?)`,
      )
      .run(id, sourceId, mode, new Date().toISOString());
    return this.getRun(id)!;
  }

  finishRun(
    id: string,
    input: {
      status: ImportRunStatus;
      filesScanned: number;
      eventsRead: number;
      eventsApplied: number;
      eventsDuplicate: number;
      eventsRejected: number;
      eventsFailed: number;
      eventsSkipped: number;
      error?: string | null;
      details?: unknown;
    },
  ): IntegrationImportRunRecord {
    this.db
      .prepare(
        `UPDATE integration_import_runs
         SET status = ?, completed_at_utc = ?, files_scanned = ?, events_read = ?,
             events_applied = ?, events_duplicate = ?, events_rejected = ?, events_failed = ?,
             events_skipped = ?, error = ?, details_json = ?
         WHERE id = ?`,
      )
      .run(
        input.status,
        new Date().toISOString(),
        input.filesScanned,
        input.eventsRead,
        input.eventsApplied,
        input.eventsDuplicate,
        input.eventsRejected,
        input.eventsFailed,
        input.eventsSkipped,
        input.error ?? null,
        input.details === undefined ? null : JSON.stringify(input.details),
        id,
      );
    return this.getRun(id)!;
  }

  getRun(id: string): IntegrationImportRunRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, source_id, mode, status, started_at_utc, completed_at_utc, files_scanned,
                events_read, events_applied, events_duplicate, events_rejected, events_failed,
                events_skipped, error, details_json
         FROM integration_import_runs WHERE id = ?`,
      )
      .get(id) as RunRow | undefined;
    return row ? runFromRow(row) : null;
  }

  listRuns(sourceId: string, limit = 20): IntegrationImportRunRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, source_id, mode, status, started_at_utc, completed_at_utc, files_scanned,
                events_read, events_applied, events_duplicate, events_rejected, events_failed,
                events_skipped, error, details_json
         FROM integration_import_runs WHERE source_id = ?
         ORDER BY started_at_utc DESC, id DESC LIMIT ?`,
      )
      .all(sourceId, limit) as RunRow[];
    return rows.map(runFromRow);
  }

  latestRun(sourceId: string): IntegrationImportRunRecord | null {
    return this.listRuns(sourceId, 1)[0] ?? null;
  }

  assignPositionSourceId(positionId: string, sourceId: string): void {
    this.db.prepare('UPDATE positions SET source_id = ? WHERE id = ?').run(sourceId, positionId);
  }

  findPositionByExternal(
    sourceId: string,
    accountId: string,
    externalPositionId: string,
  ): ImportedPositionRow | null {
    const row = this.db
      .prepare(
        `SELECT p.id, p.setup_id, p.account_id, p.instrument_id, p.external_position_id, p.side,
                p.trading_date, p.opened_at_utc, p.closed_at_utc, p.quantity_opened_micros,
                p.quantity_closed_micros, p.average_entry_price_micros,
                p.average_exit_price_micros, p.initial_stop_price_micros,
                p.final_stop_price_micros, p.initial_risk_micros, p.gross_pnl_micros,
                p.commission_micros, p.fee_micros, p.swap_micros, p.net_pnl_micros,
                p.currency, p.status, p.source_revision, i.currency AS instrument_currency,
                i.asset_class AS instrument_asset_class, i.quantity_unit AS instrument_quantity_unit
         FROM positions p
         JOIN instruments i ON i.id = p.instrument_id
         WHERE p.source_id = ? AND p.account_id = ? AND p.external_position_id = ?
           AND p.deleted_at_utc IS NULL
         LIMIT 1`,
      )
      .get(sourceId, accountId, externalPositionId) as ImportedPositionRow | undefined;
    if (row && row.account_id !== accountId) {
      throw new IntegrationIdentityConflictError('position', externalPositionId);
    }
    return row ?? null;
  }

  findPositionByExternalInAnyAccount(
    sourceId: string,
    externalPositionId: string,
  ): { id: string; account_id: string | null } | null {
    const row = this.db
      .prepare(
        `SELECT id, account_id FROM positions
         WHERE source_id = ? AND external_position_id = ? AND deleted_at_utc IS NULL
         LIMIT 1`,
      )
      .get(sourceId, externalPositionId) as { id: string; account_id: string | null } | undefined;
    return row ?? null;
  }

  listImportedPositions(sourceId: string): ImportedPositionRow[] {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.setup_id, p.account_id, p.instrument_id, p.external_position_id, p.side,
                p.trading_date, p.opened_at_utc, p.closed_at_utc, p.quantity_opened_micros,
                p.quantity_closed_micros, p.average_entry_price_micros,
                p.average_exit_price_micros, p.initial_stop_price_micros,
                p.final_stop_price_micros, p.initial_risk_micros, p.gross_pnl_micros,
                p.commission_micros, p.fee_micros, p.swap_micros, p.net_pnl_micros,
                p.currency, p.status, p.source_revision, i.currency AS instrument_currency,
                i.asset_class AS instrument_asset_class, i.quantity_unit AS instrument_quantity_unit
         FROM positions p
         JOIN instruments i ON i.id = p.instrument_id
         WHERE p.source_id = ? AND p.deleted_at_utc IS NULL
         ORDER BY p.opened_at_utc, p.id`,
      )
      .all(sourceId) as ImportedPositionRow[];
    return rows;
  }

  upsertDeal(input: UpsertDealInput): UpsertDealResult {
    const existing = this.db
      .prepare(
        `SELECT id, account_id, source_revision, quantity_micros, price_micros, commission_micros,
                fee_micros, swap_micros, realized_pnl_micros, occurred_at_utc, side, entry_type,
                external_order_id, external_position_id
         FROM deals WHERE source_id = ? AND account_id = ? AND external_deal_id = ?`,
      )
      .get(input.sourceId, input.accountId, input.externalDealId) as
      | {
          id: string;
          account_id: string;
          source_revision: number;
          quantity_micros: number;
          price_micros: number;
          commission_micros: number | null;
          fee_micros: number | null;
          swap_micros: number | null;
          realized_pnl_micros: number | null;
          occurred_at_utc: string;
          side: ExecutionSide;
          entry_type: DealEntryType | null;
          external_order_id: string | null;
          external_position_id: string | null;
        }
      | undefined;
    if (existing && existing.account_id !== input.accountId) {
      throw new IntegrationIdentityConflictError('deal', input.externalDealId);
    }
    if (existing) {
      if (input.sourceRevision < existing.source_revision) {
        return { status: 'stale', id: existing.id };
      }
      const same =
        existing.quantity_micros === input.quantityMicros &&
        existing.price_micros === input.priceMicros &&
        existing.commission_micros === input.commissionMicros &&
        existing.fee_micros === input.feeMicros &&
        existing.swap_micros === input.swapMicros &&
        existing.realized_pnl_micros === input.realizedPnlMicros &&
        existing.occurred_at_utc === input.occurredAtUtc &&
        existing.side === input.side &&
        existing.entry_type === input.entryType &&
        existing.external_order_id === input.externalOrderId &&
        existing.external_position_id === input.externalPositionId;
      if (input.sourceRevision === existing.source_revision) {
        return { status: same ? 'duplicate' : 'conflict', id: existing.id };
      }
      this.db
        .prepare(
          `UPDATE deals SET
             position_id = ?, external_order_id = ?, external_position_id = ?, side = ?,
             entry_type = ?, quantity_micros = ?, price_micros = ?, commission_micros = ?,
             fee_micros = ?, swap_micros = ?, realized_pnl_micros = ?, occurred_at_utc = ?,
             source_revision = ?, raw_payload_json = ?, source_event_id = ?,
             reconciliation_status = 'matched'
           WHERE id = ?`,
        )
        .run(
          input.positionId,
          input.externalOrderId,
          input.externalPositionId,
          input.side,
          input.entryType,
          input.quantityMicros,
          input.priceMicros,
          input.commissionMicros,
          input.feeMicros,
          input.swapMicros,
          input.realizedPnlMicros,
          input.occurredAtUtc,
          input.sourceRevision,
          input.rawPayloadJson,
          input.sourceEventId,
          existing.id,
        );
      return { status: 'updated', id: existing.id };
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO deals
          (id, position_id, external_deal_id, external_order_id, external_position_id, side,
           entry_type, quantity_micros, price_micros, commission_micros, fee_micros, swap_micros,
           realized_pnl_micros, occurred_at_utc, source, source_id, account_id, source_event_id,
           reconciliation_status, raw_payload_json, source_revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mt5_riskpilot', ?, ?, ?, 'matched', ?, ?)`,
      )
      .run(
        id,
        input.positionId,
        input.externalDealId,
        input.externalOrderId,
        input.externalPositionId,
        input.side,
        input.entryType,
        input.quantityMicros,
        input.priceMicros,
        input.commissionMicros,
        input.feeMicros,
        input.swapMicros,
        input.realizedPnlMicros,
        input.occurredAtUtc,
        input.sourceId,
        input.accountId,
        input.sourceEventId,
        input.rawPayloadJson,
        input.sourceRevision,
      );
    return { status: 'inserted', id };
  }

  upsertExecutionForDeal(input: UpsertDealInput): {
    status: 'inserted' | 'updated' | 'stale' | 'duplicate' | 'conflict';
    id: string;
  } {
    const existing = this.db
      .prepare(
        `SELECT id, account_id, source_revision, quantity_micros, price_micros, commission_micros,
                fee_micros, swap_micros, occurred_at_utc, side, execution_type,
                external_order_id
         FROM executions WHERE source_id = ? AND account_id = ? AND external_deal_id = ?`,
      )
      .get(input.sourceId, input.accountId, input.externalDealId) as
      | {
          id: string;
          account_id: string;
          source_revision: number;
          quantity_micros: number;
          price_micros: number;
          commission_micros: number | null;
          fee_micros: number | null;
          swap_micros: number | null;
          occurred_at_utc: string;
          side: ExecutionSide;
          execution_type: string;
          external_order_id: string | null;
        }
      | undefined;
    if (existing && existing.account_id !== input.accountId) {
      throw new IntegrationIdentityConflictError('execution', input.externalDealId);
    }
    const executionType =
      input.entryType === 'in'
        ? 'entry'
        : input.entryType === 'out' || input.entryType === 'out_by'
          ? 'partial_exit'
          : 'correction';
    if (existing) {
      if (input.sourceRevision < existing.source_revision) {
        return { status: 'stale', id: existing.id };
      }
      const same =
        existing.quantity_micros === input.quantityMicros &&
        existing.price_micros === input.priceMicros &&
        existing.commission_micros === input.commissionMicros &&
        existing.fee_micros === input.feeMicros &&
        existing.swap_micros === input.swapMicros &&
        existing.occurred_at_utc === input.occurredAtUtc &&
        existing.side === input.side &&
        existing.execution_type === executionType &&
        existing.external_order_id === input.externalOrderId;
      if (input.sourceRevision === existing.source_revision) {
        return { status: same ? 'duplicate' : 'conflict', id: existing.id };
      }
      this.db
        .prepare(
          `UPDATE executions SET
             position_id = ?, execution_type = ?, side = ?, quantity_micros = ?, price_micros = ?,
             occurred_at_utc = ?, commission_micros = ?, fee_micros = ?, swap_micros = ?,
             external_order_id = ?, source_event_id = ?, source_revision = ?
           WHERE id = ?`,
        )
        .run(
          input.positionId,
          executionType,
          input.side,
          input.quantityMicros,
          input.priceMicros,
          input.occurredAtUtc,
          input.commissionMicros,
          input.feeMicros,
          input.swapMicros,
          input.externalOrderId,
          input.sourceEventId,
          input.sourceRevision,
          existing.id,
        );
      return { status: 'updated', id: existing.id };
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO executions
          (id, position_id, external_order_id, external_deal_id, execution_type, side,
           quantity_micros, price_micros, occurred_at_utc, commission_micros, fee_micros,
           swap_micros, source, source_id, account_id, source_event_id, is_canonical,
           source_revision)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mt5_riskpilot', ?, ?, ?, 1, ?)`,
      )
      .run(
        id,
        input.positionId,
        input.externalOrderId,
        input.externalDealId,
        executionType,
        input.side,
        input.quantityMicros,
        input.priceMicros,
        input.occurredAtUtc,
        input.commissionMicros,
        input.feeMicros,
        input.swapMicros,
        input.sourceId,
        input.accountId,
        input.sourceEventId,
        input.sourceRevision,
      );
    return { status: 'inserted', id };
  }

  upsertOrder(input: UpsertOrderInput): { status: 'inserted' | 'updated'; id: string } {
    const existing = this.db
      .prepare(
        `SELECT id, account_id, source_revision FROM orders
         WHERE source_id = ? AND account_id = ? AND external_order_id = ?`,
      )
      .get(input.sourceId, input.accountId, input.externalOrderId) as
      | { id: string; account_id: string; source_revision: number }
      | undefined;
    if (existing && existing.account_id !== input.accountId) {
      throw new IntegrationIdentityConflictError('order', input.externalOrderId);
    }
    if (existing && input.sourceRevision < existing.source_revision) {
      return { status: 'updated', id: existing.id };
    }
    if (existing) {
      this.db
        .prepare(
          `UPDATE orders SET position_id = ?, side = ?, order_type = ?, quantity_micros = ?,
             limit_price_micros = ?, stop_price_micros = ?, status = ?, submitted_at_utc = ?,
             updated_at_utc = ?, source_event_id = ?, source_revision = ?, source_state = ?
           WHERE id = ?`,
        )
        .run(
          input.positionId,
          input.side,
          input.orderType,
          input.quantityMicros,
          input.limitPriceMicros,
          input.stopPriceMicros,
          input.status,
          input.submittedAtUtc,
          new Date().toISOString(),
          input.sourceEventId,
          input.sourceRevision,
          input.sourceState,
          existing.id,
        );
      return { status: 'updated', id: existing.id };
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO orders
          (id, position_id, external_order_id, side, order_type, quantity_micros,
           limit_price_micros, stop_price_micros, status, submitted_at_utc, source, source_id,
           account_id, source_event_id, source_revision, source_state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mt5_riskpilot', ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.positionId,
        input.externalOrderId,
        input.side,
        input.orderType,
        input.quantityMicros,
        input.limitPriceMicros,
        input.stopPriceMicros,
        input.status,
        input.submittedAtUtc,
        input.sourceId,
        input.accountId,
        input.sourceEventId,
        input.sourceRevision,
        input.sourceState,
      );
    return { status: 'inserted', id };
  }

  dealsForPosition(
    sourceId: string,
    accountId: string,
    externalPositionId: string,
  ): DealFact[] {
    const rows = this.db
      .prepare(
        `SELECT id, position_id, execution_id, external_deal_id, external_order_id,
                external_position_id, side, entry_type, quantity_micros, price_micros,
                commission_micros, fee_micros, swap_micros, realized_pnl_micros,
                occurred_at_utc, source_revision
         FROM deals
         WHERE source_id = ? AND account_id = ? AND external_position_id = ?
           AND deleted_at_utc IS NULL`,
      )
      .all(sourceId, accountId, externalPositionId) as DealRow[];
    return rows.map(dealFactFromRow);
  }

  updatePositionFromDerived(
    positionId: string,
    input: {
      openedAtUtc: string | null;
      closedAtUtc: string | null;
      quantityOpenedMicros: number;
      quantityClosedMicros: number;
      averageEntryPriceMicros: number | null;
      averageExitPriceMicros: number | null;
      initialStopPriceMicros: number | null;
      initialRiskMicros: number | null;
      grossPnlMicros: number | null;
      commissionMicros: number | null;
      feeMicros: number | null;
      swapMicros: number | null;
      netPnlMicros: number | null;
      status: PositionStatus;
      sourceRevision: number;
    },
  ): void {
    this.db
      .prepare(
        `UPDATE positions SET
           opened_at_utc = ?, closed_at_utc = ?, quantity_opened_micros = ?,
           quantity_closed_micros = ?, average_entry_price_micros = ?,
           average_exit_price_micros = ?, initial_stop_price_micros = ?, initial_risk_micros = ?,
           gross_pnl_micros = ?, commission_micros = ?, fee_micros = ?, swap_micros = ?,
           net_pnl_micros = ?, status = ?, source_revision = ?,
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(
        input.openedAtUtc,
        input.closedAtUtc,
        input.quantityOpenedMicros,
        input.quantityClosedMicros,
        input.averageEntryPriceMicros,
        input.averageExitPriceMicros,
        input.initialStopPriceMicros,
        input.initialRiskMicros,
        input.grossPnlMicros,
        input.commissionMicros,
        input.feeMicros,
        input.swapMicros,
        input.netPnlMicros,
        input.status,
        input.sourceRevision,
        positionId,
      );
  }

  updatePositionStops(
    positionId: string,
    input: { initialStopPriceMicros?: number | null; finalStopPriceMicros?: number | null },
  ): void {
    this.db
      .prepare(
        `UPDATE positions SET
           initial_stop_price_micros = COALESCE(initial_stop_price_micros, ?),
           final_stop_price_micros = COALESCE(?, final_stop_price_micros),
           updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      )
      .run(input.initialStopPriceMicros ?? null, input.finalStopPriceMicros ?? null, positionId);
  }

  latestDealRevision(
    sourceId: string,
    accountId: string,
    externalPositionId: string,
  ): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(source_revision), 0) AS revision FROM deals
         WHERE source_id = ? AND account_id = ? AND external_position_id = ?`,
      )
      .get(sourceId, accountId, externalPositionId) as { revision: number };
    return row.revision;
  }

  hasDeal(sourceId: string, accountId: string, externalDealId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS present FROM deals
         WHERE source_id = ? AND account_id = ? AND external_deal_id = ?`,
      )
      .get(sourceId, accountId, externalDealId) as { present: number } | undefined;
    return Boolean(row);
  }

  listIdentityQuarantine(): Array<{
    entityTable: string;
    entityId: string;
    sourceId: string | null;
    externalId: string | null;
    reason: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT entity_table, entity_id, source_id, external_id, reason
         FROM integration_identity_quarantine ORDER BY entity_table, entity_id`,
      )
      .all() as Array<{
      entity_table: string;
      entity_id: string;
      source_id: string | null;
      external_id: string | null;
      reason: string;
    }>;
    return rows.map((row) => ({
      entityTable: row.entity_table,
      entityId: row.entity_id,
      sourceId: row.source_id,
      externalId: row.external_id,
      reason: row.reason,
    }));
  }
}
