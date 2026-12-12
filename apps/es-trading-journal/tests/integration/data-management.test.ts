import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import {
  applyPendingRestoreIfAny,
  finalizePendingRestore,
  recoverInterruptedRestore,
} from '@data/services/restore-service';
import { ArchiveError, createTarGz, readTarGz } from '@data/services/tar-archive';
import { ServiceError } from '@data/services/service-errors';
import { sha256Buffer } from '@data/services/fs-utils';
import { isSafeArchivePath } from '@domain/data-management/paths';
import { microsToDecimalString } from '@domain/data-management/csv';
import { BACKUP_MANIFEST_ENTRY } from '@domain/data-management/types';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lz8cAAAAAElFTkSuQmCC',
  'base64',
);

let root: string;
let runtime: JournalRuntime;
let evidencePath: string;

function open(dataRoot = root): JournalRuntime {
  return initializeDatabase({ dataRoot, migrationsDir, appVersion: 'test' });
}

function positionRow(db: JournalRuntime['db']): { id: string; net_pnl_micros: number | null } {
  return db
    .prepare(
      'SELECT id, net_pnl_micros FROM positions WHERE is_demo = 1 ORDER BY created_at_utc LIMIT 1',
    )
    .get() as { id: string; net_pnl_micros: number | null };
}

function attachEvidence(current: JournalRuntime): string {
  const position = positionRow(current.db);
  const image = join(root, 'chart.png');
  writeFileSync(image, PNG);
  const result = current.evidence.attachMany(
    { positionId: position.id, evidenceType: 'chart_context', capturedAtUtc: null, notes: null },
    [image],
  );
  expect(result.attached).toHaveLength(1);
  return result.attached[0]!.relativePath;
}

function rewriteArchive(
  sourcePath: string,
  destinationPath: string,
  mutate: (entries: Map<string, Buffer>) => void,
): void {
  const entries = readTarGz(readFileSync(sourcePath));
  mutate(entries);
  const rebuilt = createTarGz([...entries].map(([name, data]) => ({ name, data })));
  writeFileSync(destinationPath, rebuilt);
}

function unsafeTar(name: string, data: Buffer): Buffer {
  const block = Buffer.alloc(512, 0);
  const octal = (value: number, length: number) =>
    `${value.toString(8).padStart(length - 1, '0')}\0`;
  block.write(name, 0, 100, 'utf8');
  block.write(octal(0o644, 8), 100, 'ascii');
  block.write(octal(0, 8), 108, 'ascii');
  block.write(octal(0, 8), 116, 'ascii');
  block.write(octal(data.byteLength, 12), 124, 'ascii');
  block.write(octal(0, 12), 136, 'ascii');
  block.fill(0x20, 148, 156);
  block[156] = '0'.charCodeAt(0);
  block.write('ustar\0', 257, 'ascii');
  block.write('00', 263, 'ascii');
  let checksum = 0;
  for (const byte of block) checksum += byte;
  block.write(checksum.toString(8).padStart(6, '0'), 148, 'ascii');
  block[154] = 0;
  block[155] = 0x20;
  const padding = Buffer.alloc((512 - (data.byteLength % 512)) % 512, 0);
  return gzipSync(Buffer.concat([block, data, padding, Buffer.alloc(1024, 0)]));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'es-journal-data-'));
  runtime = open();
  runtime.trades.seedDemo();
  evidencePath = attachEvidence(runtime);
});

afterEach(() => {
  try {
    runtime.db.close();
  } catch {
    // Already closed by a restore test.
  }
  rmSync(root, { recursive: true, force: true });
});

