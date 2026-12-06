import type { BackupManifest, BackupValidationIssue } from './types';

export interface CompatibilityResult {
  compatible: boolean;
  migrationsPending: boolean;
  issues: BackupValidationIssue[];
}

export function majorVersion(version: string): number | null {
  const match = /^(\d+)\./.exec(version);
  if (!match) return null;
  const value = Number.parseInt(match[1] ?? '', 10);
  return Number.isInteger(value) ? value : null;
}

export function evaluateFormatCompatibility(formatVersion: string): CompatibilityResult {
  const major = majorVersion(formatVersion);
  if (major === null) {
    return {
      compatible: false,
      migrationsPending: false,
      issues: [
        {
          code: 'FORMAT_UNSUPPORTED',
          severity: 'error',
          message: `Backup format version "${formatVersion}" is not valid.`,
        },
      ],
    };
  }
  if (major !== 1) {
    return {
      compatible: false,
      migrationsPending: false,
      issues: [
        {
          code: 'FORMAT_UNSUPPORTED',
          severity: 'error',
          message: `Backup format ${formatVersion} is not supported by this app version.`,
        },
      ],
    };
  }
  return { compatible: true, migrationsPending: false, issues: [] };
}

export function evaluateSchemaCompatibility(
  manifestSchemaVersion: number,
  currentSchemaVersion: number,
): CompatibilityResult {
  if (!Number.isInteger(manifestSchemaVersion) || manifestSchemaVersion < 1) {
    return {
      compatible: false,
      migrationsPending: false,
      issues: [
        {
          code: 'MANIFEST_INVALID',
          severity: 'error',
          message: 'The backup does not contain a valid database schema version.',
        },
      ],
    };
  }
  if (manifestSchemaVersion > currentSchemaVersion) {
    return {
      compatible: false,
      migrationsPending: false,
      issues: [
        {
          code: 'SCHEMA_TOO_NEW',
          severity: 'error',
          message: `The backup schema ${manifestSchemaVersion} is newer than this app schema ${currentSchemaVersion}. Update the app before restoring.`,
        },
      ],
    };
  }
  return {
    compatible: true,
    migrationsPending: manifestSchemaVersion < currentSchemaVersion,
    issues: [],
  };
}

export function manifestEvidencePaths(manifest: BackupManifest): Set<string> {
  return new Set(manifest.evidence.map((entry) => entry.relativePath));
}
