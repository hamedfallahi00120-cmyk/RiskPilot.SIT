import type { SetupTypeRecord } from '@shared/trade-types';
import type { SetupTypeInputPayload } from '@shared/trade-schemas';
import { formatZodIssues, setupTypeInputSchema } from '@shared/trade-schemas';
import type { JournalDatabase } from '../db/connection';
import type { AuditRepository } from '../repositories/audit-repository';
import type { SetupTypeRepository } from '../repositories/setup-type-repository';
import { ServiceError, mapConstraintError } from './service-errors';

function parseInput(input: unknown): SetupTypeInputPayload {
  const parsed = setupTypeInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The setup type details are invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

export class SetupTypeService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly setupTypes: SetupTypeRepository,
    private readonly audit: AuditRepository,
  ) {}

  list(options: { includeInactive?: boolean } = {}): SetupTypeRecord[] {
    return this.setupTypes.list(options);
  }

  create(input: unknown): SetupTypeRecord {
    const payload = parseInput(input);
    try {
      return this.db.transaction(() => {
        const created = this.setupTypes.insert({
          ...payload,
          sortOrder: this.setupTypes.count() + 1,
        });
        this.audit.record({
          action: 'setup_type.create',
          entityType: 'setup_type',
          entityId: created.id,
          after: { nameEn: created.nameEn },
        });
        return created;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }

  update(id: string, input: unknown): SetupTypeRecord {
    const payload = parseInput(input);
    const existing = this.setupTypes.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The setup type was not found.');
    this.assertCustom(existing);
    try {
      return this.db.transaction(() => {
        const updated = this.setupTypes.update(id, {
          nameEn: payload.nameEn,
          nameFa: payload.nameFa,
          descriptionEn:
            payload.descriptionEn === undefined ? existing.descriptionEn : payload.descriptionEn,
          descriptionFa:
            payload.descriptionFa === undefined ? existing.descriptionFa : payload.descriptionFa,
        });
        this.audit.record({
          action: 'setup_type.update',
          entityType: 'setup_type',
          entityId: id,
          before: { nameEn: existing.nameEn, nameFa: existing.nameFa },
          after: { nameEn: updated.nameEn, nameFa: updated.nameFa },
        });
        return updated;
      })();
    } catch (error) {
      throw error instanceof ServiceError ? error : mapConstraintError(error);
    }
  }

  archive(id: string): SetupTypeRecord {
    const existing = this.setupTypes.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The setup type was not found.');
    this.assertCustom(existing);
    try {
      return this.db.transaction(() => {
        this.setupTypes.archive(id);
        this.audit.record({
          action: 'setup_type.archive',
          entityType: 'setup_type',
          entityId: id,
          before: { nameEn: existing.nameEn, nameFa: existing.nameFa },
        });
        return { ...existing, isActive: false };
      })();
    } catch (error) {
      throw error instanceof ServiceError ? error : mapConstraintError(error);
    }
  }

  private assertCustom(setupType: SetupTypeRecord): void {
    if (setupType.isSystem) {
      throw new ServiceError(
        'IMMUTABLE_FIELD',
        'System setup types are protected and cannot be edited or archived.',
      );
    }
  }
}
