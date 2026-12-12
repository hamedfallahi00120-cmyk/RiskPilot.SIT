import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import type {
  AccountStorageAccountView,
  AccountStorageBridge,
  AccountStorageSnapshot,
} from '@shared/account-storage-types';
import type { EsJournalBridge } from '@shared/ipc';
import { TradeBridgeError } from '@shared/trade-ipc';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

const ACCOUNT_ID = '0192f0a0-0000-7000-8000-000000000001';
const LOCATIONS = {
  evidenceRoot: '/data/evidence',
  backupRoot: '/data/backups',
  outboxPath: '/data/integration/outbox',
};

function accountView(
  overrides: Partial<AccountStorageAccountView> = {},
): AccountStorageAccountView {
  return {
    accountId: ACCOUNT_ID,
    accountAlias: 'Preview manual account',
    displayName: 'Preview manual account',
    broker: 'BrokerA',
    server: 'ServerA',
    baseCurrency: 'USD',
    databasePath: null,
    permissionWarning: null,
    status: 'unverified',
    accountDbUuid: null,
    accountFingerprint: null,
    schemaVersion: null,
    lastVerifiedAtUtc: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    retainedSourcePath: null,
    ...overrides,
  };
}

function snapshotOf(account: AccountStorageAccountView): AccountStorageSnapshot {
  return { accounts: [account], locations: { ...LOCATIONS } };
}

async function openSettings(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: 'Settings & Data' }));
  await screen.findByRole('heading', { name: 'Settings & Data Management' });
}

