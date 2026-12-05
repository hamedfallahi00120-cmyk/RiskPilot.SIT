import { summarisePsychology } from '@domain/review/summary';
import type { ReviewBundle } from '@shared/review-types';
import { formatZodIssues, tradeReviewSchema, uuidSchema } from '@shared/trade-schemas';
import type { TradeReviewInput } from '@shared/trade-types';
import type { JournalDatabase } from '../db/connection';
import type { AuditRepository } from '../repositories/audit-repository';
import type { EvidenceRepository } from '../repositories/evidence-repository';
import type { PsychologyRepository } from '../repositories/psychology-repository';
import type { TradeRepository } from '../repositories/trade-repository';
import { toObservation } from '@shared/review-mapping';
import { ServiceError } from './service-errors';

export interface ReviewServiceDeps {
  db: JournalDatabase;
  trades: TradeRepository;
  psychology: PsychologyRepository;
  evidence: EvidenceRepository;
  audit: AuditRepository;
}

export class ReviewService {
  constructor(private readonly deps: ReviewServiceDeps) {}

  bundle(positionId: string): ReviewBundle {
    const detail = this.deps.trades.getTradeDetail(positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    const records = this.deps.psychology.listForPosition(positionId);
    return {
      positionId,
      detail,
      psychology: records,
      psychologySummary: summarisePsychology(
        records.map(toObservation),
        records.length > 0 ? 1 : 0,
      ),
      evidence: this.deps.evidence.listForPosition(positionId),
    };
  }

  saveReview(positionId: string, input: unknown): ReviewBundle {
    const parsedId = uuidSchema.safeParse(positionId);
    if (!parsedId.success) {
      throw new ServiceError('VALIDATION_FAILED', 'The trade identifier is invalid.');
    }
    const parsed = tradeReviewSchema.safeParse(input);
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The trade review is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const detail = this.deps.trades.getTradeDetail(positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    if (this.deps.trades.isArchived(positionId)) {
      throw new ServiceError(
        'POSITION_ARCHIVED',
        'Restore this archived trade before reviewing it.',
      );
    }
    if (detail.status !== 'closed') {
      throw new ServiceError('POSITION_OPEN', 'Close the trade before saving a post-trade review.');
    }
    const payload: TradeReviewInput = parsed.data;
    const transaction = this.deps.db.transaction(() => {
      this.deps.trades.upsertReview(detail.setupId, positionId, payload);
      if (detail.status === 'closed') {
        this.deps.trades.markSetupReviewed(detail.setupId);
      }
      this.deps.audit.record({
        action: 'review.save',
        entityType: 'position',
        entityId: positionId,
        after: {
          executionScore: payload.executionScore,
          ruleAdherence: payload.ruleAdherence,
          lessonLearned: payload.lessonLearned,
        },
      });
    });
    transaction();
    return this.bundle(positionId);
  }
}
