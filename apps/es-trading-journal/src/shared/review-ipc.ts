import type { BehaviourSummary, PsychologyPhase } from '@domain/review/types';
import type { TradeReviewInput } from './trade-types';
import type {
  EvidenceAttachMetaPayload,
  EvidenceListQueryPayload,
  PsychologyInputPayload,
} from './review-schemas';
import type {
  EvidenceAttachResult,
  EvidenceList,
  EvidencePreview,
  EvidenceRecord,
  PsychologyBundle,
  ReviewBundle,
} from './review-types';

export interface ReviewBridge {
  bundle(positionId: string): Promise<ReviewBundle>;
  save(positionId: string, input: TradeReviewInput): Promise<ReviewBundle>;
}

export interface PsychologyBridge {
  get(positionId: string): Promise<PsychologyBundle>;
  save(input: PsychologyInputPayload): Promise<PsychologyBundle>;
  remove(positionId: string, phase: PsychologyPhase): Promise<PsychologyBundle>;
  summary(): Promise<BehaviourSummary>;
}

export interface EvidenceBridge {
  list(query: EvidenceListQueryPayload): Promise<EvidenceList>;
  pickAndAttach(meta: EvidenceAttachMetaPayload): Promise<EvidenceAttachResult>;
  preview(id: string): Promise<EvidencePreview>;
  archive(id: string): Promise<EvidenceRecord>;
  restore(id: string): Promise<EvidenceRecord>;
  purge(id: string): Promise<EvidenceRecord>;
  check(id: string): Promise<EvidenceRecord>;
}
