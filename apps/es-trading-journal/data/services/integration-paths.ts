import {
  canonicalizeLocalPath,
  hasControlCharacter,
  isInsidePath,
  isNetworkPath,
  nodeLocalPathInspector,
  pathComparisonKey,
  type LocalPathInspector,
} from './local-paths';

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
  /** Test seam for link/reparse inspection. */
  inspector?: LocalPathInspector;
}

export type LocalOutboxPathResult =
  | { ok: true; path: string }
  | {
      ok: false;
      code: 'INTEGRATION_INVALID_PATH' | 'INTEGRATION_PATH_CONFLICT';
      message: string;
    };

/**
 * Resolves one local JSONL outbox folder. The v1 source is local-only: URLs, UNC shares,
 * device paths and relative paths fail closed. Database storage paths are intentionally
 * handled elsewhere: an account database may live on a removable drive, but an outbox root
 * must be a local folder.
 *
 * The resolved path is canonicalized before every comparison so a symlink, junction or
 * reparse point cannot hide a protected database, evidence root, backup root, or network
 * target behind a benign-looking path. The outbox root itself must not be a link: a link
 * could be swapped after configuration, so it is revalidated at use time too.
 */
export function resolveLocalOutboxPath(
  input: string | null,
  context: LocalOutboxPathContext,
): LocalOutboxPathResult {
  const inspector = context.inspector ?? nodeLocalPathInspector;
  const raw = input?.trim() ?? '';
  const candidate = raw === '' ? context.fallback : raw;

  if (hasControlCharacter(candidate)) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path contains an unsupported control character.',
    };
  }
  if (isNetworkPath(candidate)) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path must be a local folder, not a URL or network share.',
    };
  }
  if (!inspector.isAbsolute(candidate)) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox path must be an absolute local folder.',
    };
  }

  const inspected = canonicalizeLocalPath(candidate, inspector);
  if (inspected.isLink) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message:
        'The outbox folder must be a real local folder, not a symbolic link, junction, or reparse point.',
    };
  }
  if (isNetworkPath(inspected.canonical)) {
    return {
      ok: false,
      code: 'INTEGRATION_INVALID_PATH',
      message: 'The outbox folder resolves to a network share, which is not supported.',
    };
  }

  const key = pathComparisonKey(inspected.canonical);

  for (const protectedPath of context.protectedPaths) {
    const protectedKey = pathComparisonKey(
      canonicalizeLocalPath(protectedPath, inspector).canonical,
    );
    if (
      key === protectedKey ||
      isInsidePath(key, protectedKey) ||
      isInsidePath(protectedKey, key)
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
    const otherKey = pathComparisonKey(canonicalizeLocalPath(other, inspector).canonical);
    if (key === otherKey) {
      return {
        ok: false,
        code: 'INTEGRATION_PATH_CONFLICT',
        message: 'Another account source already uses this outbox folder.',
      };
    }
  }

  return { ok: true, path: inspected.canonical };
}
