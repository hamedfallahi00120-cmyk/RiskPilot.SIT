import { z } from 'zod';
import { ASSET_CLASSES, POSITION_STATUSES } from '@domain/trading/types';
import { parseDecimalToMicros } from '@domain/trading/units';
import { DEAL_ENTRY_TYPES, INTEGRATION_EVENT_TYPES } from '@domain/integration/types';
import { containsSensitiveField, containsSensitiveText } from '@domain/integration/redact';
import type { IntegrationEventEnvelope, IntegrationEventType } from '@domain/integration/types';

const CANONICAL_V1_VERSION = 'mt5-riskpilot/1.1';
const LEGACY_SUPPORTED_SCHEMA = /^mt5-riskpilot\/1\.(?:0|[2-9][0-9]*)$/;
const SAFE_EVENT_ID = /^[A-Za-z0-9._:-]{8,200}$/;
const SAFE_IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,200}$/;
const PRODUCER_ID = /^[A-Za-z0-9._-]{8,80}$/;
export const ACCOUNT_FINGERPRINT_PATTERN = /^mt5fp1_[A-Za-z0-9_-]{43}$/;
const CANONICAL_UNSIGNED = /^(?:0|[1-9][0-9]*)$/;
const DECIMAL_STRING = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const UTC_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;
const SERVER_WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/;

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
  if (value === null) return null;
  return value === 0 ? 0 : -value;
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

function componentsToEpoch(match: RegExpExecArray): number | null {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const millisecond = Number(match[7]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const epoch = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  const date = new Date(epoch);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second ||
    date.getUTCMilliseconds() !== millisecond
  ) {
    return null;
  }
  return epoch;
}

function parseStrictUtc(value: string): number | null {
  const match = UTC_INSTANT.exec(value);
  return match ? componentsToEpoch(match) : null;
}

function parseServerWallTime(value: string): number | null {
  const match = SERVER_WALL_TIME.exec(value);
  return match ? componentsToEpoch(match) : null;
}

const strictUtcInstant = z.string().refine((value) => parseStrictUtc(value) !== null, {
  message:
    'Timestamp must be an RFC 3339 UTC instant with exactly three fractional digits and a trailing Z.',
});

const strictServerWallTime = z.string().refine((value) => parseServerWallTime(value) !== null, {
  message: 'server_time must be YYYY-MM-DDTHH:MM:SS.sss without an offset suffix.',
});

function decimalScale(value: string): number {
  const dot = value.indexOf('.');
  if (dot === -1) return 0;
  // Trailing zeros are allowed by the contract and do not add precision.
  return value.slice(dot + 1).replace(/0+$/, '').length;
}

type DecimalParseResult = { ok: true; micros: number } | { ok: false; message: string };

function parseV1DecimalValue(
  value: string,
  label: string,
  options: { allowNegative?: boolean; allowZero?: boolean; maxDecimals?: number },
): DecimalParseResult {
  const maxDecimals = options.maxDecimals ?? 6;
  if (!DECIMAL_STRING.test(value)) {
    return { ok: false, message: `${label} is not a canonical decimal string.` };
  }
  if (decimalScale(value) > maxDecimals) {
    return {
      ok: false,
      message: `${label} has more than ${maxDecimals} decimal places (UNSUPPORTED_DECIMAL_SCALE); the journal cannot store it without rounding.`,
    };
  }
  try {
    return {
      ok: true,
      micros: parseDecimalToMicros(value, {
        allowNegative: options.allowNegative ?? false,
        allowZero: options.allowZero ?? true,
        maxDecimals,
        label,
      }) as number,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : `${label} is invalid.`,
    };
  }
}

function v1Decimal(
  label: string,
  options: { allowNegative?: boolean; allowZero?: boolean; maxDecimals?: number } = {},
) {
  return z.string().transform((value, ctx) => {
    const parsed = parseV1DecimalValue(value, label, options);
    if (!parsed.ok) {
      ctx.addIssue({ code: 'custom', message: parsed.message });
      return z.NEVER;
    }
    return parsed.micros;
  });
}

function v1NullableDecimal(
  label: string,
  options: { allowNegative?: boolean; allowZero?: boolean; maxDecimals?: number } = {},
) {
  return z.union([z.string(), z.null()]).transform((value, ctx) => {
    if (value === null) return null;
    const parsed = parseV1DecimalValue(value, label, options);
    if (!parsed.ok) {
      ctx.addIssue({ code: 'custom', message: parsed.message });
      return z.NEVER;
    }
    return parsed.micros;
  });
}

