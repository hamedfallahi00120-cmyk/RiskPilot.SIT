import { describe, expect, it } from 'vitest';
import { accountStorageAccountInputSchema } from '@shared/account-storage-schemas';

const ACCOUNT_ID = '0192f0a0-0000-7000-8000-000000000001';

describe('account storage IPC schema', () => {
  it('accepts an account id only', () => {
    expect(accountStorageAccountInputSchema.parse({ accountId: ACCOUNT_ID })).toEqual({
      accountId: ACCOUNT_ID,
    });
  });

  it('rejects renderer supplied file paths', () => {
    const parsed = accountStorageAccountInputSchema.safeParse({
      accountId: ACCOUNT_ID,
      filePath: '/tmp/account.db',
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects malformed account ids and missing input', () => {
    expect(accountStorageAccountInputSchema.safeParse({ accountId: 'not-a-uuid' }).success).toBe(
      false,
    );
    expect(accountStorageAccountInputSchema.safeParse({}).success).toBe(false);
    expect(accountStorageAccountInputSchema.safeParse(null).success).toBe(false);
  });
});
