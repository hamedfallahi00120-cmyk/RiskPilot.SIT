/**
 * Surfaced when the target filesystem cannot enforce the owner-only file modes the app
 * writes. The renderer translates this code; no user path or credential is included.
 */
export type FilePermissionWarningCode = 'windows_acl_only' | 'filesystem_ignores_modes';
