import { describe, expect, it } from 'vitest';
import type { IntegrationEventEnvelope } from '@domain/integration/types';
import { parseIntegrationEventLine } from '@shared/integration-schemas';
import { dealEvent, eventLine, positionEvent } from '../fixtures/mt5-events';

interface RawWire {
  deal?: Record<string, unknown> | null;
  position?: Record<string, unknown> | null;
}

function rawWire(event: IntegrationEventEnvelope): RawWire {
  return JSON.parse(eventLine(event)) as RawWire;
}

function parseOk(wire: RawWire): IntegrationEventEnvelope {
  const result = parseIntegrationEventLine(JSON.stringify(wire));
  if (!result.ok) throw new Error(result.message);
  return result.event;
}

describe('MT5 wire cost sign normalization', () => {
  it('normalizes negative raw deal commission and fee into positive internal expenses', () => {
    const wire = rawWire(dealEvent());
    Object.assign(wire.deal!, { commission: '-2.5', fee: '-1.25' });

    const event = parseOk(wire);
    expect(event.deal?.commissionMicros).toBe(2_500_000);
    expect(event.deal?.feeMicros).toBe(1_250_000);
  });

  it('normalizes positive raw deal commission and fee into negative internal rebates', () => {
    const wire = rawWire(dealEvent());
    Object.assign(wire.deal!, { commission: '0.5', fee: '0.25' });

    const event = parseOk(wire);
    expect(event.deal?.commissionMicros).toBe(-500_000);
    expect(event.deal?.feeMicros).toBe(-250_000);
  });

  it('normalizes commission and fee independently when their signs differ', () => {
    const wire = rawWire(dealEvent());
    Object.assign(wire.deal!, { commission: '-2.0', fee: '0.5' });

    const event = parseOk(wire);
    expect(event.deal?.commissionMicros).toBe(2_000_000);
    expect(event.deal?.feeMicros).toBe(-500_000);
  });

  it('keeps deal swap and profit signed instead of flipping them', () => {
    const wire = rawWire(dealEvent());
    Object.assign(wire.deal!, { swap: '-3.0', profit: '-150.0' });

    const event = parseOk(wire);
    expect(event.deal?.swapMicros).toBe(-3_000_000);
    expect(event.deal?.profitMicros).toBe(-150_000_000);
  });

  it('keeps missing deal commission and fee unknown instead of zero', () => {
    const wire = rawWire(dealEvent());
    delete wire.deal!.commission;
    delete wire.deal!.fee;

    const event = parseOk(wire);
    expect(event.deal?.commissionMicros).toBeNull();
    expect(event.deal?.feeMicros).toBeNull();
  });

  it('keeps explicit null deal costs unknown instead of zero', () => {
    const wire = rawWire(dealEvent());
    Object.assign(wire.deal!, { commission: null, fee: null });

    const event = parseOk(wire);
    expect(event.deal?.commissionMicros).toBeNull();
    expect(event.deal?.feeMicros).toBeNull();
  });

  it('normalizes position snapshot commission and fee with the same rule', () => {
    const wire = rawWire(positionEvent());
    Object.assign(wire.position!, { commission: '-4.0', fee: '-0.5', swap: '-1.0' });

    const event = parseOk(wire);
    expect(event.position?.commissionMicros).toBe(4_000_000);
    expect(event.position?.feeMicros).toBe(500_000);
    expect(event.position?.swapMicros).toBe(-1_000_000);
  });

  it('keeps a position snapshot rebate negative internally', () => {
    const wire = rawWire(positionEvent());
    Object.assign(wire.position!, { commission: '0.75', fee: '0.1' });

    const event = parseOk(wire);
    expect(event.position?.commissionMicros).toBe(-750_000);
    expect(event.position?.feeMicros).toBe(-100_000);
  });
});
