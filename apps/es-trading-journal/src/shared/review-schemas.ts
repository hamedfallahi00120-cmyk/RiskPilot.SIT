import { z } from 'zod';
import {
  BEHAVIOUR_FLAGS,
  EVIDENCE_TYPES,
  MENTAL_STATES,
  POST_TRADE_EMOTIONS,
  PSYCHOLOGY_PHASES,
} from '@domain/review/types';
import { isoTimestampSchema, uuidSchema } from './trade-schemas';

const shortText = (max: number) => z.string().trim().max(max);
const nullableShortText = (max: number) => shortText(max).nullable();
const scoreSchema = z.number().int().min(1).max(10).nullable();
const triStateSchema = z.boolean().nullable();

export const psychologyInputSchema = z
  .object({
    positionId: uuidSchema,
    phase: z.enum(PSYCHOLOGY_PHASES),
    mentalState: z.enum(MENTAL_STATES).nullable(),
    postTradeEmotion: z.enum(POST_TRADE_EMOTIONS).nullable(),
    confidenceScore: scoreSchema,
    patienceScore: scoreSchema,
    pressureScore: scoreSchema,
    focusScore: scoreSchema,
    fomo: triStateSchema,
    hesitation: triStateSchema,
    revengeTrading: triStateSchema,
    earlyExit: triStateSchema,
    lateEntry: triStateSchema,
    overtrading: triStateSchema,
    ruleViolation: triStateSchema,
    sizeIncrease: triStateSchema,
    thoughtNotes: nullableShortText(4000),
    reviewNotes: nullableShortText(4000),
  })
  .strict()
  .refine((value) => value.phase === 'post_trade' || value.postTradeEmotion === null, {
    message: 'Post-trade emotion is only recorded for the post-trade phase.',
    path: ['postTradeEmotion'],
  })
  .refine((value) => value.phase !== 'post_trade' || value.mentalState === null, {
    message: 'Pre-entry mental state is only recorded before or during the trade.',
    path: ['mentalState'],
  });

export const psychologyPhaseSchema = z.enum(PSYCHOLOGY_PHASES);

export const evidenceAttachMetaSchema = z
  .object({
    positionId: uuidSchema,
    evidenceType: z.enum(EVIDENCE_TYPES),
    capturedAtUtc: isoTimestampSchema.nullable(),
    notes: nullableShortText(1000),
    allowDuplicate: z.boolean().optional(),
  })
  .strict();

export const evidenceListQuerySchema = z
  .object({
    positionId: uuidSchema,
    includeArchived: z.boolean().optional(),
  })
  .strict();

export type PsychologyInputPayload = z.infer<typeof psychologyInputSchema>;
export type EvidenceAttachMetaPayload = z.infer<typeof evidenceAttachMetaSchema>;
export type EvidenceListQueryPayload = z.infer<typeof evidenceListQuerySchema>;

export const BEHAVIOUR_FLAG_KEYS = BEHAVIOUR_FLAGS;
