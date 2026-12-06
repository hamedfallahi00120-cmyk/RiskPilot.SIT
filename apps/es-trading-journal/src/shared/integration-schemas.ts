import { z } from 'zod';
import { ASSET_CLASSES, POSITION_STATUSES } from '@domain/trading/types';
import { parseDecimalToMicros } from '@domain/trading/units';
import { DEAL_ENTRY_TYPES, INTEGRATION_EVENT_TYPES } from '@domain/integration/types';
import { containsSensitiveField, containsSensitiveText } from '@domain/integration/redact';
import type { IntegrationEventEnvelope } from '@domain/integration/types';

const SUPPORTED_SCHEMA = /^mt5-riskpilot\/1\.\d+$/;
const SAFE_EVENT_ID = /^[A-Za-z0-9._:-]{8,200}$/;

function microsValue(
  value: string | number,
  options: { allowNegative?: boolean; allowZero?: boolean; label: string },
): number {
  const parsed = parseDecimalToMicros(value, {
    allowNegative: options.allowNegative ?? false,
    allowZero: options.allowZero ?? true,
    maxDecimals: 6,
    label: options.label,
  });
  if (parsed === null) throw new Error(`${options.label} is required.`);
  return parsed;
}

function requiredMicros(
  label: string,
  options: { allowNegative?: boolean; allowZero?: boolean } = {},
) {
  return z.union([z.string().min(1), z.number()]).transform((value, ctx) => {
    try {
      return microsValue(value, { label, ...options });
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : `${label} is invalid.`,
      });
      return z.NEVER;
    }
  });
}

function optionalMicros(
  label: string,
  options: { allowNegative?: boolean; allowZero?: boolean } = {},
) {
  return z
    .union([z.string(), z.number(), z.null(), z.undefined()])
    .optional()
    .transform((value, ctx) => {
      if (value === null || value === undefined || value === '') return null;
      try {
        return microsValue(value, { label, ...options });
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          message: error instanceof Error ? error.message : `${label} is invalid.`,
        });
        return z.NEVER;
      }
    });
}

/**
 * MT5 reports commission and fee with the broker sign convention: a charge is negative and a
 * rebate or credit is positive. The journal stores costs with the opposite convention:
 * positive is an expense and negative is a rebate or credit. Negating exactly once at this
 * wire boundary maps one convention to the other and keeps a rebate a rebate; Math.abs would
 * silently turn a credit into an expense. Swap and profit are already signed the same way
 * internally, so they pass through unchanged.
 */
function normalizeMt5Cost(value: number | null): number | null {
  return value === null ? null : -value;
}

const isoUtc = z.string().transform((value, ctx) => {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    ctx.addIssue({ code: 'custom', message: 'Timestamp must be a valid ISO-8601 value.' });
    return z.NEVER;
  }
  return new Date(parsed).toISOString();
});

const optionalIsoUtc = z.union([z.string(), z.null(), z.undefined()]).transform((value, ctx) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    ctx.addIssue({ code: 'custom', message: 'Timestamp must be a valid ISO-8601 value.' });
    return z.NEVER;
  }
  return new Date(parsed).toISOString();
});

const accountSchema = z.object({
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  account_alias: z.string().min(1).max(120),
  currency: z.string().length(3),
});

const instrumentSchema = z.object({
  symbol: z.string().min(1).max(80),
  asset_class: z.enum(ASSET_CLASSES),
  currency: z.string().length(3),
});

const dealSchema = z.object({
  ticket: z.string().min(1).max(120),
  order_ticket: z.union([z.string(), z.number(), z.null()]).optional(),
  position_ticket: z.string().min(1).max(120),
  symbol: z.string().min(1).max(80),
  type: z.enum(['buy', 'sell']),
  entry: z.enum(DEAL_ENTRY_TYPES),
  volume: requiredMicros('Deal volume', { allowZero: false }),
  price: requiredMicros('Deal price', { allowZero: false }),
  commission: optionalMicros('Deal commission', { allowNegative: true }),
  fee: optionalMicros('Deal fee', { allowNegative: true }),
  swap: optionalMicros('Deal swap', { allowNegative: true }),
  profit: optionalMicros('Deal profit', { allowNegative: true }),
  occurred_at: optionalIsoUtc,
  comment: z.union([z.string(), z.null()]).optional(),
});

