import { ACCOUNT_FINGERPRINT_PATTERN } from '@shared/integration-schemas';
import { isUuid } from '@domain/trading/uuid';
import type { JournalDatabase } from '../db/connection';
import { AccountDatabaseError } from '../db/account-errors';
import { MetaRepository } from './meta-repository';

export const ACCOUNT_DATABASE_META_KEYS = {
  accountDbUuid: 'account_db_uuid',
  accountId: 'account_id',
  accountFingerprint: 'account_fingerprint',
  catalogueRevision: 'catalogue_revision',
} as const;

export interface AccountDatabaseIdentity {
  accountDbUuid: string;
  accountId: string;
  accountFingerprint: string;
  catalogueRevision: number;
}

export interface AccountDatabaseIdentityInput {
  accountId: string;
  accountFingerprint: string;
  catalogueRevision: number;
}

export class AccountDatabaseMetaRepository {
  private readonly meta: MetaRepository;

  constructor(db: JournalDatabase) {
    this.meta = new MetaRepository(db);
  }

  read(): AccountDatabaseIdentity | null {
    const accountDbUuid = this.meta.get(ACCOUNT_DATABASE_META_KEYS.accountDbUuid);
    const accountId = this.meta.get(ACCOUNT_DATABASE_META_KEYS.accountId);
    const accountFingerprint = this.meta.get(ACCOUNT_DATABASE_META_KEYS.accountFingerprint);
    const catalogueRevision = this.meta.get(ACCOUNT_DATABASE_META_KEYS.catalogueRevision);

    if (
      accountDbUuid === null &&
      accountId === null &&
      accountFingerprint === null &&
      catalogueRevision === null
    ) {
      return null;
    }

    if (
      accountDbUuid === null ||
      accountId === null ||
      accountFingerprint === null ||
      catalogueRevision === null
    ) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_IDENTITY_INVALID',
        'The account database identity metadata is incomplete.',
      );
    }

    if (!isUuid(accountDbUuid)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_IDENTITY_INVALID',
        'The account database UUID is invalid.',
        { accountDbUuid },
      );
    }
    if (!isUuid(accountId)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_IDENTITY_INVALID',
        'The stored account ID is invalid.',
        { accountId },
      );
    }
    if (!ACCOUNT_FINGERPRINT_PATTERN.test(accountFingerprint)) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_IDENTITY_INVALID',
        'The stored account fingerprint is invalid.',
      );
    }

    const revision = Number(catalogueRevision);
    if (!Number.isInteger(revision) || revision < 0) {
      throw new AccountDatabaseError(
        'ACCOUNT_DB_IDENTITY_INVALID',
        'The stored catalogue revision is invalid.',
        { catalogueRevision },
      );
    }

    return { accountDbUuid, accountId, accountFingerprint, catalogueRevision: revision };
  }

  write(identity: AccountDatabaseIdentity): void {
    this.meta.syncVersionMetadata({
      [ACCOUNT_DATABASE_META_KEYS.accountDbUuid]: identity.accountDbUuid,
      [ACCOUNT_DATABASE_META_KEYS.accountId]: identity.accountId,
      [ACCOUNT_DATABASE_META_KEYS.accountFingerprint]: identity.accountFingerprint,
      [ACCOUNT_DATABASE_META_KEYS.catalogueRevision]: String(identity.catalogueRevision),
    });
  }
}
