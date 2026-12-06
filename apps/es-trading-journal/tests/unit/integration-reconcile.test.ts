import { describe, expect, it } from 'vitest';
import {
  derivePositionFromDeals,
  derivePositionFromSnapshot,
  latestDealRevisions,
  reconcileSnapshot,
  type DealFact,
} from '@domain/integration/reconcile';
import {
  containsSensitiveField,
  containsSensitiveText,
  redactSecrets,
  redactText,
} from '@domain/integration/redact';

const spec = {
  tickSizeMicros: 10_000,
  tickValueMicros: 1_000_000,
  contractMultiplierMicros: 100_000_000,
};

function deal(overrides: Partial<DealFact> = {}): DealFact {
  return {
    dealId: '1001',
    entry: 'in',
    side: 'buy',
    quantityMicros: 1_000_000,
    priceMicros: 6_000_000_000,
    profitMicros: 0,
    commissionMicros: 1_000_000,
    feeMicros: 0,
    swapMicros: 0,
    occurredAtUtc: '2026-12-05T08:30:00.000Z',
    revision: 0,
    ...overrides,
  };
}

describe('MT5 deal reconciliation', () => {
  it('keeps only the highest revision of each deal', () => {
    const result = latestDealRevisions([
      deal({ revision: 0, priceMicros: 6_000_000_000 }),
      deal({ revision: 2, priceMicros: 6_002_000_000 }),
      deal({ revision: 1, priceMicros: 6_001_000_000 }),
    ]);
    expect(result.deals).toHaveLength(1);
    expect(result.deals[0]?.revision).toBe(2);
    expect(result.deals[0]?.priceMicros).toBe(6_002_000_000);
    expect(result.issues).toHaveLength(0);
  });

  it('reports a conflicting duplicate revision without overwriting the first value', () => {
    const result = latestDealRevisions([
      deal({ revision: 0, priceMicros: 6_000_000_000 }),
      deal({ revision: 0, priceMicros: 6_001_000_000 }),
    ]);
    expect(result.deals[0]?.priceMicros).toBe(6_000_000_000);
    expect(result.issues[0]?.code).toBe('DUPLICATE_DEAL_REVISION');
  });

  it('recomputes a partial close from an out-of-order deal set', () => {
    const derived = derivePositionFromDeals(
      [
        deal({
          dealId: '1002',
          entry: 'out',
          side: 'sell',
          quantityMicros: 400_000,
          priceMicros: 6_010_000_000,
          profitMicros: 400_000_000,
          occurredAtUtc: '2026-12-05T09:00:00.000Z',
        }),
        deal({ dealId: '1001' }),
      ],
      { stopLossPriceMicros: 5_990_000_000, spec },
    );
    expect(derived.side).toBe('long');
    expect(derived.status).toBe('partially_closed');
    expect(derived.quantityOpenedMicros).toBe(1_000_000);
    expect(derived.quantityClosedMicros).toBe(400_000);
    expect(derived.grossPnlMicros).toBe(400_000_000);
    expect(derived.initialRiskMicros).toBe(1_000_000_000);
  });

  it('reports over-closing instead of silently inventing a quantity', () => {
    const derived = derivePositionFromDeals(
      [
        deal(),
        deal({
          dealId: '1002',
          entry: 'out',
          side: 'sell',
          quantityMicros: 1_200_000,
          priceMicros: 6_010_000_000,
          occurredAtUtc: '2026-12-05T09:00:00.000Z',
        }),
      ],
      { spec },
    );
    expect(derived.issues.some((issue) => issue.code === 'OVER_CLOSED')).toBe(true);
    expect(derived.quantityClosedMicros).toBe(1_200_000);
  });

  it('reports snapshot mismatches without changing the deal-derived values', () => {
    const derived = derivePositionFromDeals([deal()], { spec });
    const issues = reconcileSnapshot(derived, {
      externalPositionId: '7001',
      side: 'short',
      volumeInitialMicros: 2_000_000,
      volumeCurrentMicros: null,
      volumeClosedMicros: 0,
      entryPriceMicros: 6_000_000_000,
      exitPriceMicros: null,
      stopLossPriceMicros: null,
      takeProfitPriceMicros: null,
      realizedPnlMicros: null,
      commissionMicros: null,
      feeMicros: null,
      swapMicros: null,
      status: 'open',
      occurredAtUtc: '2026-12-05T08:30:00.000Z',
    });
    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['SNAPSHOT_SIDE_MISMATCH', 'SNAPSHOT_VOLUME_MISMATCH']),
    );
    expect(derived.side).toBe('long');
  });
});

