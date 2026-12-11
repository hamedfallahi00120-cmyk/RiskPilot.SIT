import { describe, expect, it } from 'vitest';
import type { IntegrationEventEnvelope } from '@domain/integration/types';
import {
  integrationAccountMappingInputSchema,
  parseIntegrationEventLine,
} from '@shared/integration-schemas';
import { dealEvent, eventLine, orderEvent, positionEvent } from '../fixtures/mt5-events';
import {
  v1Corrected,
  v1CredentialField,
  v1EntryIn,
  v1EntryOut,
  v1EntryOutBy,
  v1ExcludedOrder,
  v1RawInout,
  v1Rebate,
  v1ReversalClose,
  v1ReversalOpen,
  v1SmallVolume,
} from '../fixtures/mt5-contract-v1';

type WireObject = Record<string, unknown>;

function asObject(value: unknown): WireObject {
  return value as WireObject;
}

function parseWire(wire: unknown) {
  return parseIntegrationEventLine(JSON.stringify(wire));
}

function expectAccepted(wire: unknown): IntegrationEventEnvelope {
  const result = parseWire(wire);
  if (!result.ok) throw new Error(result.message);
  return result.event;
}

function expectRejected(wire: unknown, match?: RegExp): void {
  const result = parseWire(wire);
  expect(result.ok).toBe(false);
  if (!result.ok && match) expect(result.message).toMatch(match);
}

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

function v1With(mutate: (wire: WireObject) => void): WireObject {
  const wire = v1EntryIn();
  mutate(wire);
  return wire;
}

describe('mt5-riskpilot/1.1 golden fixtures', () => {
  it('accepts a normal IN entry deal and keeps the wire cost signs', () => {
    const event = expectAccepted(v1EntryIn());
    expect(event.schemaVersion).toBe('mt5-riskpilot/1.1');
    expect(event.eventType).toBe('deal.executed');
    expect(event.account.accountAlias).toBe('RiskPilot-Account');
    expect(event.deal?.entry).toBe('in');
    expect(event.deal?.volumeMicros).toBe(1_000_000);
    expect(event.deal?.priceMicros).toBe(6_000_000_000);
    expect(event.deal?.commissionMicros).toBe(2_000_000);
    expect(event.deal?.feeMicros).toBe(1_000_000);
    expect(event.deal?.swapMicros).toBe(0);
    expect(event.deal?.profitMicros).toBe(0);
    expect(event.occurredAtUtc).toBe('2026-12-05T08:30:00.000Z');
  });

  it('accepts a normal OUT close', () => {
    const event = expectAccepted(v1EntryOut());
    expect(event.deal?.entry).toBe('out');
    expect(event.deal?.side).toBe('sell');
    expect(event.deal?.volumeMicros).toBe(400_000);
    expect(event.deal?.profitMicros).toBe(400_000_000);
    expect(event.deal?.commissionMicros).toBe(1_000_000);
  });

  it('accepts an OUT_BY close', () => {
    const event = expectAccepted(v1EntryOutBy());
    expect(event.deal?.entry).toBe('out_by');
    expect(event.deal?.volumeMicros).toBe(400_000);
    expect(event.deal?.profitMicros).toBe(480_000_000);
  });

  it('accepts a corrected deal with a higher revision and supersedes reference', () => {
    const event = expectAccepted(v1Corrected());
    expect(event.eventType).toBe('deal.corrected');
    expect(event.revision).toBe(1);
    expect(event.supersedesEventId).toBe('0193a6b2-7c4e-7d3a-9f10-1a2b3c4d5e70');
    expect(event.deal?.profitMicros).toBe(840_000_000);
    expect(event.deal?.comment).toBe('corrected execution price');
  });

  it('accepts a decomposed reversal close/open pair that totals the parent', () => {
    const close = expectAccepted(v1ReversalClose());
    const open = expectAccepted(v1ReversalOpen());
    expect(close.deal?.ticket).toBe('2001:c');
    expect(close.deal?.entry).toBe('out');
    expect(open.deal?.ticket).toBe('2001:o');
    expect(open.deal?.entry).toBe('in');
    expect((close.deal?.volumeMicros ?? 0) + (open.deal?.volumeMicros ?? 0)).toBe(1_500_000);
    expect((close.deal?.profitMicros ?? 0) + (open.deal?.profitMicros ?? 0)).toBe(150_000_000);
    expect((close.deal?.commissionMicros ?? 0) + (open.deal?.commissionMicros ?? 0)).toBe(
      3_000_000,
    );
    expect((close.deal?.feeMicros ?? 0) + (open.deal?.feeMicros ?? 0)).toBe(1_500_000);
    expect(close.deal?.part).toEqual({
      parentTicket: '2001',
      role: 'close',
      parentVolumeMicros: 1_500_000,
      parentEconomics: {
        commissionMicros: 3_000_000,
        feeMicros: 1_500_000,
        swapMicros: 0,
        profitMicros: 150_000_000,
      },
    });
    expect(open.deal?.part?.role).toBe('open');
  });

  it('preserves a signed rebate instead of converting it to an expense', () => {
    const event = expectAccepted(v1Rebate());
    expect(event.deal?.commissionMicros).toBe(-500_000);
    expect(event.deal?.feeMicros).toBe(0);
  });

  it('accepts a 0.001-lot deal at three-decimal volume precision', () => {
    const event = expectAccepted(v1SmallVolume());
    expect(event.deal?.volumeMicros).toBe(1_000);
    expect(event.deal?.priceMicros).toBe(1_234_560);
    expect(event.instrument.symbol).toBe('EURUSD');
    expect(event.instrument.assetClass).toBe('forex');
  });

  it('accepts an omitted optional account_alias and falls back to the fingerprint label', () => {
    const wire = v1EntryIn();
    delete asObject(wire.account).account_alias;
    const event = expectAccepted(wire);
    expect(event.account.accountAlias).toBe('mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU');
  });

  it('accepts unknown keys only inside extensions', () => {
    const wire = v1EntryIn();
    wire.extensions = { custom_tag: 'ok' };
    expect(expectAccepted(wire).deal?.ticket).toBe('1001');
  });

  it('accepts an omitted optional deal.occurred_at and falls back to the envelope time', () => {
    const wire = v1EntryOut();
    delete asObject(wire.deal).occurred_at;
    const event = expectAccepted(wire);
    expect(event.deal?.occurredAtUtc).toBe('2026-12-05T09:00:00.000Z');
  });
});