describe('data management exports', () => {
  it('exports archival JSON without credentials and a flat analytical CSV', () => {
    const jsonPath = join(root, 'export.json');
    const json = runtime.data.exportJson(jsonPath);
    expect(json.formatVersion).toBe('1.0');
    expect(json.recordCounts.positions).toBeGreaterThan(0);
    expect(json.contentSha256).toMatch(/^[a-f0-9]{64}$/);
    const text = readFileSync(jsonPath, 'utf8');
    expect(text).toContain('"format": "es-trading-journal-export"');
    expect(text.toLowerCase()).not.toContain('password');
    expect(text.toLowerCase()).not.toContain('access_token');

    const csvPath = join(root, 'trades.csv');
    const csv = runtime.data.exportCsv(csvPath);
    expect(csv.rows).toBeGreaterThan(0);
    expect(csv.columns).toContain('position_id');
    const csvText = readFileSync(csvPath, 'utf8');
    expect(csvText.startsWith('\uFEFF')).toBe(true);
    expect(csvText).toContain('position_id,trading_date,session_name');
    expect(csvText.toLowerCase()).not.toContain('password');

    const auditText = JSON.stringify(
      runtime.db.prepare('SELECT action, details_json FROM audit_log').all(),
    ).toLowerCase();
    expect(auditText).not.toContain('password');
    expect(auditText).not.toContain('access_token');
  });

  it('refuses to write exports or backup copies over managed data', () => {
    const databaseBefore = readFileSync(join(root, 'journal.db'));
    expect(() => runtime.data.exportJson(join(root, 'journal.db'))).toThrow(ServiceError);
    expect(() => runtime.data.exportCsv(join(root, 'evidence', 'trades.csv'))).toThrow(
      ServiceError,
    );
    expect(readFileSync(join(root, 'journal.db'))).toEqual(databaseBefore);
    const backup = runtime.data.createBackup();
    expect(() => runtime.data.copyBackup(backup.fileName, join(root, 'journal.db'))).toThrow(
      ServiceError,
    );
    expect(readFileSync(join(root, 'journal.db'))).toEqual(databaseBefore);
  });

  it('blocks an export when a record contains a credential-like field', () => {
    runtime.db
      .prepare(
        `INSERT INTO integration_sources (id, source_type, display_name, platform, configuration_json)
         VALUES ('018f1f7e-7b3a-7c4d-8e2f-1234567890ab', 'manual', 'unsafe', 'manual', '{"password":"x"}')`,
      )
      .run();
    const path = join(root, 'blocked.json');
    expect(() => runtime.data.exportJson(path)).toThrow(ServiceError);
    expect(existsSync(path)).toBe(false);
    expect(() => runtime.data.createBackup()).toThrow(ServiceError);
  });

  it('blocks an export when free text contains a credential-like value', () => {
    runtime.db
      .prepare(
        `INSERT INTO integration_sources (id, source_type, display_name, platform, configuration_json)
         VALUES ('018f1f7e-7b3a-7c4d-8e2f-1234567890ac', 'manual', 'unsafe text', 'manual', '{"note":"login password=hunter2hunter2"}')`,
      )
      .run();
    const path = join(root, 'blocked-text.json');
    expect(() => runtime.data.exportJson(path)).toThrow(ServiceError);
    expect(existsSync(path)).toBe(false);
    expect(() => runtime.data.createBackup()).toThrow(ServiceError);
  });

  it('blocks token and api_token free text in JSON, CSV, and backup exports', () => {
    const position = positionRow(runtime.db);
    runtime.db
      .prepare('UPDATE positions SET external_position_id = ? WHERE id = ?')
      .run('token=abc123456', position.id);

    const jsonPath = join(root, 'blocked-token.json');
    expect(() => runtime.data.exportJson(jsonPath)).toThrow(ServiceError);
    expect(existsSync(jsonPath)).toBe(false);

    const csvPath = join(root, 'blocked-token.csv');
    expect(() => runtime.data.exportCsv(csvPath)).toThrow(ServiceError);
    expect(existsSync(csvPath)).toBe(false);

    expect(() => runtime.data.createBackup()).toThrow(ServiceError);
  });

  it('blocks token-named credential fields in JSON export and backup', () => {
    runtime.db
      .prepare(
        `INSERT INTO integration_sources (id, source_type, display_name, platform, configuration_json)
         VALUES ('018f1f7e-7b3a-7c4d-8e2f-1234567890ad', 'manual', 'unsafe field', 'manual', '{"api_token":"abc123"}')`,
      )
      .run();
    const path = join(root, 'blocked-token-field.json');
    expect(() => runtime.data.exportJson(path)).toThrow(ServiceError);
    expect(existsSync(path)).toBe(false);
    expect(() => runtime.data.createBackup()).toThrow(ServiceError);
  });

  it('blocks login, account number, investor password and salt fields in export and backup', () => {
    runtime.db
      .prepare(
        `INSERT INTO integration_sources (id, source_type, display_name, platform, configuration_json)
         VALUES ('018f1f7e-7b3a-7c4d-8e2f-1234567890ae', 'manual', 'unsafe identity', 'manual',
                 '{"login":"12345678","account_number":"98765432","investor_password":"hunter2","salt":"abc123"}')`,
      )
      .run();
    const path = join(root, 'blocked-identity.json');
    expect(() => runtime.data.exportJson(path)).toThrow(ServiceError);
    expect(existsSync(path)).toBe(false);
    expect(() => runtime.data.createBackup()).toThrow(ServiceError);
  });

  it('blocks investor password and salt free text in export and backup', () => {
    runtime.db
      .prepare(
        `INSERT INTO integration_sources (id, source_type, display_name, platform, configuration_json)
         VALUES ('018f1f7e-7b3a-7c4d-8e2f-1234567890af', 'manual', 'unsafe text', 'manual',
                 '{"note":"investor_password=hunter2 salt=abc123"}')`,
      )
      .run();
    const path = join(root, 'blocked-identity-text.json');
    expect(() => runtime.data.exportJson(path)).toThrow(ServiceError);
    expect(existsSync(path)).toBe(false);
    expect(() => runtime.data.createBackup()).toThrow(ServiceError);
  });

  it('formats micros exactly for analytical CSV values', () => {
    expect(microsToDecimalString(5000000000)).toBe('5000');
    expect(microsToDecimalString(1234567)).toBe('1.234567');
    expect(microsToDecimalString(-1234567)).toBe('-1.234567');
    expect(microsToDecimalString(null)).toBe('');
  });
});

