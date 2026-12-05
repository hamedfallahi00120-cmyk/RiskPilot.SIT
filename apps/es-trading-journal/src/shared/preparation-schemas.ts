import { z } from 'zod';
import {
  CATALOG_KEYS,
  CHECKLIST_STATES,
  MARKET_BIASES,
  PLAN_STATUSES,
} from '@domain/preparation/types';
import { formatZodIssues, isoDateSchema, uuidSchema } from './trade-schemas';

const MAX_MICROS = Number.MAX_SAFE_INTEGER;
const nullableMicros = z.number().int().min(0).max(MAX_MICROS).nullable();
const nullablePositiveMicros = z.number().int().positive().max(MAX_MICROS).nullable();
const shortText = (max: number) => z.string().trim().max(max);
const nullableShortText = (max: number) => shortText(max).nullable();

export const planLevelSchema = z
  .object({
    id: uuidSchema,
    label: z.string().trim().min(1).max(60),
    priceMicros: nullablePositiveMicros,
    upperPriceMicros: nullablePositiveMicros,
    note: nullableShortText(200),
  })
  .strict();

export const planChecklistEntrySchema = z
  .object({
    itemId: uuidSchema.nullable(),
    code: z.string().trim().min(1).max(60),
    state: z.enum(CHECKLIST_STATES),
    note: nullableShortText(300),
  })
  .strict();

export const planIdentitySchema = z
  .object({
    tradingDate: isoDateSchema,
    sessionName: z.string().trim().min(1).max(60),
    accountId: uuidSchema.nullable(),
    instrumentId: uuidSchema,
  })
  .strict();

export const dailyPlanInputSchema = z
  .object({
    id: uuidSchema.optional(),
    tradingDate: isoDateSchema,
    sessionName: z.string().trim().min(1).max(60),
    accountId: uuidSchema.nullable(),
    instrumentId: uuidSchema,
    marketBias: z.enum(MARKET_BIASES),
    dailyStructure: nullableShortText(60),
    marketCondition: nullableShortText(60),
    p2P3Context: nullableShortText(500),
    dailyVwapContext: nullableShortText(60),
    previousWeekVwapContext: nullableShortText(60),
    importantHighLow: z.array(planLevelSchema).max(50),
    auctionLevels: z.array(planLevelSchema).max(50),
    newsRisk: nullableShortText(60),
    newsNotes: nullableShortText(1000),
    scenarioNotes: nullableShortText(4000),
    invalidationNotes: nullableShortText(2000),
    planNotes: nullableShortText(4000),
    dailyRiskLimitMicros: nullableMicros,
    maxPlannedTrades: z.number().int().min(0).max(1000).nullable(),
    riskPerTradeMicros: nullableMicros,
    maxContractsMicros: nullableMicros,
    checklist: z.array(planChecklistEntrySchema).max(60),
    status: z.enum(PLAN_STATUSES),
  })
  .strict();

export const dailyPlanListQuerySchema = z
  .object({
    fromDate: isoDateSchema.nullable().optional(),
    toDate: isoDateSchema.nullable().optional(),
    instrumentId: uuidSchema.nullable().optional(),
    status: z
      .enum([...PLAN_STATUSES, 'all'])
      .nullable()
      .optional(),
    includeDemo: z.boolean().optional(),
    limit: z.number().int().min(1).max(500).optional(),
  })
  .strict();

const catalogCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, digits, and underscores only.');

export const catalogTermInputSchema = z
  .object({
    catalogKey: z.enum(CATALOG_KEYS),
    code: catalogCodeSchema.optional(),
    labelEn: z.string().trim().min(1).max(160),
    labelFa: z.string().trim().min(1).max(160),
    descriptionEn: nullableShortText(500).optional(),
    descriptionFa: nullableShortText(500).optional(),
  })
  .strict();

export const sessionInputSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    timezone: z.string().trim().min(1).max(64),
    startLocalTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/)
      .nullable()
      .optional(),
    endLocalTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/)
      .nullable()
      .optional(),
  })
  .strict();

export type DailyPlanInputPayload = z.infer<typeof dailyPlanInputSchema>;
export type DailyPlanListQueryPayload = z.infer<typeof dailyPlanListQuerySchema>;
export type PlanIdentityPayload = z.infer<typeof planIdentitySchema>;
export type CatalogTermInputPayload = z.infer<typeof catalogTermInputSchema>;
export type SessionInputPayload = z.infer<typeof sessionInputSchema>;

export { formatZodIssues };
