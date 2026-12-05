import type {
  BehaviourFlag,
  MentalState,
  PostTradeEmotion,
  PsychologyPhase,
} from '@domain/review/types';
import type { PsychologyRecord } from '@shared/review-types';
import { uuidv7 } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';

interface PsychologyRow {
  id: string;
  setup_id: string;
  position_id: string;
  phase: PsychologyPhase;
  mental_state: MentalState | null;
  post_trade_emotion: PostTradeEmotion | null;
  confidence_score: number | null;
  patience_score: number | null;
  pressure_score: number | null;
  focus_score: number | null;
  fomo: number | null;
  hesitation: number | null;
  revenge_trading: number | null;
  early_exit: number | null;
  late_entry: number | null;
  overtrading: number | null;
  rule_violation: number | null;
  size_increase: number | null;
  thought_notes: string | null;
  review_notes: string | null;
  created_at_utc: string;
  updated_at_utc: string;
}

const COLUMNS = `
  id, setup_id, position_id, phase, mental_state, post_trade_emotion,
  confidence_score, patience_score, pressure_score, focus_score,
  fomo, hesitation, revenge_trading, early_exit, late_entry, overtrading,
  rule_violation, size_increase, thought_notes, review_notes,
  created_at_utc, updated_at_utc
`;

function toBoolean(value: number | null): boolean | null {
  if (value === null) return null;
  return value === 1;
}

function mapRow(row: PsychologyRow): PsychologyRecord {
  return {
    id: row.id,
    setupId: row.setup_id,
    positionId: row.position_id,
    phase: row.phase,
    mentalState: row.mental_state,
    postTradeEmotion: row.post_trade_emotion,
    confidenceScore: row.confidence_score,
    patienceScore: row.patience_score,
    pressureScore: row.pressure_score,
    focusScore: row.focus_score,
    fomo: toBoolean(row.fomo),
    hesitation: toBoolean(row.hesitation),
    revengeTrading: toBoolean(row.revenge_trading),
    earlyExit: toBoolean(row.early_exit),
    lateEntry: toBoolean(row.late_entry),
    overtrading: toBoolean(row.overtrading),
    ruleViolation: toBoolean(row.rule_violation),
    sizeIncrease: toBoolean(row.size_increase),
    thoughtNotes: row.thought_notes,
    reviewNotes: row.review_notes,
    createdAtUtc: row.created_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

export interface PsychologyWrite {
  positionId: string;
  setupId: string;
  phase: PsychologyPhase;
  mentalState: MentalState | null;
  postTradeEmotion: PostTradeEmotion | null;
  confidenceScore: number | null;
  patienceScore: number | null;
  pressureScore: number | null;
  focusScore: number | null;
  flags: Record<BehaviourFlag, boolean | null>;
  thoughtNotes: string | null;
  reviewNotes: string | null;
}

function booleanToDb(value: boolean | null): number | null {
  if (value === null) return null;
  return value ? 1 : 0;
}

export class PsychologyRepository {
  constructor(private readonly db: JournalDatabase) {}

  listForPosition(positionId: string): PsychologyRecord[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM psychology_reviews
         WHERE position_id = ? AND deleted_at_utc IS NULL
         ORDER BY CASE phase WHEN 'pre_trade' THEN 1 WHEN 'during_trade' THEN 2 ELSE 3 END`,
      )
      .all(positionId) as PsychologyRow[];
    return rows.map(mapRow);
  }

  getByPhase(positionId: string, phase: PsychologyPhase): PsychologyRecord | null {
    const row = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM psychology_reviews
         WHERE position_id = ? AND phase = ? AND deleted_at_utc IS NULL`,
      )
      .get(positionId, phase) as PsychologyRow | undefined;
    return row ? mapRow(row) : null;
  }

  upsert(input: PsychologyWrite): PsychologyRecord {
    const existing = this.getByPhase(input.positionId, input.phase);
    const values = [
      input.mentalState,
      input.postTradeEmotion,
      input.confidenceScore,
      input.patienceScore,
      input.pressureScore,
      input.focusScore,
      booleanToDb(input.flags.fomo),
      booleanToDb(input.flags.hesitation),
      booleanToDb(input.flags.revenge_trading),
      booleanToDb(input.flags.early_exit),
      booleanToDb(input.flags.late_entry),
      booleanToDb(input.flags.overtrading),
      booleanToDb(input.flags.rule_violation),
      booleanToDb(input.flags.size_increase),
      input.thoughtNotes,
      input.reviewNotes,
    ];
    if (existing) {
      this.db
        .prepare(
          `UPDATE psychology_reviews SET
             mental_state = ?, post_trade_emotion = ?, confidence_score = ?, patience_score = ?,
             pressure_score = ?, focus_score = ?, fomo = ?, hesitation = ?, revenge_trading = ?,
             early_exit = ?, late_entry = ?, overtrading = ?, rule_violation = ?,
             size_increase = ?, thought_notes = ?, review_notes = ?,
             updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(...values, existing.id);
      const updated = this.getByPhase(input.positionId, input.phase);
      if (!updated) throw new Error('The psychology record could not be read after update.');
      return updated;
    }
    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO psychology_reviews
          (id, setup_id, position_id, phase, mental_state, post_trade_emotion,
           confidence_score, patience_score, pressure_score, focus_score, fomo, hesitation,
           revenge_trading, early_exit, late_entry, overtrading, rule_violation, size_increase,
           thought_notes, review_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.setupId, input.positionId, input.phase, ...values);
    const created = this.getByPhase(input.positionId, input.phase);
    if (!created) throw new Error('The psychology record could not be read after insert.');
    return created;
  }

  softDelete(positionId: string, phase: PsychologyPhase): void {
    this.db
      .prepare(
        `UPDATE psychology_reviews SET deleted_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE position_id = ? AND phase = ? AND deleted_at_utc IS NULL`,
      )
      .run(positionId, phase);
  }

  listForSummary(): Array<{ positionId: string; record: PsychologyRecord }> {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS.split(',').map((column) => `pr.${column.trim()}`).join(', ')}
         FROM psychology_reviews pr
         JOIN positions p ON p.id = pr.position_id
         WHERE pr.deleted_at_utc IS NULL AND p.deleted_at_utc IS NULL AND p.is_demo = 0`,
      )
      .all() as PsychologyRow[];
    return rows.map((row) => ({ positionId: row.position_id, record: mapRow(row) }));
  }
}
