import type {
  BehaviourSummary,
  EvidenceIntegrityState,
  EvidenceStatus,
  EvidenceType,
  MentalState,
  PostTradeEmotion,
  PsychologyPhase,
} from '@domain/review/types';
import type { TradeDetail } from './trade-types';

export interface PsychologyRecord {
  id: string;
  setupId: string;
  positionId: string;
  phase: PsychologyPhase;
  mentalState: MentalState | null;
  postTradeEmotion: PostTradeEmotion | null;
  confidenceScore: number | null;
  patienceScore: number | null;
  pressureScore: number | null;
  focusScore: number | null;
  fomo: boolean | null;
  hesitation: boolean | null;
  revengeTrading: boolean | null;
  earlyExit: boolean | null;
  lateEntry: boolean | null;
  overtrading: boolean | null;
  ruleViolation: boolean | null;
  sizeIncrease: boolean | null;
  thoughtNotes: string | null;
  reviewNotes: string | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export type { BehaviourSummary } from '@domain/review/types';

export interface PsychologyBundle {
  positionId: string;
  records: PsychologyRecord[];
  summary: BehaviourSummary;
}

export interface PsychologyInput {
  positionId: string;
  phase: PsychologyPhase;
  mentalState: MentalState | null;
  postTradeEmotion: PostTradeEmotion | null;
  confidenceScore: number | null;
  patienceScore: number | null;
  pressureScore: number | null;
  focusScore: number | null;
  fomo: boolean | null;
  hesitation: boolean | null;
  revengeTrading: boolean | null;
  earlyExit: boolean | null;
  lateEntry: boolean | null;
  overtrading: boolean | null;
  ruleViolation: boolean | null;
  sizeIncrease: boolean | null;
  thoughtNotes: string | null;
  reviewNotes: string | null;
}

export interface EvidenceAttachMeta {
  positionId: string;
  evidenceType: EvidenceType;
  capturedAtUtc: string | null;
  notes: string | null;
  allowDuplicate?: boolean;
}

export interface EvidenceRecord {
  id: string;
  setupId: string;
  positionId: string;
  tradeReviewId: string | null;
  evidenceType: EvidenceType;
  originalFilename: string;
  relativePath: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256: string | null;
  capturedAtUtc: string | null;
  notes: string | null;
  status: EvidenceStatus;
  integrity: EvidenceIntegrityState;
  createdAtUtc: string;
  archivedAtUtc: string | null;
  purgedAtUtc: string | null;
}

export type EvidenceTypeCounts = Record<EvidenceType, number>;

export interface EvidenceList {
  positionId: string;
  records: EvidenceRecord[];
  counts: EvidenceTypeCounts;
}

export interface EvidencePreview {
  id: string;
  mimeType: string;
  base64: string;
}

export interface EvidenceAttachResult {
  attached: EvidenceRecord[];
  skipped: Array<{ filename: string; reason: string }>;
}

export interface ReviewBundle {
  positionId: string;
  detail: TradeDetail;
  psychology: PsychologyRecord[];
  psychologySummary: BehaviourSummary;
  evidence: EvidenceRecord[];
}
