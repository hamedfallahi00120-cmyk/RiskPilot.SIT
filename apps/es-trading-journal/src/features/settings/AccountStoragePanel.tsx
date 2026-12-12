import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AccountStorageAccountView,
  AccountStorageSnapshot,
  AccountStorageStatus,
} from '@shared/account-storage-types';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Ltr } from '@/components/Ltr';
import { TradeBridgeError } from '@shared/trade-ipc';

type BadgeTone = 'neutral' | 'success' | 'danger' | 'warning' | 'accent' | 'muted';

function statusTone(status: AccountStorageStatus): BadgeTone {
  switch (status) {
    case 'verified':
      return 'success';
    case 'unavailable':
    case 'wrong_account':
      return 'danger';
    case 'schema_mismatch':
    case 'locked':
      return 'warning';
    default:
      return 'muted';
  }
}

export function AccountStoragePanel() {
  const { t } = useTranslation();
  const translate = t as unknown as (key: string, values?: Record<string, unknown>) => string;
  const { bridge } = usePreferences();
  const { notify } = useToast();
  const [snapshot, setSnapshot] = useState<AccountStorageSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const next = await bridge.accountStorage.snapshot();
    setSnapshot(next);
  }, [bridge]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    load()
      .catch(() => {
        if (active) notify({ type: 'error', messageKey: 'accountStorage.toastLoadFailed' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load, notify]);

  const run = async (
    action: 'create' | 'attach' | 'verify',
    account: AccountStorageAccountView,
  ) => {
    const key = `${action}:${account.accountId}`;
    setBusy(key);
    setError(null);
    try {
      const result =
        action === 'create'
          ? await bridge.accountStorage.createNew(account.accountId)
          : action === 'attach'
            ? await bridge.accountStorage.attachExisting(account.accountId)
            : await bridge.accountStorage.verify(account.accountId);
      if (!result) return;
      await load();
      if (action === 'verify' && result.status !== 'verified') {
        setError(`${result.accountAlias}: ${translate(`accountStorage.status.${result.status}`)}`);
        notify({ type: 'error', messageKey: 'accountStorage.toastActionFailed' });
        return;
      }
      notify({
        type: 'success',
        messageKey:
          action === 'create'
            ? 'accountStorage.toastCreate'
            : action === 'attach'
              ? 'accountStorage.toastAttach'
              : 'accountStorage.toastVerify',
      });
    } catch (caught) {
      const bridgeError = caught instanceof TradeBridgeError ? caught : null;
      const status = bridgeError?.fieldErrors.status as AccountStorageStatus | undefined;
      setError(
        status
          ? `${account.accountAlias}: ${translate(`accountStorage.status.${status}`)}`
          : (bridgeError?.message ?? translate('accountStorage.toastActionFailed')),
      );
      notify({ type: 'error', messageKey: 'accountStorage.toastActionFailed' });
      await load().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };

  const moveAccount = async (account: AccountStorageAccountView) => {
    setBusy(`move:${account.accountId}`);
    setError(null);
    try {
      const result = await bridge.accountStorage.move(account.accountId);
      if (!result) return;
      await load();
      notify({ type: 'success', messageKey: 'accountStorage.toastMove' });
    } catch (caught) {
      const bridgeError = caught instanceof TradeBridgeError ? caught : null;
      const status = bridgeError?.fieldErrors.status as AccountStorageStatus | undefined;
      setError(
        status
          ? `${account.accountAlias}: ${translate(`accountStorage.status.${status}`)}`
          : (bridgeError?.message ?? translate('accountStorage.toastActionFailed')),
      );
      notify({ type: 'error', messageKey: 'accountStorage.toastActionFailed' });
      await load().catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title={translate('accountStorage.title')}
      subtitle={translate('accountStorage.subtitle')}
      data-testid="account-storage-panel"
    >
      {loading && !snapshot ? <p>{translate('common.loading')}</p> : null}
      {error ? (
        <p className="form-error" role="alert" data-testid="account-storage-error">
          {error}
        </p>
      ) : null}
      {snapshot && snapshot.accounts.length === 0 ? (
        <p className="table-message">{translate('accountStorage.empty')}</p>
      ) : null}
      {snapshot && snapshot.accounts.length > 0 ? (
        <div className="table-wrap">
          <table className="data-table" data-testid="account-storage-accounts">
            <thead>
              <tr>
                <th>{translate('accountStorage.accountAlias')}</th>
                <th>{translate('accountStorage.brokerServer')}</th>
                <th>{translate('accountStorage.currency')}</th>
                <th>{translate('accountStorage.path')}</th>
                <th>{translate('accountStorage.statusLabel')}</th>
                <th>{translate('accountStorage.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.accounts.map((account) => {
                const registered = account.databasePath !== null;
                return (
                  <tr
                    key={account.accountId}
                    data-testid={`account-storage-row-${account.accountId}`}
                  >
                    <td>{account.accountAlias}</td>
                    <td>
                      {[account.broker, account.server].filter(Boolean).join(' / ') ||
                        translate('common.notSet')}
                    </td>
                    <td>
                      <Ltr>{account.baseCurrency}</Ltr>
                    </td>
                    <td>
                      {account.databasePath ? (
                        <>
                          <Ltr>{account.databasePath}</Ltr>
                          {account.retainedSourcePath ? (
                            <div
                              className="table-message"
                              data-testid={`account-storage-retained-${account.accountId}`}
                            >
                              <Ltr>
                                {translate('accountStorage.retainedSource', {
                                  path: account.retainedSourcePath,
                                })}
                              </Ltr>
                            </div>
                          ) : null}
                        </>
                      ) : (
                        translate('accountStorage.notRegistered')
                      )}
                    </td>
                    <td>
                      <Badge tone={statusTone(account.status)}>
                        <span data-testid={`account-storage-status-${account.accountId}`}>
                          {translate(`accountStorage.status.${account.status}`)}
                        </span>
                      </Badge>
                      {account.lastErrorMessage ? (
                        <div className="table-message">
                          <Ltr>{account.lastErrorMessage}</Ltr>
                        </div>
                      ) : null}
                      {account.permissionWarning ? (
                        <div
                          className="table-message"
                          data-testid={`account-storage-permission-${account.accountId}`}
                        >
                          {translate(`permissionWarnings.${account.permissionWarning}`)}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div className="table-actions">
                        {registered ? (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy !== null}
                              onClick={() => void run('verify', account)}
                              data-testid={`account-storage-verify-${account.accountId}`}
                            >
                              {translate('accountStorage.verify')}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy !== null}
                              onClick={() => void moveAccount(account)}
                              data-testid={`account-storage-move-${account.accountId}`}
                            >
                              {translate('accountStorage.move')}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy !== null}
                              onClick={() => void run('create', account)}
                              data-testid={`account-storage-create-${account.accountId}`}
                            >
                              {translate('accountStorage.create')}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy !== null}
                              onClick={() => void run('attach', account)}
                              data-testid={`account-storage-attach-${account.accountId}`}
                            >
                              {translate('accountStorage.attach')}
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {snapshot ? (
        <dl className="kv-list" data-testid="account-storage-locations">
          <div>
            <dt>{translate('accountStorage.evidenceRoot')}</dt>
            <dd>
              <Ltr>{snapshot.locations.evidenceRoot}</Ltr>
            </dd>
          </div>
          <div>
            <dt>{translate('accountStorage.backupRoot')}</dt>
            <dd>
              <Ltr>{snapshot.locations.backupRoot}</Ltr>
            </dd>
          </div>
          <div>
            <dt>{translate('accountStorage.outboxPath')}</dt>
            <dd>
              <Ltr>{snapshot.locations.outboxPath}</Ltr>
            </dd>
          </div>
        </dl>
      ) : null}
    </Card>
  );
}
