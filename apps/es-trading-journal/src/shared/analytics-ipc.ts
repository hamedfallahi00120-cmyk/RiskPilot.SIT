import type { AnalyticsQueryPayload, AnalyticsReport } from '@domain/analytics/types';

export interface AnalyticsBridge {
  report(query: AnalyticsQueryPayload): Promise<AnalyticsReport>;
}
