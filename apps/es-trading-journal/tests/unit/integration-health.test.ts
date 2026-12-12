import { describe, expect, it } from 'vitest';
import {
  deriveIntegrationSourceHealth,
  MAX_SOURCE_HEALTH_ERROR_LENGTH,
  sanitizeIntegrationHealthError,
  type IntegrationSourceHealthInput,
} from '@domain/integration/health';

const NOW = '2026-12-10T12:00:00.000Z';

function input(
  overrides: Partial<IntegrationSourceHealthInput> = {},
): IntegrationSourceHealthInput {
  return {
    isEnabled: true,
    outboxAccess: 'ok',
    accountDatabaseAvailable: true,
    lastSuccessfulScanAtUtc: '2026-12-10T11:59:00.000Z',
    lastEventAtUtc: '2026-12-10T11:58:00.000Z',
    unreadBytes: 0,
    sequenceGapCount: 0,
    quarantineCount: 0,
    lastError: null,
    nowUtc: NOW,
    ...overrides,
  };
}

describe('integration source health', () => {
  it('reports healthy after a recent successful scan with no unread bytes', () => {
    expect(deriveIntegrationSourceHealth(input())).toMatchObject({
      state: 'healthy',
      lastSuccessfulScanAtUtc: '2026-12-10T11:59:00.000Z',
      lastEventAtUtc: '2026-12-10T11:58:00.000Z',
      unreadBytes: 0,
      sequenceGapCount: 0,
      quarantineCount: 0,
      outboxAvailable: true,
      accountDatabaseAvailable: true,
    });
  });

  it('reports idle when no successful scan exists, bytes are pending, or the scan is stale', () => {
    expect(deriveIntegrationSourceHealth(input({ lastSuccessfulScanAtUtc: null }))).toMatchObject({
      state: 'idle',
    });
    expect(deriveIntegrationSourceHealth(input({ unreadBytes: 512 }))).toMatchObject({
      state: 'idle',
      unreadBytes: 512,
    });
    expect(
      deriveIntegrationSourceHealth(input({ lastSuccessfulScanAtUtc: '2026-12-10T10:00:00.000Z' })),
    ).toMatchObject({ state: 'idle' });
  });

  it('reports unavailable when the outbox is missing or is not a directory', () => {
    expect(deriveIntegrationSourceHealth(input({ outboxAccess: 'missing' }))).toMatchObject({
      state: 'unavailable',
      outboxAvailable: false,
    });
    expect(deriveIntegrationSourceHealth(input({ outboxAccess: 'error' }))).toMatchObject({
      state: 'unavailable',
      outboxAvailable: false,
    });
  });

  it('reports a permission error before any other signal', () => {
    expect(
      deriveIntegrationSourceHealth(
        input({ outboxAccess: 'permission_denied', sequenceGapCount: 3 }),
      ),
    ).toMatchObject({ state: 'permission_error', outboxAvailable: false });
  });

  it('reports a sequence gap even when the last scan was recent', () => {
    expect(deriveIntegrationSourceHealth(input({ sequenceGapCount: 2 }))).toMatchObject({
      state: 'sequence_gap',
      sequenceGapCount: 2,
    });
  });

  it('reports disabled without probing the outbox', () => {
    expect(
      deriveIntegrationSourceHealth(input({ isEnabled: false, outboxAccess: 'permission_denied' })),
    ).toMatchObject({ state: 'disabled' });
  });

  it('keeps account database availability separate from the source state', () => {
    const health = deriveIntegrationSourceHealth(input({ accountDatabaseAvailable: false }));
    expect(health.state).toBe('healthy');
    expect(health.accountDatabaseAvailable).toBe(false);
  });

  it('sanitizes logins, credentials, fingerprints, and salt from the last error', () => {
    const sanitized = sanitizeIntegrationHealthError(
      'login=12345678 password=hunter2 mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU account 987654321 salt=abc123',
    );
    expect(sanitized).not.toBeNull();
    expect(sanitized).not.toContain('12345678');
    expect(sanitized).not.toContain('hunter2');
    expect(sanitized).not.toContain('mt5fp1_');
    expect(sanitized).not.toContain('987654321');
    expect(sanitized).not.toContain('abc123');
    expect(sanitized).toContain('[redacted]');
  });

  it('caps oversized errors and normalizes negative counters', () => {
    const health = deriveIntegrationSourceHealth(
      input({
        unreadBytes: -10,
        sequenceGapCount: -2,
        quarantineCount: -1,
        lastError: 'z'.repeat(MAX_SOURCE_HEALTH_ERROR_LENGTH + 50),
      }),
    );
    expect(health.unreadBytes).toBe(0);
    expect(health.sequenceGapCount).toBe(0);
    expect(health.quarantineCount).toBe(0);
    expect(health.lastError).toHaveLength(MAX_SOURCE_HEALTH_ERROR_LENGTH + 1);
    expect(health.lastError?.endsWith('…')).toBe(true);
  });

  it('returns null for empty errors', () => {
    expect(sanitizeIntegrationHealthError(null)).toBeNull();
    expect(sanitizeIntegrationHealthError('   ')).toBeNull();
  });
});
