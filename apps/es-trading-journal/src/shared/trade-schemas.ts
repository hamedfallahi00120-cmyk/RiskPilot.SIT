import { z } from 'zod';
import {
  ASSET_CLASSES,
  CONTEXT_QUALITIES,
  ENVIRONMENTS,
  EXECUTION_SIDES,
  EXECUTION_TYPES,
  POSITION_SIDES,
  QUANTITY_UNITS,
  RULE_ADHERENCE_VALUES,
  TRADE_RESULTS,
  TRADE_SOURCES,
} from '@domain/trading/types';

const MAX_MICROS = Number.MAX_SAFE_INTEGER;

export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Expected a UUID.');

const nonNegativeMicros = z.number().int().min(0).max(MAX_MICROS);
const positiveMicros = z.number().int().positive().max(MAX_MICROS);
const nullableMicros = nonNegativeMicros.nullable();

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a calendar date (YYYY-MM-DD).')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Expected a valid calendar date.');

export const isoTimestampSchema = z
  .string()
  .min(10)
  .max(40)
  .refine((value) => Number.isFinite(Date.parse(value)), 'Expected a valid timestamp.');

const shortText = (max: number) => z.string().trim().max(max);
const nullableShortText = (max: number) => shortText(max).nullable();

const currencySchema = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/, 'Expected a three-letter currency code.');

export const tradeLegSchema = z
  .object({
    id: uuidSchema.optional(),
    executionType: z.enum(EXECUTION_TYPES),
    side: z.enum(EXECUTION_SIDES),
    quantityMicros: positiveMicros,
    priceMicros: positiveMicros,
    occurredAtUtc: isoTimestampSchema,
    commissionMicros: nullableMicros.optional(),
    feeMicros: nullableMicros.optional(),
    externalOrderId: nullableShortText(120).optional(),
    externalDealId: nullableShortText(120).optional(),
    notes: nullableShortText(2000).optional(),
  })
  .strict();

export const tradeContextSchema = z
  .object({
    absorption: z.boolean().nullable(),
    damPressure: z.boolean().nullable(),
    bigTrades: z.boolean().nullable(),
    domConfirmation: z.boolean().nullable(),
    footprintConfirmation: z.boolean().nullable(),
    priceReaction: z.boolean().nullable(),
    volumeProfileContext: nullableShortText(1000),
    vwapContext: nullableShortText(1000),
    auctionContext: nullableShortText(1000),
    notes: nullableShortText(4000),
  })
  .strict();

export const tradeReviewSchema = z
  .object({
    executionScore: z.number().int().min(1).max(10).nullable(),
    ruleAdherence: z.enum(RULE_ADHERENCE_VALUES),
    setupQualityScore: z.number().int().min(1).max(10).nullable(),
    contextAccuracyScore: z.number().int().min(1).max(10).nullable(),
    exitReason: nullableShortText(120),
    decisiveEvidence: nullableShortText(4000),
    whatHappened: nullableShortText(4000),
    lessonLearned: nullableShortText(1000),
    reviewNotes: nullableShortText(4000),
    whatWentWell: nullableShortText(2000),
    whatToImprove: nullableShortText(2000),
  })
  .strict();

export const tradeInputSchema = z
  .object({
    tradingDate: isoDateSchema,
    sessionName: z.string().trim().min(1).max(60),
    accountId: uuidSchema.nullable(),
    instrumentId: uuidSchema,
    side: z.enum(POSITION_SIDES),
    setupTypeId: uuidSchema.nullable(),
    entryLocation: nullableShortText(120),
    contextQuality: z.enum(CONTEXT_QUALITIES),
    marketCondition: nullableShortText(80),
    thesisText: nullableShortText(4000),
    invalidationText: nullableShortText(2000),
    initialStopPriceMicros: positiveMicros.nullable(),
    plannedEntryPriceMicros: positiveMicros.nullable(),
    plannedStopPriceMicros: positiveMicros.nullable(),
    externalPositionId: nullableShortText(120),
    commissionMicros: nullableMicros,
    feeMicros: nullableMicros,
    swapMicros: z.number().int().min(-MAX_MICROS).max(MAX_MICROS).nullable(),
    legs: z.array(tradeLegSchema).min(1).max(100),
    context: tradeContextSchema.nullable(),
    review: tradeReviewSchema.nullable(),
  })
  .strict()
  .refine((value) => value.legs.some((leg) => leg.executionType === 'entry'), {
    message: 'At least one entry leg is required.',
    path: ['legs'],
  });

