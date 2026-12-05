export const PSYCHOLOGY_PHASES = ['pre_trade', 'during_trade', 'post_trade'] as const;
export type PsychologyPhase = (typeof PSYCHOLOGY_PHASES)[number];

export const MENTAL_STATES = [
  'calm_focused',
  'hesitant',
  'anxious',
  'rushed',
  'frustrated',
  'fatigued',
  'other',
] as const;
export type MentalState = (typeof MENTAL_STATES)[number];

export const POST_TRADE_EMOTIONS = [
  'neutral',
  'relief',
  'frustration',
  'regret',
  'overconfidence',
  'calm_acceptance',
  'other',
] as const;
export type PostTradeEmotion = (typeof POST_TRADE_EMOTIONS)[number];

export const BEHAVIOUR_FLAGS = [
  'fomo',
  'hesitation',
  'revenge_trading',
  'early_exit',
  'late_entry',
  'overtrading',
  'rule_violation',
  'size_increase',
] as const;
export type BehaviourFlag = (typeof BEHAVIOUR_FLAGS)[number];

export const EVIDENCE_TYPES = [
  'chart_context',
  'footprint_before',
  'footprint_entry',
  'dom_snapshot',
  'mbo_snapshot',
  'smart_tape',
  'big_trades',
  'trade_management',
  'post_trade_chart',
  'other',
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const EVIDENCE_STATUSES = ['active', 'archived', 'purged'] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export const EVIDENCE_INTEGRITY_STATES = [
  'ok',
  'missing',
  'size_mismatch',
  'hash_mismatch',
  'not_checked',
] as const;
export type EvidenceIntegrityState = (typeof EVIDENCE_INTEGRITY_STATES)[number];

export interface PsychologyScores {
  confidence: number | null;
  patience: number | null;
  pressure: number | null;
  focus: number | null;
}

export interface PsychologyObservation extends PsychologyScores {
  phase: PsychologyPhase;
  mentalState: MentalState | null;
  postTradeEmotion: PostTradeEmotion | null;
  flags: Partial<Record<BehaviourFlag, boolean | null>>;
}

export interface ScoreSummary {
  average: number | null;
  n: number;
}

export interface BehaviourSummary {
  positions: number;
  phaseCounts: Record<PsychologyPhase, number>;
  flagYesCounts: Record<BehaviourFlag, number>;
  flagNoCounts: Record<BehaviourFlag, number>;
  flagUnknownCounts: Record<BehaviourFlag, number>;
  mentalStateCounts: Partial<Record<MentalState, number>>;
  postTradeEmotionCounts: Partial<Record<PostTradeEmotion, number>>;
  scores: {
    confidence: ScoreSummary;
    patience: ScoreSummary;
    pressure: ScoreSummary;
    focus: ScoreSummary;
  };
}
