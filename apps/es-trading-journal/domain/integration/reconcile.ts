import { computePositionAggregate } from '@domain/trading/aggregate';
import type {
  AggregateExecution,
  ExecutionSide,
  PositionSide,
  PositionStatus,
  TradeSource,
} from '@domain/trading/types';
import type { DealEntryType, DealPayload, PositionSnapshot } from './types';

export type ReconciliationIssueCode =
  | 'NO_DEALS'
  | 'NO_ENTRY'
  | 'OVER_CLOSED'
  | 'UNSUPPORTED_REVERSAL'
  | 'INVALID_QUANTITY'
  | 'INVALID_PRICE'
  | 'INVALID_TIMESTAMP'
  | 'SIDE_CONFLICT'
  | 'EXIT_BEFORE_ENTRY'
  | 'DUPLICATE_DEAL_REVISION'
  | 'MISSING_PROFIT'
  | 'PROFIT_PRICE_MISMATCH'
  | 'SNAPSHOT_SIDE_MISMATCH'
  | 'SNAPSHOT_STATUS_MISMATCH'
  | 'SNAPSHOT_VOLUME_MISMATCH'
  | 'SNAPSHOT_PNL_MISMATCH'
  | 'SNAPSHOT_COST_MISMATCH'
  | 'SNAPSHOT_INCOMPLETE';

export interface ReconciliationIssue {
  code: ReconciliationIssueCode;
  message: string;
  dealId?: string;
  expected?: number | string | null;
  actual?: number | string | null;
}

export interface DealFact {
  dealId: string;
  entry: DealEntryType;
  side: ExecutionSide;
  quantityMicros: number;
  priceMicros: number;
  profitMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  occurredAtUtc: string;
  revision: number;
}

export interface DerivedPosition {
  side: PositionSide | null;
  status: PositionStatus;
  quantityOpenedMicros: number;
  quantityClosedMicros: number;
  averageEntryPriceMicros: number | null;
  averageExitPriceMicros: number | null;
  openedAtUtc: string | null;
  closedAtUtc: string | null;
  grossPnlMicros: number | null;
  commissionMicros: number | null;
  feeMicros: number | null;
  swapMicros: number | null;
  netPnlMicros: number | null;
  costsComplete: boolean;
  initialRiskMicros: number | null;
  realizedR: number | null;
  issues: ReconciliationIssue[];
}

export interface DerivePositionOptions {
  stopLossPriceMicros?: number | null;
  spec?: {
    tickSizeMicros: number;
    tickValueMicros: number;
    contractMultiplierMicros: number;
    minQuantityMicros?: number;
    quantityStepMicros?: number;
  } | null;
  source?: TradeSource;
}