function v1AdvisoryDecimal(label: string) {
  return z.string().superRefine((value, ctx) => {
    if (!DECIMAL_STRING.test(value)) {
      ctx.addIssue({ code: 'custom', message: `${label} is not a canonical decimal string.` });
      return;
    }
    if (value.startsWith('-')) {
      ctx.addIssue({ code: 'custom', message: `${label} cannot be negative.` });
      return;
    }
    if (decimalScale(value) > 12) {
      ctx.addIssue({
        code: 'custom',
        message: `${label} has more than 12 decimal places (UNSUPPORTED_DECIMAL_SCALE).`,
      });
    }
  });
}

function v1CanonicalUnsigned(label: string) {
  return z
    .string()
    .regex(CANONICAL_UNSIGNED, `${label} must be a canonical unsigned decimal string.`);
}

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

const legacyIntegrationEventSchema = z
  .object({
    schema_version: z
      .string()
      .regex(LEGACY_SUPPORTED_SCHEMA, 'Unsupported integration schema version.'),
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

const v1AccountSchema = z
  .object({
    account_fingerprint: z
      .string()
      .regex(ACCOUNT_FINGERPRINT_PATTERN, 'account_fingerprint is not a valid mt5fp1 fingerprint.'),
    account_alias: z.string().min(1).max(120).optional(),
    broker: z.string().min(1).max(120),
    server: z.string().min(1).max(120),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/, 'Account currency must be an uppercase ISO 4217 code.'),
    account_kind: z.enum(['real', 'demo', 'contest', 'unknown']),
  })
  .strict();

const v1InstrumentSchema = z
  .object({
    symbol: z
      .string()
      .min(1)
      .max(80)
      .refine(
        (value) => value === value.trim(),
        'Instrument symbol must not have leading or trailing whitespace.',
      ),
    asset_class: z
      .enum(ASSET_CLASSES)
      .refine(
        (value) => value !== 'futures',
        'An MT5 CFD source cannot be labelled as a futures instrument.',
      ),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/, 'Instrument currency must be an uppercase ISO 4217 code.'),
    digits: z.number().int().nonnegative().optional(),
    point: v1AdvisoryDecimal('Instrument point').optional(),
    trade_contract_size: v1AdvisoryDecimal('Instrument trade contract size').optional(),
    volume_min: v1AdvisoryDecimal('Instrument minimum volume').optional(),
    volume_step: v1AdvisoryDecimal('Instrument volume step').optional(),
    volume_max: v1AdvisoryDecimal('Instrument maximum volume').optional(),
    tick_size: v1AdvisoryDecimal('Instrument tick size').optional(),
    tick_value: v1AdvisoryDecimal('Instrument tick value').optional(),
  })
  .strict();

const v1ParentEconomicsSchema = z
  .object({
    commission: v1NullableDecimal('Parent commission', { allowNegative: true }),
    fee: v1NullableDecimal('Parent fee', { allowNegative: true }),
    swap: v1NullableDecimal('Parent swap', { allowNegative: true }),
    profit: v1NullableDecimal('Parent profit', { allowNegative: true }),
  })
  .strict();

const v1PartSchema = z
  .object({
    parent_ticket: v1CanonicalUnsigned('Part parent_ticket'),
    role: z.enum(['close', 'open']),
    parent_volume: v1Decimal('Part parent_volume', { allowZero: false }),
    parent_economics: v1ParentEconomicsSchema,
  })
  .strict();

const v1DealSchema = z
  .object({
    ticket: z
      .string()
      .regex(
        /^(?:0|[1-9][0-9]*)(?::[co])?$/,
        'Deal ticket must be a canonical unsigned decimal string or a synthetic <parent>:c/<parent>:o part ticket.',
      ),
    order_ticket: z.union([v1CanonicalUnsigned('Deal order_ticket'), z.null()]),
    position_ticket: v1CanonicalUnsigned('Deal position_ticket'),
    symbol: z
      .string()
      .min(1)
      .max(80)
      .refine(
        (value) => value === value.trim(),
        'Deal symbol must not have leading or trailing whitespace.',
      ),
    type: z.enum(['buy', 'sell']),
    entry: z.enum(['in', 'out', 'out_by']),
    volume: v1Decimal('Deal volume', { allowZero: false }),
    price: v1Decimal('Deal price', { allowZero: false }),
    commission: v1NullableDecimal('Deal commission', { allowNegative: true }),
    fee: v1NullableDecimal('Deal fee', { allowNegative: true }),
    swap: v1NullableDecimal('Deal swap', { allowNegative: true }),
    profit: v1NullableDecimal('Deal profit', { allowNegative: true }),
    occurred_at: strictUtcInstant.optional(),
    comment: z.union([z.string().max(512), z.null()]).optional(),
    part: v1PartSchema.optional(),
  })
  .strict();

const v1TimeSourceSchema = z
  .object({
    server_time: strictServerWallTime,
    server_utc_offset_minutes: z.number().int().min(-840).max(840),
    offset_source: z.enum(['broker_config', 'terminal', 'owner', 'inferred']),
    confidence: z.enum(['exact', 'assumed', 'ambiguous']),
    precision: z.enum(['millisecond', 'second']).optional(),
  })
  .strict();