const positionSchema = z.object({
  external_position_id: z.string().min(1).max(120),
  side: z.union([z.enum(['long', 'short']), z.null()]).optional(),
  status: z.union([z.enum(['open', 'partially_closed', 'closed']), z.null()]).optional(),
  volume_initial: optionalMicros('Position initial volume', { allowZero: false }),
  volume_current: optionalMicros('Position current volume'),
  volume_closed: optionalMicros('Position closed volume'),
  entry_price: optionalMicros('Position entry price', { allowZero: false }),
  exit_price: optionalMicros('Position exit price', { allowZero: false }),
  sl: optionalMicros('Position stop loss', { allowZero: false }),
  tp: optionalMicros('Position take profit', { allowZero: false }),
  realized_pnl: optionalMicros('Position realized P/L', { allowNegative: true }),
  commission: optionalMicros('Position commission', { allowNegative: true }),
  fee: optionalMicros('Position fee', { allowNegative: true }),
  swap: optionalMicros('Position swap', { allowNegative: true }),
  occurred_at: optionalIsoUtc,
});

const orderSchema = z.object({
  ticket: z.string().min(1).max(120),
  position_ticket: z.union([z.string(), z.number(), z.null()]).optional(),
  symbol: z.string().min(1).max(80),
  type: z.enum(['market', 'limit', 'stop', 'stop_limit', 'other']),
  source_state: z.string().min(1).max(80),
  side: z.enum(['buy', 'sell']),
  volume_initial: requiredMicros('Order initial volume', { allowZero: false }),
  volume_current: optionalMicros('Order current volume'),
  price: optionalMicros('Order price', { allowZero: false }),
  sl: optionalMicros('Order stop loss', { allowZero: false }),
  tp: optionalMicros('Order take profit', { allowZero: false }),
  submitted_at: optionalIsoUtc,
});

export const integrationEventSchema = z
  .object({
    schema_version: z.string().regex(SUPPORTED_SCHEMA, 'Unsupported integration schema version.'),
    event_id: z.string().regex(SAFE_EVENT_ID, 'Event ID is not a safe stable identifier.'),
    event_type: z.enum(INTEGRATION_EVENT_TYPES),
    source: z.literal('MetaTrader5'),
    ea_name: z.string().min(1).max(80),
    ea_version: z.string().min(1).max(80),
    occurred_at: isoUtc,
    idempotency_key: z.string().min(1).max(200),
    revision: z.number().int().nonnegative().optional().default(0),
    supersedes_event_id: z.union([z.string(), z.null()]).optional(),
    account: accountSchema,
    instrument: instrumentSchema,
    deal: z.union([dealSchema, z.null()]).optional(),
    position: z.union([positionSchema, z.null()]).optional(),
    order: z.union([orderSchema, z.null()]).optional(),
  })
  .superRefine((event, ctx) => {
    if (event.event_type.startsWith('deal.') && !event.deal) {
      ctx.addIssue({
        code: 'custom',
        path: ['deal'],
        message: 'A deal event requires the deal object.',
      });
    }
    if (event.event_type.startsWith('position.') && !event.position) {
      ctx.addIssue({
        code: 'custom',
        path: ['position'],
        message: 'A position event requires the position object.',
      });
    }
    if (event.event_type.startsWith('order.') && !event.order) {
      ctx.addIssue({
        code: 'custom',
        path: ['order'],
        message: 'An order event requires the order object.',
      });
    }
    if (event.deal && event.deal.symbol !== event.instrument.symbol) {
      ctx.addIssue({
        code: 'custom',
        path: ['deal', 'symbol'],
        message: 'Deal symbol does not match the event instrument symbol.',
      });
    }
    if (event.order && event.order.symbol !== event.instrument.symbol) {
      ctx.addIssue({
        code: 'custom',
        path: ['order', 'symbol'],
        message: 'Order symbol does not match the event instrument symbol.',
      });
    }
    if (
      event.deal &&
      event.position &&
      event.deal.position_ticket !== event.position.external_position_id
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['position', 'external_position_id'],
        message: 'Deal position ticket does not match the position snapshot identifier.',
      });
    }
    if (
      event.order?.position_ticket &&
      event.position &&
      String(event.order.position_ticket) !== event.position.external_position_id
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['order', 'position_ticket'],
        message: 'Order position ticket does not match the position snapshot identifier.',
      });
    }
  });

export type IntegrationEventPayload = z.infer<typeof integrationEventSchema>;

