import { isAbsolute, resolve, sep } from 'node:path';

export interface LocalOutboxPathContext {
  /** Used when the caller leaves the path empty. */
  fallback: string;
  /**
   * Paths that must never overlap the outbox: the account database files, the evidence root,
   * the backup root, and the journal/workspace databases.
   */
  protectedPaths: readonly string[];
  /** Outbox folders already claimed by another source. */
  otherOutboxPaths?: readonly string[];
}

export type LocalOutboxPathResult =
  | { ok: true; path: string }
  | {
      ok: false;
      code: 'INTEGRATION_INVALID_PATH' | 'INTEGRATION_PATH_CONFLICT';
      message: string;
    };

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function comparisonKey(value: string): string {
  const normalized = resolve(value);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function isInside(parent: string, child: string): boolean {
  return child !== parent && child.startsWith(`${parent}${sep}`);
}

/**
 * Resolves one local JSONL outbox folder. The v1 source is local-only: URLs, UNC shares and
 * relative paths fail closed. The outbox must also stay disjoint from every other managed
 * path concept so a source cannot silently point at an account database, evidence root or
 * backup root.
 */
export function resolveLocalOutboxPath(
  input: string | null,
  context: LocalOutboxPathContext,
): LocalOutboxPathResult {
  const raw = input?.trim() ?? '';
  const candidate = raw === '' ? context.fallback : raw;

  if (hasControlCharacter(candidate)) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path contains an unsupported control character.',
    };
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) || candidate.startsWith('\\\\')) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path must be a local folder, not a URL or network share.',
    };
  }
  // POSIX network paths (`//host/share`) are never local, even though Node accepts them.
  if (candidate.startsWith('//')) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path must be a local folder, not a network share.',
    };
  }
  if (!isAbsolute(candidate)) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path must be an absolute local folder.',
    };
  }

  const resolved = resolve(candidate);
  const key = comparisonKey(resolved);

  for (const protectedPath of context.protectedPaths) {
    const protectedKey = comparisonKey(protectedPath);
    if (
      key === protectedKey ||
      isInside(key, protectedKey) ||
      isInside(protectedKey, key)
    ) {
      return {
        ok: false,
        code: 'INTEGRATION_PATH_CONFLICT',
        message:
          'The outbox folder must be separate from account databases, the evidence root and the backup root.',
      };
    }
  }

  for (const other of context.otherOutboxPaths ?? []) {
    if (key === comparisonKey(other)) {
      return {
        ok: false,
        code: 'INTEGRATION_PATH_CONFLICT',
        message: 'Another account source already uses this outbox folder.',
      };
    }
  }

  return { ok: true, path: resolved };
}
