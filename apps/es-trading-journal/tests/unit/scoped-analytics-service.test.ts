import { describe, expect, it } from 'vitest';
import { ScopedAnalyticsService } from '@data/services/scoped-analytics-service';
import { ServiceError } from '@data/services/service-errors';
import type { AnalyticsReport } from '@domain/analytics/types';
import type { AnalyticsReportResult } from '@shared/analytics-ipc';

const report = { marker: 'report' } as unknown as AnalyticsReport;
const scoped = {
  report,
  accounts: [],
  diagnostics: [],
} as unknown as AnalyticsReportResult;

function service() {
  const calls: string[] = [];
  const scopedService = new ScopedAnalyticsService({
    single: {
      report: () => {
        calls.push('single');
        return report;
      },
    },
    crossAccount: {
      report: () => {
        calls.push('cross-account');
        return scoped;
      },
    },
  });
  return { scopedService, calls };
}

describe('scoped analytics routing', () => {
  it('keeps a selected account on the existing single-account report', () => {
    const { scopedService, calls } = service();
    const result = scopedService.reportScoped({ filter: { accountId: 'account-a' } });

    expect(calls).toEqual(['single']);
    expect(result.report).toBe(report);
    expect(result.accounts).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  });

  it('routes an all-account scope to the cross-account aggregation', () => {
    const { scopedService, calls } = service();
    const result = scopedService.reportScoped({ filter: {} });

    expect(calls).toEqual(['cross-account']);
    expect(result).toBe(scoped);
  });

  it('rejects an invalid analytics query before routing', () => {
    const { scopedService, calls } = service();
    expect(() => scopedService.reportScoped({ filter: { minSample: -1 } })).toThrow(ServiceError);
    expect(calls).toEqual([]);
  });
});
