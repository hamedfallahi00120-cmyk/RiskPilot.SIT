import type {
  AnalyticsPosition,
  EquityBlockedReason,
  EquityPercentageBlockedReason,
  EquityPoint,
  EquitySeries,
} from './types';

interface OrderedPosition {
  position: AnalyticsPosition;
  timestamp: number;
}

/**
 * Builds the realized equity curve from closed positions only.
 *
 * Ordering is deterministic: closed_at_utc ascending, then position id ascending.
 * Positions without a close timestamp or with unknown net P/L are excluded and listed.
 * The series always starts with the configured starting balance.
 */
export function buildEquitySeries(
  positions: readonly AnalyticsPosition[],
  startingBalanceMicros: number,
  blockedReason: EquityBlockedReason | null = null,
  percentageBlockedReason: EquityPercentageBlockedReason | null = null,
): EquitySeries {
  const initialPoint: EquityPoint = {
    sequence: 0,
    positionId: null,
    closedAtUtc: null,
    netPnlMicros: null,
    equityMicros: startingBalanceMicros,
    peakMicros: startingBalanceMicros,
    drawdownMicros: 0,
    drawdownPercent: startingBalanceMicros > 0 && !percentageBlockedReason ? 0 : null,
  };

  if (blockedReason) {
    return {
      startingBalanceMicros,
      points: [initialPoint],
      maxDrawdownMicros: null,
      maxDrawdownPercent: null,
      includedCount: 0,
      excludedPositionIds: positions.map((position) => position.id),
      complete: false,
      blockedReason,
      percentageBlockedReason,
    };
  }

  const included: OrderedPosition[] = [];
  const excludedPositionIds: string[] = [];

  for (const position of positions) {
    const timestamp = position.closedAtUtc ? Date.parse(position.closedAtUtc) : Number.NaN;
    if (!Number.isFinite(timestamp) || position.netPnlMicros === null) {
      excludedPositionIds.push(position.id);
      continue;
    }
    included.push({ position, timestamp });
  }

  included.sort((left, right) => {
    if (left.timestamp !== right.timestamp) return left.timestamp - right.timestamp;
    return left.position.id < right.position.id ? -1 : left.position.id > right.position.id ? 1 : 0;
  });

  const points: EquityPoint[] = [];
  let equity = startingBalanceMicros;
  let peak = startingBalanceMicros;
  let maxDrawdown = 0;
  let maxDrawdownPercent: number | null = null;

  points.push(initialPoint);

  for (const [index, entry] of included.entries()) {
    equity += entry.position.netPnlMicros ?? 0;
    if (equity > peak) peak = equity;
    const drawdown = peak - equity;
    const drawdownPercent = peak > 0 && !percentageBlockedReason ? (drawdown / peak) * 100 : null;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
    if (
      drawdownPercent !== null &&
      (maxDrawdownPercent === null || drawdownPercent > maxDrawdownPercent)
    ) {
      maxDrawdownPercent = drawdownPercent;
    }
    points.push({
      sequence: index + 1,
      positionId: entry.position.id,
      closedAtUtc: entry.position.closedAtUtc,
      netPnlMicros: entry.position.netPnlMicros,
      equityMicros: equity,
      peakMicros: peak,
      drawdownMicros: drawdown,
      drawdownPercent,
    });
  }

  return {
    startingBalanceMicros,
    points,
    maxDrawdownMicros: included.length > 0 ? maxDrawdown : null,
    maxDrawdownPercent: included.length > 0 ? maxDrawdownPercent : null,
    includedCount: included.length,
    excludedPositionIds,
    complete: excludedPositionIds.length === 0,
    blockedReason: null,
    percentageBlockedReason,
  };
}