describe('mt5-riskpilot/1.1 mandatory identity and envelope rejection', () => {
  it('rejects a missing producer_id', () => {
    expectRejected(
      v1With((wire) => {
        delete wire.producer_id;
      }),
    );
  });

  it('rejects a malformed producer_id', () => {
    expectRejected(
      v1With((wire) => {
        wire.producer_id = 'short';
      }),
    );
  });

  it('rejects a non-integer producer_sequence', () => {
    expectRejected(
      v1With((wire) => {
        wire.producer_sequence = '1042';
      }),
    );
    expectRejected(
      v1With((wire) => {
        wire.producer_sequence = 1042.5;
      }),
    );
  });

  it('rejects a missing or malformed account_fingerprint', () => {
    expectRejected(
      v1With((wire) => {
        delete asObject(wire.account).account_fingerprint;
      }),
    );
    expectRejected(
      v1With((wire) => {
        asObject(wire.account).account_fingerprint = 'mt5fp1_not-a-valid-fingerprint';
      }),
    );
  });

  it('rejects a missing account_kind', () => {
    expectRejected(
      v1With((wire) => {
        delete asObject(wire.account).account_kind;
      }),
    );
  });

  it('rejects a missing deal object', () => {
    expectRejected(
      v1With((wire) => {
        delete wire.deal;
      }),
    );
  });

  it('rejects a missing revision', () => {
    expectRejected(
      v1With((wire) => {
        delete wire.revision;
      }),
    );
  });

  it('rejects a fractional or negative revision', () => {
    expectRejected(
      v1With((wire) => {
        wire.revision = 1.5;
      }),
    );
    expectRejected(
      v1With((wire) => {
        wire.revision = -1;
      }),
    );
  });

  it('rejects a deal.corrected event with revision 0', () => {
    const wire = v1Corrected();
    wire.revision = 0;
    expectRejected(wire, /revision greater than 0/i);
  });

  it('rejects a missing or malformed event_id and idempotency_key', () => {
    expectRejected(
      v1With((wire) => {
        wire.event_id = 'short';
      }),
    );
    expectRejected(
      v1With((wire) => {
        delete wire.idempotency_key;
      }),
    );
    expectRejected(
      v1With((wire) => {
        wire.idempotency_key = 'short';
      }),
    );
  });

  it('rejects an unknown top-level field', () => {
    expectRejected(
      v1With((wire) => {
        wire.unexpected = true;
      }),
    );
  });

  it('rejects a non-UTC or non-canonical occurred_at', () => {
    for (const occurredAt of [
      '2026-12-05T08:30:00Z',
      '2026-12-05T08:30:00.000+00:00',
      '2026-12-05T11:30:00.000',
      '2026-12-05T08:30:00.00Z',
      '2026-13-05T08:30:00.000Z',
      '2026-02-30T08:30:00.000Z',
    ]) {
      expectRejected(
        v1With((wire) => {
          wire.occurred_at = occurredAt;
        }),
      );
    }
  });
});

