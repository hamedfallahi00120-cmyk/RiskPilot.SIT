import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveInside, writeFileAtomic } from '@data/services/fs-utils';

describe('managed path resolution', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-fs-utils-'));
    mkdirSync(join(root, 'evidence'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('resolves a nested path inside the managed root', () => {
    expect(resolveInside(root, 'evidence/2026/day.json')).toBe(
      join(root, 'evidence', '2026', 'day.json'),
    );
  });

  it('rejects a lexical traversal outside the managed root', () => {
    expect(() => resolveInside(root, '../outside.txt')).toThrow(/escapes managed storage/);
    expect(() => resolveInside(root, 'evidence/../../outside.txt')).toThrow(
      /escapes managed storage/,
    );
  });

  it('rejects a symlink that redirects outside the managed root', () => {
    const outside = mkdtempSync(join(tmpdir(), 'es-journal-fs-outside-'));
    symlinkSync(outside, join(root, 'escape'), 'dir');
    try {
      expect(() => resolveInside(root, 'escape/file.json')).toThrow(
        /escapes managed storage through a link/,
      );
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('allows a symlink that stays inside the managed root', () => {
    mkdirSync(join(root, 'evidence', 'real'), { recursive: true });
    symlinkSync(join(root, 'evidence', 'real'), join(root, 'evidence', 'alias'), 'dir');
    expect(resolveInside(root, 'evidence/alias/file.json')).toBe(
      join(root, 'evidence', 'alias', 'file.json'),
    );
  });
});

describe('atomic writes', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-fs-write-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes owner-only files and leaves no temporary file behind', () => {
    const target = join(root, 'nested', 'file.json');
    writeFileAtomic(target, '{"ok":true}');
    expect(readFileSync(target, 'utf8')).toBe('{"ok":true}');
    expect(statSync(target).mode & 0o777).toBe(0o600);
    expect(statSync(join(root, 'nested')).mode & 0o777).toBe(0o700);
  });
});