const v1IntegrationEventSchema = z
  .object({
    schema_version: z.literal(CANONICAL_V1_VERSION),
    event_id: z.string().regex(SAFE_EVENT_ID, 'Event ID is not a safe stable identifier.'),
    event_type: z.enum(['deal.executed', 'deal.corrected']),
    source: z.literal('MetaTrader5'),
    producer_id: z
      .string()
      .regex(PRODUCER_ID, 'producer_id is not a valid stable producer identifier.'),
    producer_sequence: z.number().int().nonnegative(),
    ea_name: z.string().min(1).max(80),
    ea_version: z.string().min(1).max(80),
    occurred_at: strictUtcInstant,
    idempotency_key: z
      .string()
      .regex(SAFE_IDEMPOTENCY_KEY, 'idempotency_key is not a valid stable identifier.'),
    revision: z.number().int().nonnegative(),
    supersedes_event_id: z.union([z.string().regex(SAFE_EVENT_ID), z.null()]).optional(),
    account: v1AccountSchema,
    instrument: v1InstrumentSchema,
    deal: v1DealSchema,
    time_source: v1TimeSourceSchema.optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .superRefine((event, ctx) => {
    if (event.event_type === 'deal.corrected' && event.revision === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['revision'],
        message: 'A deal.corrected event must have a revision greater than 0.',
      });
    }
    if (event.deal.symbol !== event.instrument.symbol) {
      ctx.addIssue({
        code: 'custom',
        path: ['deal', 'symbol'],
        message: 'Deal symbol does not match the event instrument symbol.',
      });
    }
    if (event.deal.occurred_at !== undefined && event.deal.occurred_at !== event.occurred_at) {
      ctx.addIssue({
        code: 'custom',
        path: ['deal', 'occurred_at'],
        message: 'Deal occurred_at must equal the envelope occurred_at.',
      });
    }
    const part = event.deal.part;
    const suffix = /^(.*):([co])$/.exec(event.deal.ticket);
    if (part) {
      const expectedSuffix = part.role === 'close' ? 'c' : 'o';
      if (!suffix || suffix[1] !== part.parent_ticket || suffix[2] !== expectedSuffix) {
        ctx.addIssue({
          code: 'custom',
          path: ['deal', 'ticket'],
          message:
            'An INOUT part ticket must be <parent_ticket>:c for a close part or <parent_ticket>:o for an open part.',
        });
      }
      const expectedEntry = part.role === 'close' ? 'out' : 'in';
      if (event.deal.entry !== expectedEntry) {
        ctx.addIssue({
          code: 'custom',
          path: ['deal', 'entry'],
          message: `A ${part.role} part must use entry "${expectedEntry}".`,
        });
      }
    } else if (suffix) {
      ctx.addIssue({
        code: 'custom',
        path: ['deal', 'ticket'],
        message: 'A synthetic part ticket requires deal.part metadata.',
      });
    }
    if (event.time_source) {
      const occurred = parseStrictUtc(event.occurred_at);
      const server = parseServerWallTime(event.time_source.server_time);
      if (occurred !== null && server !== null) {
        const expected = server - event.time_source.server_utc_offset_minutes * 60_000;
        if (expected !== occurred) {
          ctx.addIssue({
            code: 'custom',
            path: ['time_source', 'server_time'],
            message: 'server_time minus server_utc_offset_minutes must equal occurred_at.',
          });
        }
      }
      if (event.time_source.confidence === 'ambiguous') {
        ctx.addIssue({
          code: 'custom',
          path: ['time_source', 'confidence'],
          message: 'An ambiguous time offset cannot be accepted; supply an explicit offset.',
        });
      }
      if (
        event.time_source.offset_source === 'inferred' &&
        event.time_source.confidence === 'exact'
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['time_source', 'confidence'],
          message: 'An inferred offset cannot claim exact confidence.',
        });
      }
    }
  });

export const integrationEventSchema = z.union([
  v1IntegrationEventSchema,
  legacyIntegrationEventSchema,
]);

export type IntegrationEventPayload = z.infer<typeof integrationEventSchema>;

interface AccountWire {
  broker: string;
  server: string;
  account_alias?: string | null;
  account_fingerprint?: string;
  account_kind?: 'real' | 'demo' | 'contest' | 'unknown';
  currency: string;
}

interface InstrumentWire {
  symbol: string;
  asset_class: (typeof ASSET_CLASSES)[number];
  currency: string;
}

interface DealPartWire {
  parent_ticket: string;
  role: 'close' | 'open';
  parent_volume: number;
  parent_economics: {
    commission: number | null;
    fee: number | null;
    swap: number | null;
    profit: number | null;
  };
}