describe('mt5-riskpilot/1.1 decimal-string rejection', () => {
  it('rejects JSON numbers for decimal fields', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).volume = 1.5;
      }),
    );
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).price = 6000;
      }),
    );
  });

  it('rejects non-canonical numeric strings', () => {
    for (const value of ['1e3', '+1', '01.5', ' 1.5', '1.', '.5', 'NaN', 'Infinity', '1,5']) {
      expectRejected(
        v1With((wire) => {
          asObject(wire.deal).volume = value;
        }),
      );
    }
  });

  it('rejects zero or negative volume and price', () => {
    for (const value of ['0', '0.0', '-1.5']) {
      expectRejected(
        v1With((wire) => {
          asObject(wire.deal).volume = value;
        }),
      );
    }
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).price = '0';
      }),
    );
  });

  it('rejects decimals the journal cannot store without rounding', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).volume = '1.0000001';
      }),
      /decimal places/i,
    );
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).price = '6000.0000001';
      }),
      /decimal places/i,
    );
  });

  it('rejects a malformed parent_economics decimal', () => {
    const wire = v1ReversalClose();
    asObject(asObject(asObject(wire.deal).part).parent_economics).commission = '1e3';
    expectRejected(wire);
  });
});

describe('mt5-riskpilot/1.1 scope and metadata rejection', () => {
  it('rejects a raw inout entry', () => {
    expectRejected(v1RawInout());
  });

  it('rejects an excluded order event family', () => {
    expectRejected(v1ExcludedOrder());
  });

  it('rejects a deal symbol that differs from the instrument symbol', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).symbol = 'EURUSD';
      }),
    );
  });

  it('rejects a deal type other than buy or sell', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).type = 'balance';
      }),
    );
  });

  it('rejects an unknown account_kind value', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.account).account_kind = 'prop';
      }),
    );
  });

  it('rejects a futures asset class for an MT5 source', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.instrument).asset_class = 'futures';
      }),
      /futures/i,
    );
  });

  it('rejects a lowercase currency code', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.account).currency = 'usd';
      }),
    );
  });

  it('rejects a deal occurred_at that differs from the envelope occurred_at', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).occurred_at = '2026-12-05T08:30:01.000Z';
      }),
      /equal/i,
    );
  });
});

describe('mt5-riskpilot/1.1 INOUT part metadata rejection', () => {
  it('rejects a close part that uses entry "in"', () => {
    const wire = v1ReversalClose();
    asObject(wire.deal).entry = 'in';
    expectRejected(wire, /close part/i);
  });

  it('rejects a part ticket that does not match the parent and role', () => {
    const wire = v1ReversalClose();
    asObject(wire.deal).ticket = '2002:c';
    expectRejected(wire, /part ticket/i);
  });

  it('rejects a synthetic part ticket without deal.part metadata', () => {
    const wire = v1ReversalClose();
    delete asObject(wire.deal).part;
    expectRejected(wire, /requires deal.part/i);
  });

  it('rejects a part whose parent_ticket disagrees with the ticket', () => {
    const wire = v1ReversalClose();
    asObject(asObject(wire.deal).part).parent_ticket = '2002';
    expectRejected(wire, /part ticket/i);
  });
});