describe('MT5 cost sign convention in reconciliation', () => {
  function closingDeal(overrides: Partial<DealFact> = {}): DealFact {
    return deal({
      dealId: '1002',
      entry: 'out',
      side: 'sell',
      quantityMicros: 1_000_000,
      priceMicros: 6_010_000_000,
      profitMicros: 1_000_000_000,
      commissionMicros: 0,
      feeMicros: 0,
      swapMicros: 0,
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
      ...overrides,
    });
  }

  it('subtracts positive internal commission and fee exactly once', () => {
    const derived = derivePositionFromDeals(
      [
        deal({ dealId: '1001', commissionMicros: 2_000_000, feeMicros: 1_000_000, swapMicros: 0 }),
        closingDeal({ swapMicros: -500_000 }),
      ],
      { spec },
    );

    expect(derived.commissionMicros).toBe(2_000_000);
    expect(derived.feeMicros).toBe(1_000_000);
    expect(derived.swapMicros).toBe(-500_000);
    expect(derived.grossPnlMicros).toBe(1_000_000_000);
    expect(derived.netPnlMicros).toBe(996_500_000);
  });

  it('adds a negative internal commission rebate instead of treating it as an expense', () => {
    const derived = derivePositionFromDeals(
      [
        deal({ dealId: '1001', commissionMicros: -500_000, feeMicros: 0, swapMicros: 0 }),
        closingDeal(),
      ],
      { spec },
    );

    expect(derived.commissionMicros).toBe(-500_000);
    expect(derived.netPnlMicros).toBe(1_000_500_000);
  });

  it('adds a negative internal fee rebate instead of treating it as an expense', () => {
    const derived = derivePositionFromDeals(
      [
        deal({ dealId: '1001', commissionMicros: 0, feeMicros: -250_000, swapMicros: 0 }),
        closingDeal(),
      ],
      { spec },
    );

    expect(derived.feeMicros).toBe(-250_000);
    expect(derived.netPnlMicros).toBe(1_000_250_000);
  });

  it('keeps net P/L unknown when a deal commission is missing', () => {
    const derived = derivePositionFromDeals(
      [deal({ dealId: '1001', commissionMicros: null }), closingDeal()],
      { spec },
    );

    expect(derived.commissionMicros).toBeNull();
    expect(derived.costsComplete).toBe(false);
    expect(derived.netPnlMicros).toBeNull();
  });

  it('sums costs across multiple partial closes without double counting', () => {
    const derived = derivePositionFromDeals(
      [
        deal({ dealId: '1001', commissionMicros: 1_000_000, feeMicros: 200_000, swapMicros: 0 }),
        closingDeal({
          dealId: '1002',
          quantityMicros: 400_000,
          priceMicros: 6_005_000_000,
          profitMicros: 200_000_000,
          commissionMicros: 500_000,
          feeMicros: 100_000,
          swapMicros: -100_000,
          occurredAtUtc: '2026-12-05T09:00:00.000Z',
        }),
        closingDeal({
          dealId: '1003',
          quantityMicros: 600_000,
          priceMicros: 6_010_000_000,
          profitMicros: 600_000_000,
          commissionMicros: 500_000,
          feeMicros: 100_000,
          swapMicros: -200_000,
          occurredAtUtc: '2026-12-05T09:30:00.000Z',
        }),
      ],
      { spec },
    );

    expect(derived.quantityClosedMicros).toBe(1_000_000);
    expect(derived.commissionMicros).toBe(2_000_000);
    expect(derived.feeMicros).toBe(400_000);
    expect(derived.swapMicros).toBe(-300_000);
    expect(derived.grossPnlMicros).toBe(800_000_000);
    expect(derived.netPnlMicros).toBe(797_300_000);
  });

  it('computes snapshot net P/L from normalized internal costs', () => {
    const derived = derivePositionFromSnapshot({
      externalPositionId: '7001',
      side: 'long',
      status: 'closed',
      volumeInitialMicros: 1_000_000,
      volumeCurrentMicros: 0,
      volumeClosedMicros: 1_000_000,
      entryPriceMicros: 6_000_000_000,
      exitPriceMicros: 6_010_000_000,
      stopLossPriceMicros: null,
      takeProfitPriceMicros: null,
      realizedPnlMicros: 500_000_000,
      commissionMicros: 2_000_000,
      feeMicros: 1_000_000,
      swapMicros: -500_000,
      occurredAtUtc: '2026-12-05T09:00:00.000Z',
    });

    expect(derived.grossPnlMicros).toBe(500_000_000);
    expect(derived.netPnlMicros).toBe(496_500_000);
  });
});

describe('integration redaction', () => {
  it('redacts secret keys from structured payloads', () => {
    const redacted = redactSecrets({
      broker: 'BrokerName',
      account: { login: '12345678', password: 'super-secret' },
      api_token: 'abc123',
      nested: [{ authorization: 'Bearer token-value' }],
    }) as Record<string, unknown>;
    expect(JSON.stringify(redacted)).not.toContain('super-secret');
    expect(JSON.stringify(redacted)).not.toContain('abc123');
    expect(JSON.stringify(redacted)).not.toContain('token-value');
    expect(JSON.stringify(redacted)).toContain('[redacted]');
  });

  it('redacts credentials embedded in text and URLs', () => {
    const text = redactText(
      'login=12345678 password=super-secret api_key=abc123 authorization: Bearer token-value https://user:pass@example.com/x',
    );
    expect(text).not.toContain('12345678');
    expect(text).not.toContain('super-secret');
    expect(text).not.toContain('abc123');
    expect(text).not.toContain('token-value');
    expect(text).not.toContain('pass@');
  });

  it('detects credential-like fields before an event is stored', () => {
    expect(containsSensitiveField({ account: { password: 'x' } })).toBe(true);
    expect(containsSensitiveField({ nested: [{ api_token: 'x' }] })).toBe(true);
    expect(
      containsSensitiveField({ account: { account_alias: 'demo' }, deal: { ticket: '1' } }),
    ).toBe(false);
  });

  it('detects credential-like text in free-text fields', () => {
    expect(containsSensitiveText({ deal: { comment: 'password=hunter2' } })).toBe(true);
    expect(containsSensitiveText({ deal: { comment: 'opened at the London open' } })).toBe(false);
  });
});
