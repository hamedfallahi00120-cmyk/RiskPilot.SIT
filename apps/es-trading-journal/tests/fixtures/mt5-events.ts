import type {
  DealPayload,
  IntegrationEventEnvelope,
  OrderPayload,
  PositionSnapshot,
} from '@domain/integration/types';

const ACCOUNT = {
  broker: 'BrokerName',
  server: 'BrokerServer',
  accountAlias: 'RiskPilot-Account',
  accountFingerprint: null,
  currency: 'USD',
};

const INSTRUMENT = {
  symbol: 'US500.i',
  assetClass: 'index_cfd' as const,
  currency: 'USD',
};

export function dealPayload(overrides: Partial<DealPayload> = {}): DealPayload {
  return {
    ticket: '1001',
    orderTicket: '9001',
    positionTicket: '7001',
    symbol: 'US500.i',
    side: 'buy',
    entry: 'in',
    volumeMicros: 100_000,
    priceMicros: 6_000_000_000,
    commissionMicros: 0,
    feeMicros: 0,
    swapMicros: 0,
    profitMicros: 0,
    occurredAtUtc: '2026-12-05T08:30:00.000Z',
    comment: null,
    ...overrides,
  };
}

export function positionPayload(overrides: Partial<PositionSnapshot> = {}): PositionSnapshot {
  return {
    externalPositionId: '7001',
    side: 'long',
    volumeInitialMicros: 100_000,
    volumeCurrentMicros: 100_000,
    volumeClosedMicros: 0,
    entryPriceMicros: 6_000_000_000,
    exitPriceMicros: null,
    stopLossPriceMicros: 5_990_000_000,
    takeProfitPriceMicros: null,
    realizedPnlMicros: null,
    commissionMicros: null,
    feeMicros: null,
    swapMicros: null,
    status: 'open',
    occurredAtUtc: '2026-12-05T08:30:00.000Z',
    ...overrides,
  };
}

export function orderPayload(overrides: Partial<OrderPayload> = {}): OrderPayload {
  return {
    ticket: '9001',
    positionTicket: '7001',
    symbol: 'US500.i',
    side: 'buy',
    orderType: 'market',
    volumeInitialMicros: 100_000,
    volumeCurrentMicros: 100_000,
    priceMicros: 6_000_000_000,
    stopLossPriceMicros: null,
    takeProfitPriceMicros: null,
    status: 'filled',
    sourceState: 'filled',
    submittedAtUtc: '2026-12-05T08:29:59.000Z',
    ...overrides,
  };
}

let sequence = 0;

export function eventEnvelope(
  overrides: Partial<IntegrationEventEnvelope> = {},
): IntegrationEventEnvelope {
  sequence += 1;
  return {
    schemaVersion: 'mt5-riskpilot/1.0',
    eventId: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    eventType: 'deal.executed',
    source: 'MetaTrader5',
    producerId: null,
    producerSequence: null,
    eaName: 'RiskPilot',
    eaVersion: '2.0.0',
    occurredAtUtc: '2026-12-05T08:30:00.000Z',
    idempotencyKey: `broker-demo-my-mt5-demo-${sequence}`,
    revision: 0,
    supersedesEventId: null,
    account: { ...ACCOUNT },
    instrument: { ...INSTRUMENT },
    deal: null,
    position: null,
    order: null,
    ...overrides,
  };
}

export function dealEvent(overrides: Partial<IntegrationEventEnvelope> = {}) {
  return eventEnvelope({
    eventType: 'deal.executed',
    deal: dealPayload(),
    ...overrides,
  });
}

export function positionEvent(overrides: Partial<IntegrationEventEnvelope> = {}) {
  return eventEnvelope({
    eventType: 'position.opened',
    deal: null,
    position: positionPayload(),
    ...overrides,
  });
}

export function orderEvent(overrides: Partial<IntegrationEventEnvelope> = {}) {
  return eventEnvelope({
    eventType: 'order.created',
    deal: null,
    order: orderPayload(),
    ...overrides,
  });
}

function micros(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return String(value / 1_000_000);
}

/**
 * Fixtures describe events in the journal's internal cost convention (positive is an
 * expense). MT5 emits the opposite sign, so the wire form negates commission and fee to
 * mirror a real broker payload. Swap and profit are already signed the same way.
 */
function wireCost(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return micros(-value);
}

function toWire(event: IntegrationEventEnvelope) {
  return {
    schema_version: event.schemaVersion,
    event_id: event.eventId,
    event_type: event.eventType,
    source: event.source,
    ea_name: event.eaName,
    ea_version: event.eaVersion,
    occurred_at: event.occurredAtUtc,
    idempotency_key: event.idempotencyKey,
    revision: event.revision,
    supersedes_event_id: event.supersedesEventId,
    account: {
      broker: event.account.broker,
      server: event.account.server,
      account_alias: event.account.accountAlias,
      ...(event.account.accountFingerprint
        ? { account_fingerprint: event.account.accountFingerprint }
        : {}),
      currency: event.account.currency,
    },
    instrument: {
      symbol: event.instrument.symbol,
      asset_class: event.instrument.assetClass,
      currency: event.instrument.currency,
    },
    deal: event.deal
      ? {
          ticket: event.deal.ticket,
          order_ticket: event.deal.orderTicket,
          position_ticket: event.deal.positionTicket,
          symbol: event.deal.symbol,
          type: event.deal.side,
          entry: event.deal.entry,
          volume: micros(event.deal.volumeMicros),
          price: micros(event.deal.priceMicros),
          commission: wireCost(event.deal.commissionMicros),
          fee: wireCost(event.deal.feeMicros),
          swap: micros(event.deal.swapMicros),
          profit: micros(event.deal.profitMicros),
          occurred_at: event.deal.occurredAtUtc,
          comment: event.deal.comment,
        }
      : null,
    position: event.position
      ? {
          external_position_id: event.position.externalPositionId,
          side: event.position.side,
          status: event.position.status,
          volume_initial: micros(event.position.volumeInitialMicros),
          volume_current: micros(event.position.volumeCurrentMicros),
          volume_closed: micros(event.position.volumeClosedMicros),
          entry_price: micros(event.position.entryPriceMicros),
          exit_price: micros(event.position.exitPriceMicros),
          sl: micros(event.position.stopLossPriceMicros),
          tp: micros(event.position.takeProfitPriceMicros),
          realized_pnl: micros(event.position.realizedPnlMicros),
          commission: wireCost(event.position.commissionMicros),
          fee: wireCost(event.position.feeMicros),
          swap: micros(event.position.swapMicros),
          occurred_at: event.position.occurredAtUtc,
        }
      : null,
    order: event.order
      ? {
          ticket: event.order.ticket,
          position_ticket: event.order.positionTicket,
          symbol: event.order.symbol,
          type: event.order.orderType,
          source_state: event.order.sourceState,
          side: event.order.side,
          volume_initial: micros(event.order.volumeInitialMicros),
          volume_current: micros(event.order.volumeCurrentMicros),
          price: micros(event.order.priceMicros),
          sl: micros(event.order.stopLossPriceMicros),
          tp: micros(event.order.takeProfitPriceMicros),
          submitted_at: event.order.submittedAtUtc,
        }
      : null,
  };
}

export function eventLine(event: IntegrationEventEnvelope): string {
  return JSON.stringify(toWire(event));
}
