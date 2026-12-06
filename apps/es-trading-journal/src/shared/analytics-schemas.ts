import { z } from 'zod';
import { BEHAVIOUR_FLAGS } from '@domain/review/types';
import { CONTEXT_QUALITIES, RULE_ADHERENCE_VALUES, TRADE_SOURCES } from '@domain/trading/types';
import {
  ANALYTICS_DEMO_MODES,
  ANALYTICS_SCOPES,
  type AnalyticsFilter,
} from '@domain/analytics/types';
import { isoDateSchema } from './trade-schemas';

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();

export const analyticsFilterSchema = z
  .object({
    fromDate: isoDateSchema.nullable().optional(),
    toDate: isoDateSchema.nullable().optional(),
    accountId: z.string().trim().min(1).max(80).nullable().optional(),
    instrumentId: z.string().trim().min(1).max(80).nullable().optional(),
    scope: z.enum(ANALYTICS_SCOPES).optional(),
    source: z.enum(TRADE_SOURCES).nullable().optional(),
    sessionName: nullableText(120),
    setupTypeId: z.string().trim().min(1).max(80).nullable().optional(),
    entryLocation: nullableText(200),
    marketCondition: nullableText(200),
    contextQuality: z.enum(CONTEXT_QUALITIES).nullable().optional(),
    ruleAdherence: z.enum(RULE_ADHERENCE_VALUES).nullable().optional(),
    psychologyFlag: z.enum(BEHAVIOUR_FLAGS).nullable().optional(),
    demo: z.enum(ANALYTICS_DEMO_MODES).optional(),
    minSample: z.number().int().min(1).max(1000).optional(),
  })
  .strict();

export const analyticsQuerySchema = z
  .object({
    filter: analyticsFilterSchema.optional(),
  })
  .strict();

export const DEFAULT_ANALYTICS_FILTER: AnalyticsFilter = {
  fromDate: null,
  toDate: null,
  accountId: null,
  instrumentId: null,
  scope: 'default',
  source: null,
  sessionName: null,
  setupTypeId: null,
  entryLocation: null,
  marketCondition: null,
  contextQuality: null,
  ruleAdherence: null,
  psychologyFlag: null,
  demo: 'exclude',
  minSample: 10,
};

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function normalizeAnalyticsFilter(
  input: Partial<AnalyticsFilter> | undefined,
): AnalyticsFilter {
  return {
    fromDate: clean(input?.fromDate),
    toDate: clean(input?.toDate),
    accountId: clean(input?.accountId),
    instrumentId: clean(input?.instrumentId),
    scope: input?.scope ?? DEFAULT_ANALYTICS_FILTER.scope,
    source: input?.source ?? null,
    sessionName: clean(input?.sessionName),
    setupTypeId: clean(input?.setupTypeId),
    entryLocation: clean(input?.entryLocation),
    marketCondition: clean(input?.marketCondition),
    contextQuality: input?.contextQuality ?? null,
    ruleAdherence: input?.ruleAdherence ?? null,
    psychologyFlag: input?.psychologyFlag ?? null,
    demo: input?.demo ?? DEFAULT_ANALYTICS_FILTER.demo,
    minSample: input?.minSample ?? DEFAULT_ANALYTICS_FILTER.minSample,
  };
}
