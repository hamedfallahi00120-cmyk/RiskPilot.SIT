import type { PsychologyObservation } from '@domain/review/types';
import type { PsychologyRecord } from './review-types';

export function toObservation(record: PsychologyRecord): PsychologyObservation {
  return {
    phase: record.phase,
    mentalState: record.mentalState,
    postTradeEmotion: record.postTradeEmotion,
    confidence: record.confidenceScore,
    patience: record.patienceScore,
    pressure: record.pressureScore,
    focus: record.focusScore,
    flags: {
      fomo: record.fomo,
      hesitation: record.hesitation,
      revenge_trading: record.revengeTrading,
      early_exit: record.earlyExit,
      late_entry: record.lateEntry,
      overtrading: record.overtrading,
      rule_violation: record.ruleViolation,
      size_increase: record.sizeIncrease,
    },
  };
}
