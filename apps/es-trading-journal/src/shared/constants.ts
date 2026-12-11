export const APP_VERSION = '0.1.0';
export const DB_SCHEMA_VERSION = 7;
export const EXPORT_VERSION = '1.0';
export const METRIC_DEFINITION_VERSION = '1.0';
export const EA_ADAPTER_VERSION: string | null = 'mt5-riskpilot/1.0';
export const DB_FILENAME = 'journal.db';
export const WORKSPACE_DB_FILENAME = 'workspace.db';
export const WORKSPACE_MIGRATIONS_DIRECTORY = 'workspace';
/**
 * Compatibility marker stored in every account database. Catalogue integrity is enforced by
 * comparing the replicated rows, so this value only has to change when the catalogue shape
 * itself becomes incompatible.
 */
export const ACCOUNT_CATALOGUE_REVISION = 1;
export const APP_DATA_DIRECTORY = 'ES-Trading-Journal';
export const EVIDENCE_DIRECTORY = 'evidence';
export const LOGS_DIRECTORY = 'logs';
