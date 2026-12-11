export type AccountDatabaseErrorCode =
  | 'ACCOUNT_DB_INVALID_OPTIONS'
  | 'ACCOUNT_DB_MISSING'
  | 'ACCOUNT_DB_UNAVAILABLE'
  | 'ACCOUNT_DB_EMPTY'
  | 'ACCOUNT_DB_CORRUPT'
  | 'ACCOUNT_DB_UNRECOGNIZED'
  | 'ACCOUNT_DB_SCHEMA_NEWER'
  | 'ACCOUNT_DB_SCHEMA_MISMATCH'
  | 'ACCOUNT_DB_MIGRATION_FAILED'
  | 'ACCOUNT_DB_IDENTITY_MISSING'
  | 'ACCOUNT_DB_IDENTITY_INVALID'
  | 'ACCOUNT_DB_IDENTITY_MISMATCH'
  | 'ACCOUNT_DB_CATALOGUE_REVISION_MISMATCH'
  | 'ACCOUNT_DB_CATALOGUE_MISMATCH'
  | 'ACCOUNT_DB_INTEGRITY_FAILED'
  | 'ACCOUNT_DB_OPEN_FAILED'
  | 'ACCOUNT_DB_ALREADY_OPEN'
  | 'ACCOUNT_DB_PATH_IN_USE'
  | 'ACCOUNT_DB_LOCKED';

/**
 * A fail-closed account database failure. The code is the status callers switch on; the
 * original low-level error is kept as the cause for diagnostics.
 */
export class AccountDatabaseError extends Error {
  readonly code: AccountDatabaseErrorCode;
  readonly details: Record<string, unknown>;

  constructor(
    code: AccountDatabaseErrorCode,
    message: string,
    details: Record<string, unknown> = {},
    cause?: unknown,
  ) {
    super(message);
    this.name = 'AccountDatabaseError';
    this.code = code;
    this.details = details;
    if (cause !== undefined) this.cause = cause;
  }
}
