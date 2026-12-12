export type ServiceErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'POSITION_ARCHIVED'
  | 'POSITION_OPEN'
  | 'IMMUTABLE_FIELD'
  | 'DUPLICATE_EXTERNAL_ID'
  | 'DUPLICATE_ACCOUNT_ALIAS'
  | 'DUPLICATE_ACCOUNT_STORAGE'
  | 'DUPLICATE_STORAGE_PATH'
  | 'ACCOUNT_STORAGE_PATH_EXISTS'
  | 'ACCOUNT_STORAGE_ALREADY_REGISTERED'
  | 'ACCOUNT_STORAGE_NOT_REGISTERED'
  | 'ACCOUNT_STORAGE_FINGERPRINT_REQUIRED'
  | 'ACCOUNT_STORAGE_REFUSED'
  | 'ACCOUNT_STORAGE_MOVE_IN_PROGRESS'
  | 'ACCOUNT_STORAGE_INSUFFICIENT_SPACE'
  | 'ACCOUNT_SPLIT_IN_PROGRESS'
  | 'ACCOUNT_SPLIT_CONFIRMATION_REQUIRED'
  | 'ACCOUNT_SPLIT_PREVIEW_FAILED'
  | 'ACCOUNT_SPLIT_PREVIEW_STALE'
  | 'ACCOUNT_SPLIT_BACKUP_INVALID'
  | 'ACCOUNT_SPLIT_WORKSPACE_DIRTY'
  | 'ACCOUNT_SPLIT_INTEGRITY_FAILED'
  | 'ACCOUNT_BACKUP_IDENTITY_MISMATCH'
  | 'ACCOUNT_EVIDENCE_ROOT_SHARED'
  | 'DUPLICATE_INSTRUMENT'
  | 'DUPLICATE_SETUP_TYPE'
  | 'DUPLICATE_CATALOG_TERM'
  | 'DUPLICATE_SESSION'
  | 'DUPLICATE_DAY'
  | 'DUPLICATE_EVIDENCE'
  | 'EVIDENCE_MISSING'
  | 'EVIDENCE_TOO_LARGE'
  | 'UNSUPPORTED_EVIDENCE_TYPE'
  | 'EVIDENCE_DELETE_FAILED'
  | 'EVIDENCE_WRITE_FAILED'
  | 'INVALID_PATH'
  | 'EXPORT_SECRET_DETECTED'
  | 'BACKUP_FAILED'
  | 'IMPORT_INVALID'
  | 'IMPORT_FORMAT_UNSUPPORTED'
  | 'IMPORT_CONFLICTS'
  | 'IMPORT_FAILED'
  | 'RESTORE_INVALID'
  | 'RESTORE_NOT_CONFIRMED'
  | 'RESTORE_NO_SPACE'
  | 'RESTORE_ALREADY_PENDING'
  | 'STAGING_MISSING'
  | 'INTEGRATION_DISABLED'
  | 'INTEGRATION_NOT_CONFIGURED'
  | 'INTEGRATION_INVALID_PATH'
  | 'INTEGRATION_PATH_CONFLICT'
  | 'INTEGRATION_OUTBOX_UNAVAILABLE'
  | 'INTEGRATION_SOURCE_NOT_FOUND'
  | 'INTEGRATION_FINGERPRINT_REQUIRED'
  | 'INTEGRATION_MAPPING_REQUIRED'
  | 'INTEGRATION_MAPPING_CONFLICT'
  | 'INTEGRATION_MAPPING_CONFIRMATION_REQUIRED'
  | 'INTEGRATION_UNSUPPORTED_INSTRUMENT'
  | 'INTEGRATION_UNSUPPORTED_EVENT'
  | 'INTEGRATION_SCHEMA_UNSUPPORTED'
  | 'INTEGRATION_CURRENCY_MISMATCH'
  | 'INTEGRATION_WORKER_SCHEMA_MISMATCH'
  | 'DATABASE_ERROR';

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly fieldErrors: Record<string, string>;

  constructor(code: ServiceErrorCode, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

interface SqliteErrorLike {
  code?: string;
  message?: string;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as SqliteErrorLike).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export function isCheckConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as SqliteErrorLike).code === 'SQLITE_CONSTRAINT_CHECK'
  );
}

export function mapUniqueConstraint(error: unknown): ServiceError {
  const message =
    typeof error === 'object' && error !== null ? ((error as SqliteErrorLike).message ?? '') : '';
  const matches = (needle: string) => message.includes(needle);
  if (matches('ux_accounts_alias') || matches('trading_accounts.account_alias')) {
    return new ServiceError(
      'DUPLICATE_ACCOUNT_ALIAS',
      'An account with this alias already exists.',
      { accountAlias: 'This account alias is already in use.' },
    );
  }
  if (matches('ux_instruments_identity') || matches('instruments.symbol')) {
    return new ServiceError(
      'DUPLICATE_INSTRUMENT',
      'An instrument with this symbol, venue, and asset class already exists.',
      { symbol: 'This instrument already exists for the selected venue and asset class.' },
    );
  }
  if (matches('ux_setup_types_name') || matches('setup_types.name_en')) {
    return new ServiceError(
      'DUPLICATE_SETUP_TYPE',
      'A setup type with this English name already exists.',
      { nameEn: 'This setup type already exists.' },
    );
  }
  if (matches('ux_positions_external') || matches('positions.external_position_id')) {
    return new ServiceError(
      'DUPLICATE_EXTERNAL_ID',
      'Another position already uses this external position identifier.',
      { externalPositionId: 'This external position identifier is already recorded.' },
    );
  }
  if (
    matches('ux_executions_external_deal') ||
    matches('ux_deals_external') ||
    matches('executions.external_deal_id') ||
    matches('deals.external_deal_id')
  ) {
    return new ServiceError(
      'DUPLICATE_EXTERNAL_ID',
      'Another execution already uses this external deal identifier.',
      { legs: 'This external deal identifier is already recorded.' },
    );
  }
  if (matches('ux_trading_days') || matches('trading_days.')) {
    return new ServiceError('DUPLICATE_DAY', 'A trading day with this identity already exists.');
  }
  if (
    matches('ux_integration_account_map_fingerprint') ||
    matches('integration_account_maps.account_fingerprint')
  ) {
    return new ServiceError(
      'INTEGRATION_MAPPING_CONFLICT',
      'The account fingerprint is already mapped to a journal account.',
      { accountFingerprint: 'Remove or update the existing fingerprint mapping first.' },
    );
  }
  return new ServiceError('DATABASE_ERROR', 'The record could not be saved.');
}

export function mapConstraintError(error: unknown): ServiceError {
  if (isUniqueConstraintError(error)) return mapUniqueConstraint(error);
  if (isCheckConstraintError(error)) {
    return new ServiceError(
      'VALIDATION_FAILED',
      'The record violates a database integrity rule and was not saved.',
    );
  }
  return new ServiceError('DATABASE_ERROR', 'The record could not be saved.');
}
