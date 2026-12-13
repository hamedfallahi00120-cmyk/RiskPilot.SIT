import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Field } from '@/components/Field';
import { Ltr } from '@/components/Ltr';
import { MetricCard } from '@/components/MetricCard';
import { PageHeader } from '@/components/PageHeader';
import { getBridge } from '@/services/bridge';
import type {
  IntegrationImportRunRecord,
  IntegrationInstrumentMappingInput,
  IntegrationReconcileResult,
  IntegrationScanResult,
  IntegrationStatusSnapshot,
} from '@domain/integration/types';
import type { AssetClass } from '@domain/trading/types';
import type { AccountRecord, TradeOptions } from '@shared/trade-types';

const EVENT_CONTRACT = `{
  "schema_version": "mt5-riskpilot/1.1",
  "event_id": "9f4c2c6e-7a10-4a2e-9b2a-2f7f0b7c1d22",
  "event_type": "deal.executed",
  "source": "MetaTrader5",
  "ea_name": "RiskPilot",
  "ea_version": "2.x",
  "occurred_at": "2026-12-05T08:30:00Z",
  "idempotency_key": "broker-server-account-deal-ticket-revision",
  "revision": 0,
  "account": { "broker": "BrokerName", "server": "BrokerServer",
               "account_alias": "RiskPilot-Account", "currency": "USD" },
  "instrument": { "symbol": "US500.i", "asset_class": "index_cfd", "currency": "USD" },
  "deal": { "ticket": "123456", "order_ticket": "123450",
            "position_ticket": "98765", "symbol": "US500.i", "type": "buy",
            "entry": "in", "volume": "0.10", "price": "6000.0",
            "commission": "0.0", "fee": "0.0", "swap": "0.0", "profit": "0.0" }
}`;

function badgeTone(status: string): 'success' | 'warning' | 'danger' | 'muted' | 'neutral' {
  if (status === 'connected' || status === 'applied' || status === 'reconciled') return 'success';
  if (status === 'error' || status === 'failed') return 'danger';
  if (status === 'offline' || status === 'rejected' || status === 'partial') return 'warning';
  if (status === 'duplicate' || status === 'disabled') return 'muted';
  return 'neutral';
}

function healthTone(state: string): 'success' | 'warning' | 'danger' | 'muted' | 'neutral' {
  if (state === 'healthy') return 'success';
  if (state === 'sequence_gap') return 'warning';
  if (state === 'unavailable' || state === 'permission_error') return 'danger';
  if (state === 'disabled') return 'muted';
  return 'neutral';
}

function runLabel(
  run: IntegrationImportRunRecord,
  translate: (key: string, values?: Record<string, unknown>) => string,
): string {
  return translate('integration.runSummary', {
    read: run.eventsRead,
    applied: run.eventsApplied,
    duplicate: run.eventsDuplicate,
    rejected: run.eventsRejected,
    failed: run.eventsFailed,
  });
}

function instrumentMapKey(identity: { broker: string; server: string; symbol: string }): string {
  return `${identity.broker}|${identity.server}|${identity.symbol}`;
}