describe('full backup and restore', () => {
  it('round-trips database and evidence with relationships intact', () => {
    const original = positionRow(runtime.db);
    const backup = runtime.data.createBackup();
    expect(backup.manifest.formatVersion).toBe('1.0');
    expect(backup.manifest.dbSchemaVersion).toBe(11);
    expect(backup.manifest.evidence).toHaveLength(1);
    expect(backup.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(runtime.data.listBackups().entries[0]?.status).toBe('ok');

    runtime.db.prepare('UPDATE positions SET net_pnl_micros = 1 WHERE id = ?').run(original.id);
    rmSync(join(root, evidencePath), { force: true });

    const staged = runtime.data.stageManagedRestore(backup.fileName);
    expect(staged.report.canRestore).toBe(true);
    runtime.data.scheduleRestore(staged.stagingId);
    runtime.db.close();

    const outcome = applyPendingRestoreIfAny(root);
    expect(outcome.applied).toBe(true);

    runtime = open();
    finalizePendingRestore(root);
    const restored = positionRow(runtime.db);
    expect(restored.net_pnl_micros).toBe(original.net_pnl_micros);
    expect(existsSync(join(root, evidencePath))).toBe(true);
    const evidenceRow = runtime.db.prepare('SELECT id FROM evidence_files LIMIT 1').get() as {
      id: string;
    };
    expect(runtime.evidence.check(evidenceRow.id).integrity).toBe('ok');
    expect(runtime.db.pragma('foreign_key_check')).toEqual([]);
    expect(runtime.data.recoveryStatus().lastResult?.status).toBe('applied');
    expect(runtime.data.recoveryStatus().pending).toBe(false);
  });

  it('ignores an interrupted backup temporary file and keeps prior backups usable', () => {
    const first = runtime.data.createBackup();
    const partial = join(runtime.data.backupsDirectory(), `${first.fileName}.interrupted.tmp`);
    writeFileSync(partial, 'partial archive');
    const history = runtime.data.listBackups();
    expect(history.entries.some((entry) => entry.fileName === first.fileName)).toBe(true);
    expect(history.entries.every((entry) => !entry.fileName.endsWith('.tmp'))).toBe(true);
    const second = runtime.data.createBackup();
    expect(second.fileName).not.toBe(first.fileName);
    expect(runtime.data.validateManagedBackup(first.fileName).canRestore).toBe(true);
  });

  it('discards a recovery state whose paths escape the restore folder', () => {
    const outside = join(root, 'outside');
    mkdirSync(outside, { recursive: true });
    const keep = join(outside, 'keep.txt');
    writeFileSync(keep, 'untouched');
    mkdirSync(join(root, 'restore'), { recursive: true });
    writeFileSync(
      join(root, 'restore', 'restore-state.json'),
      JSON.stringify({
        phase: 'swapping',
        stagingId: '00000000-0000-0000-0000-000000000000',
        stagingDir: outside,
        rollbackDir: outside,
        liveDatabase: join(root, 'journal.db'),
        liveEvidence: join(root, 'evidence'),
        safetyBackupFileName: null,
        startedAtUtc: new Date().toISOString(),
      }),
    );
    recoverInterruptedRestore(root);
    expect(readFileSync(keep, 'utf8')).toBe('untouched');
    expect(existsSync(join(root, 'restore', 'restore-state.json'))).toBe(false);
    expect(runtime.data.recoveryStatus().lastResult?.status).toBe('failed');
  });

  it('rolls back an applied restore when startup validation does not complete', () => {
    const original = positionRow(runtime.db);
    const backup = runtime.data.createBackup();
    runtime.db.prepare('UPDATE positions SET net_pnl_micros = 1 WHERE id = ?').run(original.id);
    const staged = runtime.data.stageManagedRestore(backup.fileName);
    runtime.data.scheduleRestore(staged.stagingId);
    runtime.db.close();

    const outcome = applyPendingRestoreIfAny(root);
    expect(outcome.applied).toBe(true);
    expect(existsSync(join(root, 'restore', 'pending-restore.json'))).toBe(true);

    recoverInterruptedRestore(root);
    runtime = open();
    const rolledBack = positionRow(runtime.db);
    expect(rolledBack.net_pnl_micros).toBe(1);
    expect(runtime.data.recoveryStatus().lastResult?.status).toBe('rolled_back');
    expect(runtime.data.recoveryStatus().pending).toBe(false);
  });

  it('refuses a corrupt archive and leaves existing data unchanged', () => {
    const corrupt = join(root, 'corrupt.esjournal-backup.tar.gz');
    writeFileSync(corrupt, 'not a backup');
    const before = runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as {
      count: number;
    };
    const report = runtime.data.validateArchive(corrupt);
    expect(report.canRestore).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'ARCHIVE_UNREADABLE')).toBe(true);
    expect(() => runtime.data.stageRestoreFromPath(corrupt)).toThrow(ServiceError);
    const after = runtime.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as {
      count: number;
    };
    expect(after.count).toBe(before.count);
  });

  it('records evidence that was already missing instead of failing the backup', () => {
    rmSync(join(root, evidencePath), { force: true });
    const backup = runtime.data.createBackup();
    expect(backup.manifest.evidence).toHaveLength(0);
    expect(backup.manifest.missingEvidence).toHaveLength(1);
    const report = runtime.data.validateArchive(join(root, 'backups', backup.fileName));
    expect(report.canRestore).toBe(true);
    expect(report.issues.some((issue) => issue.code === 'EVIDENCE_FILE_MISSING_AT_BACKUP')).toBe(
      true,
    );
  });

  it('rejects an archive whose manifest references missing evidence', () => {
    const backup = runtime.data.createBackup();
    const source = join(root, 'backups', backup.fileName);
    const damaged = join(root, 'missing-evidence.tar.gz');
    rewriteArchive(source, damaged, (entries) => {
      for (const name of [...entries.keys()]) {
        if (name.startsWith('evidence/')) entries.delete(name);
      }
    });
    const report = runtime.data.validateArchive(damaged);
    expect(report.canRestore).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'EVIDENCE_MISSING_IN_ARCHIVE')).toBe(true);
  });

  it('rejects a backup whose database has no schema version', () => {
    const backup = runtime.data.createBackup();
    const source = join(runtime.data.backupsDirectory(), backup.fileName);
    const empty = new Database(':memory:');
    const emptyBytes = empty.serialize();
    empty.close();
    const damaged = join(root, 'no-schema.tar.gz');
    rewriteArchive(source, damaged, (entries) => {
      const manifest = JSON.parse(entries.get(BACKUP_MANIFEST_ENTRY)!.toString('utf8')) as {
        database: { bytes: number; sha256: string };
        evidence: Array<{ bytes: number }>;
        totalBytes: number;
      };
      entries.set('database/journal.db', emptyBytes);
      manifest.database.bytes = emptyBytes.byteLength;
      manifest.database.sha256 = sha256Buffer(emptyBytes);
      manifest.totalBytes =
        emptyBytes.byteLength + manifest.evidence.reduce((sum, entry) => sum + entry.bytes, 0);
      entries.set(BACKUP_MANIFEST_ENTRY, Buffer.from(JSON.stringify(manifest)));
    });
    const report = runtime.data.validateArchive(damaged);
    expect(report.canRestore).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'SCHEMA_MANIFEST_MISMATCH')).toBe(true);
  });

  it('rejects a database hash mismatch', () => {
    const backup = runtime.data.createBackup();
    const source = join(root, 'backups', backup.fileName);
    const damaged = join(root, 'hash-mismatch.tar.gz');
    rewriteArchive(source, damaged, (entries) => {
      const db = entries.get('database/journal.db');
      if (db) {
        db[0] = (db[0] ?? 0) ^ 0xff;
        entries.set('database/journal.db', db);
      }
    });
    const report = runtime.data.validateArchive(damaged);
    expect(report.canRestore).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'DATABASE_HASH_MISMATCH')).toBe(true);
  });

  it('rejects a newer schema version', () => {
    const backup = runtime.data.createBackup();
    const source = join(root, 'backups', backup.fileName);
    const damaged = join(root, 'newer-schema.tar.gz');
    rewriteArchive(source, damaged, (entries) => {
      const manifest = JSON.parse(entries.get(BACKUP_MANIFEST_ENTRY)!.toString('utf8')) as Record<
        string,
        unknown
      >;
      manifest.dbSchemaVersion = 99;
      entries.set(BACKUP_MANIFEST_ENTRY, Buffer.from(JSON.stringify(manifest, null, 2)));
    });
    const report = runtime.data.validateArchive(damaged);
    expect(report.canRestore).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'SCHEMA_TOO_NEW')).toBe(true);
  });

  it('rejects a path traversal in the manifest evidence path', () => {
    const backup = runtime.data.createBackup();
    const source = join(root, 'backups', backup.fileName);
    const damaged = join(root, 'traversal.tar.gz');
    rewriteArchive(source, damaged, (entries) => {
      const manifest = JSON.parse(entries.get(BACKUP_MANIFEST_ENTRY)!.toString('utf8')) as {
        evidence: Array<{ relativePath: string }>;
      };
      manifest.evidence[0]!.relativePath = '../escape.png';
      entries.set(BACKUP_MANIFEST_ENTRY, Buffer.from(JSON.stringify(manifest, null, 2)));
    });
    const report = runtime.data.validateArchive(damaged);
    expect(report.canRestore).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'ARCHIVE_ENTRY_UNSAFE')).toBe(true);
  });

  it('rejects unsafe archive entry names', () => {
    expect(isSafeArchivePath('../evil')).toBe(false);
    expect(isSafeArchivePath('evidence/../../evil.png')).toBe(false);
    expect(isSafeArchivePath('C:/evil.png')).toBe(false);
    expect(isSafeArchivePath('/evil.png')).toBe(false);
    expect(() => createTarGz([{ name: '../evil', data: Buffer.from('x') }])).toThrow(ArchiveError);
    expect(() => readTarGz(unsafeTar('../evil', Buffer.from('x')))).toThrow(ArchiveError);
  });

  it('rejects a staged file changed after validation', () => {
    const backup = runtime.data.createBackup();
    const staged = runtime.data.stageManagedRestore(backup.fileName);
    const stagingRoot = join(root, 'restore', `staging-${staged.stagingId}`);
    writeFileSync(join(stagingRoot, 'journal.db'), 'tampered');
    expect(() => runtime.data.scheduleRestore(staged.stagingId)).toThrow(ServiceError);
  });
});

