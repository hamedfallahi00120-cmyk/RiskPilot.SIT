import {
  closingSideFor,
  openingSideFor,
  type AggregateExecution,
  type AggregateInput,
  type AggregateIssue,
  type PositionAggregate,
  type PositionStatus,
} from './types';
import { divRoundHalfUp } from './units';

const MICROS_BIG = 1_000_000n;
const MICROS_SQUARED = 1_000_000_000_000n;

function toBig(value: number): bigint {
  return BigInt(Math.trunc(value));
}

function isValidTimestamp(value: string): boolean {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function timestampOf(execution: AggregateExecution): number {
  return Date.parse(execution.occurredAtUtc);
}

function normalizeTimestamp(value: string): string {
  return new Date(value).toISOString();
}

/**
 * Aggregates a logical position from its canonical executions exactly once.
 *
 * Matching uses the weighted-average-cost method. Realized gross P/L only covers the
 * quantity that has actually been closed; an open remainder is never marked to market
 * because Phase 2 has no verified price path. Costs that are not recorded remain
 * unknown and produce a null net P/L rather than a guessed zero.
 */
export function computePositionAggregate(input: AggregateInput): PositionAggregate {
  const warnings: AggregateIssue[] = [];
  const errors: AggregateIssue[] = [];
  const spec = input.spec ?? null;
  const openingSide = openingSideFor(input.side);
  const closingSide = closingSideFor(input.side);

  const executions = input.executions.filter(
    (execution) => !execution.deletedAtUtc && execution.isCanonical !== false,
  );

  const opening: AggregateExecution[] = [];
  const closing: AggregateExecution[] = [];

  for (const execution of executions) {
    if (!Number.isInteger(execution.quantityMicros) || execution.quantityMicros <= 0) {
      errors.push({
        code: 'INVALID_QUANTITY',
        message: 'Every execution must have a positive integer quantity.',
        executionId: execution.id,
      });
    }
    if (!Number.isInteger(execution.priceMicros) || execution.priceMicros <= 0) {
      errors.push({
        code: 'INVALID_PRICE',
        message: 'Every execution must have a positive price.',
        executionId: execution.id,
      });
    }
    if (!isValidTimestamp(execution.occurredAtUtc)) {
      errors.push({
        code: 'INVALID_TIMESTAMP',
        message: 'Every execution must have a valid timestamp.',
        executionId: execution.id,
      });
    }

    if (execution.executionType === 'entry') {
      if (execution.side !== openingSide) {
        errors.push({
          code: 'INVALID_LEG_SIDE',
          message: `An entry on a ${input.side} position must be a ${openingSide}.`,
          executionId: execution.id,
        });
      } else {
        opening.push(execution);
      }
    } else if (execution.executionType === 'exit' || execution.executionType === 'partial_exit') {
      if (execution.side !== closingSide) {
        errors.push({
          code: 'INVALID_LEG_SIDE',
          message: `An exit on a ${input.side} position must be a ${closingSide}.`,
          executionId: execution.id,
        });
      } else {
        closing.push(execution);
      }
    } else if (execution.side === openingSide) {
      opening.push(execution);
    } else if (execution.side === closingSide) {
      closing.push(execution);
    } else {
      errors.push({
        code: 'INVALID_LEG_SIDE',
        message: 'A correction must use the buy or sell side.',
        executionId: execution.id,
      });
    }

    if (spec) {
      if (execution.priceMicros % spec.tickSizeMicros !== 0) {
        errors.push({
          code: 'PRICE_OFF_TICK',
          message: 'Price is not aligned to the instrument tick size.',
          executionId: execution.id,
        });
      }
      if (
        spec.minQuantityMicros !== undefined &&
        execution.quantityMicros < spec.minQuantityMicros
      ) {
        errors.push({
          code: 'QUANTITY_BELOW_MINIMUM',
          message: 'Quantity is below the instrument minimum.',
          executionId: execution.id,
        });
      }
      if (
        spec.quantityStepMicros !== undefined &&
        execution.quantityMicros % spec.quantityStepMicros !== 0
      ) {
        errors.push({
          code: 'QUANTITY_OFF_STEP',
          message: 'Quantity does not match the instrument quantity step.',
          executionId: execution.id,
        });
      }
    }
  }

  const quantityOpenedMicros = opening.reduce((total, execution) => total + execution.quantityMicros, 0);
  const quantityClosedMicros = closing.reduce((total, execution) => total + execution.quantityMicros, 0);

  if (quantityOpenedMicros === 0 && quantityClosedMicros > 0) {
    errors.push({ code: 'NO_ENTRY', message: 'A position cannot have exits without entries.' });
  }
  if (quantityClosedMicros > quantityOpenedMicros) {
    errors.push({
      code: 'OVER_CLOSED',
      message: 'Closed quantity cannot exceed opened quantity.',
    });
  }

  let openedAtUtc: string | null = null;
  if (opening.length > 0) {
    const earliest = opening.reduce(
      (minimum, execution) => (timestampOf(execution) < timestampOf(minimum) ? execution : minimum),
      opening[0]!,
    );
    openedAtUtc = normalizeTimestamp(earliest.occurredAtUtc);
    for (const execution of closing) {
      if (timestampOf(execution) < timestampOf(earliest)) {
        errors.push({
          code: 'EXIT_BEFORE_ENTRY',
          message: 'An exit occurs before the first entry.',
          executionId: execution.id,
        });
      }
    }
  }

  const priceQuantityOpen = opening.reduce(
    (total, execution) => total + toBig(execution.priceMicros) * toBig(execution.quantityMicros),
    0n,
  );
  const priceQuantityClose = closing.reduce(
    (total, execution) => total + toBig(execution.priceMicros) * toBig(execution.quantityMicros),
    0n,
  );

  const averageEntryPriceMicros =
    quantityOpenedMicros > 0
      ? Number(divRoundHalfUp(priceQuantityOpen, toBig(quantityOpenedMicros)))
      : null;
  const averageExitPriceMicros =
    quantityClosedMicros > 0
      ? Number(divRoundHalfUp(priceQuantityClose, toBig(quantityClosedMicros)))
      : null;

  let grossPnlMicros: number | null = null;
  if (quantityOpenedMicros > 0 && quantityClosedMicros > 0) {
    if (!spec) {
      warnings.push({
        code: 'SPEC_MISSING',
        message: 'Instrument contract specification is missing; gross P/L cannot be calculated.',
      });
    } else {
      const multiplier = toBig(spec.contractMultiplierMicros);
      const entryCost = divRoundHalfUp(priceQuantityOpen * multiplier, MICROS_SQUARED);
      const exitProceeds = divRoundHalfUp(priceQuantityClose * multiplier, MICROS_SQUARED);
      const realizedEntryCost =
        quantityClosedMicros === quantityOpenedMicros
          ? entryCost
          : divRoundHalfUp(entryCost * toBig(quantityClosedMicros), toBig(quantityOpenedMicros));
      const direction = input.side === 'long' ? 1n : -1n;
      grossPnlMicros = Number(direction * (exitProceeds - realizedEntryCost));
    }
  }

  const sumExecutionCost = (field: 'commissionMicros' | 'feeMicros'): number | null => {
    if (executions.length === 0) return null;
    let total = 0;
    for (const execution of executions) {
      const value = execution[field];
      if (value === null || value === undefined) return null;
      total += value;
    }
    return total;
  };

  const commissionMicros =
    input.positionCommissionMicros ?? sumExecutionCost('commissionMicros');
  const feeMicros = input.positionFeeMicros ?? sumExecutionCost('feeMicros');
  const swapMicros = input.positionSwapMicros ?? null;
  const costsComplete = commissionMicros !== null && feeMicros !== null;
  const netPnlMicros =
    grossPnlMicros !== null && costsComplete
      ? grossPnlMicros - commissionMicros - feeMicros + (swapMicros ?? 0)
      : null;

  let initialRiskMicros: number | null = null;
  if (opening.length > 0 && input.initialStopPriceMicros !== null && input.initialStopPriceMicros !== undefined) {
    if (spec) {
      const first = opening.reduce(
        (minimum, execution) => (timestampOf(execution) < timestampOf(minimum) ? execution : minimum),
        opening[0]!,
      );
      const priceDistance = Math.abs(first.priceMicros - input.initialStopPriceMicros);
      if (priceDistance === 0) {
        warnings.push({
          code: 'STOP_EQUALS_ENTRY',
          message: 'Initial stop equals the first entry price; initial risk is not calculated.',
        });
      } else {
        initialRiskMicros = Number(
          divRoundHalfUp(
            toBig(priceDistance) * toBig(spec.tickValueMicros) * toBig(first.quantityMicros),
            toBig(spec.tickSizeMicros) * MICROS_BIG,
          ),
        );
      }
    } else {
      warnings.push({
        code: 'SPEC_MISSING',
        message: 'Instrument contract specification is missing; initial risk cannot be calculated.',
      });
    }
  }

  const realizedR =
    netPnlMicros !== null && initialRiskMicros !== null && initialRiskMicros > 0
      ? netPnlMicros / initialRiskMicros
      : null;

  let status: PositionStatus = 'draft';
  if (quantityOpenedMicros > 0) {
    if (quantityClosedMicros === 0) status = 'open';
    else if (quantityClosedMicros < quantityOpenedMicros) status = 'partially_closed';
    else status = 'closed';
  }

  let closedAtUtc: string | null = null;
  if (status === 'closed' && closing.length > 0) {
    const latest = closing.reduce(
      (maximum, execution) => (timestampOf(execution) > timestampOf(maximum) ? execution : maximum),
      closing[0]!,
    );
    closedAtUtc = normalizeTimestamp(latest.occurredAtUtc);
  }

  return {
    status,
    quantityOpenedMicros,
    quantityClosedMicros,
    averageEntryPriceMicros,
    averageExitPriceMicros,
    grossPnlMicros,
    commissionMicros,
    feeMicros,
    swapMicros,
    netPnlMicros,
    costsComplete,
    initialRiskMicros,
    realizedR,
    openedAtUtc,
    closedAtUtc,
    warnings,
    errors,
  };
}
