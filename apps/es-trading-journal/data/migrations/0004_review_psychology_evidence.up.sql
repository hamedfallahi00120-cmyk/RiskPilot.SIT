-- ES Trading Journal — Phase 4 trade review, psychology, and chart evidence
-- (migration 0004_review_psychology_evidence).
-- Additive only: no existing table, column, index, or row is changed or removed.
-- schema_migrations is maintained by the migration runner, not this file.

-- Trade review narrative fields. Thesis stays on `setups`; the review records the
-- decisive evidence, what actually happened, and one concise lesson for next time.
ALTER TABLE trade_reviews ADD COLUMN decisive_evidence TEXT;
ALTER TABLE trade_reviews ADD COLUMN what_happened TEXT;
ALTER TABLE trade_reviews ADD COLUMN lesson_learned TEXT;

-- Evidence lifecycle. The file stays on disk when a record is archived (unlinked).
-- `purged_at_utc` marks an explicit, confirmed permanent removal of the file.
ALTER TABLE evidence_files ADD COLUMN archived_at_utc TEXT;
ALTER TABLE evidence_files ADD COLUMN purged_at_utc TEXT;

CREATE INDEX ix_evidence_live
  ON evidence_files(position_id, created_at_utc) WHERE deleted_at_utc IS NULL;
CREATE INDEX ix_evidence_hash
  ON evidence_files(position_id, sha256)
  WHERE deleted_at_utc IS NULL AND sha256 IS NOT NULL;
CREATE INDEX ix_psychology_position_phase
  ON psychology_reviews(position_id, phase) WHERE deleted_at_utc IS NULL;