describe('restore recovery', () => {
  it('discards an unreadable pending restore marker', () => {
    mkdirSync(join(root, 'restore'), { recursive: true });
    writeFileSync(join(root, 'restore', 'pending-restore.json'), '{not json');
    const outcome = applyPendingRestoreIfAny(root);
    expect(outcome.applied).toBe(false);
    expect(outcome.message).toContain('unreadable');
    expect(runtime.data.recoveryStatus().pending).toBe(false);
    expect(runtime.data.recoveryStatus().lastResult?.status).toBe('failed');
  });

  it('rolls back an interrupted swap at startup', () => {
    const backup = runtime.data.createBackup();
    const staged = runtime.data.stageManagedRestore(backup.fileName);
    runtime.data.scheduleRestore(staged.stagingId);
    runtime.db.close();

    const rollback = join(root, 'restore', 'rollback-simulated');
    const pending = JSON.parse(
      readFileSync(join(root, 'restore', 'pending-restore.json'), 'utf8'),
    ) as { stagingId: string; stagingDir: string; safetyBackupFileName: string };
    mkdirSync(rollback, { recursive: true });
    renameSync(join(root, 'journal.db'), join(rollback, 'journal.db'));
    writeFileSync(
      join(root, 'restore', 'restore-state.json'),
      JSON.stringify({
        phase: 'swapping',
        stagingId: pending.stagingId,
        stagingDir: pending.stagingDir,
        rollbackDir: rollback,
        liveDatabase: join(root, 'journal.db'),
        liveEvidence: join(root, 'evidence'),
        safetyBackupFileName: pending.safetyBackupFileName,
        startedAtUtc: new Date().toISOString(),
      }),
    );
    recoverInterruptedRestore(root);
    expect(existsSync(join(root, 'journal.db'))).toBe(true);
    expect(existsSync(join(root, 'restore', 'restore-state.json'))).toBe(false);
    runtime = open();
    expect(positionRow(runtime.db).id).toBeTruthy();
    expect(runtime.data.recoveryStatus().lastResult?.status).toBe('rolled_back');
  });
});

