import { buildAnalyticsReport } from '@domain/analytics/report';
import { resolveAnalyticsScope } from '@domain/analytics/scope';
import type { AnalyticsFilter, AnalyticsOptions, AnalyticsReport } from '@domain/analytics/types';
import { METRIC_DEFINITION_VERSION } from '@shared/constants';
import { analyticsQuerySchema, normalizeAnalyticsFilter } from '@shared/analytics-schemas';
import { formatZodIssues } from '@shared/trade-schemas';
import type { AccountRepository } from '../repositories/account-repository';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import type { SessionRepository } from '../repositories/session-repository';
import type { SetupTypeRepository } from '../repositories/setup-type-repository';
import type { AnalyticsRepository } from '../repositories/analytics-repository';
import { buildAnalyticsOptions } from './analytics-options';
import {
  groupPsychologyByPosition,
  groupSpecsByInstrument,
  toAnalyticsPosition,
} from './analytics-position-mapper';
import { ServiceError } from './service-errors';

export interface AnalyticsServiceDeps {
  analytics: AnalyticsRepository;
  accounts: AccountRepository;
  instruments: InstrumentRepository;
  setupTypes: SetupTypeRepository;
  sessions: SessionRepository;
}

export class AnalyticsService {
  constructor(private readonly deps: AnalyticsServiceDeps) {}

  report(query: unknown): AnalyticsReport {
    const parsed = analyticsQuerySchema.safeParse(query ?? {});
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The analytics filter is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const filter = normalizeAnalyticsFilter(parsed.data.filter);

    const rows = this.deps.analytics.listClosedPositions(filter);
    const instrumentIds = [...new Set(rows.map((row) => row.instrument_id))];
    const specs = this.deps.analytics.listSpecs(instrumentIds);
    const psychology = this.deps.analytics.listPsychology(rows.map((row) => row.id));
    const specsByInstrument = groupSpecsByInstrument(specs);
    const psychologyByPosition = groupPsychologyByPosition(psychology);

    let positions = rows.map((row) =>
      toAnalyticsPosition(
        row,
        specsByInstrument.get(row.instrument_id) ?? [],
        psychologyByPosition.get(row.id) ?? [],
      ),
    );

    const psychologyFlag = filter.psychologyFlag;
    if (psychologyFlag) {
      positions = positions.filter(
        (position) => position.psychology?.flags[psychologyFlag] === true,
      );
    }

    const resolvedScope = resolveAnalyticsScope(filter.scope, positions);
    const scopeDefaulted = filter.scope === 'default';
    const scopedFilter: AnalyticsFilter = {
      ...filter,
      scope: resolvedScope === 'all' ? 'all' : resolvedScope,
    };

    const counts = this.deps.analytics.countOpenPositions(scopedFilter);
    const startingBalanceMicros = this.resolveStartingBalance(filter);
    const options = this.buildOptions();

    return buildAnalyticsReport({
      filters: scopedFilter,
      resolvedScope,
      scopeDefaulted,
      positions,
      startingBalanceMicros,
      openPositions: counts.open,
      partiallyClosedPositions: counts.partiallyClosed,
      demoIncluded: filter.demo !== 'exclude',
      options,
      metricDefinitionVersion: METRIC_DEFINITION_VERSION,
      generatedAtUtc: new Date().toISOString(),
    });
  }

  private resolveStartingBalance(filter: AnalyticsFilter): number {
    if (!filter.accountId) return 0;
    const account = this.deps.accounts
      .list({ includeDemo: true })
      .find((item) => item.id === filter.accountId);
    return account?.startingBalanceMicros ?? 0;
  }

  private buildOptions(): AnalyticsOptions {
    return buildAnalyticsOptions({
      accounts: this.deps.accounts.list({ includeDemo: true }).map((account) => ({
        id: account.id,
        alias: account.accountAlias,
        currency: account.baseCurrency,
        isDemo: account.isDemo,
      })),
      instruments: this.deps.instruments.list({ includeInactive: true }).map((instrument) => ({
        id: instrument.id,
        symbol: instrument.symbol,
        displayName: instrument.displayName,
        assetClass: instrument.assetClass,
        currency: instrument.currency,
      })),
      setupTypes: this.deps.setupTypes.list({ includeInactive: true }).map((setupType) => ({
        id: setupType.id,
        nameEn: setupType.nameEn,
        nameFa: setupType.nameFa,
      })),
      sessions: this.deps.sessions.list({ includeInactive: true }).map((session) => session.name),
      distinct: this.deps.analytics.listDistinctValues(),
    });
  }
}
