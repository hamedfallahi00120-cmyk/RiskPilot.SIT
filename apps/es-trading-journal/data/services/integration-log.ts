import { closeSync, existsSync, openSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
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

export interface IntegrationLogRotationOptions {
  /** Maximum bytes in the active file before it is rotated. */
  maxBytes?: number;
  /** Maximum number of rotated archives kept beside the active file. */
  maxFiles?: number;
}

export const INTEGRATION_LOG_FILENAME = 'integration.log';
export const DEFAULT_INTEGRATION_LOG_MAX_BYTES = 2 * 1024 * 1024;
export const DEFAULT_INTEGRATION_LOG_MAX_FILES = 5;
const MIN_INTEGRATION_LOG_MAX_BYTES = 256;

function normalizedOptions(options: IntegrationLogRotationOptions): {
  maxBytes: number;
  maxFiles: number;
} {
  const maxBytes = Math.max(
    MIN_INTEGRATION_LOG_MAX_BYTES,
    Math.floor(options.maxBytes ?? DEFAULT_INTEGRATION_LOG_MAX_BYTES),
  );
  const maxFiles = Math.max(1, Math.floor(options.maxFiles ?? DEFAULT_INTEGRATION_LOG_MAX_FILES));
  return { maxBytes, maxFiles };
}

function rotationPath(logPath: string, index: number): string {
  return `${logPath}.${index}`;
}

/**
 * Shifts archives down and renames the active file into slot 1. Renames are atomic on the
 * same filesystem; a failed rename leaves the current file in place so logging can continue.
 */
function rotate(logPath: string, maxFiles: number): void {
  rmSync(rotationPath(logPath, maxFiles), { force: true });
  for (let index = maxFiles - 1; index >= 1; index -= 1) {
    const source = rotationPath(logPath, index);
    if (!existsSync(source)) continue;
    const target = rotationPath(logPath, index + 1);
    rmSync(target, { force: true });
    renameSync(source, target);
  }
  rmSync(rotationPath(logPath, 1), { force: true });
  renameSync(logPath, rotationPath(logPath, 1));
}

function rotateIfNeeded(
  logPath: string,
  maxFiles: number,
  maxBytes: number,
  incoming: number,
): void {
  try {
    const size = existsSync(logPath) ? statSync(logPath).size : 0;
    if (size > 0 && size + incoming > maxBytes) rotate(logPath, maxFiles);
  } catch {
    // A concurrent rotation or a locked file must not drop the incoming entry.
  }
}

function oversizedEntryLine(atUtc: string, originalBytes: number): string {
  return `${JSON.stringify({
    atUtc,
    level: 'warn',
    event: 'log.entry-truncated',
    originalBytes,
  })}\n`;
}

export function appendIntegrationLog(
  dataRoot: string,
  entry: IntegrationLogEntry,
  options: IntegrationLogRotationOptions = {},
): void {
  try {
    const directory = join(dataRoot, 'logs');
    ensureDirectory(directory);
    const logPath = join(directory, INTEGRATION_LOG_FILENAME);
    const { maxBytes, maxFiles } = normalizedOptions(options);
    const atUtc = new Date().toISOString();
    const line = `${JSON.stringify(redactSecrets({ atUtc, ...entry }))}\n`;
    const lineBytes = Buffer.byteLength(line, 'utf8');
    const payload =
      lineBytes > maxBytes
        ? Buffer.from(oversizedEntryLine(atUtc, lineBytes), 'utf8')
        : Buffer.from(line, 'utf8');

    rotateIfNeeded(logPath, maxFiles, maxBytes, payload.length);
    const descriptor = openSync(logPath, 'a', 0o600);
    try {
      writeSync(descriptor, payload);
    } finally {
      closeSync(descriptor);
    }
  } catch {
    // Logging must never break ingestion or trading.
  }
}
