import type { AccountRecord } from '@shared/trade-types';
import { accountInputSchema, formatZodIssues } from '@shared/trade-schemas';
import type { AccountInputPayload } from '@shared/trade-schemas';
import type { JournalDatabase } from '../db/connection';
import type { AccountRepository } from '../repositories/account-repository';
import type { AuditRepository } from '../repositories/audit-repository';
import { ServiceError, mapConstraintError } from './service-errors';

function parseInput(input: unknown): AccountInputPayload {
  const parsed = accountInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'The account details are invalid.',
      formatZodIssues(parsed.error),
    );
  }
  return parsed.data;
}

export class AccountService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly accounts: AccountRepository,
    private readonly audit: AuditRepository,
  ) {}

  list(): AccountRecord[] {
    return this.accounts.list({ includeDemo: true });
  }

  create(input: unknown): AccountRecord {
    const payload = parseInput(input);
    if (this.accounts.findByAlias(payload.accountAlias)) {
      throw new ServiceError(
        'DUPLICATE_ACCOUNT_ALIAS',
        'An account with this alias already exists.',
        { accountAlias: 'This account alias is already in use.' },
      );
    }
    try {
      return this.db.transaction(() => {
        const created = this.accounts.insert(payload);
        this.audit.record({
          action: 'account.create',
          entityType: 'trading_account',
          entityId: created.id,
          after: { accountAlias: created.accountAlias, baseCurrency: created.baseCurrency },
        });
        return created;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }

  update(id: string, input: unknown): AccountRecord {
    const payload = parseInput(input);
    const existing = this.accounts.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The account was not found.');
    const aliasOwner = this.accounts.findByAlias(payload.accountAlias);
    if (aliasOwner && aliasOwner.id !== id) {
      throw new ServiceError(
        'DUPLICATE_ACCOUNT_ALIAS',
        'An account with this alias already exists.',
        { accountAlias: 'This account alias is already in use.' },
      );
    }
    try {
      return this.db.transaction(() => {
        const updated = this.accounts.update(id, payload);
        this.audit.record({
          action: 'account.update',
          entityType: 'trading_account',
          entityId: id,
          before: { accountAlias: existing.accountAlias, baseCurrency: existing.baseCurrency },
          after: { accountAlias: updated.accountAlias, baseCurrency: updated.baseCurrency },
        });
        return updated;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }

  archive(id: string): AccountRecord {
    const existing = this.accounts.get(id);
    if (!existing) throw new ServiceError('NOT_FOUND', 'The account was not found.');
    try {
      return this.db.transaction(() => {
        this.accounts.softDelete(id);
        this.audit.record({
          action: 'account.archive',
          entityType: 'trading_account',
          entityId: id,
          before: { accountAlias: existing.accountAlias },
          details: { positionCount: this.accounts.countPositions(id) },
        });
        return existing;
      })();
    } catch (error) {
      throw mapConstraintError(error);
    }
  }
}