describe('Account storage settings panel', () => {
  it('creates a new database from an unverified account and shows the verified status', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const base = createPreviewBridge({ language: 'en', theme: 'light' });
    let state = snapshotOf(accountView());
    let createCalls = 0;
    const accountStorage: AccountStorageBridge = {
      snapshot: async () => state,
      createNew: async (accountId) => {
        expect(accountId).toBe(ACCOUNT_ID);
        createCalls += 1;
        const created = accountView({
          databasePath: '/data/accounts/preview.db',
          status: 'verified',
          accountDbUuid: 'db-uuid-1',
          schemaVersion: 8,
          lastVerifiedAtUtc: '2026-12-11T00:00:00.000Z',
        });
        state = snapshotOf(created);
        return created;
      },
      attachExisting: async () => null,
      move: async () => null,
      verify: async () => {
        throw new Error('verify should not be called');
      },
    };
    const bridge: EsJournalBridge = { ...base, accountStorage };

    renderApp({ language: 'en', theme: 'light' }, bridge);
    await openSettings(user);

    const row = await screen.findByTestId(`account-storage-row-${ACCOUNT_ID}`);
    expect(within(row).getByTestId(`account-storage-status-${ACCOUNT_ID}`)).toHaveTextContent(
      'Unverified',
    );
    expect(within(row).getByText('Not registered')).toBeInTheDocument();

    await user.click(screen.getByTestId(`account-storage-create-${ACCOUNT_ID}`));

    await screen.findByText('Account database created and verified.');
    await waitFor(() =>
      expect(screen.getByTestId(`account-storage-status-${ACCOUNT_ID}`)).toHaveTextContent(
        'Verified',
      ),
    );
    expect(screen.getByText('/data/accounts/preview.db')).toBeInTheDocument();
    expect(createCalls).toBe(1);
  });

  it('shows a filesystem permission warning for a registered database', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const base = createPreviewBridge({ language: 'en', theme: 'light' });
    const accountStorage: AccountStorageBridge = {
      snapshot: async () =>
        snapshotOf(
          accountView({
            databasePath: '/data/accounts/preview.db',
            status: 'verified',
            permissionWarning: 'filesystem_ignores_modes',
          }),
        ),
      createNew: async () => null,
      attachExisting: async () => null,
      move: async () => null,
      verify: async () =>
        accountView({
          databasePath: '/data/accounts/preview.db',
          status: 'verified',
          permissionWarning: 'filesystem_ignores_modes',
        }),
    };
    const bridge: EsJournalBridge = { ...base, accountStorage };

    renderApp({ language: 'en', theme: 'light' }, bridge);
    await openSettings(user);

    expect(await screen.findByTestId(`account-storage-permission-${ACCOUNT_ID}`)).toHaveTextContent(
      'does not enforce owner-only file permissions',
    );
  });

  it('moves a registered database and displays the retained source location', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const base = createPreviewBridge({ language: 'en', theme: 'light' });
    let state = snapshotOf(
      accountView({
        databasePath: '/data/accounts/old.db',
        status: 'verified',
        accountDbUuid: 'db-uuid-1',
        schemaVersion: 8,
      }),
    );
    let moveCalls = 0;
    const accountStorage: AccountStorageBridge = {
      snapshot: async () => state,
      createNew: async () => null,
      attachExisting: async () => null,
      verify: async () => {
        throw new Error('verify should not be called');
      },
      move: async (accountId) => {
        expect(accountId).toBe(ACCOUNT_ID);
        moveCalls += 1;
        const moved = accountView({
          databasePath: '/data/accounts/new.db',
          status: 'verified',
          accountDbUuid: 'db-uuid-1',
          schemaVersion: 8,
          retainedSourcePath: '/data/accounts/old.db',
        });
        state = snapshotOf(moved);
        return {
          account: moved,
          moveId: 'move-1',
          sourcePath: '/data/accounts/old.db',
          targetPath: '/data/accounts/new.db',
          safetyCopyPath: '/data/safety/old.db',
          retainedSourcePath: '/data/accounts/old.db',
        };
      },
    };
    const bridge: EsJournalBridge = { ...base, accountStorage };

    renderApp({ language: 'en', theme: 'light' }, bridge);
    await openSettings(user);

    await screen.findByTestId(`account-storage-row-${ACCOUNT_ID}`);
    await user.click(screen.getByTestId(`account-storage-move-${ACCOUNT_ID}`));

    await screen.findByText(
      'Account database moved and verified. The original file was retained and was not deleted.',
    );
    await waitFor(() =>
      expect(screen.getByTestId(`account-storage-retained-${ACCOUNT_ID}`)).toHaveTextContent(
        '/data/accounts/old.db',
      ),
    );
    expect(screen.getByText('/data/accounts/new.db')).toBeInTheDocument();
    expect(moveCalls).toBe(1);
  });

  it('keeps an unavailable account visible and never offers to replace it', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    const base = createPreviewBridge({ language: 'en', theme: 'light' });
    let state = snapshotOf(
      accountView({
        databasePath: '/mnt/usb/account.db',
        status: 'verified',
        accountDbUuid: 'db-uuid-1',
        schemaVersion: 8,
      }),
    );
    let createCalls = 0;
    const accountStorage: AccountStorageBridge = {
      snapshot: async () => state,
      createNew: async () => {
        createCalls += 1;
        return null;
      },
      attachExisting: async () => null,
      move: async () => null,
      verify: async () => {
        state = snapshotOf(
          accountView({
            databasePath: '/mnt/usb/account.db',
            status: 'unavailable',
            accountDbUuid: 'db-uuid-1',
            schemaVersion: 8,
            lastErrorCode: 'ACCOUNT_DB_UNAVAILABLE',
            lastErrorMessage: 'The account database is unavailable.',
          }),
        );
        throw new TradeBridgeError({
          code: 'ACCOUNT_STORAGE_REFUSED',
          message: 'The account database is unavailable.',
          fieldErrors: { status: 'unavailable' },
        });
      },
    };
    const bridge: EsJournalBridge = { ...base, accountStorage };

    renderApp({ language: 'en', theme: 'light' }, bridge);
    await openSettings(user);

    await screen.findByTestId(`account-storage-row-${ACCOUNT_ID}`);
    await user.click(screen.getByTestId(`account-storage-verify-${ACCOUNT_ID}`));

    await waitFor(() =>
      expect(screen.getByTestId(`account-storage-status-${ACCOUNT_ID}`)).toHaveTextContent(
        'Unavailable',
      ),
    );
    expect(screen.getByText('/mnt/usb/account.db')).toBeInTheDocument();
    expect(screen.queryByTestId(`account-storage-create-${ACCOUNT_ID}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`account-storage-attach-${ACCOUNT_ID}`)).not.toBeInTheDocument();
    expect(screen.getByTestId('account-storage-error')).toHaveTextContent('Unavailable');
    expect(createCalls).toBe(0);
  });
});