describe('safe JSON import', () => {
  it('does not duplicate positions, executions, deals, or evidence on re-import', () => {
    const position = positionRow(runtime.db);
    runtime.db
      .prepare(
        `INSERT INTO deals
           (id, position_id, external_deal_id, side, quantity_micros, price_micros,
            occurred_at_utc, source)
         VALUES (?, ?, ?, 'buy', ?, ?, ?, 'demo')`,
      )
      .run(
        'deal-import-test',
        position.id,
        'external-deal-1',
        1_000_000,
        5_000_000_000,
        '2026-01-01T00:00:00.000Z',
      );
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const count = (table: string) =>
      (runtime.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number })
        .count;
    const before = {
      positions: count('positions'),
      executions: count('executions'),
      deals: count('deals'),
      evidence: count('evidence_files'),
    };
    const preview = runtime.data.previewImport(exportPath);
    expect(preview.totals.insertable).toBe(0);
    expect(preview.totals.duplicate).toBeGreaterThan(0);
    const result = runtime.data.applyImport(exportPath, false);
    expect(result.inserted).toBe(0);
    expect({
      positions: count('positions'),
      executions: count('executions'),
      deals: count('deals'),
      evidence: count('evidence_files'),
    }).toEqual(before);
  });

  it('reports conflicts and never overwrites existing rows', () => {
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const payload = JSON.parse(readFileSync(exportPath, 'utf8')) as {
      contentSha256?: string;
      tables: Record<string, Array<Record<string, unknown>>>;
    };
    delete payload.contentSha256;
    const account = payload.tables.trading_accounts?.[0];
    expect(account).toBeTruthy();
    account!.display_name = 'Edited outside the journal';
    writeFileSync(exportPath, JSON.stringify(payload));

    const preview = runtime.data.previewImport(exportPath);
    expect(preview.totals.conflict).toBeGreaterThan(0);
    expect(() => runtime.data.applyImport(exportPath, false)).toThrow(ServiceError);
    const result = runtime.data.applyImport(exportPath, true);
    expect(result.inserted).toBe(0);
    expect(result.skippedConflict).toBeGreaterThan(0);
    const stored = runtime.db
      .prepare('SELECT display_name FROM trading_accounts WHERE id = ?')
      .get(account!.id) as { display_name: string };
    expect(stored.display_name).not.toBe('Edited outside the journal');
  });

  it('reports partial records whose parent is missing', () => {
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const payload = JSON.parse(readFileSync(exportPath, 'utf8')) as {
      contentSha256?: string;
      tables: Record<string, unknown[]>;
    };
    delete payload.contentSha256;
    payload.tables.setups = [];
    writeFileSync(exportPath, JSON.stringify(payload));

    const secondRoot = mkdtempSync(join(tmpdir(), 'es-journal-import-'));
    const second = initializeDatabase({ dataRoot: secondRoot, migrationsDir, appVersion: 'test' });
    try {
      const preview = second.data.previewImport(exportPath);
      expect(preview.totals.incomplete).toBeGreaterThan(0);
      const result = second.data.applyImport(exportPath, true);
      const positions = second.db.prepare('SELECT COUNT(*) AS count FROM positions').get() as {
        count: number;
      };
      expect(positions.count).toBe(0);
      expect(result.skippedIncomplete).toBeGreaterThan(0);
    } finally {
      second.db.close();
      rmSync(secondRoot, { recursive: true, force: true });
    }
  });

  it('marks evidence metadata incomplete when its file is absent from the destination', () => {
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const secondRoot = mkdtempSync(join(tmpdir(), 'es-journal-import-'));
    const second = initializeDatabase({ dataRoot: secondRoot, migrationsDir, appVersion: 'test' });
    try {
      const preview = second.data.previewImport(exportPath);
      const evidence = preview.tables.find((table) => table.table === 'evidence_files');
      expect(evidence?.incomplete).toBe(1);
      const result = second.data.applyImport(exportPath, true);
      expect(result.skippedIncomplete).toBeGreaterThan(0);
      const evidenceCount = second.db
        .prepare('SELECT COUNT(*) AS count FROM evidence_files')
        .get() as { count: number };
      expect(evidenceCount.count).toBe(0);
    } finally {
      second.db.close();
      rmSync(secondRoot, { recursive: true, force: true });
    }
  });

  it('rejects an apply when the import file changed after preview', () => {
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const preview = runtime.data.previewImport(exportPath);
    runtime.db.prepare('UPDATE positions SET net_pnl_micros = 2 WHERE is_demo = 1').run();
    runtime.data.exportJson(exportPath);
    expect(() => runtime.data.applyImport(exportPath, false, preview.fileSha256)).toThrow(
      ServiceError,
    );
  });

  it('rejects an unsupported export format version', () => {
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const payload = JSON.parse(readFileSync(exportPath, 'utf8')) as {
      formatVersion: string;
    };
    payload.formatVersion = '2.0';
    writeFileSync(exportPath, JSON.stringify(payload));
    expect(() => runtime.data.previewImport(exportPath)).toThrow(ServiceError);
  });

  it('rejects an export with an edited integrity hash', () => {
    const exportPath = join(root, 'export.json');
    runtime.data.exportJson(exportPath);
    const payload = JSON.parse(readFileSync(exportPath, 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    payload.tables.trading_accounts = [];
    writeFileSync(exportPath, JSON.stringify(payload));
    expect(() => runtime.data.previewImport(exportPath)).toThrow(ServiceError);
  });
});
