import type {
  IntegrationAccountSourceHealth,
  IntegrationOutboxAccess,
  IntegrationSourceHealthState,
} from './types';
import { redactText } from './redact';

/** A source with no successful scan or unread data in this window is reported as idle. */
export const DEFAULT_SOURCE_IDLE_AFTER_MS = 15 * 60 * 1000;
export const MAX_SOURCE_HEALTH_ERROR_LENGTH = 500;

export interface IntegrationSourceHealthInput {
  isEnabled: boolean;
  outboxAccess: IntegrationOutboxAccess;
  accountDatabaseAvailable: boolean;
  lastSuccessfulScanAtUtc: string | null;
  lastEventAtUtc: string | null;
  unreadBytes: number;
  sequenceGapCount: number;
  quarantineCount: number;
  lastError: string | null;
  nowUtc?: string;
  idleAfterMs?: number;
}

/**
 * Redacts credentials, full fingerprints, and raw login-like numbers from an error string.
 * Health errors are shown in the UI and written to logs, so this is the only path allowed
 * to turn a stored error into a diagnostic value.
 */
export function sanitizeIntegrationHealthError(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const redacted = redactText(trimmed)
    .replace(/mt5fp1_[A-Za-z0-9_-]{6,}/g, '[redacted-fingerprint]')
    .replace(/\b(fingerprint|salt)\s*[=:]\s*\S+/gi, '$1=[redacted]')
    .replace(/\b(login|account(?:_number)?)\s*#?\s*\d{4,}\b/gi, '$1=[redacted]');
  return redacted.length > MAX_SOURCE_HEALTH_ERROR_LENGTH
    ? `${redacted.slice(0, MAX_SOURCE_HEALTH_ERROR_LENGTH)}…`
    : redacted;
}

function recentSuccess(
  lastSuccessfulScanAtUtc: string | null,
  nowMs: number,
  idleAfterMs: number,
): boolean {
  if (!lastSuccessfulScanAtUtc) return false;
  const completedMs = Date.parse(lastSuccessfulScanAtUtc);
  if (!Number.isFinite(completedMs)) return false;
  return nowMs - completedMs <= idleAfterMs;
}

/**
 * Derives one health state from independent signals. Outbox access is checked first because
 * a missing or unreadable folder makes every other signal unreliable. Account database
 * availability is reported separately and never changes this state.
 */
export function deriveIntegrationSourceHealth(
  input: IntegrationSourceHealthInput,
): IntegrationAccountSourceHealth {
  const nowMs = Date.parse(input.nowUtc ?? new Date().toISOString());
  const idleAfterMs = input.idleAfterMs ?? DEFAULT_SOURCE_IDLE_AFTER_MS;
  const unreadBytes = Number.isFinite(input.unreadBytes) ? Math.max(0, input.unreadBytes) : 0;
  const sequenceGapCount = Number.isFinite(input.sequenceGapCount)
    ? Math.max(0, input.sequenceGapCount)
    : 0;
  const quarantineCount = Number.isFinite(input.quarantineCount)
    ? Math.max(0, input.quarantineCount)
    : 0;

  let state: IntegrationSourceHealthState;
  if (!input.isEnabled) {
    state = 'disabled';
  } else if (input.outboxAccess === 'permission_denied') {
    state = 'permission_error';
  } else if (input.outboxAccess !== 'ok') {
    state = 'unavailable';
  } else if (sequenceGapCount > 0) {
    state = 'sequence_gap';
  } else if (unreadBytes > 0) {
    state = 'idle';
  } else if (recentSuccess(input.lastSuccessfulScanAtUtc, nowMs, idleAfterMs)) {
    state = 'healthy';
  } else {
    state = 'idle';
  }

  return {
    state,
    lastSuccessfulScanAtUtc: input.lastSuccessfulScanAtUtc,
    lastEventAtUtc: input.lastEventAtUtc,
    unreadBytes,
    sequenceGapCount,
    quarantineCount,
    lastError: sanitizeIntegrationHealthError(input.lastError),
    outboxAvailable: input.outboxAccess === 'ok',
    accountDatabaseAvailable: input.accountDatabaseAvailable,
  };
}
