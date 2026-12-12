import type { AnalyticsReport } from '@domain/analytics/types';
import type { AnalyticsReportResult } from '@shared/analytics-ipc';
import { analyticsQuerySchema, normalizeAnalyticsFilter } from '@shared/analytics-schemas';
import { formatZodIssues } from '@shared/trade-schemas';
import type { AnalyticsService } from './analytics-service';
import type { CrossAccountAnalyticsService } from './cross-account-analytics-service';
import { ServiceError } from './service-errors';

export interface ScopedAnalyticsServiceDeps {
  single: Pick<AnalyticsService, 'report'>;
  crossAccount: Pick<CrossAccountAnalyticsService, 'report'>;
}

/**
 * Routes a single selected account to the unchanged journal report and an all-account scope to
 * the read-only cross-account aggregation.
 */
export class ScopedAnalyticsService {
  constructor(private readonly deps: ScopedAnalyticsServiceDeps) {}

  report(query: unknown): AnalyticsReport {
    return this.deps.single.report(query);
  }

  reportScoped(query: unknown): AnalyticsReportResult {
    const parsed = analyticsQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The analytics filter is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const filter = normalizeAnalyticsFilter(parsed.data.filter);
    if (filter.accountId) {
      return { report: this.deps.single.report(query), accounts: [], diagnostics: [] };
    }
    return this.deps.crossAccount.report(query);
  }
}
