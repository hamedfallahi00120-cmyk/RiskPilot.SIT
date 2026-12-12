import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

export function writeFileAtomic(destination: string, data: Buffer | string, mode = 0o600): void {
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(temporary, 'w', mode);
    try {
      writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, destination);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function sha256Buffer(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function sha256File(path: string): string {
  return sha256Buffer(readFileSync(path));
}

export function ensureDirectory(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
}

function canonicalOrNearestExisting(value: string): string {
  let current = resolve(value);
  for (;;) {
    try {
      return realpathSync.native(current);
    } catch {
      const parent = dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

function isWithin(base: string, target: string): boolean {
  if (target === base) return true;
  const prefix = base.endsWith(sep) ? base : `${base}${sep}`;
  return target.startsWith(prefix);
}

/**
 * Resolves a managed relative path. The lexical check rejects `..`; the canonical check
 * then rejects a symlink or junction inside the managed root that redirects the target
 * outside it. Non-existent write targets are checked through their nearest existing parent.
 */
export function resolveInside(root: string, relativePath: string): string {
  const base = resolve(root);
  const target = resolve(join(root, relativePath));
  if (!isWithin(base, target)) {
    throw new Error('The path escapes managed storage.');
  }
  const canonicalBase = canonicalOrNearestExisting(base);
  const canonicalTarget = canonicalOrNearestExisting(target);
  if (!isWithin(canonicalBase, canonicalTarget)) {
    throw new Error('The path escapes managed storage through a link.');
  }
  return target;
}

export function fileExists(path: string): boolean {
  return existsSync(path);
}
