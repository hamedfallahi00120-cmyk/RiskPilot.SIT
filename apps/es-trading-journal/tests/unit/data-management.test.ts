import { describe, expect, it } from 'vitest';
import { escapeCsvValue, microsToDecimalString, rowsToCsv } from '@domain/data-management/csv';
import { evaluateSchemaCompatibility } from '@domain/data-management/manifest';
import { isSafeArchivePath, isSafeManagedFileName } from '@domain/data-management/paths';
import { findSensitiveKeys, findSensitiveText } from '@domain/data-management/sensitive';
import { formatBytes } from '@/features/data-management/data-management-view';

describe('data management path safety', () => {
  it('accepts managed relative paths and rejects traversal, absolute, and drive paths', () => {
    expect(isSafeArchivePath('evidence/2026/day/chart.png')).toBe(true);
    expect(isSafeArchivePath('database/journal.db')).toBe(true);
    expect(isSafeArchivePath('../escape.png')).toBe(false);
    expect(isSafeArchivePath('evidence/../../escape.png')).toBe(false);
    expect(isSafeArchivePath('/etc/passwd')).toBe(false);
    expect(isSafeArchivePath('C:/Windows/system.ini')).toBe(false);
    expect(isSafeArchivePath('evidence\\chart.png')).toBe(false);
    expect(isSafeArchivePath('evidence//chart.png')).toBe(false);
    expect(isSafeArchivePath('evidence/\u0000.png')).toBe(false);
  });

  it('accepts only plain managed backup file names', () => {
    expect(isSafeManagedFileName('es-journal-backup-1.tar.gz')).toBe(true);
    expect(isSafeManagedFileName('../backup.tar.gz')).toBe(false);
    expect(isSafeManagedFileName('folder/backup.tar.gz')).toBe(false);
    expect(isSafeManagedFileName('C:\\backup.tar.gz')).toBe(false);
  });
});

describe('data management manifest compatibility', () => {
  it('allows older schemas with pending migrations', () => {
    const result = evaluateSchemaCompatibility(4, 5);
    expect(result.compatible).toBe(true);
    expect(result.migrationsPending).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('rejects a newer schema', () => {
    const result = evaluateSchemaCompatibility(6, 4);
    expect(result.compatible).toBe(false);
    expect(result.issues[0]?.code).toBe('SCHEMA_TOO_NEW');
  });

  it('rejects invalid schema values', () => {
    const result = evaluateSchemaCompatibility(0, 4);
    expect(result.compatible).toBe(false);
    expect(result.issues[0]?.code).toBe('MANIFEST_INVALID');
  });
});

describe('data management CSV formatting', () => {
  it('escapes commas, quotes, and line breaks', () => {
    expect(escapeCsvValue('plain')).toBe('plain');
    expect(escapeCsvValue('a,b')).toBe('"a,b"');
    expect(escapeCsvValue('a"b')).toBe('"a""b"');
    expect(escapeCsvValue('a\nb')).toBe('"a\nb"');
    expect(escapeCsvValue(null)).toBe('');
  });

  it('formats micros without floating point rounding', () => {
    expect(microsToDecimalString(0)).toBe('0');
    expect(microsToDecimalString(1)).toBe('0.000001');
    expect(microsToDecimalString(5000000000)).toBe('5000');
    expect(microsToDecimalString(-1)).toBe('-0.000001');
  });

  it('writes a header and CRLF rows', () => {
    const csv = rowsToCsv(['a', 'b'], [{ a: 1, b: 'x,y' }]);
    expect(csv).toBe('a,b\r\n1,"x,y"\r\n');
  });
});

describe('credential detection', () => {
  it('finds nested credential keys and JSON-encoded secrets', () => {
    expect(findSensitiveKeys({ configuration_json: '{"password":"x"}' })).toContain(
      '$.configuration_json.password',
    );
    expect(findSensitiveKeys({ nested: { access_token: 'x' } })).toContain('$.nested.access_token');
    expect(findSensitiveKeys({ notes: 'No credential here.' })).toEqual([]);
  });

  it('finds token and api_token keys recursively, including JSON-encoded objects', () => {
    expect(findSensitiveKeys({ token: 'abc' })).toEqual(['$.token']);
    expect(findSensitiveKeys({ api_token: 'abc' })).toEqual(['$.api_token']);
    expect(findSensitiveKeys({ apiToken: 'abc' })).toEqual(['$.apiToken']);
    expect(findSensitiveKeys({ nested: [{ token: 'abc' }] })).toEqual(['$.nested[0].token']);
    expect(findSensitiveKeys({ configuration_json: '{"api_token":"abc"}' })).toEqual([
      '$.configuration_json.api_token',
    ]);
  });

  it('does not flag keys that merely contain credential-like letters', () => {
    expect(findSensitiveKeys({ tokenizer: 'x', tokens: 3, secretary: 'x' })).toEqual([]);
    expect(findSensitiveKeys({ api_keynote: 'x', private_keynote: 'x' })).toEqual([]);
  });

  it('finds credential-like values embedded in free text', () => {
    expect(findSensitiveText({ notes: 'login password=hunter2hunter2' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'api_key: sk-live-abcdef123456' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'Authorization: Bearer abcdefghijklmnop123456' })).toEqual([
      '$.notes',
    ]);
    expect(findSensitiveText({ notes: 'see https://user:secret123@example.com' })).toEqual([
      '$.notes',
    ]);
    expect(
      findSensitiveText({ configuration_json: '{"note":"refresh_token=abcdefgh12345678"}' }),
    ).toEqual(['$.configuration_json.note']);
  });

  it('finds token and api_token assignments in free text', () => {
    expect(findSensitiveText({ notes: 'token=abc123' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'api_token=abc123456' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'apiToken: abc123456' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'my-token = "abc123456"' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'prefix my_api_token=abc123456' })).toEqual(['$.notes']);
    expect(findSensitiveText({ notes: 'token: abc123def' })).toEqual(['$.notes']);
  });

  it('scans malformed JSON text instead of skipping it', () => {
    expect(findSensitiveText({ notes: '{token=abc123}' })).toEqual(['$.notes']);
  });

  it('does not flag ordinary trading notes', () => {
    expect(findSensitiveText({ notes: 'Waited for the token: pullback at VWAP.' })).toEqual([]);
    expect(findSensitiveText({ notes: 'The secret sauce was patience.' })).toEqual([]);
    expect(findSensitiveText({ notes: 'Password reset is not part of this journal.' })).toEqual([]);
    expect(findSensitiveText({ notes: 'I kept a token budget of 3 trades.' })).toEqual([]);
    expect(findSensitiveText({ notes: 'The token: pullback at VWAP.' })).toEqual([]);
    expect(findSensitiveText({ notes: 'secret: patience' })).toEqual([]);
    expect(findSensitiveText({ notes: 'tokenizer=abcdef123456' })).toEqual([]);
    expect(findSensitiveText({ notes: 'The API token is not stored here.' })).toEqual([]);
    expect(findSensitiveText({ notes: null, count: 3 })).toEqual([]);
  });
});

describe('byte formatting', () => {
  it('formats backup sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.00 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
  });
});
