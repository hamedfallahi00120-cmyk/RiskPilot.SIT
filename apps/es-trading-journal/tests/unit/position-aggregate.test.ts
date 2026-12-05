import { describe, expect, it } from 'vitest';
import { computePositionAggregate } from '@domain/trading/aggregate';
import type { AggregateExecution, InstrumentSpec } from '@domain/trading/types';

const ES_SPEC: InstrumentSpec = {
  tickSizeMicros: 250_000,
  tickValueMicros: 12_500_000,
  contractMultiplierMicros: 50_000_000,
  minQuantityMicros: 1_000_000,
  quantityStepMicros: 1_000_000,
};

const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (contracts: number) => Math.round(contracts * 1_000_000);
const at = (minute: number) => `2026-12-01T14:${String(minute).padStart(2, '0')}:00.000Z`;

function execution(
  side: 'buy' | 'sell',
  contracts: number,
  dollars: number,
  minute: number,
  executionType: AggregateExecution['executionType'] = 'entry',
): AggregateExecution {
  return {
    executionType,
    side,
    quantityMicros: qty(contracts),
    priceMicros: price(dollars),
    occurredAtUtc: at(minute),
  };
}

describe('position aggregate', () => {
  it('aggregates a closed long with costs and initial risk exactly once', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10), execution('sell', 1, 5001, 20, 'exit')],
      positionCommissionMicros: 2_500_000,
      positionFeeMicros: 0,
      initialStopPriceMicros: price(4998),
      spec: ES_SPEC,
    });

    expect(result.errors).toEqual([]);
    expect(result.status).toBe('closed');
    expect(result.quantityOpenedMicros).toBe(qty(1));
    expect(result.quantityClosedMicros).toBe(qty(1));
    expect(result.averageEntryPriceMicros).toBe(price(5000));
    expect(result.averageExitPriceMicros).toBe(price(5001));
    expect(result.grossPnlMicros).toBe(50_000_000);
    expect(result.commissionMicros).toBe(2_500_000);
    expect(result.feeMicros).toBe(0);
    expect(result.netPnlMicros).toBe(47_500_000);
    expect(result.costsComplete).toBe(true);
    expect(result.initialRiskMicros).toBe(100_000_000);
    expect(result.realizedR).toBeCloseTo(0.475, 10);
    expect(result.openedAtUtc).toBe(at(10));
    expect(result.closedAtUtc).toBe(at(20));
  });

  it('aggregates a closed short with the same economics', () => {
    const result = computePositionAggregate({
      side: 'short',
      executions: [execution('sell', 1, 5000, 10), execution('buy', 1, 4999, 20, 'exit')],
      positionCommissionMicros: 2_500_000,
      positionFeeMicros: 0,
      initialStopPriceMicros: price(5002),
      spec: ES_SPEC,
    });

    expect(result.errors).toEqual([]);
    expect(result.status).toBe('closed');
    expect(result.grossPnlMicros).toBe(50_000_000);
    expect(result.netPnlMicros).toBe(47_500_000);
    expect(result.initialRiskMicros).toBe(100_000_000);
    expect(result.realizedR).toBeCloseTo(0.475, 10);
  });

  it('aggregates multiple entries and multiple partial exits once', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [
        execution('buy', 1, 5000, 10),
        execution('buy', 1, 5002, 11),
        execution('sell', 1, 5004, 20, 'partial_exit'),
        execution('sell', 1, 5006, 21, 'partial_exit'),
      ],
      positionCommissionMicros: 5_000_000,
      positionFeeMicros: 0,
      spec: ES_SPEC,
    });

    expect(result.errors).toEqual([]);
    expect(result.status).toBe('closed');
    expect(result.quantityOpenedMicros).toBe(qty(2));
    expect(result.quantityClosedMicros).toBe(qty(2));
    expect(result.averageEntryPriceMicros).toBe(price(5001));
    expect(result.averageExitPriceMicros).toBe(price(5005));
    expect(result.grossPnlMicros).toBe(400_000_000);
    expect(result.netPnlMicros).toBe(395_000_000);
    expect(result.closedAtUtc).toBe(at(21));
  });

  it('keeps a partially closed position open and only realizes the closed quantity', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [
        execution('buy', 1, 5000, 10),
        execution('buy', 1, 5000, 11),
        execution('sell', 1, 5001, 20, 'partial_exit'),
      ],
      positionCommissionMicros: 2_500_000,
      positionFeeMicros: 0,
      spec: ES_SPEC,
    });

    expect(result.errors).toEqual([]);
    expect(result.status).toBe('partially_closed');
    expect(result.quantityOpenedMicros).toBe(qty(2));
    expect(result.quantityClosedMicros).toBe(qty(1));
    expect(result.grossPnlMicros).toBe(50_000_000);
    expect(result.netPnlMicros).toBe(47_500_000);
    expect(result.closedAtUtc).toBeNull();
  });

  it('leaves net P/L unknown when commission or fees are not recorded', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10), execution('sell', 1, 5001, 20, 'exit')],
      positionCommissionMicros: null,
      positionFeeMicros: null,
      spec: ES_SPEC,
    });

    expect(result.grossPnlMicros).toBe(50_000_000);
    expect(result.commissionMicros).toBeNull();
    expect(result.feeMicros).toBeNull();
    expect(result.netPnlMicros).toBeNull();
    expect(result.costsComplete).toBe(false);
    expect(result.realizedR).toBeNull();
  });

  it('treats explicit zero costs as known', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10), execution('sell', 1, 5001, 20, 'exit')],
      positionCommissionMicros: 0,
      positionFeeMicros: 0,
      spec: ES_SPEC,
    });

    expect(result.netPnlMicros).toBe(50_000_000);
    expect(result.costsComplete).toBe(true);
  });

  it('rejects exits that exceed the opened quantity', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10), execution('sell', 2, 5001, 20, 'exit')],
      spec: ES_SPEC,
    });

    expect(result.errors.map((issue) => issue.code)).toContain('OVER_CLOSED');
  });

  it('rejects an exit before the first entry', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('sell', 1, 5001, 5, 'exit'), execution('buy', 1, 5000, 10)],
      spec: ES_SPEC,
    });

    expect(result.errors.map((issue) => issue.code)).toContain('EXIT_BEFORE_ENTRY');
  });

  it('rejects prices that are off the instrument tick grid', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000.1, 10)],
      spec: ES_SPEC,
    });

    expect(result.errors.map((issue) => issue.code)).toContain('PRICE_OFF_TICK');
  });

  it('keeps an open position open with no realized P/L', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10)],
      initialStopPriceMicros: price(4998),
      spec: ES_SPEC,
    });

    expect(result.status).toBe('open');
    expect(result.grossPnlMicros).toBeNull();
    expect(result.netPnlMicros).toBeNull();
    expect(result.closedAtUtc).toBeNull();
    expect(result.initialRiskMicros).toBe(100_000_000);
  });

  it('accepts corrections as scale-ins when their side matches the position', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [
        execution('buy', 1, 5000, 10),
        execution('buy', 1, 5002, 11, 'correction'),
        execution('sell', 2, 5003, 20, 'exit'),
      ],
      positionCommissionMicros: 0,
      positionFeeMicros: 0,
      spec: ES_SPEC,
    });

    expect(result.errors).toEqual([]);
    expect(result.averageEntryPriceMicros).toBe(price(5001));
    expect(result.grossPnlMicros).toBe(200_000_000);
  });

  it('ignores deleted and non-canonical executions', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [
        execution('buy', 1, 5000, 10),
        { ...execution('buy', 1, 4900, 11), deletedAtUtc: at(12) },
        { ...execution('sell', 1, 5001, 20, 'exit'), isCanonical: false },
        execution('sell', 1, 5001, 21, 'exit'),
      ],
      positionCommissionMicros: 0,
      positionFeeMicros: 0,
      spec: ES_SPEC,
    });

    expect(result.quantityOpenedMicros).toBe(qty(1));
    expect(result.quantityClosedMicros).toBe(qty(1));
    expect(result.averageEntryPriceMicros).toBe(price(5000));
    expect(result.grossPnlMicros).toBe(50_000_000);
  });

  it('does not guess gross P/L without a contract specification', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10), execution('sell', 1, 5001, 20, 'exit')],
      positionCommissionMicros: 0,
      positionFeeMicros: 0,
      spec: null,
    });

    expect(result.status).toBe('closed');
    expect(result.grossPnlMicros).toBeNull();
    expect(result.netPnlMicros).toBeNull();
    expect(result.warnings.map((issue) => issue.code)).toContain('SPEC_MISSING');
  });

  it('does not calculate risk when the stop equals the entry', () => {
    const result = computePositionAggregate({
      side: 'long',
      executions: [execution('buy', 1, 5000, 10)],
      initialStopPriceMicros: price(5000),
      spec: ES_SPEC,
    });

    expect(result.initialRiskMicros).toBeNull();
    expect(result.realizedR).toBeNull();
    expect(result.warnings.map((issue) => issue.code)).toContain('STOP_EQUALS_ENTRY');
  });
});