interface DealWire {
  ticket: string;
  order_ticket?: string | number | null;
  position_ticket: string;
  symbol: string;
  type: 'buy' | 'sell';
  entry: (typeof DEAL_ENTRY_TYPES)[number];
  volume: number;
  price: number;
  commission: number | null;
  fee: number | null;
  swap: number | null;
  profit: number | null;
  occurred_at?: string | null;
  comment?: string | null;
  part?: DealPartWire | null;
}

interface WireEnvelope {
  schema_version: string;
  event_id: string;
  event_type: IntegrationEventType;
  source: string;
  producer_id?: string;
  producer_sequence?: number;
  ea_name: string;
  ea_version: string;
  occurred_at: string;
  idempotency_key: string;
  revision: number;
  supersedes_event_id?: string | null;
  account: AccountWire;
  instrument: InstrumentWire;
  deal?: DealWire | null;
  position?: z.infer<typeof positionSchema> | null;
  order?: z.infer<typeof orderSchema> | null;
}

function toEnvelope(value: WireEnvelope): IntegrationEventEnvelope {
  return {
    schemaVersion: value.schema_version,
    eventId: value.event_id,
    eventType: value.event_type,
    source: value.source,
    producerId: value.producer_id ?? null,
    producerSequence: value.producer_sequence ?? null,
    eaName: value.ea_name,
    eaVersion: value.ea_version,
    occurredAtUtc: value.occurred_at,
    idempotencyKey: value.idempotency_key,
    revision: value.revision,
    supersedesEventId: value.supersedes_event_id ?? null,
    account: {
      broker: value.account.broker,
      server: value.account.server,
      accountAlias: value.account.account_alias ?? value.account.account_fingerprint ?? '',
      accountFingerprint: value.account.account_fingerprint ?? null,
      accountKind: value.account.account_kind ?? null,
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
          part: value.deal.part
            ? {
                parentTicket: value.deal.part.parent_ticket,
                role: value.deal.part.role,
                parentVolumeMicros: value.deal.part.parent_volume,
                parentEconomics: {
                  commissionMicros: normalizeMt5Cost(value.deal.part.parent_economics.commission),
                  feeMicros: normalizeMt5Cost(value.deal.part.parent_economics.fee),
                  swapMicros: value.deal.part.parent_economics.swap,
                  profitMicros: value.deal.part.parent_economics.profit,
                },
              }
            : null,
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
}

function selectIntegrationSchema(raw: unknown) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const version = (raw as { schema_version?: unknown }).schema_version;
    if (version === CANONICAL_V1_VERSION) return v1IntegrationEventSchema;
  }
  return legacyIntegrationEventSchema;
}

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
  const parsed = selectIntegrationSchema(raw).safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.') || '$';
      if (!fieldErrors[path]) fieldErrors[path] = issue.message;
    }
    const explicit = parsed.error.issues.find((issue) =>
      issue.message.includes('UNSUPPORTED_DECIMAL_SCALE'),
    );
    return {
      ok: false,
      message:
        (explicit ?? parsed.error.issues[0])?.message ??
        'The event does not match the integration contract.',
      fieldErrors,
    };
  }
  return { ok: true, event: toEnvelope(parsed.data) };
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

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

const localOutboxPathSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (value) =>
      !/^[a-z][a-z0-9+.-]*:\/\//i.test(value) &&
      !value.startsWith('\\\\') &&
      !value.startsWith('//') &&
      !hasControlCharacter(value),
    'The outbox path must be a local absolute folder, not a URL or network share.',
  );

export const integrationConfigInputSchema = z.object({
  outboxPath: z.union([localOutboxPathSchema, z.null()]),
  isEnabled: z.boolean(),
});

export const integrationAccountSourceConfigSchema = z
  .object({
    accountId: z.string().uuid(),
    outboxPath: z.union([localOutboxPathSchema, z.null()]),
    isEnabled: z.boolean(),
  })
  .strict();

export const integrationAccountSourceInputSchema = z
  .object({
    accountId: z.string().uuid(),
  })
  .strict();

export const integrationAccountMappingInputSchema = z.object({
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  accountAlias: z.string().min(1).max(120),
  accountFingerprint: z
    .union([
      z
        .string()
        .regex(
          ACCOUNT_FINGERPRINT_PATTERN,
          'account_fingerprint is not a valid mt5fp1 fingerprint.',
        ),
      z.null(),
    ])
    .optional(),
  accountId: z.string().uuid(),
});

export const integrationInstrumentMappingInputSchema = z.object({
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  rawSymbol: z.string().min(1).max(80),
  assetClass: z.enum(ASSET_CLASSES),
  instrumentId: z.string().uuid(),
  confirmRepoint: z.boolean().optional(),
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
