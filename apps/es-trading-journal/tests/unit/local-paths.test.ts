import { posix, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canonicalizeLocalPath,
  hasControlCharacter,
  isInsidePath,
  isNetworkPath,
  pathComparisonKey,
  type LocalPathInspector,
} from '@data/services/local-paths';

function inspector(overrides: Partial<LocalPathInspector> = {}): LocalPathInspector {
  return {
    resolve: posix.resolve,
    isAbsolute: posix.isAbsolute,
    realpath: (value) => value,
    isLink: () => false,
    dirname: posix.dirname,
    basename: posix.basename,
    join: posix.join,
    ...overrides,
  };
}

describe('path comparison keys', () => {
  it('case-folds and normalizes separators on Windows', () => {
    expect(pathComparisonKey('C:\\Users\\Trader\\Outbox\\', 'win32')).toBe(
      'c:/users/trader/outbox',
    );
    expect(pathComparisonKey('C:/Users/Trader/Outbox', 'win32')).toBe('c:/users/trader/outbox');
  });

  it('keeps case on POSIX and strips trailing separators', () => {
    expect(pathComparisonKey('/home/Trader/outbox/', 'linux')).toBe('/home/Trader/outbox');
    expect(pathComparisonKey('/', 'linux')).toBe('/');
  });
});

describe('network path detection', () => {
  it.each([
    '\\\\server\\share\\outbox',
    '//server/share/outbox',
    'https://example.test/outbox',
    'file:///C:/outbox',
    '\\\\?\\UNC\\server\\share\\outbox',
    '\\\\?\\C:\\outbox',
    '\\\\.\\C:\\outbox',
    'ftp://example.test/outbox',
  ])('rejects %s', (value) => {
    expect(isNetworkPath(value)).toBe(true);
  });

  it.each(['/home/trader/outbox', 'C:\\outbox', 'D:/outbox', 'outbox'])(
    'accepts local path %s',
    (value) => {
      expect(isNetworkPath(value)).toBe(false);
    },
  );
});

describe('containment', () => {
  it('does not treat a shared prefix as a child', () => {
    expect(isInsidePath('/data/outbox/child', '/data/outbox')).toBe(true);
    expect(isInsidePath('/data/outbox', '/data/outbox')).toBe(false);
    expect(isInsidePath('/data/outbox-2', '/data/outbox')).toBe(false);
    expect(isInsidePath('/data/outbox2/child', '/data/outbox')).toBe(false);
  });
});

describe('control characters', () => {
  it('detects null bytes and line breaks', () => {
    expect(hasControlCharacter('/tmp/outbox\u0000')).toBe(true);
    expect(hasControlCharacter('/tmp/out\nbox')).toBe(true);
    expect(hasControlCharacter('/tmp/outbox')).toBe(false);
  });
});

describe('canonical path resolution', () => {
  it('preserves a missing suffix instead of collapsing to the nearest ancestor', () => {
    const fake = inspector({
      realpath: (value) => (value === '/data' ? '/real-data' : null),
    });
    expect(canonicalizeLocalPath('/data/outbox/nested', fake)).toEqual({
      canonical: '/real-data/outbox/nested',
      isLink: false,
    });
  });

  it('resolves a symlinked root and reports it as a link', () => {
    const fake = inspector({
      isLink: (value) => value === '/data/outbox',
      realpath: (value) => (value === '/data/outbox' ? '/mnt/other/outbox' : value),
    });
    expect(canonicalizeLocalPath('/data/outbox', fake)).toEqual({
      canonical: '/mnt/other/outbox',
      isLink: true,
    });
  });

  it('reports a dangling link as a link and keeps the lexical path', () => {
    const fake = inspector({
      isLink: (value) => value === '/data/outbox',
      realpath: () => null,
    });
    expect(canonicalizeLocalPath('/data/outbox', fake)).toEqual({
      canonical: '/data/outbox',
      isLink: true,
    });
  });

  it('handles Windows drive paths and junctions', () => {
    const existing = new Set(['C:\\Users']);
    const fake: LocalPathInspector = {
      resolve: win32.resolve,
      isAbsolute: win32.isAbsolute,
      realpath: (value) => (existing.has(value) ? value : null),
      isLink: () => false,
      dirname: win32.dirname,
      basename: win32.basename,
      join: win32.join,
    };
    expect(canonicalizeLocalPath('C:\\Users\\Trader\\outbox', fake)).toEqual({
      canonical: 'C:\\Users\\Trader\\outbox',
      isLink: false,
    });
  });
});
