import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  detectFilePermissionWarning,
  permissionWarningFor,
} from '@data/services/local-permissions';

describe('file permission warnings', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-permissions-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('warns on Windows because ACLs do not enforce POSIX modes', () => {
    expect(permissionWarningFor('win32', 0)).toBe('windows_acl_only');
    expect(permissionWarningFor('win32', 0o055)).toBe('windows_acl_only');
  });

  it('accepts owner-only modes on POSIX', () => {
    expect(permissionWarningFor('linux', 0)).toBeNull();
    expect(permissionWarningFor('linux', 0o700 & 0o077)).toBeNull();
  });

  it('warns when group or other bits remain', () => {
    expect(permissionWarningFor('linux', 0o044)).toBe('filesystem_ignores_modes');
    expect(permissionWarningFor('linux', 0o002)).toBe('filesystem_ignores_modes');
    expect(permissionWarningFor('darwin', 0o055)).toBe('filesystem_ignores_modes');
  });

  it('detects the mode of an existing target', () => {
    const folder = join(root, 'private');
    writeFileSync(folder, '');
    chmodSync(folder, 0o600);
    expect(detectFilePermissionWarning(folder, 'linux')).toBeNull();

    chmodSync(folder, 0o644);
    expect(detectFilePermissionWarning(folder, 'linux')).toBe('filesystem_ignores_modes');
  });

  it('reports the Windows warning for an existing target', () => {
    const folder = join(root, 'private');
    writeFileSync(folder, '');
    expect(detectFilePermissionWarning(folder, 'win32')).toBe('windows_acl_only');
  });

  it('returns null for a missing target instead of throwing', () => {
    expect(detectFilePermissionWarning(join(root, 'missing'))).toBeNull();
  });
});
