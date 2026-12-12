import { z } from 'zod';
import {
  ARCHIVAL_EXPORT_FORMAT,
  BACKUP_FORMAT,
  DATA_FORMAT_VERSION,
} from '@domain/data-management/types';

const hexSha256 = z.string().regex(/^[a-f0-9]{64}$/i);
const isoUtc = z.string().min(1);

export const backupEvidenceEntrySchema = z.object({
  evidenceId: z.string().min(1),
  relativePath: z.string().min(1),
  archivePath: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: hexSha256,
  mimeType: z.string().min(1),
});

export const backupAccountIdentitySchema = z.object({
  accountDbUuid: z.string().uuid(),
  accountId: z.string().uuid(),
  accountFingerprint: z.string().min(1).max(200),
  catalogueRevision: z.number().int().nonnegative(),
});

export const backupManifestSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.string().min(1),
  appVersion: z.string().min(1),
  dbSchemaVersion: z.number().int().positive(),
  exportVersion: z.string().min(1),
  metricDefinitionVersion: z.string().min(1),
  createdAtUtc: isoUtc,
  generator: z.string().min(1),
  account: backupAccountIdentitySchema.optional(),
  database: z.object({
    path: z.string().min(1),
    bytes: z.number().int().nonnegative(),
    sha256: hexSha256,
  }),
  evidence: z.array(backupEvidenceEntrySchema),
  missingEvidence: z.array(
    z.object({
      evidenceId: z.string().min(1),
      relativePath: z.string().min(1),
      reason: z.literal('file_missing'),
    }),
  ),
  tables: z.array(z.string().min(1)),
  recordCounts: z.record(z.string(), z.number().int().nonnegative()),
  fileCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
});

export const archivalExportEnvelopeSchema = z.object({
  format: z.literal(ARCHIVAL_EXPORT_FORMAT),
  formatVersion: z.string().min(1),
  appVersion: z.string().min(1).optional(),
  dbSchemaVersion: z.number().int().positive().optional(),
  exportVersion: z.string().min(1).optional(),
  metricDefinitionVersion: z.string().min(1).optional(),
  createdAtUtc: isoUtc.optional(),
  contentSha256: hexSha256.optional(),
  demoDataIncluded: z.boolean().optional(),
  tables: z.record(z.string(), z.array(z.unknown())),
  recordCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
});

export const dataBackupFileInputSchema = z.object({
  fileName: z.string().min(1).max(255),
});

export const dataArchivePathInputSchema = z.object({
  archivePath: z.string().min(1).max(4096),
});

export const dataStagingInputSchema = z.object({
  stagingId: z.string().uuid(),
});

export const dataRestoreScheduleInputSchema = z.object({
  stagingId: z.string().uuid(),
  confirmation: z.literal(true),
});

export const dataImportSessionInputSchema = z.object({
  sessionId: z.string().uuid(),
});

export const dataImportApplyInputSchema = z.object({
  sessionId: z.string().uuid(),
  confirmConflicts: z.boolean().optional().default(false),
});

export const DATA_FORMAT_VERSION_CURRENT = DATA_FORMAT_VERSION;
