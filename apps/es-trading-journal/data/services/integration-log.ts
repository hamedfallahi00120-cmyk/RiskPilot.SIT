import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { redactSecrets } from '@domain/integration/redact';
import { ensureDirectory } from './fs-utils';

export interface IntegrationLogEntry {
  level: 'info' | 'warn' | 'error';
  event: string;
  sourceId?: string | null;
  runId?: string | null;
  eventId?: string | null;
  eventType?: string | null;
  status?: string | null;
  errorCode?: string | null;
  message?: string | null;
  details?: Record<string, unknown>;
}

export function appendIntegrationLog(dataRoot: string, entry: IntegrationLogEntry): void {
  try {
    const directory = join(dataRoot, 'logs');
    ensureDirectory(directory);
    const line = JSON.stringify(
      redactSecrets({
        atUtc: new Date().toISOString(),
        ...entry,
      }),
    );
    appendFileSync(join(directory, 'integration.log'), `${line}\n`, { mode: 0o600 });
  } catch {
    // Logging must never break ingestion or trading.
  }
}
