import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendIntegrationLog, INTEGRATION_LOG_FILENAME } from '@data/services/integration-log';

describe('integration log rotation', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-integration-log-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function logsDirectory(): string {
    return join(root, 'logs');
  }

  function logFiles(): string[] {
    return readdirSync(logsDirectory()).sort();
  }

  it('bounds the active file and keeps only the configured archives', () => {
    for (let index = 0; index < 40; index += 1) {
      appendIntegrationLog(
        root,
        { level: 'info', event: 'test.entry', message: `line-${index}-${'x'.repeat(20)}` },
        { maxBytes: 256, maxFiles: 2 },
      );
    }

    const files = logFiles();
    expect(files).toEqual([
      INTEGRATION_LOG_FILENAME,
      `${INTEGRATION_LOG_FILENAME}.1`,
      `${INTEGRATION_LOG_FILENAME}.2`,
    ]);
    for (const file of files) {
      expect(statSync(join(logsDirectory(), file)).size).toBeLessThanOrEqual(256);
    }
    const retained = files
      .map((file) => readFileSync(join(logsDirectory(), file), 'utf8'))
      .join('');
    expect(retained).toContain('line-39-');
    expect(retained).not.toContain('line-0-');
    expect(files.some((file) => file.endsWith('.tmp'))).toBe(false);
  });

  it('redacts the fingerprint salt and investor password from logs', () => {
    appendIntegrationLog(root, {
      level: 'warn',
      event: 'login.test',
      message: 'investor_password=hunter2 salt=abc123',
      details: {
        investorPassword: 'hunter2',
        fingerprintSalt: 'abc123',
        note: 'server_password=hunter2',
      },
    });

    const content = readFileSync(join(logsDirectory(), INTEGRATION_LOG_FILENAME), 'utf8');
    expect(content).not.toContain('hunter2');
    expect(content).not.toContain('abc123');
  });

  it('replaces an oversized entry with a bounded marker instead of exceeding the limit', () => {
    appendIntegrationLog(
      root,
      { level: 'info', event: 'test.large', message: 'y'.repeat(4096) },
      { maxBytes: 256, maxFiles: 1 },
    );

    const content = readFileSync(join(logsDirectory(), INTEGRATION_LOG_FILENAME), 'utf8');
    expect(content).toContain('log.entry-truncated');
    expect(content).not.toContain('y'.repeat(64));
    expect(statSync(join(logsDirectory(), INTEGRATION_LOG_FILENAME)).size).toBeLessThanOrEqual(256);
  });

  it('redacts credentials, logins, and sensitive detail fields', () => {
    appendIntegrationLog(root, {
      level: 'warn',
      event: 'login.test',
      message: 'login=12345678 password=hunter2',
      details: {
        login: '12345678',
        password: 'hunter2',
        note: 'account_number=98765432',
      },
    });

    const content = readFileSync(join(logsDirectory(), INTEGRATION_LOG_FILENAME), 'utf8');
    expect(content).not.toContain('12345678');
    expect(content).not.toContain('hunter2');
    expect(content).not.toContain('98765432');
    expect(content).toContain('[redacted]');
  });

  it('writes new files with owner-only permissions', () => {
    appendIntegrationLog(root, { level: 'info', event: 'test.mode' });
    const mode = statSync(join(logsDirectory(), INTEGRATION_LOG_FILENAME)).mode & 0o777;
    expect(mode).toBe(0o600);
  });
});