describe('mt5-riskpilot/1.1 time_source rejection', () => {
  it('rejects an offset that does not resolve to occurred_at', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.time_source).server_utc_offset_minutes = 0;
      }),
      /server_time/i,
    );
  });

  it('rejects ambiguous time confidence', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.time_source).confidence = 'ambiguous';
      }),
      /ambiguous/i,
    );
  });

  it('rejects an inferred offset that claims exact confidence', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.time_source).offset_source = 'inferred';
      }),
      /inferred/i,
    );
  });
});

describe('mt5-riskpilot/1.1 credential rejection', () => {
  it('rejects a credential-like key before schema parsing', () => {
    expectRejected(v1CredentialField(), /credential-like field/i);
  });

  it('rejects credential-like text inside a comment', () => {
    expectRejected(
      v1With((wire) => {
        asObject(wire.deal).comment = 'token=abc123';
      }),
      /credential-like text/i,
    );
  });
});

describe('mt5-riskpilot/1.0 legacy compatibility', () => {
  it('still accepts legacy numeric decimal fields', () => {
    const wire = rawWire(dealEvent()) as Record<string, unknown>;
    const deal = asObject(wire.deal);
    deal.volume = 1.5;
    deal.price = 6000;
    deal.commission = -2.5;
    deal.fee = -1.25;
    const event = expectAccepted(wire);
    expect(event.deal?.volumeMicros).toBe(1_500_000);
    expect(event.deal?.priceMicros).toBe(6_000_000_000);
    expect(event.deal?.commissionMicros).toBe(2_500_000);
    expect(event.deal?.feeMicros).toBe(1_250_000);
  });

  it('still accepts a legacy position snapshot event', () => {
    const event = expectAccepted(rawWire(positionEvent()));
    expect(event.position?.externalPositionId).toBe('7001');
  });

  it('still accepts a legacy order event', () => {
    const event = expectAccepted(rawWire(orderEvent()));
    expect(event.order?.ticket).toBe('9001');
  });

  it('still defaults a missing legacy revision to zero', () => {
    const wire = rawWire(dealEvent()) as Record<string, unknown>;
    delete wire.revision;
    const event = expectAccepted(wire);
    expect(event.revision).toBe(0);
  });

  it('still strips unknown top-level fields on legacy lines', () => {
    const wire = rawWire(dealEvent()) as Record<string, unknown>;
    wire.unexpected = 'legacy';
    expect(expectAccepted(wire).deal?.ticket).toBe('1001');
  });

  it('rejects an unsupported major schema line', () => {
    const wire = rawWire(dealEvent()) as Record<string, unknown>;
    wire.schema_version = 'mt5-riskpilot/2.0';
    expectRejected(wire, /Unsupported integration schema version/i);
  });
});

describe('account fingerprint identity boundary', () => {
  const validFingerprint = 'mt5fp1_e84Fnw2MPUu0vLxz4XhMZVVqlVMpKiXouE0-21-4QPU';
  const accountId = '018f1f7e-7b3a-7c4d-8e2f-1234567890ab';

  it('exposes the canonical fingerprint on a v1.1 event', () => {
    const event = expectAccepted(v1EntryIn());
    expect(event.account.accountFingerprint).toBe(validFingerprint);
  });

  it('leaves the fingerprint null on a legacy 1.0 event', () => {
    const event = expectAccepted(rawWire(dealEvent()));
    expect(event.account.accountFingerprint).toBeNull();
  });

  it('accepts a canonical fingerprint in an account mapping input', () => {
    const result = integrationAccountMappingInputSchema.safeParse({
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Account',
      accountFingerprint: validFingerprint,
      accountId,
    });
    expect(result.success).toBe(true);
  });

  it('accepts a legacy alias-only account mapping input without a fingerprint', () => {
    const result = integrationAccountMappingInputSchema.safeParse({
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Account',
      accountId,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a malformed account mapping fingerprint', () => {
    const result = integrationAccountMappingInputSchema.safeParse({
      broker: 'BrokerName',
      server: 'BrokerServer',
      accountAlias: 'RiskPilot-Account',
      accountFingerprint: 'mt5fp1_not-a-valid-fingerprint',
      accountId,
    });
    expect(result.success).toBe(false);
  });
});
