import type {
  IntegrationAccountMappingInput,
  IntegrationAccountSourceConfigInput,
  IntegrationConfigInput,
  IntegrationEventQuery,
  IntegrationEventRecord,
  IntegrationInstrumentMappingInput,
  IntegrationReconcileResult,
  IntegrationScanResult,
  IntegrationStatusSnapshot,
} from '@domain/integration/types';

export type {
  IntegrationAccountMappingInput,
  IntegrationAccountMappingRecord,
  IntegrationAccountSourceConfigInput,
  IntegrationAccountSourceView,
  IntegrationConfigInput,
  IntegrationEventQuery,
  IntegrationEventRecord,
  IntegrationImportRunRecord,
  IntegrationInstrumentMappingInput,
  IntegrationInstrumentMappingRecord,
  IntegrationQueueFileRecord,
  IntegrationReconcileResult,
  IntegrationScanResult,
  IntegrationSourceRecord,
  IntegrationStatusSnapshot,
} from '@domain/integration/types';

export interface IntegrationOutboxFolderResult {
  opened: boolean;
}

export interface IntegrationDirectoryPickResult {
  path: string | null;
}

export interface IntegrationBridge {
  status(): Promise<IntegrationStatusSnapshot>;
  configure(input: IntegrationConfigInput): Promise<IntegrationStatusSnapshot>;
  setEnabled(enabled: boolean): Promise<IntegrationStatusSnapshot>;
  configureAccountSource(
    input: IntegrationAccountSourceConfigInput,
  ): Promise<IntegrationStatusSnapshot>;
  scanAccountSource(accountId: string): Promise<IntegrationScanResult>;
  openAccountSourceOutbox(accountId: string): Promise<IntegrationOutboxFolderResult>;
  pickOutboxDirectory(): Promise<IntegrationDirectoryPickResult>;
  saveAccountMapping(input: IntegrationAccountMappingInput): Promise<IntegrationStatusSnapshot>;
  removeAccountMapping(id: string): Promise<IntegrationStatusSnapshot>;
  saveInstrumentMapping(
    input: IntegrationInstrumentMappingInput,
  ): Promise<IntegrationStatusSnapshot>;
  removeInstrumentMapping(id: string): Promise<IntegrationStatusSnapshot>;
  scan(): Promise<IntegrationScanResult>;
  backfill(): Promise<IntegrationScanResult>;
  reconcile(): Promise<IntegrationReconcileResult>;
  retryRejected(): Promise<IntegrationScanResult>;
  events(query?: IntegrationEventQuery): Promise<IntegrationEventRecord[]>;
  openOutboxFolder(): Promise<IntegrationOutboxFolderResult>;
}
