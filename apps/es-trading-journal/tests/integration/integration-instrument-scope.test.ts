import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { IntegrationRepository } from '@data/repositories/integration-repository';
import { ServiceError } from '@data/services/service-errors';
import { dealEvent, dealPayload, eventLine, positionPayload } from '../fixtures/mt5-events';

const migrationsDir = join(process.cwd(), 'data', 'migrations');

describe('broker and server scoped instrument mappings', () => {
  let root: string;
  let runtime: JournalRuntime;
  let outboxPath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'es-journal-instrument-scope-'));
    runtime = initializeDatabase({
      dataRoot: join(root, 'data'),
      migrationsDir,
      appVersion: 'test',
    });
    outboxPath = join(root, 'outbox');
    mkdirSync(outboxPath, { recursive: true });
    runtime.integration.configure({ outboxPath, isEnabled: true });
  });

  afterEach(() => {
    runtime.db.close();
    rmSync(root, { recursive: true, force: true });
  });

  function createAccount(broker: string, server: string) {
    return runtime.accounts.create({
      displayName: `${broker} ${server}`,
      accountAlias: `alias-${broker}-${server}`,
      broker,
      server,
      platform: 'MetaTrader5',
      environment: 'live',
      baseCurrency: 'USD',
    });
  }

  function createInstrument(
    venue: string,
    contractMultiplierMicros = 100_000_000,
    tickValueMicros = 1_000_000,
  ) {
    return runtime.instruments.create({
      symbol: 'US500.i',
      displayName: `US 500 Index CFD (${venue})`,
      assetClass: 'index_cfd',
      marketVenue: venue,
      currency: 'USD',
      quantityUnit: 'lot',
      spec: {
        tickSizeMicros: 10_000,
        tickValueMicros,
        contractMultiplierMicros,
        minQuantityMicros: 100_000,
        quantityStepMicros: 100_000,
      },
    });
  }

  function writeEvents(fileName: string, lines: string[]): void {
    writeFileSync(join(outboxPath, fileName), `${lines.join('\n')}\n`, 'utf8');
  }

  it('keeps the same raw symbol independent for two brokers in the repository', () => {
    const source = runtime.integration.status().source!;
    const brokerAInstrument = createInstrument('MT5-A');
    const brokerBInstrument = createInstrument('MT5-B', 50_000_000, 500_000);
    const repository = new IntegrationRepository(runtime.db);

    const savedA = repository.upsertInstrumentMapping(source.id, {
      broker: 'BrokerA',
      server: 'ServerA',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerAInstrument.id,
    });
    const savedB = repository.upsertInstrumentMapping(source.id, {
      broker: 'BrokerB',
      server: 'ServerB',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerBInstrument.id,
    });

    expect(savedA.rawSymbol).toBe('US500.i');
    expect(savedB.rawSymbol).toBe('US500.i');
    expect(
      repository.findInstrumentMapping(source.id, 'BrokerA', 'ServerA', 'US500.i')?.instrumentId,
    ).toBe(brokerAInstrument.id);
    expect(
      repository.findInstrumentMapping(source.id, 'BrokerB', 'ServerB', 'US500.i')?.instrumentId,
    ).toBe(brokerBInstrument.id);
    expect(repository.listInstrumentMappings(source.id)).toHaveLength(2);

    repository.upsertInstrumentMapping(source.id, {
      broker: 'BrokerB',
      server: 'ServerB',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerBInstrument.id,
    });

    expect(
      repository.findInstrumentMapping(source.id, 'BrokerA', 'ServerA', 'US500.i')?.instrumentId,
    ).toBe(brokerAInstrument.id);
    expect(repository.listInstrumentMappings(source.id)).toHaveLength(2);
  });

  it('requires explicit confirmation before repointing to a different specification', () => {
    const brokerAInstrument = createInstrument('MT5-A');
    const brokerBInstrument = createInstrument('MT5-B', 50_000_000, 500_000);
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerA',
      server: 'ServerA',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerAInstrument.id,
    });
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerB',
      server: 'ServerB',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerBInstrument.id,
    });

    let caught: unknown;
    try {
      runtime.integration.saveInstrumentMapping({
        broker: 'BrokerA',
        server: 'ServerA',
        rawSymbol: 'US500.i',
        assetClass: 'index_cfd',
        instrumentId: brokerBInstrument.id,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ServiceError);
    expect((caught as ServiceError).code).toBe('INTEGRATION_MAPPING_CONFIRMATION_REQUIRED');

    const unchanged = runtime.integration.status().instrumentMappings;
    expect(unchanged.find((mapping) => mapping.broker === 'BrokerA')?.instrumentId).toBe(
      brokerAInstrument.id,
    );
    expect(unchanged.find((mapping) => mapping.broker === 'BrokerB')?.instrumentId).toBe(
      brokerBInstrument.id,
    );

    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerA',
      server: 'ServerA',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerBInstrument.id,
      confirmRepoint: true,
    });
    const repointed = runtime.integration.status().instrumentMappings;
    expect(repointed.find((mapping) => mapping.broker === 'BrokerA')?.instrumentId).toBe(
      brokerBInstrument.id,
    );
    expect(repointed.find((mapping) => mapping.broker === 'BrokerB')?.instrumentId).toBe(
      brokerBInstrument.id,
    );
  });

  it('routes the same raw symbol to the instrument mapped for each broker', () => {
    const accountA = createAccount('BrokerA', 'ServerA');
    const accountB = createAccount('BrokerB', 'ServerB');
    runtime.integration.saveAccountMapping({
      broker: 'BrokerA',
      server: 'ServerA',
      accountAlias: 'RiskPilot-Account-A',
      accountId: accountA.id,
    });
    runtime.integration.saveAccountMapping({
      broker: 'BrokerB',
      server: 'ServerB',
      accountAlias: 'RiskPilot-Account-B',
      accountId: accountB.id,
    });
    const brokerAInstrument = createInstrument('MT5-A');
    const brokerBInstrument = createInstrument('MT5-B', 50_000_000, 500_000);
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerA',
      server: 'ServerA',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerAInstrument.id,
    });
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerB',
      server: 'ServerB',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: brokerBInstrument.id,
    });

    const brokerAEvent = dealEvent({
      account: {
        broker: 'BrokerA',
        server: 'ServerA',
        accountAlias: 'RiskPilot-Account-A',
        accountFingerprint: null,
        currency: 'USD',
      },
      deal: dealPayload({
        ticket: '1001',
        orderTicket: '9001',
        positionTicket: '7001',
        volumeMicros: 1_000_000,
      }),
      position: positionPayload({
        externalPositionId: '7001',
        volumeInitialMicros: 1_000_000,
        volumeCurrentMicros: 1_000_000,
        stopLossPriceMicros: 5_990_000_000,
      }),
    });
    const brokerBEvent = dealEvent({
      account: {
        broker: 'BrokerB',
        server: 'ServerB',
        accountAlias: 'RiskPilot-Account-B',
        accountFingerprint: null,
        currency: 'USD',
      },
      deal: dealPayload({
        ticket: '2001',
        orderTicket: '9101',
        positionTicket: '8001',
        volumeMicros: 1_000_000,
      }),
      position: positionPayload({
        externalPositionId: '8001',
        volumeInitialMicros: 1_000_000,
        volumeCurrentMicros: 1_000_000,
        stopLossPriceMicros: 5_990_000_000,
      }),
    });
    writeEvents('two-brokers.jsonl', [eventLine(brokerAEvent), eventLine(brokerBEvent)]);

    const result = runtime.integration.scan();
    expect(result.run.status).toBe('completed');
    expect(result.run.eventsApplied).toBe(2);

    const positions = runtime.db
      .prepare(
        `SELECT external_position_id, instrument_id, initial_risk_micros
         FROM positions WHERE external_position_id IN ('7001', '8001')
         ORDER BY external_position_id`,
      )
      .all() as Array<{
      external_position_id: string;
      instrument_id: string;
      initial_risk_micros: number | null;
    }>;
    expect(positions).toEqual([
      {
        external_position_id: '7001',
        instrument_id: brokerAInstrument.id,
        initial_risk_micros: 1_000_000_000,
      },
      {
        external_position_id: '8001',
        instrument_id: brokerBInstrument.id,
        initial_risk_micros: 500_000_000,
      },
    ]);
  });

  it('keeps the instrument specification that was effective at the deal timestamp', () => {
    const account = createAccount('BrokerA', 'ServerA');
    runtime.integration.saveAccountMapping({
      broker: 'BrokerA',
      server: 'ServerA',
      accountAlias: 'RiskPilot-Account-A',
      accountId: account.id,
    });
    const instrument = createInstrument('MT5-A', 100_000_000, 1_000_000);
    runtime.integration.saveInstrumentMapping({
      broker: 'BrokerA',
      server: 'ServerA',
      rawSymbol: 'US500.i',
      assetClass: 'index_cfd',
      instrumentId: instrument.id,
    });

    const dealTime = new Date().toISOString();
    runtime.instruments.versionSpec(instrument.id, {
      tickSizeMicros: 10_000,
      tickValueMicros: 2_000_000,
      contractMultiplierMicros: 200_000_000,
      minQuantityMicros: 100_000,
      quantityStepMicros: 100_000,
    });
    expect(
      runtime.instruments.list().find((item) => item.id === instrument.id)?.spec
        ?.contractMultiplierMicros,
    ).toBe(200_000_000);

    const event = dealEvent({
      occurredAtUtc: dealTime,
      account: {
        broker: 'BrokerA',
        server: 'ServerA',
        accountAlias: 'RiskPilot-Account-A',
        accountFingerprint: null,
        currency: 'USD',
      },
      deal: dealPayload({
        occurredAtUtc: dealTime,
        volumeMicros: 1_000_000,
      }),
      position: positionPayload({
        volumeInitialMicros: 1_000_000,
        volumeCurrentMicros: 1_000_000,
        stopLossPriceMicros: 5_990_000_000,
        occurredAtUtc: dealTime,
      }),
    });
    writeEvents('spec-at-deal-time.jsonl', [eventLine(event)]);

    const result = runtime.integration.scan();
    expect(result.run.eventsApplied).toBe(1);
    const position = runtime.db
      .prepare(`SELECT initial_risk_micros FROM positions WHERE external_position_id = '7001'`)
      .get() as { initial_risk_micros: number | null };
    expect(position.initial_risk_micros).toBe(1_000_000_000);
  });
});
