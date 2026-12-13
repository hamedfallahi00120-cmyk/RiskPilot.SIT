import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import type {
  IntegrationAccountSourceConfigInput,
  IntegrationAccountSourceView,
  IntegrationInstrumentMappingRecord,
  IntegrationStatusSnapshot,
} from '@domain/integration/types';
import type { IntegrationBridge } from '@shared/integration-types';
import type { EsJournalBridge } from '@shared/ipc';
import type { AccountRecord } from '@shared/trade-types';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

async function openIntegration(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Architecture & EA Integration' }));
  await screen.findByRole('heading', { level: 1, name: 'Architecture & EA Integration' });
}

describe('Integration screen', () => {
  it('enables the local outbox, scans, maps an account and instrument, and retries rejected events', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openIntegration(user);

    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByTestId('integration-scan')).toBeDisabled();
    expect(screen.getByTestId('integration-refresh')).toBeInTheDocument();

    await user.click(screen.getByTestId('integration-enabled'));
    await user.click(screen.getByTestId('integration-save-config'));
    await screen.findByText('Integration configuration saved.');
    expect(screen.getByTestId('integration-scan')).toBeEnabled();

    await user.click(screen.getByTestId('integration-scan'));
    await screen.findByText('The operation completed with warnings. Review rejected events.');
    expect(screen.getByTestId('integration-last-run')).toHaveTextContent('1 read');
    expect(await screen.findByTestId('integration-unmapped-accounts')).toBeInTheDocument();

    const accountTable = screen.getByTestId('integration-unmapped-accounts');
    const accountSelect = within(accountTable).getByRole('combobox');
    await user.selectOptions(
      accountSelect,
      within(accountTable).getByRole('option', { name: /Preview manual account/ }),
    );
    await user.click(within(accountTable).getByRole('button', { name: 'Map' }));
    await screen.findByTestId('integration-account-mappings');

    const instrumentTable = screen.getByTestId('integration-unmapped-instruments');
    const instrumentSelect = within(instrumentTable).getByRole('combobox');
    await user.selectOptions(
      instrumentSelect,
      within(instrumentTable).getByRole('option', { name: /US500\.i/ }),
    );
    await user.click(within(instrumentTable).getByRole('button', { name: 'Map' }));
    await screen.findByTestId('integration-instrument-mappings');
    await waitFor(() => expect(screen.getByTestId('integration-scan')).toBeEnabled());

    await user.click(screen.getByTestId('integration-retry'));
    await screen.findByText('Rejected events were retried.');
    await waitFor(() =>
      expect(screen.getByTestId('integration-total-events')).toHaveTextContent('1'),
    );
    expect(screen.getByTestId('integration-events')).toHaveTextContent('Reconciled');

    await user.click(screen.getByTestId('integration-backfill'));
    await screen.findByText('Outbox backfill completed.');
    await waitFor(() =>
      expect(screen.getByTestId('integration-total-events')).toHaveTextContent('2'),
    );
    expect(screen.getByTestId('integration-runs')).toHaveTextContent('backfill');
  });

  it('offers demo accounts as valid account-mapping destinations', async () => {
    installMatchMedia(false);
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const manualAccounts = await bridge.accounts.list();
    const demoAccount: AccountRecord = {
      id: '018f0000-0000-7000-8000-000000000299',
      displayName: 'Preview demo account',
      accountAlias: 'preview-demo',
      broker: 'BrokerName',
      server: 'BrokerServer',
      platform: 'MetaTrader5',
      environment: 'demo',
      baseCurrency: 'USD',
      startingBalanceMicros: 0,
      isActive: true,
      isDemo: true,
      createdAtUtc: '2026-12-11T00:00:00.000Z',
      updatedAtUtc: '2026-12-11T00:00:00.000Z',
    };
    const customBridge: EsJournalBridge = {
      ...bridge,
      accounts: {
        ...bridge.accounts,
        list: async () => [...manualAccounts, demoAccount],
      },
    };
    const user = userEvent.setup();
    window.esJournal = customBridge;
    renderApp({ language: 'en', theme: 'light' }, customBridge);
    await openIntegration(user);

    const accountTable = await screen.findByTestId('integration-unmapped-accounts');
    const accountSelect = within(accountTable).getByRole('combobox');
    const demoOption = within(accountTable).getByRole('option', { name: /Preview demo account/ });
    expect(demoOption).toBeInTheDocument();

    await user.selectOptions(accountSelect, demoOption);
    await user.click(within(accountTable).getByRole('button', { name: 'Map' }));

    const mappings = await screen.findByTestId('integration-account-mappings');
    expect(mappings).toHaveTextContent('Preview demo account');
  });

  it('shows filesystem permission warnings for the outbox and an account source', async () => {
    installMatchMedia(false);
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const base = await bridge.integration.status();
    const status = async (): Promise<IntegrationStatusSnapshot> => ({
      ...base,
      outboxPermissionWarning: 'windows_acl_only',
      accountSources: [
        {
          sourceId: base.source?.id ?? 'source-1',
          accountId: 'account-1',
          accountAlias: 'Preview account',
          broker: 'BrokerName',
          server: 'BrokerServer',
          fingerprintSuffix: null,
          outboxPath: 'C:\\Users\\Trader\\outbox',
          permissionWarning: 'filesystem_ignores_modes',
          isEnabled: true,
          status: 'connected',
          lastScanAtUtc: null,
          lastScanStatus: null,
          lastError: null,
          health: {
            state: 'healthy',
            lastSuccessfulScanAtUtc: null,
            lastEventAtUtc: null,
            unreadBytes: 0,
            sequenceGapCount: 0,
            quarantineCount: 0,
            lastError: null,
            outboxAvailable: true,
            accountDatabaseAvailable: true,
          },
        },
      ],
    });
    const customBridge: EsJournalBridge = {
      ...bridge,
      integration: { ...bridge.integration, status },
    };
    window.esJournal = customBridge;
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' }, customBridge);
    await openIntegration(user);

    expect(await screen.findByTestId('integration-permission-warning')).toHaveTextContent(
      'Windows ACLs do not enforce POSIX owner-only modes',
    );
    expect(
      await screen.findByTestId('integration-account-source-permission-account-1'),
    ).toHaveTextContent('does not enforce owner-only file permissions');
  });

  it('renders the read-only boundary in Persian RTL', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'fa', theme: 'light' });
    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    await user.click(screen.getByRole('button', { name: 'معماری و اتصال EA' }));
    await screen.findByRole('heading', { level: 1, name: 'معماری و اتصال EA' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByTestId('integration-save-config')).toBeEnabled();
    expect(screen.getByTestId('integration-scan')).toBeDisabled();
    expect(
      screen.getByText(
        'فقط‌خواندنی: ژورنال هرگز سفارش نمی‌فرستد، SL/TP را تغییر نمی‌دهد، تنظیمات ریسک را عوض نمی‌کند یا معامله زنده را کنترل نمی‌کند.',
      ),
    ).toBeInTheDocument();
  });

  it('maps the same raw symbol to different instruments for two brokers', async () => {
    installMatchMedia(false);
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const brokerBInstrument = await bridge.instruments.create({
      symbol: 'US500.i',
      displayName: 'US 500 Index CFD (Broker B)',
      assetClass: 'index_cfd',
      marketVenue: 'MT5-B',
      currency: 'USD',
      quantityUnit: 'lot',
      spec: {
        tickSizeMicros: 10_000,
        tickValueMicros: 500_000,
        contractMultiplierMicros: 50_000_000,
        minQuantityMicros: 100_000,
        quantityStepMicros: 100_000,
      },
    });
    const brokerAInstrument = (await bridge.trades.options()).options.instruments.find(
      (instrument) => instrument.symbol === 'US500.i' && instrument.marketVenue === 'MT5',
    );
    if (!brokerAInstrument) throw new Error('The preview US500.i instrument is missing.');

    const mappings: IntegrationInstrumentMappingRecord[] = [];
    const source = (await bridge.integration.status()).source;
    if (!source) throw new Error('The preview integration source is missing.');
    const eventCounts: IntegrationStatusSnapshot['eventCounts'] = {
      received: 0,
      validated: 0,
      applied: 0,
      reconciled: 0,
      rejected: 0,
      duplicate: 0,
      failed: 0,
    };
    const status = async (): Promise<IntegrationStatusSnapshot> => ({
      source,
      accountSources: [],
      queueDepth: 0,
      queueDepthStatus: 'fresh',
      outboxPermissionWarning: null,
      queueFiles: [],
      accountMappings: [],
      instrumentMappings: [...mappings],
      unmappedAccounts: [],
      unmappedInstruments: [
        { broker: 'BrokerA', server: 'ServerA', symbol: 'US500.i', assetClass: 'index_cfd' },
        { broker: 'BrokerB', server: 'ServerB', symbol: 'US500.i', assetClass: 'index_cfd' },
      ]
        .filter(
          (unmapped) =>
            !mappings.some(
              (mapping) =>
                mapping.broker === unmapped.broker &&
                mapping.server === unmapped.server &&
                mapping.rawSymbol === unmapped.symbol,
            ),
        )
        .map((unmapped) => ({ ...unmapped, count: 1 })),
      recentEvents: [],
      recentRuns: [],
      sequenceDiagnostics: [],
      eventCounts,
      totalEvents: 0,
      lastSuccessfulImportAtUtc: null,
    });
    const integration: IntegrationBridge = {
      ...bridge.integration,
      status,
      saveInstrumentMapping: async (input) => {
        const existing = mappings.find(
          (mapping) =>
            mapping.broker === input.broker &&
            mapping.server === input.server &&
            mapping.rawSymbol === input.rawSymbol,
        );
        if (existing) {
          existing.assetClass = input.assetClass;
          existing.instrumentId = input.instrumentId;
        } else {
          mappings.push({
            id: `map-${mappings.length + 1}`,
            sourceId: source.id,
            broker: input.broker,
            server: input.server,
            rawSymbol: input.rawSymbol,
            assetClass: input.assetClass,
            instrumentId: input.instrumentId,
            createdAtUtc: new Date().toISOString(),
          });
        }
        return status();
      },
      removeInstrumentMapping: async (id) => {
        const index = mappings.findIndex((mapping) => mapping.id === id);
        if (index >= 0) mappings.splice(index, 1);
        return status();
      },
    };
    const customBridge: EsJournalBridge = { ...bridge, integration };
    window.esJournal = customBridge;

    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' }, customBridge);
    await openIntegration(user);

    const unmappedTable = await screen.findByTestId('integration-unmapped-instruments');
    expect(within(unmappedTable).getAllByRole('row')).toHaveLength(3);
    const firstSelect = within(unmappedTable).getAllByRole('combobox')[0]!;
    await user.selectOptions(
      firstSelect,
      within(firstSelect).getByRole('option', { name: /US 500 Index CFD ·/ }),
    );
    await user.click(within(unmappedTable).getAllByRole('button', { name: 'Map' })[0]!);
    await screen.findByTestId('integration-instrument-mappings');

    const remainingTable = screen.getByTestId('integration-unmapped-instruments');
    const secondSelect = within(remainingTable).getByRole('combobox');
    await user.selectOptions(
      secondSelect,
      within(secondSelect).getByRole('option', { name: /US 500 Index CFD \(Broker B\)/ }),
    );
    await user.click(within(remainingTable).getByRole('button', { name: 'Map' }));
    await waitFor(() =>
      expect(screen.queryByTestId('integration-unmapped-instruments')).not.toBeInTheDocument(),
    );

    expect(
      mappings.map((mapping) => ({
        broker: mapping.broker,
        server: mapping.server,
        rawSymbol: mapping.rawSymbol,
        instrumentId: mapping.instrumentId,
      })),
    ).toEqual([
      {
        broker: 'BrokerA',
        server: 'ServerA',
        rawSymbol: 'US500.i',
        instrumentId: brokerAInstrument.id,
      },
      {
        broker: 'BrokerB',
        server: 'ServerB',
        rawSymbol: 'US500.i',
        instrumentId: brokerBInstrument.id,
      },
    ]);

    const mappedTable = screen.getByTestId('integration-instrument-mappings');
    const rows = within(mappedTable).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('BrokerA');
    expect(rows[0]).toHaveTextContent('ServerA');
    expect(rows[0]).toHaveTextContent('US500.i');
    expect(rows[0]).toHaveTextContent('US 500 Index CFD');
    expect(rows[1]).toHaveTextContent('BrokerB');
    expect(rows[1]).toHaveTextContent('ServerB');
    expect(rows[1]).toHaveTextContent('US 500 Index CFD (Broker B)');
  });

  it('configures two account outboxes independently and shows only fingerprint suffixes', async () => {
    installMatchMedia(false);
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const base = await bridge.integration.status();
    const accountIdA = '11111111-1111-4111-8111-111111111111';
    const accountIdB = '22222222-2222-4222-8222-222222222222';
    const accountSources: IntegrationAccountSourceView[] = [
      {
        sourceId: 'source-a',
        accountId: accountIdA,
        accountAlias: 'Alpha',
        broker: 'BrokerA',
        server: 'ServerA',
        fingerprintSuffix: 'AAAAAAAA',
        outboxPath: '/tmp/outbox-a',
        permissionWarning: null,
        isEnabled: true,
        status: 'connected',
        lastScanAtUtc: '2026-12-10T10:00:00.000Z',
        lastScanStatus: 'completed',
        lastError: null,
        health: {
          state: 'healthy',
          lastSuccessfulScanAtUtc: '2026-12-10T10:00:00.000Z',
          lastEventAtUtc: null,
          unreadBytes: 0,
          sequenceGapCount: 0,
          quarantineCount: 0,
          lastError: null,
          outboxAvailable: true,
          accountDatabaseAvailable: true,
        },
      },
      {
        sourceId: 'source-b',
        accountId: accountIdB,
        accountAlias: 'Bravo',
        broker: 'BrokerB',
        server: 'ServerB',
        fingerprintSuffix: 'BBBBBBBB',
        outboxPath: '/tmp/outbox-b',
        permissionWarning: null,
        isEnabled: false,
        status: 'disabled',
        lastScanAtUtc: null,
        lastScanStatus: null,
        lastError: null,
        health: {
          state: 'disabled',
          lastSuccessfulScanAtUtc: null,
          lastEventAtUtc: null,
          unreadBytes: 0,
          sequenceGapCount: 0,
          quarantineCount: 0,
          lastError: null,
          outboxAvailable: false,
          accountDatabaseAvailable: true,
        },
      },
    ];
    const configured: IntegrationAccountSourceConfigInput[] = [];
    const status = async (): Promise<IntegrationStatusSnapshot> => ({
      ...base,
      accountSources: accountSources.map((source) => ({ ...source })),
    });
    const integration: IntegrationBridge = {
      ...bridge.integration,
      status,
      pickOutboxDirectory: async () => ({ path: '/tmp/picked-outbox' }),
      configureAccountSource: async (input) => {
        configured.push(input);
        const index = accountSources.findIndex((source) => source.accountId === input.accountId);
        if (index >= 0) {
          accountSources[index] = {
            ...accountSources[index]!,
            outboxPath: input.outboxPath,
            isEnabled: input.isEnabled,
            status: input.isEnabled ? 'connected' : 'disabled',
          };
        }
        return status();
      },
    };
    const customBridge: EsJournalBridge = { ...bridge, integration };
    window.esJournal = customBridge;

    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' }, customBridge);
    await openIntegration(user);

    const table = await screen.findByTestId('integration-account-sources');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(table).toHaveTextContent('Alpha');
    expect(table).toHaveTextContent('BrokerA / ServerA');
    expect(table).toHaveTextContent('AAAAAAAA');
    expect(table).toHaveTextContent('Bravo');
    expect(table).toHaveTextContent('BrokerB / ServerB');
    expect(table).not.toHaveTextContent('mt5fp1_');
    expect(screen.getByTestId(`integration-account-source-health-${accountIdA}`)).toHaveTextContent(
      'Healthy',
    );
    expect(screen.getByTestId(`integration-account-source-health-${accountIdB}`)).toHaveTextContent(
      'Disabled',
    );

    await user.click(screen.getByTestId(`integration-account-source-pick-${accountIdA}`));
    const pathA = screen.getByTestId(`integration-account-source-path-${accountIdA}`);
    await waitFor(() => expect(pathA).toHaveValue('/tmp/picked-outbox'));
    await user.click(screen.getByTestId(`integration-account-source-save-${accountIdA}`));
    await screen.findByText('Account outbox configuration saved.');
    expect(configured).toEqual([
      { accountId: accountIdA, outboxPath: '/tmp/picked-outbox', isEnabled: true },
    ]);
    expect(screen.getByTestId(`integration-account-source-path-${accountIdB}`)).toHaveValue(
      '/tmp/outbox-b',
    );
  });

  it('marks a stale queue depth instead of presenting it as current', async () => {
    installMatchMedia(false);
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const base = await bridge.integration.status();
    const customBridge: EsJournalBridge = {
      ...bridge,
      integration: {
        ...bridge.integration,
        status: async () => ({ ...base, queueDepth: 7, queueDepthStatus: 'stale' }),
      },
    };
    window.esJournal = customBridge;

    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' }, customBridge);
    await openIntegration(user);

    const card = await screen.findByTestId('integration-queue-depth');
    expect(card).toHaveTextContent('7');
    expect(card).toHaveTextContent('Stale: the outbox file changed or is unavailable');
  });
});
