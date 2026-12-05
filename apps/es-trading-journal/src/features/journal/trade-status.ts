import type { PositionStatus } from '@domain/trading/types';

type BadgeTone = 'neutral' | 'success' | 'danger' | 'warning' | 'accent' | 'muted';

export function tradeStatusKey(status: PositionStatus): string {
  return `tradeForm.status.${status}`;
}

export function positionStatusTone(status: PositionStatus): BadgeTone {
  if (status === 'closed') return 'success';
  if (status === 'partially_closed') return 'warning';
  if (status === 'open') return 'accent';
  if (status === 'cancelled') return 'danger';
  return 'muted';
}

export function resultLabelKey(result: 'win' | 'loss' | 'breakeven' | 'open' | 'unknown'): string {
  return `journal.results.${result}`;
}
