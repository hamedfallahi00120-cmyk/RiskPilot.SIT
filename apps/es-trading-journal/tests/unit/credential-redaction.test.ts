import { describe, expect, it } from 'vitest';
import {
  containsSensitiveField,
  containsSensitiveText,
  redactSecrets,
  redactText,
} from '@domain/integration/redact';
import { findSensitiveKeys, findSensitiveText } from '@domain/data-management/sensitive';

describe('text redaction', () => {
  it.each([
    'password=hunter2',
    'passwd: hunter2',
    'passphrase=hunter2',
    'server_password=hunter2',
    'investor_password: hunter2',
    'login=12345678',
    'account_number: 98765432',
    'token=abc123',
    'api_key=abc123',
    'private_key=abc123',
    'credential=abc123',
    'salt=abc123',
    'mt5://trader:hunter2@broker.test',
  ])('redacts %s', (value) => {
    expect(redactText(value)).toContain('[redacted]');
    expect(redactText(value)).not.toContain('hunter2');
    expect(redactText(value)).not.toContain('12345678');
    expect(redactText(value)).not.toContain('98765432');
    expect(redactText(value)).not.toContain('abc123');
  });

  it('redacts sensitive keys in nested values', () => {
    expect(
      redactSecrets({
        login: '12345678',
        accountNumber: '98765432',
        investorPassword: 'hunter2',
        serverPassword: 'hunter2',
        token: 'abc123',
        fingerprintSalt: 'abc123',
        nested: [{ credential: 'abc123' }],
      }),
    ).toEqual({
      login: '[redacted]',
      accountNumber: '[redacted]',
      investorPassword: '[redacted]',
      serverPassword: '[redacted]',
      token: '[redacted]',
      fingerprintSalt: '[redacted]',
      nested: [{ credential: '[redacted]' }],
    });
  });
});

describe('event boundary detection', () => {
  it.each([
    'login',
    'account_number',
    'accountNumber',
    'investor_password',
    'serverPassword',
    'token',
    'salt',
  ])('rejects a credential-like field named %s', (key) => {
    expect(containsSensitiveField({ [key]: 'value' })).toBe(true);
  });

  it('does not flag the account fingerprint or alias', () => {
    expect(
      containsSensitiveField({
        account_fingerprint: 'mt5fp1_0123456789abcdef0123456789abcdef',
        account_alias: 'RiskPilot-Account',
        symbol: 'US500.i',
      }),
    ).toBe(false);
  });

  it.each([
    'password=hunter2',
    'investor_password: hunter2',
    'server_password=hunter2',
    'login=12345678',
    'account_number=98765432',
    'token=abc123',
    'salt=abc123',
    'Bearer abcdefghijklmnopqrstuvwxyz',
  ])('rejects credential-like text %s', (value) => {
    expect(containsSensitiveText({ comment: value })).toBe(true);
  });

  it('keeps ordinary trading prose', () => {
    expect(containsSensitiveText({ comment: 'Bought the pullback after the open.' })).toBe(false);
  });
});

describe('export and backup scanning', () => {
  it('finds login, account number, investor password, token and salt keys', () => {
    const findings = findSensitiveKeys({
      account: {
        login: '12345678',
        account_number: '98765432',
        investorPassword: 'hunter2',
        token: 'abc123',
        salt: 'abc123',
        account_alias: 'RiskPilot-Account',
      },
    });
    expect(findings).toEqual(
      expect.arrayContaining([
        '$.account.login',
        '$.account.account_number',
        '$.account.investorPassword',
        '$.account.token',
        '$.account.salt',
      ]),
    );
    expect(findings).not.toContain('$.account.account_alias');
  });

  it('finds credential text in free-text fields', () => {
    expect(findSensitiveText({ note: 'investor_password=hunter2' })).toEqual(['$.note']);
    expect(findSensitiveText({ note: 'salt=abc123' })).toEqual(['$.note']);
    expect(findSensitiveText({ note: 'login=12345678' })).toEqual(['$.note']);
    expect(findSensitiveText({ note: 'ordinary note' })).toEqual([]);
  });
});
