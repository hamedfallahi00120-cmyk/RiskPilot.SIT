import { findSensitiveKeys, findSensitiveText } from '@domain/data-management/sensitive';
import {
  ARCHIVAL_EXPORT_FORMAT,
  DATA_FORMAT_VERSION,
  type ArchivalExportPayload,
  type CsvExportSummary,
  type ExportSummary,
} from '@domain/data-management/types';
import { FLAT_TRADE_COLUMNS, rowsToCsv } from '@domain/data-management/csv';
import { EXPORT_VERSION, METRIC_DEFINITION_VERSION } from '@shared/constants';
import type { JournalDatabase } from '../db/connection';
import { dumpExportTables, readFlatTradeRows } from './journal-data';
import { sha256Buffer, writeFileAtomic } from './fs-utils';
import { ServiceError } from './service-errors';

export class DataExportService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly appVersion: string,
    private readonly schemaVersion: number,
  ) {}

  buildArchivalPayload(): ArchivalExportPayload {
    const { tables, recordCounts } = dumpExportTables(this.db);
    const sensitive = findSensitiveKeys(tables);
    const sensitiveText = findSensitiveText(tables);
    if (sensitive.length > 0 || sensitiveText.length > 0) {
      throw new ServiceError(
        'EXPORT_SECRET_DETECTED',
        'The export was blocked because a record appears to contain a credential field or value.',
        { fields: [...sensitive, ...sensitiveText].join(', ') },
      );
    }
    const contentSha256 = sha256Buffer(JSON.stringify({ tables, recordCounts }));
    const demoDataIncluded = Object.values(tables).some((rows) =>
      rows.some((row) => row.is_demo === 1 || row.source === 'demo'),
    );
    return {
      format: ARCHIVAL_EXPORT_FORMAT,
      formatVersion: DATA_FORMAT_VERSION,
      appVersion: this.appVersion,
      dbSchemaVersion: this.schemaVersion,
      exportVersion: EXPORT_VERSION,
      metricDefinitionVersion: METRIC_DEFINITION_VERSION,
      createdAtUtc: new Date().toISOString(),
      contentSha256,
      demoDataIncluded,
      tables,
      recordCounts,
    };
  }

  exportJson(destinationPath: string): ExportSummary {
    const payload = this.buildArchivalPayload();
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    writeFileAtomic(destinationPath, serialized);
    return {
      path: destinationPath,
      formatVersion: payload.formatVersion,
      bytes: Buffer.byteLength(serialized, 'utf8'),
      contentSha256: payload.contentSha256,
      recordCounts: payload.recordCounts,
      demoDataIncluded: payload.demoDataIncluded,
      createdAtUtc: payload.createdAtUtc,
    };
  }

  exportCsv(destinationPath: string): CsvExportSummary {
    const rows = readFlatTradeRows(this.db);
    const sensitive = findSensitiveKeys(rows);
    const sensitiveText = findSensitiveText(rows);
    if (sensitive.length > 0 || sensitiveText.length > 0) {
      throw new ServiceError(
        'EXPORT_SECRET_DETECTED',
        'The export was blocked because a record appears to contain a credential field or value.',
        { fields: [...sensitive, ...sensitiveText].join(', ') },
      );
    }
    const csv = rowsToCsv(FLAT_TRADE_COLUMNS, rows);
    const serialized = `\uFEFF${csv}`;
    writeFileAtomic(destinationPath, serialized);
    return {
      path: destinationPath,
      bytes: Buffer.byteLength(serialized, 'utf8'),
      rows: rows.length,
      columns: [...FLAT_TRADE_COLUMNS],
      createdAtUtc: new Date().toISOString(),
    };
  }
}
