/**
 * Raw `mt5-riskpilot/1.1` JSONL lines taken from the canonical contract
 * (docs/integrations/MT5_JOURNAL_JSONL_CONTRACT_V1.md, section 14).
 *
 * These fixtures describe the wire form exactly: decimal strings, a salted test-only
 * account fingerprint, and no journal-side coercion. They are deliberately not produced
 * through the legacy envelope helper because that helper emits the `1.0` line shape.
 */

const ACCOUNT_FINGERPRINT = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
const PRODUCER_ID = 'rp-ea-7f3c9a12';

const ACCOUNT = {
  account_fingerprint: ACCOUNT_FINGERPRINT,
  account_alias: 'RiskPilot-Account',
  broker: 'BrokerName',
  server: 'BrokerServer',
  currency: 'USD',
  account_kind: 'real',
} as const;

const US500 = {
  symbol: 'US500.i',
  asset_class: 'index_cfd',
  currency: 'USD',
} as const;

type Wire = Record<string, unknown>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function deal(overrides: Wire = {}): Wire {
  return {
    ticket: '1001',
    order_ticket: '9001',
    position_ticket: '7001',
    symbol: 'US500.i',
    type: 'buy',
    entry: 'in',
    volume: '1.0',
    price: '6000.0',
    commission: '-2.0',
    fee: '-1.0',
    swap: '0.0',
    profit: '0.0',
    occurred_at: '2026-12-05T08:30:00.000Z',
    comment: null,
    ...overrides,
  };
}

function envelope(overrides: Wire = {}): Wire {
  return {
    schema_version: 'mt5-riskpilot/1.1',
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e6f',
    event_type: 'deal.executed',
    source: 'MetaTrader5',
    producer_id: PRODUCER_ID,
    producer_sequence: 1042,
    ea_name: 'RiskPilot',
    ea_version: '2.86.0',
    occurred_at: '2026-12-05T08:30:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:1001:0`,
    revision: 0,
    supersedes_event_id: null,
    account: clone(ACCOUNT),
    instrument: clone(US500),
    deal: deal(),
    ...overrides,
  };
}

/** 14.1 — a normal entry deal, including optional instrument and time-source metadata. */
export function v1EntryIn(): Wire {
  return envelope({
    instrument: {
      ...clone(US500),
      digits: 1,
      point: '0.1',
      trade_contract_size: '1',
      volume_min: '0.01',
      volume_step: '0.001',
      volume_max: '100',
      tick_size: '0.1',
      tick_value: '0.1',
    },
    time_source: {
      server_time: '2026-12-05T11:30:00.000',
      server_utc_offset_minutes: 180,
      offset_source: 'broker_config',
      confidence: 'exact',
      precision: 'millisecond',
    },
  });
}

/** 14.2 — a normal partial close. */
export function v1EntryOut(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e70',
    producer_sequence: 1043,
    occurred_at: '2026-12-05T09:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:1002:0`,
    deal: deal({
      ticket: '1002',
      order_ticket: '9002',
      type: 'sell',
      entry: 'out',
      volume: '0.4',
      price: '6010.0',
      commission: '-1.0',
      fee: '0.0',
      profit: '400.0',
      occurred_at: '2026-12-05T09:00:00.000Z',
    }),
  });
}

/** An OUT_BY close, which is a supported v1 entry and must not be treated as a reversal. */
export function v1EntryOutBy(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e7a',
    producer_sequence: 1044,
    occurred_at: '2026-12-05T09:30:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:1003:0`,
    deal: deal({
      ticket: '1003',
      order_ticket: '9003',
      type: 'sell',
      entry: 'out_by',
      volume: '0.4',
      price: '6012.0',
      commission: '-1.0',
      fee: '0.0',
      profit: '480.0',
      occurred_at: '2026-12-05T09:30:00.000Z',
    }),
  });
}

/** 14.4 — a higher-revision correction that supersedes the previous event. */
export function v1Corrected(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e71',
    event_type: 'deal.corrected',
    producer_sequence: 1044,
    occurred_at: '2026-12-05T09:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:1002:1`,
    revision: 1,
    supersedes_event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e70',
    deal: deal({
      ticket: '1002',
      order_ticket: '9002',
      type: 'sell',
      entry: 'out',
      volume: '0.4',
      price: '6021.0',
      commission: '-1.0',
      fee: '0.0',
      profit: '840.0',
      occurred_at: '2026-12-05T09:00:00.000Z',
      comment: 'corrected execution price',
    }),
  });
}

