import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

/**
 * Indirection over the filesystem so path rules can be unit-tested for Windows without a
 * Windows runner. Production uses the platform-native `node:path` and `node:fs`.
 */
export interface LocalPathInspector {
  resolve(value: string): string;
  isAbsolute(value: string): boolean;
  /** Returns the canonical target, or null when the path cannot be resolved. */
  realpath(value: string): string | null;
  isLink(value: string): boolean;
  dirname(value: string): string;
  basename(value: string): string;
  join(...parts: string[]): string;
}

export interface CanonicalPath {
  canonical: string;
  /** True when the path itself is a symbolic link, junction, or reparse point. */
  isLink: boolean;
}

function stripWindowsNamespacePrefix(value: string): string {
  if (/^\\\\\?\\UNC\\/i.test(value)) return `\\\\${value.slice(8)}`;
  if (value.startsWith('\\\\?\\') || value.startsWith('\\\\.\\')) return value.slice(4);
  return value;
}

function safeRealpath(value: string): string | null {
  try {
    return stripWindowsNamespacePrefix(realpathSync(value));
  } catch {
    return null;
  }
}

function isSymbolicLink(value: string): boolean {
  try {
    return lstatSync(value).isSymbolicLink();
  } catch {
    return false;
  }
}

export const nodeLocalPathInspector: LocalPathInspector = {
  resolve,
  isAbsolute,
  realpath: safeRealpath,
  isLink: isSymbolicLink,
  dirname,
  basename,
  join,
};

/**
 * Resolves the longest existing prefix, then re-attaches the missing suffix. A non-existent
 * outbox folder therefore keeps its intended path instead of collapsing to `/` or the drive
 * root, and protected paths that do not exist yet still compare correctly.
 */
export function canonicalizeLocalPath(
  value: string,
  inspector: LocalPathInspector = nodeLocalPathInspector,
): CanonicalPath {
  const resolved = inspector.resolve(value);
  if (inspector.isLink(resolved)) {
    return { canonical: inspector.realpath(resolved) ?? resolved, isLink: true };
  }
  const missing: string[] = [];
  let current = resolved;
  for (;;) {
    const real = inspector.realpath(current);
    if (real !== null) {
      return {
        canonical: missing.length === 0 ? real : inspector.join(real, ...missing.reverse()),
        isLink: false,
      };
    }
    const parent = inspector.dirname(current);
    if (parent === current) return { canonical: resolved, isLink: false };
    missing.push(inspector.basename(current));
    current = parent;
  }
}

/** Case-folds on Windows and strips trailing separators so comparisons match the OS. */
export function pathComparisonKey(
  value: string,
  platform: NodeJS.Platform | string = process.platform,
): string {
  const normalized = value.replace(/\\/g, '/');
  const withoutTrailing = normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
  return platform === 'win32' ? withoutTrailing.toLowerCase() : withoutTrailing;
}

/**
 * True for URLs, UNC shares, device paths and forward-slash network paths. A bare drive
 * letter (`C:\\outbox`) is local and is not matched.
 */
export function isNetworkPath(value: string): boolean {
  const trimmed = value.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[a-z]:[\\/]/i.test(trimmed)) return true;
  return trimmed.startsWith('\\\\') || trimmed.startsWith('//');
}

export function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Boundary-safe containment: `/a/bc` is not inside `/a/b`. */
export function isInsidePath(candidateKey: string, parentKey: string): boolean {
  if (candidateKey === parentKey) return false;
  return candidateKey.startsWith(parentKey.endsWith('/') ? parentKey : `${parentKey}/`);
}
