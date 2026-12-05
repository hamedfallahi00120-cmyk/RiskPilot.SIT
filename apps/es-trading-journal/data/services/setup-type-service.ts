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
}
