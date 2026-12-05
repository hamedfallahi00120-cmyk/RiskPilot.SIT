import { summarisePsychology } from '@domain/review/summary';
import type { BehaviourSummary, PsychologyPhase } from '@domain/review/types';
import type { PsychologyBundle } from '@shared/review-types';
import { psychologyInputSchema, psychologyPhaseSchema } from '@shared/review-schemas';
import { formatZodIssues, uuidSchema } from '@shared/trade-schemas';
import type { JournalDatabase } from '../db/connection';
import type { AuditRepository } from '../repositories/audit-repository';
import type { PsychologyRepository } from '../repositories/psychology-repository';
import type { TradeRepository } from '../repositories/trade-repository';
import { toObservation } from '@shared/review-mapping';
import { ServiceError } from './service-errors';

export interface PsychologyServiceDeps {
  db: JournalDatabase;
  trades: TradeRepository;
  psychology: PsychologyRepository;
  audit: AuditRepository;
}

export class PsychologyService {
  constructor(private readonly deps: PsychologyServiceDeps) {}

  get(positionId: string): PsychologyBundle {
    const parsedId = uuidSchema.safeParse(positionId);
    if (!parsedId.success) {
      throw new ServiceError('VALIDATION_FAILED', 'The trade identifier is invalid.');
    }
    const detail = this.deps.trades.getTradeDetail(positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    return this.bundleFor(positionId);
  }

  save(input: unknown): PsychologyBundle {
    const parsed = psychologyInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The psychology check-in is invalid.',
        formatZodIssues(parsed.error),
      );
    }
    const payload = parsed.data;
    const detail = this.deps.trades.getTradeDetail(payload.positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    if (this.deps.trades.isArchived(payload.positionId)) {
      throw new ServiceError(
        'POSITION_ARCHIVED',
        'Restore this archived trade before recording psychology.',
      );
    }
    const flags = {
      fomo: payload.fomo,
      hesitation: payload.hesitation,
      revenge_trading: payload.revengeTrading,
      early_exit: payload.earlyExit,
      late_entry: payload.lateEntry,
      overtrading: payload.overtrading,
      rule_violation: payload.ruleViolation,
      size_increase: payload.sizeIncrease,
    };
    const transaction = this.deps.db.transaction(() => {
      this.deps.psychology.upsert({
        positionId: payload.positionId,
        setupId: detail.setupId,
        phase: payload.phase,
        mentalState: payload.mentalState,
        postTradeEmotion: payload.postTradeEmotion,
        confidenceScore: payload.confidenceScore,
        patienceScore: payload.patienceScore,
        pressureScore: payload.pressureScore,
        focusScore: payload.focusScore,
        flags,
        thoughtNotes: payload.thoughtNotes,
        reviewNotes: payload.reviewNotes,
      });
      this.deps.audit.record({
        action: 'psychology.save',
        entityType: 'position',
        entityId: payload.positionId,
        details: { phase: payload.phase },
      });
    });
    transaction();
    return this.bundleFor(payload.positionId);
  }

  remove(positionId: string, phase: unknown): PsychologyBundle {
    const parsedId = uuidSchema.safeParse(positionId);
    if (!parsedId.success) {
      throw new ServiceError('VALIDATION_FAILED', 'The trade identifier is invalid.');
    }
    const parsedPhase = psychologyPhaseSchema.safeParse(phase);
    if (!parsedPhase.success) {
      throw new ServiceError('VALIDATION_FAILED', 'The psychology phase is invalid.');
    }
    const detail = this.deps.trades.getTradeDetail(positionId);
    if (!detail) throw new ServiceError('NOT_FOUND', 'The trade was not found.');
    if (this.deps.trades.isArchived(positionId)) {
      throw new ServiceError(
        'POSITION_ARCHIVED',
        'Restore this archived trade before changing psychology.',
      );
    }
    const transaction = this.deps.db.transaction(() => {
      this.deps.psychology.softDelete(positionId, parsedPhase.data as PsychologyPhase);
      this.deps.audit.record({
        action: 'psychology.remove',
        entityType: 'position',
        entityId: positionId,
        details: { phase: parsedPhase.data },
      });
    });
    transaction();
    return this.bundleFor(positionId);
  }

  summary(): BehaviourSummary {
    const rows = this.deps.psychology.listForSummary();
    const positions = new Set(rows.map((row) => row.positionId)).size;
    return summarisePsychology(
      rows.map((row) => toObservation(row.record)),
      positions,
    );
  }

  private bundleFor(positionId: string): PsychologyBundle {
    const records = this.deps.psychology.listForPosition(positionId);
    return {
      positionId,
      records,
      summary: summarisePsychology(records.map(toObservation), records.length > 0 ? 1 : 0),
    };
  }
}