function issue(
  code: ReconciliationIssueCode,
  message: string,
  details: Partial<ReconciliationIssue> = {},
): ReconciliationIssue {
  return { code, message, ...details };
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function validTimestamp(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

function byTimeThenRevision(left: DealFact, right: DealFact): number {
  const time = Date.parse(left.occurredAtUtc) - Date.parse(right.occurredAtUtc);
  if (time !== 0) return time;
  if (left.revision !== right.revision) return left.revision - right.revision;
  return left.dealId.localeCompare(right.dealId);
}

/**
 * Keeps the highest source revision for each external deal. A lower revision is stale and
 * must never overwrite a newer correction.
 */
export function latestDealRevisions(deals: readonly DealFact[]): {
  deals: DealFact[];
  issues: ReconciliationIssue[];
} {
  const byId = new Map<string, DealFact>();
  const issues: ReconciliationIssue[] = [];
  for (const deal of deals) {
    const existing = byId.get(deal.dealId);
    if (!existing) {
      byId.set(deal.dealId, deal);
      continue;
    }
    if (deal.revision > existing.revision) {
      byId.set(deal.dealId, deal);
      continue;
    }
    if (deal.revision === existing.revision) {
      const same =
        existing.entry === deal.entry &&
        existing.side === deal.side &&
        existing.quantityMicros === deal.quantityMicros &&
        existing.priceMicros === deal.priceMicros &&
        existing.profitMicros === deal.profitMicros &&
        existing.commissionMicros === deal.commissionMicros &&
        existing.feeMicros === deal.feeMicros &&
        existing.swapMicros === deal.swapMicros &&
        existing.occurredAtUtc === deal.occurredAtUtc;
      if (!same) {
        issues.push(
          issue(
            'DUPLICATE_DEAL_REVISION',
            'The same deal revision arrived with different values. The first value was kept.',
            { dealId: deal.dealId },
          ),
        );
      }
    }
  }
  return { deals: [...byId.values()].sort(byTimeThenRevision), issues };
}

function inferSide(deals: readonly DealFact[]): {
  side: PositionSide | null;
  issues: ReconciliationIssue[];
} {
  const issues: ReconciliationIssue[] = [];
  const firstEntry = deals.find((deal) => deal.entry === 'in');
  const firstExit = deals.find((deal) => deal.entry === 'out' || deal.entry === 'out_by');
  const candidate = firstEntry ?? firstExit;
  if (!candidate) return { side: null, issues };
  const side: PositionSide =
    candidate.entry === 'in'
      ? candidate.side === 'buy'
        ? 'long'
        : 'short'
      : candidate.side === 'sell'
        ? 'long'
        : 'short';
  for (const deal of deals) {
    if (deal.entry === 'in' && deal.side !== (side === 'long' ? 'buy' : 'sell')) {
      issues.push(
        issue('SIDE_CONFLICT', 'An entry deal uses the opposite side of the inferred position.', {
          dealId: deal.dealId,
        }),
      );
    }
    if (
      (deal.entry === 'out' || deal.entry === 'out_by') &&
      deal.side !== (side === 'long' ? 'sell' : 'buy')
    ) {
      issues.push(
        issue('SIDE_CONFLICT', 'An exit deal uses the opposite side of the inferred position.', {
          dealId: deal.dealId,
        }),
      );
    }
  }
  return { side, issues };
}

function executionTypeFor(entry: DealEntryType): AggregateExecution['executionType'] {
  if (entry === 'in') return 'entry';
  if (entry === 'out' || entry === 'out_by') return 'partial_exit';
  return 'correction';
}

function sumIfComplete(
  deals: readonly DealFact[],
  field: 'commissionMicros' | 'feeMicros' | 'swapMicros',
): number | null {
  if (deals.length === 0) return null;
  let total = 0;
  for (const deal of deals) {
    const value = deal[field];
    if (value === null) return null;
    total += value;
  }
  return total;
}

/**
 * Derives a position from the latest revision of every external deal. Arrival order is
 * irrelevant: the result is sorted by event time and recomputed from the complete deal set.
 */
export function derivePositionFromDeals(
  rawDeals: readonly DealFact[],
  options: DerivePositionOptions = {},
): DerivedPosition {
  const { deals, issues: revisionIssues } = latestDealRevisions(rawDeals);
  const issues: ReconciliationIssue[] = [...revisionIssues];
  if (deals.length === 0) {
    return {
      side: null,
      status: 'draft',
      quantityOpenedMicros: 0,
      quantityClosedMicros: 0,
      averageEntryPriceMicros: null,
      averageExitPriceMicros: null,
      openedAtUtc: null,
      closedAtUtc: null,
      grossPnlMicros: null,
      commissionMicros: null,
      feeMicros: null,
      swapMicros: null,
      netPnlMicros: null,
      costsComplete: false,
      initialRiskMicros: null,
      realizedR: null,
      issues: [issue('NO_DEALS', 'No deals have been received for this position.'), ...issues],
    };
  }

  for (const deal of deals) {
    if (!isPositiveInteger(deal.quantityMicros)) {
      issues.push(
        issue('INVALID_QUANTITY', 'A deal has a non-positive quantity.', { dealId: deal.dealId }),
      );
    }
    if (!isPositiveInteger(deal.priceMicros)) {
      issues.push(
        issue('INVALID_PRICE', 'A deal has a non-positive price.', { dealId: deal.dealId }),
      );
    }
    if (!validTimestamp(deal.occurredAtUtc)) {
      issues.push(
        issue('INVALID_TIMESTAMP', 'A deal has an invalid occurrence time.', {
          dealId: deal.dealId,
        }),
      );
    }
    if (deal.entry === 'inout') {
      issues.push(
        issue(
          'UNSUPPORTED_REVERSAL',
          'Netting reversal (DEAL_ENTRY_INOUT) is not supported. The deal was not applied.',
          { dealId: deal.dealId },
        ),
      );
    }
  }

  const usable = deals.filter((deal) => deal.entry !== 'inout');
  const { side, issues: sideIssues } = inferSide(usable);
  issues.push(...sideIssues);
  if (!side) {
    return {
      side: null,
      status: 'draft',
      quantityOpenedMicros: 0,
      quantityClosedMicros: 0,
      averageEntryPriceMicros: null,
      averageExitPriceMicros: null,
      openedAtUtc: null,
      closedAtUtc: null,
      grossPnlMicros: null,
      commissionMicros: null,
      feeMicros: null,
      swapMicros: null,
      netPnlMicros: null,
      costsComplete: false,
      initialRiskMicros: null,
      realizedR: null,
      issues: [
        issue('NO_ENTRY', 'No opening deal has been received for this position.'),
        ...issues,
      ],
    };
  }

  const executions: AggregateExecution[] = usable.map((deal) => ({
    id: deal.dealId,
    executionType: executionTypeFor(deal.entry),
    side: deal.side,
    quantityMicros: deal.quantityMicros,
    priceMicros: deal.priceMicros,
    occurredAtUtc: deal.occurredAtUtc,
    commissionMicros: deal.commissionMicros,
    feeMicros: deal.feeMicros,
    isCanonical: true,
  }));

  const aggregate = computePositionAggregate({
    side,
    executions,
    positionCommissionMicros: null,
    positionFeeMicros: null,
    positionSwapMicros: null,
    initialStopPriceMicros: options.stopLossPriceMicros ?? null,
    spec: options.spec ?? null,
  });
  for (const aggregateIssue of aggregate.errors) {
    issues.push(
      issue(
        aggregateIssue.code === 'OVER_CLOSED'
          ? 'OVER_CLOSED'
          : aggregateIssue.code === 'NO_ENTRY'
            ? 'NO_ENTRY'
            : aggregateIssue.code === 'EXIT_BEFORE_ENTRY'
              ? 'EXIT_BEFORE_ENTRY'
              : aggregateIssue.code === 'INVALID_QUANTITY'
                ? 'INVALID_QUANTITY'
                : aggregateIssue.code === 'INVALID_PRICE'
                  ? 'INVALID_PRICE'
                  : 'INVALID_TIMESTAMP',
        aggregateIssue.message,
        { dealId: aggregateIssue.executionId },
      ),
    );
  }

  const closingDeals = usable.filter((deal) => deal.entry === 'out' || deal.entry === 'out_by');
  let mt5Profit: number | null = null;
  if (closingDeals.length > 0) {
    mt5Profit = 0;
    for (const deal of closingDeals) {
      if (deal.profitMicros === null) {
        mt5Profit = null;
        issues.push(
          issue('MISSING_PROFIT', 'A closing deal has no realized profit value.', {
            dealId: deal.dealId,
          }),
        );
        break;
      }
      mt5Profit += deal.profitMicros;
    }
  }

  if (
    mt5Profit !== null &&
    aggregate.grossPnlMicros !== null &&
    Math.abs(mt5Profit - aggregate.grossPnlMicros) > 1
  ) {
    issues.push(
      issue(
        'PROFIT_PRICE_MISMATCH',
        'The broker realized profit differs from the price-derived profit. The broker value is kept.',
        { expected: mt5Profit, actual: aggregate.grossPnlMicros },
      ),
    );
  }

  const commissionMicros = sumIfComplete(usable, 'commissionMicros') ?? aggregate.commissionMicros;
  const feeMicros = sumIfComplete(usable, 'feeMicros') ?? aggregate.feeMicros;
  const swapMicros = sumIfComplete(usable, 'swapMicros');
  const grossPnlMicros = mt5Profit ?? aggregate.grossPnlMicros;
  const costsComplete = commissionMicros !== null && feeMicros !== null;
  const netPnlMicros =
    grossPnlMicros !== null && costsComplete
      ? grossPnlMicros - commissionMicros - feeMicros + (swapMicros ?? 0)
      : null;
  const realizedR =
    netPnlMicros !== null && aggregate.initialRiskMicros !== null && aggregate.initialRiskMicros > 0
      ? netPnlMicros / aggregate.initialRiskMicros
      : null;

  return {
    side,
    status: aggregate.status,
    quantityOpenedMicros: aggregate.quantityOpenedMicros,
    quantityClosedMicros: aggregate.quantityClosedMicros,
    averageEntryPriceMicros: aggregate.averageEntryPriceMicros,
    averageExitPriceMicros: aggregate.averageExitPriceMicros,
    openedAtUtc: aggregate.openedAtUtc,
    closedAtUtc: aggregate.closedAtUtc,
    grossPnlMicros,
    commissionMicros,
    feeMicros,
    swapMicros,
    netPnlMicros,
    costsComplete,
    initialRiskMicros: aggregate.initialRiskMicros,
    realizedR,
    issues,
  };
}

function volumesFromSnapshot(snapshot: PositionSnapshot): {
  opened: number | null;
  closed: number | null;
  status: PositionStatus | null;
  issues: ReconciliationIssue[];
} {
  const issues: ReconciliationIssue[] = [];
  const initial = snapshot.volumeInitialMicros;
  const current = snapshot.volumeCurrentMicros;
  const closed = snapshot.volumeClosedMicros;
  let opened = initial;
  let closedQuantity = closed;
  if (opened === null && current !== null && closed !== null) opened = current + closed;
  if (opened === null && current !== null && snapshot.status !== 'closed') opened = current;
  if (opened === null && closed !== null && snapshot.status === 'closed') opened = closed;
  if (closedQuantity === null && initial !== null && current !== null) {
    closedQuantity = Math.max(0, initial - current);
  }
  if (closedQuantity === null && snapshot.status === 'open') closedQuantity = 0;
  if (closedQuantity === null && snapshot.status === 'closed' && opened !== null) {
    closedQuantity = opened;
  }
  let status = snapshot.status;
  if (!status && opened !== null && closedQuantity !== null) {
    if (closedQuantity === 0) status = 'open';
    else if (closedQuantity < opened) status = 'partially_closed';
    else status = 'closed';
  }
  if (opened === null || closedQuantity === null) {
    issues.push(
      issue(
        'SNAPSHOT_INCOMPLETE',
        'The position snapshot does not contain enough volume information to derive the position.',
      ),
    );
  }
  return { opened, closed: closedQuantity, status, issues };
}

/**
 * Fallback for a platform that only provides position snapshots. No value is invented: a
 * missing volume or side makes the snapshot incomplete rather than zero.
 */
export function derivePositionFromSnapshot(snapshot: PositionSnapshot): DerivedPosition {
  const { opened, closed, status, issues } = volumesFromSnapshot(snapshot);
  if (!snapshot.side) {
    issues.push(issue('SNAPSHOT_INCOMPLETE', 'The position snapshot has no side.'));
  }
  const grossPnlMicros = snapshot.realizedPnlMicros;
  const commissionMicros = snapshot.commissionMicros;
  const feeMicros = snapshot.feeMicros;
  const swapMicros = snapshot.swapMicros;
  const costsComplete = commissionMicros !== null && feeMicros !== null;
  const netPnlMicros =
    grossPnlMicros !== null && costsComplete
      ? grossPnlMicros - commissionMicros - feeMicros + (swapMicros ?? 0)
      : null;
  const finalStatus = status ?? 'draft';
  return {
    side: snapshot.side,
    status: finalStatus,
    quantityOpenedMicros: opened ?? 0,
    quantityClosedMicros: closed ?? 0,
    averageEntryPriceMicros: snapshot.entryPriceMicros,
    averageExitPriceMicros: snapshot.exitPriceMicros,
    openedAtUtc: snapshot.occurredAtUtc,
    closedAtUtc: finalStatus === 'closed' ? snapshot.occurredAtUtc : null,
    grossPnlMicros,
    commissionMicros,
    feeMicros,
    swapMicros,
    netPnlMicros,
    costsComplete,
    initialRiskMicros: null,
    realizedR: null,
    issues,
  };
}

function compareNumber(
  code: ReconciliationIssueCode,
  label: string,
  expected: number | null,
  actual: number | null,
  issues: ReconciliationIssue[],
): void {
  if (expected === null || actual === null) return;
  if (Math.abs(expected - actual) > 1) {
    issues.push(
      issue(code, `${label} differs between the position snapshot and the deals.`, {
        expected,
        actual,
      }),
    );
  }
}

export function reconcileSnapshot(
  derived: DerivedPosition,
  snapshot: PositionSnapshot,
): ReconciliationIssue[] {
  const issues: ReconciliationIssue[] = [];
  if (derived.side && snapshot.side && derived.side !== snapshot.side) {
    issues.push(
      issue('SNAPSHOT_SIDE_MISMATCH', 'The snapshot side differs from the deal-derived side.', {
        expected: snapshot.side,
        actual: derived.side,
      }),
    );
  }
  if (derived.status !== 'draft' && snapshot.status && derived.status !== snapshot.status) {
    issues.push(
      issue(
        'SNAPSHOT_STATUS_MISMATCH',
        'The snapshot status differs from the deal-derived status.',
        {
          expected: snapshot.status,
          actual: derived.status,
        },
      ),
    );
  }
  const snapshotVolumes = volumesFromSnapshot(snapshot);
  compareNumber(
    'SNAPSHOT_VOLUME_MISMATCH',
    'Opened volume',
    snapshotVolumes.opened,
    derived.quantityOpenedMicros,
    issues,
  );
  compareNumber(
    'SNAPSHOT_VOLUME_MISMATCH',
    'Closed volume',
    snapshotVolumes.closed,
    derived.quantityClosedMicros,
    issues,
  );
  compareNumber(
    'SNAPSHOT_PNL_MISMATCH',
    'Realized P/L',
    snapshot.realizedPnlMicros,
    derived.grossPnlMicros,
    issues,
  );
  compareNumber(
    'SNAPSHOT_COST_MISMATCH',
    'Commission',
    snapshot.commissionMicros,
    derived.commissionMicros,
    issues,
  );
  compareNumber('SNAPSHOT_COST_MISMATCH', 'Fee', snapshot.feeMicros, derived.feeMicros, issues);
  compareNumber('SNAPSHOT_COST_MISMATCH', 'Swap', snapshot.swapMicros, derived.swapMicros, issues);
  return issues;
}

export function dealFactFromPayload(payload: DealPayload, revision: number): DealFact {
  return {
    dealId: payload.ticket,
    entry: payload.entry,
    side: payload.side,
    quantityMicros: payload.volumeMicros,
    priceMicros: payload.priceMicros,
    profitMicros: payload.profitMicros,
    commissionMicros: payload.commissionMicros,
    feeMicros: payload.feeMicros,
    swapMicros: payload.swapMicros,
    occurredAtUtc: payload.occurredAtUtc,
    revision,
  };
}
