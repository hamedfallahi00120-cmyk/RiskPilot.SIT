import type { InstrumentRecord } from '@shared/trade-types';
import type { InstrumentInputPayload } from '@shared/trade-schemas';
import {
  formatZodIssues,
  instrumentInputSchema,
  instrumentSpecInputSchema,
} from '@shared/trade-schemas';
import type { JournalDatabase } from '../db/connection';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import type { AuditRepository } from '../repositories/audit-repository';
import { ServiceError, mapConstraintError } from './service-errors';

function parseInstrument(input: unknown): InstrumentInputPayload {
  const parsed = instrumentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The instrument details are invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function parseSpec(input: unknown): InstrumentInputPayload['spec'] {
  const parsed = instrumentSpecInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The contract specification is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

export class InstrumentService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly instruments: InstrumentRepository,
    private readonly audit: AuditRepository,
  ) {}

  list(): InstrumentRecord[] {
    return this.instruments.list({ includeInactive: true });
  }

  create(input: unknown): InstrumentRecord {
    const payload = parseInstrument(input);
    try {
      return this.db.transaction(() => {
        const created = this.instruments.insert(payload);
        this.audit.record({
          action: 'instrument.create',
          entityType: 'instrument',
          entityId: created.id,
          after: {
            symbol: created.symbol,
            assetClass: created.assetClass,
            marketVenue: created.marketVenue,
          },
        });
        return created;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }

  update(id: string, input: unknown): InstrumentRecord {
    const payload = parseInstrument(input);
    const existing = this.instruments.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The instrument was not found.');
    try {
      return this.db.transaction(() => {
        const updated = this.instruments.update(id, payload);
        this.audit.record({
          action: 'instrument.update',
          entityType: 'instrument',
          entityId: id,
          before: { symbol: existing.symbol, displayName: existing.displayName },
          after: { symbol: updated.symbol, displayName: updated.displayName },
        });
        return updated;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }

  versionSpec(id: string, input: unknown): InstrumentRecord {
    const existing = this.instruments.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The instrument was not found.');
    const spec = parseSpec(input);
    try {
      return this.db.transaction(() => {
        const updated = this.instruments.versionSpec(id, spec);
        this.audit.record({
          action: 'instrument.spec.version',
          entityType: 'instrument',
          entityId: id,
          before: existing.spec,
          after: updated.spec,
        });
        return updated;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }

  archive(id: string): InstrumentRecord {
    const existing = this.instruments.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The instrument was not found.');
    try {
      return this.db.transaction(() => {
        this.instruments.softDelete(id);
        this.audit.record({
          action: 'instrument.archive',
          entityType: 'instrument',
          entityId: id,
          before: { symbol: existing.symbol },
        });
        return existing;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }
}
