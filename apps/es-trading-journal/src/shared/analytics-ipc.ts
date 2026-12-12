import type { AnalyticsQueryPayload, AnalyticsReport } from '@domain/analytics/types';
import type { AccountStorageStatus } from './account-storage-types';

export type CrossAccountDiagnosticCode =
  | 'ACCOUNT_DATABASE_NOT_REGISTERED'
  | 'ACCOUNT_DATABASE_NOT_VERIFIED'
  | 'ACCOUNT_DATABASE_MISSING'
  | 'ACCOUNT_DATABASE_UNAVAILABLE'
  | 'ACCOUNT_DATABASE_UNRECOGNIZED'
  | 'ACCOUNT_DATABASE_IDENTITY_MISMATCH'
  | 'ACCOUNT_DATABASE_SCHEMA_MISMATCH'
  | 'ACCOUNT_DATABASE_UNREADABLE';

export interface CrossAccountDiagnostic {
  accountId: string;
  accountAlias: string | null;
  code: CrossAccountDiagnosticCode;
  message: string;
}

export interface CrossAccountAccountSummary {
  accountId: string;
  accountAlias: string | null;
  status: AccountStorageStatus | 'unregistered';
  included: boolean;
  positionCount: number;
  openPositions: number;
  partiallyClosedPositions: number;
  diagnostic: CrossAccountDiagnostic | null;
}

export interface AnalyticsReportResult {
  report: AnalyticsReport;
  accounts: CrossAccountAccountSummary[];
  diagnostics: CrossAccountDiagnostic[];
}

/**
 * A combined starting balance for all-account reports. It is never inferred from account
 * balances because those can be unknown or differently denominated.
 */
export interface CombinedStartingEquity {
  amountMicros: number;
  currency: string;
}

export interface AnalyticsBridge {
  /** Existing single-database report. Kept unchanged for the dashboard and single accounts. */
  report(query: AnalyticsQueryPayload): Promise<AnalyticsReport>;
  /** Cross-account report that discloses which account databases were included or excluded. */
  reportScoped(query: AnalyticsQueryPayload): Promise<AnalyticsReportResult>;
}