/** 14.5 — the close part of a decomposed INOUT reversal. */
export function v1ReversalClose(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e72',
    producer_sequence: 1045,
    occurred_at: '2026-12-05T10:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:2001:c:0`,
    deal: deal({
      ticket: '2001:c',
      order_ticket: '9101',
      position_ticket: '7001',
      type: 'sell',
      entry: 'out',
      volume: '1.0',
      price: '6010.0',
      commission: '-2.0',
      fee: '-1.0',
      profit: '150.0',
      occurred_at: '2026-12-05T10:00:00.000Z',
      part: {
        parent_ticket: '2001',
        role: 'close',
        parent_volume: '1.5',
        parent_economics: {
          commission: '-3.0',
          fee: '-1.5',
          swap: '0.0',
          profit: '150.0',
        },
      },
    }),
  });
}

/** 14.5 — the open part of the same decomposed INOUT reversal. */
export function v1ReversalOpen(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e73',
    producer_sequence: 1046,
    occurred_at: '2026-12-05T10:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:2001:o:0`,
    deal: deal({
      ticket: '2001:o',
      order_ticket: '9101',
      position_ticket: '7002',
      type: 'sell',
      entry: 'in',
      volume: '0.5',
      price: '6010.0',
      commission: '-1.0',
      fee: '-0.5',
      profit: '0.0',
      occurred_at: '2026-12-05T10:00:00.000Z',
      part: {
        parent_ticket: '2001',
        role: 'open',
        parent_volume: '1.5',
        parent_economics: {
          commission: '-3.0',
          fee: '-1.5',
          swap: '0.0',
          profit: '150.0',
        },
      },
    }),
  });
}

/** 14.6 — a positive wire commission is a rebate and must keep its sign. */
export function v1Rebate(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e74',
    producer_sequence: 1047,
    occurred_at: '2026-12-05T12:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:3001:0`,
    deal: deal({
      ticket: '3001',
      order_ticket: '9201',
      position_ticket: '7003',
      type: 'sell',
      entry: 'out',
      volume: '1.0',
      price: '6010.0',
      commission: '0.5',
      fee: '0.0',
      profit: '100.0',
      occurred_at: '2026-12-05T12:00:00.000Z',
      comment: 'rebate',
    }),
  });
}

/** 14.7 — a 0.001-lot deal, exercising three-decimal volume precision. */
export function v1SmallVolume(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e75',
    producer_sequence: 1048,
    occurred_at: '2026-12-05T13:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:4001:0`,
    instrument: {
      symbol: 'EURUSD',
      asset_class: 'forex',
      currency: 'USD',
      digits: 5,
      point: '0.00001',
      trade_contract_size: '100000',
      volume_min: '0.01',
      volume_step: '0.001',
      volume_max: '100',
      tick_size: '0.00001',
      tick_value: '1.0',
    },
    deal: deal({
      ticket: '4001',
      order_ticket: '9301',
      position_ticket: '7101',
      symbol: 'EURUSD',
      type: 'buy',
      entry: 'in',
      volume: '0.001',
      price: '1.23456',
      commission: '-0.01',
      fee: '0.0',
      profit: '0.0',
      occurred_at: '2026-12-05T13:00:00.000Z',
    }),
  });
}

/** 14.9 — a credential-like key that must be rejected before persistence. */
export function v1CredentialField(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e77',
    producer_sequence: 1050,
    occurred_at: '2026-12-05T15:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:6001:0`,
    account: { ...clone(ACCOUNT), login: '12345678' },
    deal: deal({
      ticket: '6001',
      order_ticket: '9501',
      position_ticket: '7301',
      occurred_at: '2026-12-05T15:00:00.000Z',
    }),
  });
}

/** 14.10 — a raw INOUT entry that must be decomposed instead. */
export function v1RawInout(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e78',
    producer_sequence: 1051,
    occurred_at: '2026-12-05T16:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:2001:0`,
    deal: deal({
      ticket: '2001',
      order_ticket: '9101',
      type: 'sell',
      entry: 'inout',
      volume: '1.5',
      commission: '-3.0',
      fee: '-1.5',
      profit: '150.0',
      occurred_at: '2026-12-05T16:00:00.000Z',
    }),
  });
}

/** 14.11 — an excluded order event that canonical v1 must reject. */
export function v1ExcludedOrder(): Wire {
  return envelope({
    event_id: '0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e79',
    event_type: 'order.created',
    producer_sequence: 1052,
    occurred_at: '2026-12-05T17:00:00.000Z',
    idempotency_key: `mt5:1:${ACCOUNT_FINGERPRINT}:9501:0`,
    deal: deal({
      ticket: '9501',
      order_ticket: '9501',
      entry: 'in',
      occurred_at: '2026-12-05T17:00:00.000Z',
    }),
  });
}
