import { describe, expect, it } from 'vitest';
import {
  createPreviewDataManagement,
  PREVIEW_SIMULATED_HASH,
} from '@/services/preview-data-management';
import { DB_SCHEMA_VERSION } from '@shared/constants';

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

describe('preview data management simulation', () => {
  it('marks backups as simulated and reports the shared schema version', async () => {
    const bridge = createPreviewDataManagement();
    const backup = await bridge.createBackup();

    expect(backup.simulated).toBe(true);
    expect(backup.bytes).toBe(0);
    expect(backup.sha256).toBe(PREVIEW_SIMULATED_HASH);
    expect(backup.sha256).not.toMatch(SHA256_PATTERN);
    expect(backup.manifest.dbSchemaVersion).toBe(DB_SCHEMA_VERSION);
    expect(backup.manifest.database.sha256).toBe(PREVIEW_SIMULATED_HASH);
    expect(backup.manifest.database.sha256).not.toMatch(SHA256_PATTERN);

    const list = await bridge.listBackups();
    expect(list.simulated).toBe(true);
    expect(list.entries).toHaveLength(1);
    expect(list.entries[0]?.simulated).toBe(true);
    expect(list.entries[0]?.status).toBe('simulated');
    expect(list.entries[0]?.dbSchemaVersion).toBe(DB_SCHEMA_VERSION);
  });

  it('never reports a simulated backup as restorable', async () => {
    const bridge = createPreviewDataManagement();
    const report = await bridge.validateBackup('preview-backup-1');

    expect(report.simulated).toBe(true);
    expect(report.canRestore).toBe(false);
    expect(report.compatible).toBe(false);
    expect(report.archiveSha256).toBeNull();
    expect(report.dbSchemaVersion).toBe(DB_SCHEMA_VERSION);
    expect(report.currentSchemaVersion).toBe(DB_SCHEMA_VERSION);
    expect(report.issues.some((issue) => issue.message.includes('simulated'))).toBe(true);
  });

  it('labels exports and imports as simulations without fabricated hashes', async () => {
    const bridge = createPreviewDataManagement();

    const json = await bridge.exportJson();
    expect(json?.simulated).toBe(true);
    expect(json?.bytes).toBe(0);
    expect(json?.contentSha256).toBe(PREVIEW_SIMULATED_HASH);
    expect(json?.contentSha256).not.toMatch(SHA256_PATTERN);

    const csv = await bridge.exportCsv();
    expect(csv?.simulated).toBe(true);
    expect(csv?.bytes).toBe(0);

    const picked = await bridge.pickAndPreviewImport();
    expect(picked?.preview.simulated).toBe(true);
    expect(picked?.preview.canApply).toBe(false);
    expect(picked?.preview.dbSchemaVersion).toBe(DB_SCHEMA_VERSION);
    expect(picked?.preview.fileSha256).toBe(PREVIEW_SIMULATED_HASH);
    expect(picked?.preview.fileSha256).not.toMatch(SHA256_PATTERN);

    const applied = await bridge.applyImport('preview-session');
    expect(applied.simulated).toBe(true);
    expect(applied.inserted).toBe(0);
  });
});