export function IntegrationScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  const translate = t as unknown as (key: string, values?: Record<string, unknown>) => string;
  const formatting = useFormatting();
  const { notify } = useToast();
  const [snapshot, setSnapshot] = useState<IntegrationStatusSnapshot | null>(null);
  const [options, setOptions] = useState<TradeOptions | null>(null);
  const [allAccounts, setAllAccounts] = useState<AccountRecord[]>([]);
  const [outboxPath, setOutboxPath] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [sourceDrafts, setSourceDrafts] = useState<
    Record<string, { outboxPath: string; isEnabled: boolean }>
  >({});
  const [busy, setBusy] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<IntegrationImportRunRecord | null>(null);
  const [lastReconcile, setLastReconcile] = useState<IntegrationReconcileResult | null>(null);
  const [accountChoices, setAccountChoices] = useState<Record<string, string>>({});
  const [instrumentChoices, setInstrumentChoices] = useState<Record<string, string>>({});
  const [pendingRepoint, setPendingRepoint] = useState<IntegrationInstrumentMappingInput | null>(
    null,
  );

  const bridge = getBridge();

  const load = async () => {
    const [nextStatus, tradeOptions, accountList] = await Promise.all([
      bridge.integration.status(),
      bridge.trades.options(),
      bridge.accounts.list(),
    ]);
    setSnapshot(nextStatus);
    setOptions(tradeOptions.options);
    setAllAccounts(accountList);
    setOutboxPath(nextStatus.source?.outboxPath ?? '');
    setEnabled(Boolean(nextStatus.source?.isEnabled));
    const drafts: Record<string, { outboxPath: string; isEnabled: boolean }> = {};
    for (const source of nextStatus.accountSources) {
      drafts[source.accountId] = {
        outboxPath: source.outboxPath ?? '',
        isEnabled: source.isEnabled,
      };
    }
    setSourceDrafts(drafts);
  };

  useEffect(() => {
    void load().catch(() => {
      notify({ type: 'error', messageKey: 'integration.toastLoadFailed' });
    });
    // The bridge is stable for the lifetime of the app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const eligibleAccounts = allAccounts;
  const eligibleInstruments = useMemo(
    () => (options?.instruments ?? []).filter((instrument) => instrument.assetClass !== 'futures'),
    [options],
  );

  const runAction = async (name: string, action: () => Promise<unknown>, successKey: string) => {
    setBusy(name);
    try {
      const result = await action();
      await load();
      const run = (result as { run?: IntegrationImportRunRecord } | null)?.run;
      if (run?.status === 'failed') {
        notify({ type: 'error', messageKey: 'integration.toastActionFailed' });
        return;
      }
      if (run?.status === 'partial') {
        notify({ type: 'info', messageKey: 'integration.toastActionPartial' });
        return;
      }
      const opened = (result as { opened?: boolean } | null)?.opened;
      if (opened === false) {
        notify({ type: 'error', messageKey: 'integration.toastOutboxOpenFailed' });
        return;
      }
      notify({ type: 'success', messageKey: successKey });
    } catch {
      notify({ type: 'error', messageKey: 'integration.toastActionFailed' });
    } finally {
      setBusy(null);
    }
  };

  const saveConfig = () =>
    runAction(
      'configure',
      () =>
        bridge.integration.configure({
          outboxPath: outboxPath.trim() || null,
          isEnabled: enabled,
        }),
      'integration.toastConfigSaved',
    );

  const scan = () =>
    runAction(
      'scan',
      async () => {
        const result: IntegrationScanResult = await bridge.integration.scan();
        setLastRun(result.run);
        setLastReconcile(null);
        return result;
      },
      'integration.toastScanDone',
    );

  const backfill = () =>
    runAction(
      'backfill',
      async () => {
        const result: IntegrationScanResult = await bridge.integration.backfill();
        setLastRun(result.run);
        setLastReconcile(null);
        return result;
      },
      'integration.toastBackfillDone',
    );

  const reconcile = () =>
    runAction(
      'reconcile',
      async () => {
        const result = await bridge.integration.reconcile();
        setLastReconcile(result);
        setLastRun(result.run);
        return result;
      },
      'integration.toastReconcileDone',
    );

  const retryRejected = () =>
    runAction(
      'retry',
      async () => {
        const result = await bridge.integration.retryRejected();
        setLastRun(result.run);
        return result;
      },
      'integration.toastRetryDone',
    );

  const openOutbox = () =>
    runAction('open', () => bridge.integration.openOutboxFolder(), 'integration.toastOutboxOpened');

  const updateSourceDraft = (
    accountId: string,
    patch: Partial<{ outboxPath: string; isEnabled: boolean }>,
  ) =>
    setSourceDrafts((current) => ({
      ...current,
      [accountId]: {
        outboxPath: current[accountId]?.outboxPath ?? '',
        isEnabled: current[accountId]?.isEnabled ?? false,
        ...patch,
      },
    }));

  const pickSourceOutbox = async (accountId: string) => {
    setBusy(`pick-${accountId}`);
    try {
      const picked = await bridge.integration.pickOutboxDirectory();
      if (picked.path) updateSourceDraft(accountId, { outboxPath: picked.path });
    } catch {
      notify({ type: 'error', messageKey: 'integration.toastActionFailed' });
    } finally {
      setBusy(null);
    }
  };

  const saveSourceOutbox = (accountId: string) => {
    const draft = sourceDrafts[accountId];
    return runAction(
      `save-source-${accountId}`,
      () =>
        bridge.integration.configureAccountSource({
          accountId,
          outboxPath: draft?.outboxPath.trim() || null,
          isEnabled: draft?.isEnabled ?? false,
        }),
      'integration.toastSourceSaved',
    );
  };

  const scanSourceOutbox = (accountId: string) =>
    runAction(
      `scan-source-${accountId}`,
      async () => {
        const result = await bridge.integration.scanAccountSource(accountId);
        setLastRun(result.run);
        setLastReconcile(null);
        return result;
      },
      'integration.toastScanDone',
    );

  const openSourceOutbox = (accountId: string) =>
    runAction(
      `open-source-${accountId}`,
      () => bridge.integration.openAccountSourceOutbox(accountId),
      'integration.toastOutboxOpened',
    );

  const mapAccount = (unmapped: {
    broker: string;
    server: string;
    accountAlias: string;
    accountFingerprint: string | null;
  }) => {
    const key = `${unmapped.broker}|${unmapped.server}|${unmapped.accountAlias}|${unmapped.accountFingerprint ?? ''}`;
    const accountId = accountChoices[key];
    if (!accountId) return;
    void runAction(
      `account-${key}`,
      () =>
        bridge.integration.saveAccountMapping({
          broker: unmapped.broker,
          server: unmapped.server,
          accountAlias: unmapped.accountAlias,
          accountFingerprint: unmapped.accountFingerprint,
          accountId,
        }),
      'integration.toastMappingSaved',
    );
  };

  const saveInstrumentMapping = async (
    input: IntegrationInstrumentMappingInput,
    confirmRepoint: boolean,
  ) => {
    setBusy(`instrument-${input.broker}|${input.server}|${input.rawSymbol}`);
    try {
      await bridge.integration.saveInstrumentMapping({ ...input, confirmRepoint });
      await load();
      setPendingRepoint(null);
      notify({ type: 'success', messageKey: 'integration.toastMappingSaved' });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (!confirmRepoint && code === 'INTEGRATION_MAPPING_CONFIRMATION_REQUIRED') {
        setPendingRepoint(input);
        return;
      }
      notify({ type: 'error', messageKey: 'integration.toastActionFailed' });
    } finally {
      setBusy(null);
    }
  };

  const mapInstrument = (unmapped: {
    broker: string;
    server: string;
    symbol: string;
    assetClass: string;
  }) => {
    const instrumentId = instrumentChoices[instrumentMapKey(unmapped)];
    if (!instrumentId) return;
    void saveInstrumentMapping(
      {
        broker: unmapped.broker,
        server: unmapped.server,
        rawSymbol: unmapped.symbol,
        assetClass: unmapped.assetClass as AssetClass,
        instrumentId,
      },
      false,
    );
  };

  const status = snapshot?.source?.status ?? 'disabled';
  const statusKey = `integration.status.${status}`;
  const accountName = (id: string) =>
    allAccounts.find((account) => account.id === id)?.displayName ?? id;
  const instrumentLabel = (id: string) => {
    const instrument = options?.instruments.find((item) => item.id === id);
    return instrument ? `${instrument.symbol} · ${instrument.displayName}` : id;
  };
  const instrumentDetail = (id: string) => {
    const instrument = options?.instruments.find((item) => item.id === id);
    if (!instrument) return id;
    const parts = [instrument.assetClass, instrument.currency];
    if (instrument.spec) {
      parts.push(
        `${translate('integration.contractMultiplier')} ${formatting.decimal(
          instrument.spec.contractMultiplierMicros / 1_000_000,
        )}`,
        `${translate('integration.tickValue')} ${formatting.decimal(
          instrument.spec.tickValueMicros / 1_000_000,
        )}`,
      );
    }
    return parts.join(' · ');
  };

  return (
    <>
      <PageHeader
        eyebrow={t('integration.eyebrow' as never)}
        title={t('integration.title' as never)}
        description={t('integration.description' as never)}
      />

      <div className="integration-grid">
        <Card
          title={t('integration.statusTitle' as never)}
          action={<Badge tone={badgeTone(status)}>{t(statusKey as never)}</Badge>}
        >
          {snapshot?.source ? (
            <dl className="kv-list">
              <div>
                <dt>{t('integration.sourceName' as never)}</dt>
                <dd>{snapshot.source.displayName}</dd>
              </div>
              <div>
                <dt>{t('integration.sourcePlatform' as never)}</dt>
                <dd>
                  <Ltr>{snapshot.source.platform}</Ltr>
                </dd>
              </div>
              <div>
                <dt>{t('integration.outboxPath' as never)}</dt>
                <dd>
                  <Ltr>{snapshot.source.outboxPath ?? t('integration.defaultOutbox' as never)}</Ltr>
                </dd>
              </div>
              <div>
                <dt>{t('integration.lastSeen' as never)}</dt>
                <dd>
                  {snapshot.source.lastSeenAtUtc
                    ? formatting.dateTime(snapshot.source.lastSeenAtUtc)
                    : t('common.notAvailable' as never)}
                </dd>
              </div>
              <div>
                <dt>{t('integration.lastEvent' as never)}</dt>
                <dd>
                  {snapshot.source.lastEventAtUtc
                    ? formatting.dateTime(snapshot.source.lastEventAtUtc)
                    : t('common.notAvailable' as never)}
                </dd>
              </div>
              <div>
                <dt>{t('integration.lastImport' as never)}</dt>
                <dd>
                  {snapshot.lastSuccessfulImportAtUtc
                    ? formatting.dateTime(snapshot.lastSuccessfulImportAtUtc)
                    : t('common.notAvailable' as never)}
                </dd>
              </div>
              <div>
                <dt>{t('integration.consecutiveFailures' as never)}</dt>
                <dd>{formatting.integer(snapshot.source.consecutiveFailures)}</dd>
              </div>
              <div>
                <dt>{t('integration.lastError' as never)}</dt>
                <dd>{snapshot.source.lastError ?? t('integration.noError' as never)}</dd>
              </div>
            </dl>
          ) : (
            <p>{t('integration.notConfigured' as never)}</p>
          )}
        </Card>

        <Card title={t('integration.actionsTitle' as never)}>
          <p className="note">{t('integration.actionsBody' as never)}</p>
          <div className="table-actions">
            <Button
              variant="primary"
              size="sm"
              onClick={() => void scan()}
              disabled={busy !== null || !snapshot?.source?.isEnabled}
              data-testid="integration-scan"
            >
              {t('integration.scanNow' as never)}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void backfill()}
              disabled={busy !== null || !snapshot?.source?.isEnabled}
              data-testid="integration-backfill"
            >
              {t('integration.backfillNow' as never)}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void reconcile()}
              disabled={busy !== null}
              data-testid="integration-reconcile"
            >
              {t('integration.reconcileNow' as never)}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void retryRejected()}
              disabled={busy !== null || !snapshot?.source?.isEnabled}
              data-testid="integration-retry"
            >
              {t('integration.retryRejected' as never)}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void load().catch(() =>
                  notify({ type: 'error', messageKey: 'integration.toastLoadFailed' }),
                )
              }
              disabled={busy !== null}
              data-testid="integration-refresh"
            >
              {t('integration.refresh' as never)}
            </Button>
          </div>
          {lastRun ? (
            <p className="note" data-testid="integration-last-run">
              {t('integration.lastRun' as never)}: {runLabel(lastRun, translate)}
            </p>
          ) : null}
          {lastReconcile ? (
            <>
              <p className="note" data-testid="integration-reconcile-result">
                {t('integration.reconcileSummary' as never, {
                  checked: lastReconcile.positionsChecked,
                  issues: lastReconcile.positionsWithIssues,
                })}
              </p>
              {lastReconcile.issues.length > 0 ? (
                <ul className="issue-list" data-testid="integration-reconcile-issues">
                  {lastReconcile.issues.slice(0, 10).map((issue, index) => (
                    <li key={`${index}-${issue}`} className="issue-warning">
                      {issue}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </Card>
      </div>

      <div className="metrics-grid">
        <MetricCard
          label={t('integration.queueDepth' as never)}
          value={formatting.integer(snapshot?.queueDepth ?? 0)}
          foot={
            snapshot?.queueDepthStatus === 'stale'
              ? t('integration.queueDepthStale' as never)
              : snapshot?.queueDepthStatus === 'cached'
                ? t('integration.queueDepthCached' as never)
                : undefined
          }
          testId="integration-queue-depth"
        />
        <MetricCard
          label={t('integration.totalEvents' as never)}
          value={formatting.integer(snapshot?.totalEvents ?? 0)}
          testId="integration-total-events"
        />
        <MetricCard
          label={t('integration.appliedEvents' as never)}
          value={formatting.integer(snapshot?.eventCounts.applied ?? 0)}
          testId="integration-applied-events"
        />
        <MetricCard
          label={t('integration.rejectedEvents' as never)}
          value={formatting.integer(
            (snapshot?.eventCounts.rejected ?? 0) + (snapshot?.eventCounts.failed ?? 0),
          )}
          testId="integration-rejected-events"
        />
      </div>

      <Card
        title={t('integration.configTitle' as never)}
        subtitle={t('integration.configBody' as never)}
      >
        <div className="form-grid">
          <Field
            label={t('integration.outboxPath' as never)}
            htmlFor="integration-outbox-path"
            hint={t('integration.outboxPathHint' as never)}
          >
            <input
              id="integration-outbox-path"
              value={outboxPath}
              onChange={(event) => setOutboxPath(event.target.value)}
              placeholder={t('integration.outboxPathPlaceholder' as never)}
              dir="ltr"
            />
          </Field>
          <div className="field">
            <span className="field-label">{t('integration.enabledLabel' as never)}</span>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
                data-testid="integration-enabled"
              />
              <span>{t('integration.enabledHint' as never)}</span>
            </label>
          </div>
        </div>
        {snapshot?.outboxPermissionWarning ? (
          <p className="field-hint" data-testid="integration-permission-warning">
            {translate(`permissionWarnings.${snapshot.outboxPermissionWarning}`)}
          </p>
        ) : null}
        <div className="table-actions">
          <Button
            variant="primary"
            size="sm"
            onClick={() => void saveConfig()}
            disabled={busy !== null}
            data-testid="integration-save-config"
          >
            {t('integration.saveConfig' as never)}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void openOutbox()}
            disabled={busy !== null}
            data-testid="integration-open-outbox"
          >
            {t('integration.openOutbox' as never)}
          </Button>
        </div>
      </Card>

      <Card
        title={t('integration.accountSourcesTitle' as never)}
        subtitle={t('integration.accountSourcesBody' as never)}
      >
        {snapshot && snapshot.accountSources.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-account-sources">
              <thead>
                <tr>
                  <th>{t('integration.accountAlias' as never)}</th>
                  <th>{t('integration.brokerServer' as never)}</th>
                  <th>{t('integration.fingerprintSuffix' as never)}</th>
                  <th>{t('integration.outboxPath' as never)}</th>
                  <th>{t('integration.enabledLabel' as never)}</th>
                  <th>{t('integration.health' as never)}</th>
                  <th>{t('integration.lastScan' as never)}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snapshot.accountSources.map((source) => {
                  const draft = sourceDrafts[source.accountId] ?? {
                    outboxPath: source.outboxPath ?? '',
                    isEnabled: source.isEnabled,
                  };
                  return (
                    <tr
                      key={source.accountId}
                      data-testid={`integration-account-source-${source.accountId}`}
                    >
                      <td>
                        <Ltr>{source.accountAlias}</Ltr>
                      </td>
                      <td>
                        <Ltr>
                          {source.broker ?? '—'} / {source.server ?? '—'}
                        </Ltr>
                      </td>
                      <td>
                        <Ltr>{source.fingerprintSuffix ?? '—'}</Ltr>
                      </td>
                      <td>
                        <input
                          type="text"
                          dir="ltr"
                          value={draft.outboxPath}
                          onChange={(event) =>
                            updateSourceDraft(source.accountId, { outboxPath: event.target.value })
                          }
                          placeholder={t('integration.outboxPathPlaceholder' as never)}
                          aria-label={t('integration.outboxPath' as never)}
                          data-testid={`integration-account-source-path-${source.accountId}`}
                        />
                      </td>
                      <td>
                        <label className="checkbox-field">
                          <input
                            type="checkbox"
                            checked={draft.isEnabled}
                            onChange={(event) =>
                              updateSourceDraft(source.accountId, {
                                isEnabled: event.target.checked,
                              })
                            }
                            data-testid={`integration-account-source-enabled-${source.accountId}`}
                          />
                          <Badge tone={badgeTone(source.status)}>
                            {t(`integration.status.${source.status}` as never)}
                          </Badge>
                        </label>
                      </td>
                      <td data-testid={`integration-account-source-health-${source.accountId}`}>
                        <Badge tone={healthTone(source.health.state)}>
                          {t(`integration.healthStates.${source.health.state}` as never)}
                        </Badge>
                        <div className="note">
                          {t('integration.unreadBytes' as never)}:{' '}
                          {formatting.integer(source.health.unreadBytes)}
                        </div>
                        <div className="note">
                          {t('integration.sequenceGaps' as never)}:{' '}
                          {formatting.integer(source.health.sequenceGapCount)} ·{' '}
                          {t('integration.quarantineCount' as never)}:{' '}
                          {formatting.integer(source.health.quarantineCount)}
                        </div>
                        <div className="note">
                          {t('integration.lastSuccessfulScan' as never)}:{' '}
                          {source.health.lastSuccessfulScanAtUtc
                            ? formatting.dateTime(source.health.lastSuccessfulScanAtUtc)
                            : t('integration.notScanned' as never)}
                        </div>
                        <div className="note">
                          {t('integration.lastEvent' as never)}:{' '}
                          {source.health.lastEventAtUtc
                            ? formatting.dateTime(source.health.lastEventAtUtc)
                            : t('integration.noEventYet' as never)}
                        </div>
                        {!source.health.accountDatabaseAvailable ? (
                          <div className="note">
                            {t('integration.accountDatabaseUnavailable' as never)}
                          </div>
                        ) : null}
                        {source.health.lastError ? (
                          <div className="note">{source.health.lastError}</div>
                        ) : null}
                        {source.permissionWarning ? (
                          <div
                            className="note"
                            data-testid={`integration-account-source-permission-${source.accountId}`}
                          >
                            {translate(`permissionWarnings.${source.permissionWarning}`)}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {source.lastScanStatus ? (
                          <Badge tone={badgeTone(source.lastScanStatus)}>
                            {t(`integration.runStatuses.${source.lastScanStatus}` as never)}
                          </Badge>
                        ) : (
                          <span className="note">{t('integration.notScanned' as never)}</span>
                        )}
                        {source.lastScanAtUtc ? (
                          <div className="note">{formatting.dateTime(source.lastScanAtUtc)}</div>
                        ) : null}
                        {source.lastError ? <div className="note">{source.lastError}</div> : null}
                      </td>
                      <td>
                        <div className="table-actions">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void pickSourceOutbox(source.accountId)}
                            disabled={busy !== null}
                            data-testid={`integration-account-source-pick-${source.accountId}`}
                          >
                            {t('integration.chooseFolder' as never)}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void saveSourceOutbox(source.accountId)}
                            disabled={busy !== null}
                            data-testid={`integration-account-source-save-${source.accountId}`}
                          >
                            {t('integration.saveConfig' as never)}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void scanSourceOutbox(source.accountId)}
                            disabled={busy !== null || !draft.isEnabled}
                            data-testid={`integration-account-source-scan-${source.accountId}`}
                          >
                            {t('integration.scanNow' as never)}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void openSourceOutbox(source.accountId)}
                            disabled={busy !== null}
                            data-testid={`integration-account-source-open-${source.accountId}`}
                          >
                            {t('integration.openOutbox' as never)}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noAccountSources' as never)}</p>
        )}
      </Card>

      <Card
        title={t('integration.mappingsTitle' as never)}
        subtitle={t('integration.mappingsBody' as never)}
      >
        <h3 className="card-title">{t('integration.unmappedAccounts' as never)}</h3>
        {snapshot && snapshot.unmappedAccounts.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-unmapped-accounts">
              <thead>
                <tr>
                  <th>{t('integration.broker' as never)}</th>
                  <th>{t('integration.server' as never)}</th>
                  <th>{t('integration.accountAlias' as never)}</th>
                  <th>{t('integration.accountFingerprint' as never)}</th>
                  <th>{t('integration.eventCount' as never)}</th>
                  <th>{t('integration.mapToAccount' as never)}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snapshot.unmappedAccounts.map((unmapped) => {
                  const key = `${unmapped.broker}|${unmapped.server}|${unmapped.accountAlias}|${unmapped.accountFingerprint ?? ''}`;
                  return (
                    <tr key={key}>
                      <td>
                        <Ltr>{unmapped.broker}</Ltr>
                      </td>
                      <td>
                        <Ltr>{unmapped.server}</Ltr>
                      </td>
                      <td>
                        <Ltr>{unmapped.accountAlias}</Ltr>
                      </td>
                      <td>
                        <Ltr>{unmapped.accountFingerprint ?? '—'}</Ltr>
                      </td>
                      <td className="numeric">{formatting.integer(unmapped.count)}</td>
                      <td>
                        <select
                          value={accountChoices[key] ?? ''}
                          onChange={(event) =>
                            setAccountChoices((current) => ({
                              ...current,
                              [key]: event.target.value,
                            }))
                          }
                          aria-label={t('integration.mapToAccount' as never)}
                        >
                          <option value="">{t('integration.chooseAccount' as never)}</option>
                          {eligibleAccounts.map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.displayName} ({account.accountAlias})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => mapAccount(unmapped)}
                          disabled={busy !== null || !accountChoices[key]}
                        >
                          {t('integration.mapAction' as never)}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noUnmappedAccounts' as never)}</p>
        )}

        <h3 className="card-title">{t('integration.unmappedInstruments' as never)}</h3>
        {snapshot && snapshot.unmappedInstruments.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-unmapped-instruments">
              <thead>
                <tr>
                  <th>{t('integration.broker' as never)}</th>
                  <th>{t('integration.server' as never)}</th>
                  <th>{t('integration.rawSymbol' as never)}</th>
                  <th>{t('integration.assetClass' as never)}</th>
                  <th>{t('integration.eventCount' as never)}</th>
                  <th>{t('integration.mapToInstrument' as never)}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snapshot.unmappedInstruments.map((unmapped) => {
                  const choiceKey = instrumentMapKey(unmapped);
                  const candidates = eligibleInstruments.filter(
                    (instrument) => instrument.assetClass === unmapped.assetClass,
                  );
                  return (
                    <tr key={choiceKey}>
                      <td>
                        <Ltr>{unmapped.broker}</Ltr>
                      </td>
                      <td>
                        <Ltr>{unmapped.server}</Ltr>
                      </td>
                      <td>
                        <Ltr>{unmapped.symbol}</Ltr>
                      </td>
                      <td>
                        <Ltr>{unmapped.assetClass}</Ltr>
                      </td>
                      <td className="numeric">{formatting.integer(unmapped.count)}</td>
                      <td>
                        <select
                          value={instrumentChoices[choiceKey] ?? ''}
                          onChange={(event) =>
                            setInstrumentChoices((current) => ({
                              ...current,
                              [choiceKey]: event.target.value,
                            }))
                          }
                          aria-label={t('integration.mapToInstrument' as never)}
                        >
                          <option value="">{t('integration.chooseInstrument' as never)}</option>
                          {candidates.map((instrument) => (
                            <option key={instrument.id} value={instrument.id}>
                              {instrument.symbol} · {instrument.displayName} ·{' '}
                              {instrumentDetail(instrument.id)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => mapInstrument(unmapped)}
                          disabled={busy !== null || !instrumentChoices[choiceKey]}
                        >
                          {t('integration.mapAction' as never)}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noUnmappedInstruments' as never)}</p>
        )}

        {pendingRepoint ? (
          <div className="note" role="alert" data-testid="integration-repoint-confirm">
            <p>
              {translate('integration.confirmRepoint', {
                broker: pendingRepoint.broker,
                server: pendingRepoint.server,
                symbol: pendingRepoint.rawSymbol,
                target: instrumentLabel(pendingRepoint.instrumentId),
              })}
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void saveInstrumentMapping(pendingRepoint, true)}
              disabled={busy !== null}
            >
              {t('integration.confirmRepointAction' as never)}
            </Button>{' '}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setPendingRepoint(null)}
              disabled={busy !== null}
            >
              {t('common.cancel' as never)}
            </Button>
          </div>
        ) : null}

        <h3 className="card-title">{t('integration.accountMappings' as never)}</h3>
        {snapshot && snapshot.accountMappings.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-account-mappings">
              <thead>
                <tr>
                  <th>{t('integration.accountAlias' as never)}</th>
                  <th>{t('integration.accountFingerprint' as never)}</th>
                  <th>{t('integration.account' as never)}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snapshot.accountMappings.map((mapping) => (
                  <tr key={mapping.id}>
                    <td>
                      <Ltr>{mapping.accountAlias}</Ltr>
                    </td>
                    <td>
                      <Ltr>{mapping.accountFingerprint ?? '—'}</Ltr>
                    </td>
                    <td>{accountName(mapping.accountId)}</td>
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void runAction(
                            `remove-account-${mapping.id}`,
                            () => bridge.integration.removeAccountMapping(mapping.id),
                            'integration.toastMappingRemoved',
                          )
                        }
                        disabled={busy !== null}
                      >
                        {t('integration.remove' as never)}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noAccountMappings' as never)}</p>
        )}

        <h3 className="card-title">{t('integration.instrumentMappings' as never)}</h3>
        {snapshot && snapshot.instrumentMappings.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-instrument-mappings">
              <thead>
                <tr>
                  <th>{t('integration.broker' as never)}</th>
                  <th>{t('integration.server' as never)}</th>
                  <th>{t('integration.rawSymbol' as never)}</th>
                  <th>{t('integration.assetClass' as never)}</th>
                  <th>{t('integration.instrument' as never)}</th>
                  <th>{t('integration.targetSpec' as never)}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snapshot.instrumentMappings.map((mapping) => (
                  <tr key={mapping.id}>
                    <td>
                      <Ltr>{mapping.broker || '—'}</Ltr>
                    </td>
                    <td>
                      <Ltr>{mapping.server || '—'}</Ltr>
                    </td>
                    <td>
                      <Ltr>{mapping.rawSymbol}</Ltr>
                    </td>
                    <td>
                      <Ltr>{mapping.assetClass}</Ltr>
                    </td>
                    <td>{instrumentLabel(mapping.instrumentId)}</td>
                    <td>
                      <span className="note">{instrumentDetail(mapping.instrumentId)}</span>
                    </td>
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void runAction(
                            `remove-instrument-${mapping.id}`,
                            () => bridge.integration.removeInstrumentMapping(mapping.id),
                            'integration.toastMappingRemoved',
                          )
                        }
                        disabled={busy !== null}
                      >
                        {t('integration.remove' as never)}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noInstrumentMappings' as never)}</p>
        )}
      </Card>

      <Card
        title={t('integration.eventsTitle' as never)}
        subtitle={t('integration.eventsBody' as never)}
      >
        {snapshot && snapshot.recentEvents.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-events">
              <thead>
                <tr>
                  <th>{t('integration.eventReceived' as never)}</th>
                  <th>{t('integration.eventType' as never)}</th>
                  <th>{t('integration.symbol' as never)}</th>
                  <th>{t('integration.eventRevision' as never)}</th>
                  <th>{t('integration.eventAttempts' as never)}</th>
                  <th>{t('integration.eventStatus' as never)}</th>
                  <th>{t('integration.eventError' as never)}</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.recentEvents.map((event) => (
                  <tr key={event.id}>
                    <td>{formatting.dateTime(event.receivedAtUtc)}</td>
                    <td>
                      <Ltr>{event.eventType}</Ltr>
                    </td>
                    <td>
                      <Ltr>{event.symbol ?? '—'}</Ltr>
                    </td>
                    <td className="numeric">{event.revision}</td>
                    <td className="numeric">{formatting.integer(event.attempts)}</td>
                    <td>
                      <Badge tone={badgeTone(event.processingStatus)}>
                        {t(`integration.eventStatuses.${event.processingStatus}` as never)}
                      </Badge>
                    </td>
                    <td>{event.processingError ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noEvents' as never)}</p>
        )}
      </Card>

      <Card
        title={t('integration.runsTitle' as never)}
        subtitle={t('integration.runsBody' as never)}
      >
        {snapshot && snapshot.recentRuns.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="integration-runs">
              <thead>
                <tr>
                  <th>{t('integration.runStarted' as never)}</th>
                  <th>{t('integration.runMode' as never)}</th>
                  <th>{t('integration.runStatus' as never)}</th>
                  <th>{t('integration.runRead' as never)}</th>
                  <th>{t('integration.runApplied' as never)}</th>
                  <th>{t('integration.runDuplicate' as never)}</th>
                  <th>{t('integration.runRejected' as never)}</th>
                  <th>{t('integration.runFailed' as never)}</th>
                  <th>{t('integration.runError' as never)}</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.recentRuns.map((run) => (
                  <tr key={run.id}>
                    <td>{formatting.dateTime(run.startedAtUtc)}</td>
                    <td>
                      <Ltr>{run.mode}</Ltr>
                    </td>
                    <td>
                      <Badge tone={badgeTone(run.status)}>
                        {t(`integration.runStatuses.${run.status}` as never)}
                      </Badge>
                    </td>
                    <td className="numeric">{formatting.integer(run.eventsRead)}</td>
                    <td className="numeric">{formatting.integer(run.eventsApplied)}</td>
                    <td className="numeric">{formatting.integer(run.eventsDuplicate)}</td>
                    <td className="numeric">{formatting.integer(run.eventsRejected)}</td>
                    <td className="numeric">{formatting.integer(run.eventsFailed)}</td>
                    <td>{run.error ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="note">{t('integration.noRuns' as never)}</p>
        )}
      </Card>

      <div className="integration-grid">
        <Card title={t('integration.securityTitle' as never)}>
          <ul className="check-list">
            {(
              t('integration.security', {
                returnObjects: true,
              }) as unknown as string[]
            ).map((item) => (
              <li key={item}>
                <span className="check-mark" aria-hidden="true">
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>
        </Card>
        <Card title={t('integration.separationTitle' as never)} tone="warning">
          <p>{t('integration.separationBody' as never)}</p>
          <p className="note">{t('integration.readOnlyNote' as never)}</p>
        </Card>
      </div>

      <Card title={t('integration.exclusionsTitle' as never)} tone="warning">
        <p>{t('integration.exclusionsBody' as never)}</p>
      </Card>

      <Card
        title={t('integration.contractTitle' as never)}
        subtitle={t('integration.contractNote' as never)}
      >
        <pre className="code-block" dir="ltr" aria-label={t('integration.contractTitle' as never)}>
          {EVENT_CONTRACT}
        </pre>
      </Card>
    </>
  );
}
