import { posix, win32, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveLocalOutboxPath } from '@data/services/integration-paths';
import type { LocalPathInspector } from '@data/services/local-paths';

const root = join('/', 'tmp', 'es-journal-paths');
const fallback = join(root, 'data', 'integration', 'outbox');
const protectedPaths = [
  join(root, 'data', 'journal.db'),
  join(root, 'data', 'workspace.db'),
  join(root, 'data', 'evidence'),
  join(root, 'data', 'backups'),
  join(root, 'accounts', 'account-a.db'),
];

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

describe('local outbox path validation', () => {
  it('accepts an absolute local folder and resolves it', () => {
    const result = resolveLocalOutboxPath(join(root, 'outbox-a'), {
      fallback,
      protectedPaths,
    });
    expect(result).toEqual({ ok: true, path: join(root, 'outbox-a') });
  });

  it('uses the fallback when the path is empty or null', () => {
    expect(resolveLocalOutboxPath(null, { fallback, protectedPaths })).toEqual({
      ok: true,
      path: fallback,
    });
    expect(resolveLocalOutboxPath('   ', { fallback, protectedPaths })).toEqual({
      ok: true,
      path: fallback,
    });
  });

  it.each([
    'https://example.test/outbox',
    'file:///tmp/outbox',
    '\\\\server\\share\\outbox',
    '//server/share/outbox',
    'relative/outbox',
    './outbox',
  ])('rejects non-local path %s', (value) => {
    const result = resolveLocalOutboxPath(value, { fallback, protectedPaths });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_INVALID_PATH');
  });

  it('rejects control characters and null bytes', () => {
    const result = resolveLocalOutboxPath(`${join(root, 'outbox')}\u0000`, {
      fallback,
      protectedPaths,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_INVALID_PATH');
  });

  it.each([
    join(root, 'data', 'journal.db'),
    join(root, 'data', 'evidence'),
    join(root, 'data', 'evidence', 'nested'),
    join(root, 'data', 'backups'),
    join(root, 'accounts', 'account-a.db'),
  ])('rejects an outbox that overlaps a protected path %s', (value) => {
    const result = resolveLocalOutboxPath(value, { fallback, protectedPaths });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_PATH_CONFLICT');
  });

  it('rejects an outbox that is an ancestor of a protected path', () => {
    const result = resolveLocalOutboxPath(join(root, 'data'), { fallback, protectedPaths });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_PATH_CONFLICT');
  });

  it('rejects an outbox already claimed by another source', () => {
    const shared = join(root, 'shared-outbox');
    const result = resolveLocalOutboxPath(shared, {
      fallback,
      protectedPaths,
      otherOutboxPaths: [shared],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_PATH_CONFLICT');
  });

  it('accepts a sibling folder next to the protected paths', () => {
    const result = resolveLocalOutboxPath(join(root, 'outbox-b'), {
      fallback,
      protectedPaths,
      otherOutboxPaths: [join(root, 'outbox-a')],
    });
    expect(result).toEqual({ ok: true, path: join(root, 'outbox-b') });
  });

  it('rejects a symlinked, junction, or reparse-point outbox folder', () => {
    const outbox = join(root, 'outbox-link');
    const result = resolveLocalOutboxPath(outbox, {
      fallback,
      protectedPaths,
      inspector: inspector({
        isLink: (value) => value === outbox,
        realpath: (value) => (value === outbox ? join(root, 'elsewhere') : value),
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_INVALID_PATH');
  });

  it('rejects an outbox that resolves through a link to a network share', () => {
    const outbox = join(root, 'outbox-link');
    const result = resolveLocalOutboxPath(outbox, {
      fallback,
      protectedPaths,
      inspector: inspector({
        realpath: (value) => (value === outbox ? '\\\\server\\share\\outbox' : value),
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_INVALID_PATH');
  });

  it('rejects traversal that lands on a protected path', () => {
    const result = resolveLocalOutboxPath(join(root, 'outbox', '..', 'data', 'evidence'), {
      fallback,
      protectedPaths,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_PATH_CONFLICT');
  });

  it('rejects a link that aliases a protected database', () => {
    const outbox = join(root, 'outbox-link');
    const result = resolveLocalOutboxPath(outbox, {
      fallback,
      protectedPaths,
      inspector: inspector({
        realpath: (value) => (value === outbox ? join(root, 'data', 'journal.db') : value),
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INTEGRATION_PATH_CONFLICT');
  });

  it('accepts a Windows drive folder and rejects a Windows UNC folder', () => {
    const windowsInspector: LocalPathInspector = {
      resolve: win32.resolve,
      isAbsolute: win32.isAbsolute,
      realpath: (value) => value,
      isLink: () => false,
      dirname: win32.dirname,
      basename: win32.basename,
      join: win32.join,
    };
    const windowsProtected = [
      'C:\\Users\\Trader\\data\\journal.db',
      'C:\\Users\\Trader\\data\\evidence',
    ];
    expect(
      resolveLocalOutboxPath('C:\\Users\\Trader\\outbox', {
        fallback: 'C:\\Users\\Trader\\outbox',
        protectedPaths: windowsProtected,
        inspector: windowsInspector,
      }),
    ).toEqual({ ok: true, path: 'C:\\Users\\Trader\\outbox' });

    const unc = resolveLocalOutboxPath('\\\\server\\share\\outbox', {
      fallback: 'C:\\Users\\Trader\\outbox',
      protectedPaths: windowsProtected,
      inspector: windowsInspector,
    });
    expect(unc.ok).toBe(false);
    if (!unc.ok) expect(unc.code).toBe('INTEGRATION_INVALID_PATH');
  });
});
