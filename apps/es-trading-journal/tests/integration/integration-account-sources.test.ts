import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { ServiceError } from '@data/services/service-errors';
import { integrationAccountSourceConfigSchema } from '@shared/integration-schemas';
import { DB_FILENAME } from '@shared/constants';
import { v1EntryIn } from '../fixtures/mt5-contract-v1';

const migrationsDir = join(process.cwd(), 'data', 'migrations');
const FINGERPRINT_A = `mt5fp1_${'a'.repeat(43)}`;
const FINGERPRINT_B = `mt5fp1_${'b'.repeat(43)}`;
const BROKER = 'BrokerName';
const SERVER = 'BrokerServer';

describe('per-account MT5 outbox sources', () => {
  let root: string;
  let runtime: JournalRuntime;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-account-sources-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
    const instrument = runtime.instruments.create({
      symbol: 'US500.i',
      displayName: 'US 500 Index CFD',
      assetClass: 'index_cfd',
      marketVenue: 'MT5',
      currency: 'USD',
      quantityUnit: 'lot',
      spec: {
        tickSizeMicros: 10_000,
        tickValueMicros: 1_000_000,
        contractMultiplierMicros: 100_000_000,
        minQuantityMicros: 100_000,
        quantityStepMicros: 100_000,
      },
    });
    runtime.integration.saveInstrumentMapping({
      broker: BROKER,
      server: SERVER,
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function createMappedAccount(alias: string, fingerprint: string) {
    const account = runtime.accounts.create({
      displayName: alias,
      accountAlias: alias,
      broker: BROKER,
      server: SERVER,
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
    runtime.integration.saveAccountMapping({
      broker: BROKER,
      server: SERVER,
      accountAlias: alias,
      accountFingerprint: fingerprint,
      accountId: account.id,
    });
    return account;
  }

  function eventLineFor(alias: string, fingerprint: string, positionTicket: string): string {
    const wire = v1EntryIn();
    const account = wire.account as Record<string, unknown>;
    account.account_alias = alias;
    account.account_fingerprint = fingerprint;
    const deal = wire.deal as Record<string, unknown>;
    deal.ticket = `1${positionTicket}`;
    deal.order_ticket = `2${positionTicket}`;
    deal.position_ticket = positionTicket;
    wire.event_id = `0193a6b2-7c4e-7d3a-9f10-${positionTicket.padStart(12, '0')}`;
    wire.idempotency_key = `mt5:1:${fingerprint}:${positionTicket}:0`;
    return JSON.stringify(wire);
  }

  it('configures independent outboxes and keeps the binding after an alias rename', () => {
    const accountA = createMappedAccount('Account-A', FINGERPRINT_A);
    const accountB = createMappedAccount('Account-B', FINGERPRINT_B);
    const outboxA = join(root, 'outbox-a');
    const outboxB = join(root, 'outbox-b');

    runtime.integration.configureAccountSource({
      accountId: accountA.id,
      outboxPath: outboxA,
      isEnabled: true,
    });
    runtime.integration.configureAccountSource({
      accountId: accountB.id,
      outboxPath: outboxB,
      isEnabled: true,
    });

    const sources = runtime.integration.status().accountSources;
    expect(sources).toHaveLength(2);
    const sourceA = sources.find((source) => source.accountId === accountA.id)!;
    const sourceB = sources.find((source) => source.accountId === accountB.id)!;
    expect(sourceA.outboxPath).toBe(outboxA);
    expect(sourceB.outboxPath).toBe(outboxB);
    expect(sourceA.sourceId).not.toBe(sourceB.sourceId);
    expect(sourceA.fingerprintSuffix).toBe(FINGERPRINT_A.slice(-8));
    expect(sourceB.fingerprintSuffix).toBe(FINGERPRINT_B.slice(-8));

    const rows = runtime.db
      .prepare(
        `SELECT account_id, account_fingerprint, outbox_path
         FROM integration_sources WHERE account_id IS NOT NULL ORDER BY account_id`,
      )
      .all() as Array<{
      account_id: string;
      account_fingerprint: string;
      outbox_path: string;
    }>;
    expect(rows).toHaveLength(2);

    runtime.accounts.update(accountA.id, {
      displayName: 'Account-A',
      accountAlias: 'Account-A-Renamed',
      broker: BROKER,
      server: SERVER,
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });

    const afterRename = runtime.integration.status().accountSources;
    const renamed = afterRename.find((source) => source.accountId === accountA.id)!;
    expect(renamed.accountAlias).toBe('Account-A-Renamed');
    expect(renamed.outboxPath).toBe(outboxA);
    expect(renamed.sourceId).toBe(sourceA.sourceId);
    expect(
      runtime.integration.status().accountSources.find((source) => source.accountId === accountB.id)
        ?.outboxPath,
    ).toBe(outboxB);
  });

  it('fails closed for network, relative, protected and duplicate paths', () => {
    const accountA = createMappedAccount('Account-A', FINGERPRINT_A);
    const accountB = createMappedAccount('Account-B', FINGERPRINT_B);

    for (const outboxPath of [
      '\\\\server\\share\\outbox',
      '//server/share/outbox',
      'file:///tmp/outbox',
      'relative/outbox',
    ]) {
      try {
        runtime.integration.configureAccountSource({
          accountId: accountA.id,
          outboxPath,
          isEnabled: true,
        });
        throw new Error(`Expected ${outboxPath} to be rejected.`);
      } catch (error) {
        expect(error).toBeInstanceOf(ServiceError);
        expect((error as ServiceError).code).toBe('INTEGRATION_INVALID_PATH');
      }
    }

    const journalDb = join(root, 'data', DB_FILENAME);
    const evidenceRoot = join(root, 'data', 'evidence');
    const backupRoot = join(root, 'data', 'backups');
    for (const outboxPath of [journalDb, evidenceRoot, backupRoot, join(evidenceRoot, 'nested')]) {
      try {
        runtime.integration.configureAccountSource({
          accountId: accountA.id,
          outboxPath,
          isEnabled: true,
        });
        throw new Error(`Expected ${outboxPath} to be rejected.`);
      } catch (error) {
        expect(error).toBeInstanceOf(ServiceError);
        expect((error as ServiceError).code).toBe('INTEGRATION_PATH_CONFLICT');
      }
    }

    const shared = join(root, 'shared-outbox');
    runtime.integration.configureAccountSource({
      accountId: accountA.id,
      outboxPath: shared,
      isEnabled: true,
    });
    try {
      runtime.integration.configureAccountSource({
        accountId: accountB.id,
        outboxPath: shared,
        isEnabled: true,
      });
      throw new Error('Expected a duplicate outbox path to be rejected.');
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceError);
      expect((error as ServiceError).code).toBe('INTEGRATION_PATH_CONFLICT');
    }
  });

  it('scans each outbox independently and rejects events from the wrong fingerprint', () => {
    const accountA = createMappedAccount('Account-A', FINGERPRINT_A);
    const accountB = createMappedAccount('Account-B', FINGERPRINT_B);
    const outboxA = join(root, 'outbox-a');
    const outboxB = join(root, 'outbox-b');
    mkdirSync(outboxA, { recursive: true });
    mkdirSync(outboxB, { recursive: true });
    runtime.integration.configureAccountSource({
      accountId: accountA.id,
      outboxPath: outboxA,
      isEnabled: true,
    });
    runtime.integration.configureAccountSource({
      accountId: accountB.id,
      outboxPath: outboxB,
      isEnabled: true,
    });

    writeFileSync(
      join(outboxA, 'a.jsonl'),
      `${eventLineFor('Account-A', FINGERPRINT_A, '7001')}\n`,
      'utf8',
    );
    writeFileSync(
      join(outboxB, 'b.jsonl'),
      `${eventLineFor('Account-B', FINGERPRINT_B, '8001')}\n`,
      'utf8',
    );

    const scanA = runtime.integration.scanAccountSource(accountA.id);
    expect(scanA.run.eventsApplied).toBe(1);
    expect(
      scanA.status.accountSources.find((source) => source.accountId === accountA.id),
    ).toMatchObject({ lastScanStatus: 'completed' });
    expect(
      scanA.status.accountSources.find((source) => source.accountId === accountB.id),
    ).toMatchObject({ lastScanStatus: null });

    const scanB = runtime.integration.scanAccountSource(accountB.id);
    expect(scanB.run.eventsApplied).toBe(1);

    const positions = runtime.db
      .prepare(
        `SELECT external_position_id, account_id FROM positions
         WHERE external_position_id IN ('7001', '8001') ORDER BY external_position_id`,
      )
      .all() as Array<{ external_position_id: string; account_id: string }>;
    expect(positions).toEqual([
      { external_position_id: '7001', account_id: accountA.id },
      { external_position_id: '8001', account_id: accountB.id },
    ]);

    writeFileSync(
      join(outboxA, 'wrong.jsonl'),
      `${eventLineFor('Account-B', FINGERPRINT_B, '9001')}\n`,
      'utf8',
    );
    const mismatched = runtime.integration.scanAccountSource(accountA.id);
    expect(mismatched.run.eventsApplied).toBe(0);
    expect(mismatched.run.eventsRejected).toBe(1);
    expect(
      runtime.db.prepare(`SELECT id FROM positions WHERE external_position_id = '9001'`).get(),
    ).toBeUndefined();
  });

  it('rejects invalid account source IPC payloads before the service runs', () => {
    expect(
      integrationAccountSourceConfigSchema.safeParse({
        accountId: '11111111-1111-4111-8111-111111111111',
        outboxPath: '\\\\server\\share\\outbox',
        isEnabled: true,
      }).success,
    ).toBe(false);
    expect(
      integrationAccountSourceConfigSchema.safeParse({
        accountId: '11111111-1111-4111-8111-111111111111',
        outboxPath: 'https://example.test/outbox',
        isEnabled: true,
      }).success,
    ).toBe(false);
    expect(
      integrationAccountSourceConfigSchema.safeParse({
        accountId: '11111111-1111-4111-8111-111111111111',
        outboxPath: join(root, 'outbox'),
        isEnabled: true,
      }).success,
    ).toBe(true);
  });
});