export const tradeListFilterSchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    result: z.enum(TRADE_RESULTS).optional(),
    status: z.enum(['all', 'open', 'closed', 'partially_closed', 'draft']).optional(),
    accountId: uuidSchema.nullable().optional(),
    instrumentId: uuidSchema.nullable().optional(),
    assetClass: z.enum(ASSET_CLASSES).nullable().optional(),
    source: z.enum(TRADE_SOURCES).nullable().optional(),
    setupTypeId: uuidSchema.nullable().optional(),
    fromDate: isoDateSchema.nullable().optional(),
    toDate: isoDateSchema.nullable().optional(),
    demo: z.enum(['exclude', 'include', 'only']).optional(),
    archived: z.enum(['exclude', 'include', 'only']).optional(),
  })
  .strict();

export const tradeSortSchema = z
  .object({
    field: z.enum(['tradingDate', 'openedAt', 'netPnl', 'instrument', 'status', 'updatedAt']),
    direction: z.enum(['asc', 'desc']),
  })
  .strict();

export const tradeListQuerySchema = z
  .object({
    filter: tradeListFilterSchema.optional(),
    sort: tradeSortSchema.optional(),
  })
  .strict();

export const accountInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120),
    accountAlias: z.string().trim().min(1).max(60),
    broker: nullableShortText(120).optional(),
    server: nullableShortText(120).optional(),
    platform: shortText(60).optional(),
    environment: z.enum(ENVIRONMENTS).optional(),
    baseCurrency: currencySchema,
    startingBalanceMicros: nonNegativeMicros.optional(),
    isActive: z.boolean().optional(),
    isDemo: z.boolean().optional(),
  })
  .strict();

export const instrumentSpecInputSchema = z
  .object({
    tickSizeMicros: positiveMicros,
    tickValueMicros: positiveMicros,
    pointValueMicros: positiveMicros.nullable().optional(),
    contractMultiplierMicros: positiveMicros,
    minQuantityMicros: positiveMicros.optional(),
    quantityStepMicros: positiveMicros.optional(),
    maxQuantityMicros: positiveMicros.nullable().optional(),
    notes: nullableShortText(1000).optional(),
  })
  .strict();

export const instrumentInputSchema = z
  .object({
    symbol: z.string().trim().min(1).max(30),
    displayName: z.string().trim().min(1).max(120),
    assetClass: z.enum(ASSET_CLASSES),
    marketVenue: z.string().trim().min(1).max(60),
    currency: currencySchema,
    quantityUnit: z.enum(QUANTITY_UNITS).optional(),
    spec: instrumentSpecInputSchema,
  })
  .strict();

export const setupTypeInputSchema = z
  .object({
    nameEn: z.string().trim().min(1).max(80),
    nameFa: z.string().trim().min(1).max(80),
    descriptionEn: nullableShortText(500).optional(),
    descriptionFa: nullableShortText(500).optional(),
  })
  .strict();

export type TradeInputPayload = z.infer<typeof tradeInputSchema>;
export type TradeListQueryPayload = z.infer<typeof tradeListQuerySchema>;
export type AccountInputPayload = z.infer<typeof accountInputSchema>;
export type InstrumentInputPayload = z.infer<typeof instrumentInputSchema>;
export type SetupTypeInputPayload = z.infer<typeof setupTypeInputSchema>;

export function formatZodIssues(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_form';
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}
