import { isValidTimeZone } from '@domain/settings/preferences';
import type {
  CatalogTermInputPayload,
  SessionInputPayload,
} from '@shared/preparation-schemas';
import {
  catalogTermInputSchema,
  formatZodIssues,
  sessionInputSchema,
} from '@shared/preparation-schemas';
import type { CatalogTermRecord } from '@shared/preparation-types';
import type { SessionDefinitionRecord } from '@shared/trade-types';
import type { JournalDatabase } from '../db/connection';
import type { AuditRepository } from '../repositories/audit-repository';
import type { CatalogTermRepository } from '../repositories/catalog-term-repository';
import type { SessionRepository } from '../repositories/session-repository';
import { ServiceError, mapConstraintError } from './service-errors';

function slugifyCode(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return slug.length > 0 ? slug : 'term';
}

function parseTermInput(input: unknown): CatalogTermInputPayload {
  const parsed = catalogTermInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The catalogue term is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

function parseSessionInput(input: unknown): SessionInputPayload {
  const parsed = sessionInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The session definition is invalid.',
      formatZodIssues(parsed.error),
    );
  }
  if (!isValidTimeZone(parsed.data.timezone)) {
    throw new ServiceError('VALIDATION_FAILED', 'The session time zone is invalid.', {
      timezone: 'Select a valid IANA time zone.',
    });
  }
  if (
    parsed.data.startLocalTime &&
    parsed.data.endLocalTime &&
    parsed.data.startLocalTime === parsed.data.endLocalTime
  ) {
    throw new ServiceError('VALIDATION_FAILED', 'The session start and end time cannot match.', {
      endLocalTime: 'Choose a different end time.',
    });
  }
  return parsed.data;
}

export interface CatalogueServiceDeps {
  db: JournalDatabase;
  terms: CatalogTermRepository;
  sessions: SessionRepository;
  audit: AuditRepository;
}

export class CatalogueService {
  constructor(private readonly deps: CatalogueServiceDeps) {}

  terms(options: { includeInactive?: boolean } = {}): CatalogTermRecord[] {
    return this.deps.terms.list(options);
  }

  createTerm(input: unknown): CatalogTermRecord {
    const payload = parseTermInput(input);
    const code = payload.code ?? slugifyCode(payload.labelEn);
    const transaction = this.deps.db.transaction(() => {
      if (this.deps.terms.findByCode(payload.catalogKey, code)) {
        throw new ServiceError(
          'DUPLICATE_CATALOG_TERM',
          'A term with this code already exists in the catalogue.',
          { code: 'This code is already used in the catalogue.' },
        );
      }
      const created = this.deps.terms.insert(
        {
          catalogKey: payload.catalogKey,
          code,
          labelEn: payload.labelEn,
          labelFa: payload.labelFa,
          descriptionEn: payload.descriptionEn ?? null,
          descriptionFa: payload.descriptionFa ?? null,
          sortOrder: this.deps.terms.count(payload.catalogKey) + 1,
        },
        { isSystem: false },
      );
      this.deps.audit.record({
        action: 'catalog_term.create',
        entityType: 'catalog_term',
        entityId: created.id,
        after: { catalogKey: created.catalogKey, code: created.code, labelEn: created.labelEn },
      });
      return created;
    });
    try {
      return transaction();
    } catch (error) {
      throw error instanceof ServiceError ? error : mapConstraintError(error);
    }
  }

  archiveTerm(id: string): CatalogTermRecord {
    const term = this.deps.terms.get(id);
    if (!term) throw new ServiceError('NOT_FOUND', 'The catalogue term was not found.');
    const transaction = this.deps.db.transaction(() => {
      this.deps.terms.archive(id);
      this.deps.audit.record({
        action: 'catalog_term.archive',
        entityType: 'catalog_term',
        entityId: id,
        before: { catalogKey: term.catalogKey, code: term.code, labelEn: term.labelEn },
      });
    });
    transaction();
    return term;
  }

  sessions(): SessionDefinitionRecord[] {
    return this.deps.sessions.list({ includeInactive: true });
  }

  createSession(input: unknown): SessionDefinitionRecord {
    const payload = parseSessionInput(input);
    const transaction = this.deps.db.transaction(() => {
      if (this.deps.sessions.findByName(payload.name)) {
        throw new ServiceError('DUPLICATE_SESSION', 'A session with this name already exists.', {
          name: 'This session name is already in use.',
        });
      }
      const created = this.deps.sessions.insert({
        name: payload.name,
        timezone: payload.timezone,
        startLocalTime: payload.startLocalTime ?? null,
        endLocalTime: payload.endLocalTime ?? null,
        sortOrder: this.deps.sessions.count() + 1,
      });
      this.deps.audit.record({
        action: 'session.create',
        entityType: 'session_definition',
        entityId: created.id,
        after: { name: created.name, timezone: created.timezone },
      });
      return created;
    });
    try {
      return transaction();
    } catch (error) {
      throw error instanceof ServiceError ? error : mapConstraintError(error);
    }
  }

  archiveSession(id: string): SessionDefinitionRecord {
    const session = this.deps.sessions.findById(id);
    if (!session) throw new ServiceError('NOT_FOUND', 'The session was not found.');
    const transaction = this.deps.db.transaction(() => {
      this.deps.sessions.archive(id);
      this.deps.audit.record({
        action: 'session.archive',
        entityType: 'session_definition',
        entityId: id,
        before: { name: session.name, timezone: session.timezone },
      });
    });
    transaction();
    return session;
  }
}