export function parseIntegrationEventLine(
  line: string,
):
  | { ok: true; event: IntegrationEventEnvelope }
  | { ok: false; message: string; fieldErrors: Record<string, string> } {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { ok: false, message: 'The event is not valid JSON.', fieldErrors: {} };
  }
  if (containsSensitiveField(raw)) {
    return {
      ok: false,
      message: 'The event payload contains a credential-like field and was rejected.',
      fieldErrors: {},
    };
  }
  if (containsSensitiveText(raw)) {
    return {
      ok: false,
      message: 'The event payload contains credential-like text and was rejected.',
      fieldErrors: {},
    };
  }
  const parsed = integrationEventSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.') || '$';
      if (!fieldErrors[path]) fieldErrors[path] = issue.message;
    }
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? 'The event does not match the integration contract.',
      fieldErrors,
    };
  }
  const value = parsed.data;
  const event: IntegrationEventEnvelope = {
    schemaVersion: value.schema_version,
    eventId: value.event_id,
    eventType: value.event_type,
    source: value.source,
    eaName: value.ea_name,
    eaVersion: value.ea_version,
    occurredAtUtc: value.occurred_at,
    idempotencyKey: value.idempotency_key,
    revision: value.revision,
    supersedesEventId: value.supersedes_event_id ?? null,
    account: {
      broker: value.account.broker,
      server: value.account.server,
      accountAlias: value.account.account_alias,
      currency: value.account.currency.toUpperCase(),
    },
    instrument: {
      symbol: value.instrument.symbol,
      assetClass: value.instrument.asset_class,
      currency: value.instrument.currency.toUpperCase(),
    },
    deal: value.deal
      ? {
          ticket: value.deal.ticket,
          orderTicket:
            value.deal.order_ticket === undefined || value.deal.order_ticket === null
              ? null
              : String(value.deal.order_ticket),
          positionTicket: value.deal.position_ticket,
          symbol: value.deal.symbol,
          side: value.deal.type,
          entry: value.deal.entry,
          volumeMicros: value.deal.volume,
          priceMicros: value.deal.price,
          commissionMicros: normalizeMt5Cost(value.deal.commission),
          feeMicros: normalizeMt5Cost(value.deal.fee),
          swapMicros: value.deal.swap,
          profitMicros: value.deal.profit,
          occurredAtUtc: value.deal.occurred_at ?? value.occurred_at,
          comment: value.deal.comment ?? null,
        }
      : null,
    position: value.position
      ? {
          externalPositionId: value.position.external_position_id,
          side: value.position.side ?? null,
          status:
            value.position.status === undefined
              ? null
              : (value.position.status as (typeof POSITION_STATUSES)[number] | null),
          volumeInitialMicros: value.position.volume_initial,
          volumeCurrentMicros: value.position.volume_current,
          volumeClosedMicros: value.position.volume_closed,
          entryPriceMicros: value.position.entry_price,
          exitPriceMicros: value.position.exit_price,
          stopLossPriceMicros: value.position.sl,
          takeProfitPriceMicros: value.position.tp,
          realizedPnlMicros: value.position.realized_pnl,
          commissionMicros: normalizeMt5Cost(value.position.commission),
          feeMicros: normalizeMt5Cost(value.position.fee),
          swapMicros: value.position.swap,
          occurredAtUtc: value.position.occurred_at ?? value.occurred_at,
        }
      : null,
    order: value.order
      ? {
          ticket: value.order.ticket,
          positionTicket:
            value.order.position_ticket === undefined || value.order.position_ticket === null
              ? null
              : String(value.order.position_ticket),
          symbol: value.order.symbol,
          side: value.order.side,
          orderType: value.order.type,
          sourceState: value.order.source_state,
          status: mapOrderStatus(value.order.source_state),
          volumeInitialMicros: value.order.volume_initial,
          volumeCurrentMicros: value.order.volume_current,
          priceMicros: value.order.price,
          stopLossPriceMicros: value.order.sl,
          takeProfitPriceMicros: value.order.tp,
          submittedAtUtc: value.order.submitted_at,
        }
      : null,
  };
  return { ok: true, event };
}

function mapOrderStatus(
  sourceState: string,
): 'pending' | 'submitted' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | 'unknown' {
  const normalized = sourceState.toLowerCase();
  if (normalized.includes('partial')) return 'partially_filled';
  if (normalized.includes('filled') || normalized.includes('done')) return 'filled';
  if (normalized.includes('cancel') || normalized.includes('expired')) return 'cancelled';
  if (normalized.includes('reject')) return 'rejected';
  if (normalized.includes('placed') || normalized.includes('started')) return 'submitted';
  if (normalized.includes('request') || normalized.includes('pending')) return 'pending';
  return 'unknown';
}

export const integrationConfigInputSchema = z.object({
  outboxPath: z.union([z.string().min(1).max(4096), z.null()]),
  isEnabled: z.boolean(),
});

export const integrationAccountMappingInputSchema = z.object({
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  accountAlias: z.string().min(1).max(120),
  accountId: z.string().uuid(),
});

export const integrationInstrumentMappingInputSchema = z.object({
  symbol: z.string().min(1).max(80),
  assetClass: z.enum(ASSET_CLASSES),
  instrumentId: z.string().uuid(),
});

export const integrationEventQuerySchema = z.object({
  limit: z.number().int().min(1).max(500).optional().default(100),
  status: z
    .enum([
      'all',
      'received',
      'validated',
      'applied',
      'reconciled',
      'rejected',
      'duplicate',
      'failed',
    ])
    .optional()
    .default('all'),
});
