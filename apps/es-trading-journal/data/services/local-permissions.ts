import { statSync } from 'node:fs';
import type { FilePermissionWarningCode } from '@domain/security/permissions';

/** The app writes owner-only modes (0o700 folders, 0o600 files). */
const OWNER_ONLY_MASK = 0o077;

/**
 * Pure decision table so the Windows branch is testable on any runner.
 * Windows enforces ACLs, not POSIX modes, so it always warns. Elsewhere, remaining
 * group/other bits mean the filesystem did not apply the requested owner-only mode.
 */
export function permissionWarningFor(
  platform: NodeJS.Platform | string,
  modeMask: number | null,
): FilePermissionWarningCode | null {
  if (platform === 'win32') return 'windows_acl_only';
  if (modeMask !== null && (modeMask & OWNER_ONLY_MASK) !== 0) return 'filesystem_ignores_modes';
  return null;
}

/**
 * Warns when the target cannot enforce the app's owner-only file modes. The path is used
 * only for the stat call and is never included in the warning.
 */
export function detectFilePermissionWarning(
  target: string,
  platform: NodeJS.Platform | string = process.platform,
): FilePermissionWarningCode | null {
  try {
    return permissionWarningFor(platform, statSync(target).mode & OWNER_ONLY_MASK);
  } catch {
    return null;
  }
}
