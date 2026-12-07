import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetClass, TradeSource } from '@domain/trading/types';
import type { ReviewBundle } from '@shared/review-types';
import type {
  SetupTypeRecord,
  TradeCatalogSnapshot,
  TradeDetail,
  TradeInput,
  TradeListFilter,
  TradeListResult,
  TradeReviewInput,
  TradeSort,
} from '@shared/trade-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Ltr } from '@/components/Ltr';
import { PageHeader } from '@/components/PageHeader';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import type { ScreenProps } from '@/app/AppShell';
import { TradeDetailPanel } from './TradeDetailPanel';
import { TradeFormDialog } from './TradeFormDialog';
import { TradeReviewDialog } from './TradeReviewDialog';
import {
  buildTradeFormOptions,
  createEmptyForm,
  formFromDetail,
  type TradeFormState,
} from './trade-form-state';
import { positionStatusTone, tradeStatusKey } from './trade-status';

const DEFAULT_FILTERS: TradeListFilter = {
  result: 'all',
  status: 'all',
  demo: 'exclude',
  archived: 'exclude',
};

const DEFAULT_SORT: TradeSort = { field: 'openedAt', direction: 'desc' };

export function JournalScreen({ journalIntent, onSetReviewTarget, onNavigate }: ScreenProps) {
  const { t } = useTranslation();
  const { bridge, preferences } = usePreferences();
  const { resolvedLanguage } = useLocalization();
  const formatting = useFormatting();
  const { notify } = useToast();

  const [snapshot, setSnapshot] = useState<TradeCatalogSnapshot | null>(null);
  const [rows, setRows] = useState<TradeListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<TradeListFilter>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<TradeSort>(DEFAULT_SORT);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<TradeDetail | null>(null);
  const [reviewBundle, setReviewBundle] = useState<ReviewBundle | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState<TradeBridgeError | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [formInitial, setFormInitial] = useState<TradeFormState | null>(null);
  const [extraSetupTypes, setExtraSetupTypes] = useState<SetupTypeRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<TradeBridgeError | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<TradeDetail | null>(null);
  const [removeDemoOpen, setRemoveDemoOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => setRefreshToken((token) => token + 1), []);

  useEffect(() => {
    if (!journalIntent) return;
    const { search: intentSearch, ...intentFilters } = journalIntent.filter;
    setFilters({ ...DEFAULT_FILTERS, ...intentFilters });
    setSearch(intentSearch ?? '');
    setSelected(null);
  }, [journalIntent]);

  useEffect(() => {
    let active = true;
    bridge.trades
      .options()
      .then((result) => {
        if (active) setSnapshot(result);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : t('journal.loadError'));
      });
    return () => {
      active = false;
    };
  }, [bridge, refreshToken, t]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    const timer = window.setTimeout(() => {
      bridge.trades
        .list({
          filter: { ...filters, search: search.trim() || undefined },
          sort,
        })
        .then((result) => {
          if (!active) return;
          setRows(result);
          setLoading(false);
        })
        .catch((error: unknown) => {
          if (!active) return;
          setLoadError(error instanceof Error ? error.message : t('journal.loadError'));
          setLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [bridge, filters, search, sort, refreshToken, t]);

  const formDefaults = useMemo(
    () => ({
      accountId: snapshot?.options.accounts[0]?.id ?? '',
      instrumentId: preferences.defaultInstrumentId,
      sessionName: preferences.defaultSession,
    }),
    [snapshot, preferences.defaultInstrumentId, preferences.defaultSession],
  );

  const formOptions = useMemo(() => {
    if (!snapshot) return null;
    return buildTradeFormOptions(snapshot.options, formDefaults, extraSetupTypes);
  }, [snapshot, formDefaults, extraSetupTypes]);

  const loadCatalog = useCallback(async (): Promise<TradeCatalogSnapshot | null> => {
    try {
      const result = await bridge.trades.options();
      setSnapshot(result);
      return result;
    } catch {
      return null;
    }
  }, [bridge]);

  const setFilter = <K extends keyof TradeListFilter>(key: K, value: TradeListFilter[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const openCreate = async () => {
    const catalog = (await loadCatalog()) ?? snapshot;
    if (!catalog) return;
    const options = buildTradeFormOptions(catalog.options, {
      accountId: catalog.options.accounts[0]?.id ?? '',
      instrumentId: preferences.defaultInstrumentId,
      sessionName: preferences.defaultSession,
    });
    setExtraSetupTypes([]);
    setFormMode('create');
    setFormInitial(createEmptyForm(options));
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = async (detail: TradeDetail) => {
    const catalog = (await loadCatalog()) ?? snapshot;
    let extras: SetupTypeRecord[] = [];
    if (
      detail.setupTypeId &&
      catalog &&
      !catalog.options.setupTypes.some(
        (setupType) => setupType.id === detail.setupTypeId && setupType.isActive,
      )
    ) {
      try {
        const allSetupTypes = await bridge.setupTypes.list();
        const current = allSetupTypes.find((setupType) => setupType.id === detail.setupTypeId);
        if (current) extras = [current];
      } catch {
        // Keep the cached catalogue; the trade still opens with its stored id.
      }
    }
    setExtraSetupTypes(extras);
    setFormMode('edit');
    setFormInitial(formFromDetail(detail));
    setFormError(null);
    setFormOpen(true);
  };

  const selectTrade = async (id: string): Promise<TradeDetail | null> => {
    setDetailError(null);
    try {
      const bundle = await bridge.review.bundle(id);
      setSelected(bundle.detail);
      setReviewBundle(bundle);
      return bundle.detail;
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : t('journal.loadError'));
      return null;
    }
  };

  const editTrade = async (id: string) => {
    const detail = await selectTrade(id);
    if (detail) await openEdit(detail);
  };

  const requestArchive = async (id: string) => {
    const detail = await selectTrade(id);
    if (detail) setArchiveTarget(detail);
  };

  const submitForm = async (input: TradeInput) => {
    setSaving(true);
    setFormError(null);
    try {
      const detail =
        formMode === 'create'
          ? await bridge.trades.create(input)
          : await bridge.trades.update(selected!.id, input);
      setFormOpen(false);
      await selectTrade(detail.id);
      notify({ type: 'success', messageKey: 'journal.toast.saved' });
      refresh();
    } catch (error) {
      setFormError(
        error instanceof TradeBridgeError
          ? error
          : new TradeBridgeError({ code: 'DATABASE_ERROR', message: t('journal.saveError') }),
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    try {
      const detail = await bridge.trades.archive(archiveTarget.id);
      notify({ type: 'success', messageKey: 'journal.toast.archived' });
      setArchiveTarget(null);
      if (selected?.id === detail.id) {
        setSelected(null);
        setReviewBundle(null);
      }
      refresh();
    } catch (error) {
      notify({
        type: 'error',
        messageKey: 'journal.toast.actionError',
        values: { message: error instanceof Error ? error.message : '' },
      });
      setArchiveTarget(null);
    }
  };

  const restore = async (id: string) => {
    try {
      await bridge.trades.restore(id);
      await selectTrade(id);
      notify({ type: 'success', messageKey: 'journal.toast.restored' });
      refresh();
    } catch (error) {
      notify({
        type: 'error',
        messageKey: 'journal.toast.actionError',
        values: { message: error instanceof Error ? error.message : '' },
      });
    }
  };

  const removeDemo = async () => {
    try {
      await bridge.trades.removeDemo();
      setRemoveDemoOpen(false);
      setSelected(null);
      setReviewBundle(null);
      notify({ type: 'success', messageKey: 'journal.toast.demoRemoved' });
      refresh();
    } catch (error) {
      notify({
        type: 'error',
        messageKey: 'journal.toast.actionError',
        values: { message: error instanceof Error ? error.message : '' },
      });
    }
  };

  const openReview = () => {
    if (!selected) return;
    setReviewError(null);
    setReviewOpen(true);
  };

  const submitReview = async (input: TradeReviewInput) => {
    if (!selected) return;
    setReviewSaving(true);
    setReviewError(null);
    try {
      const bundle = await bridge.review.save(selected.id, input);
      setReviewBundle(bundle);
      setSelected(bundle.detail);
      setReviewOpen(false);
      notify({ type: 'success', messageKey: 'review.saved' });
      refresh();
    } catch (error) {
      setReviewError(
        error instanceof TradeBridgeError
          ? error
          : new TradeBridgeError({ code: 'DATABASE_ERROR', message: t('journal.saveError') }),
      );
    } finally {
      setReviewSaving(false);
    }
  };

  const openLinked = (screen: 'evidence' | 'psychology') => {
    if (!selected) return;
    onSetReviewTarget?.(selected.id);
    onNavigate(screen);
  };

  const resetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setSearch('');
    setSort(DEFAULT_SORT);
  };

  const demoCount = rows?.demoCount ?? snapshot?.demo.demoPositions ?? 0;
  const showDemoBanner = demoCount > 0 && filters.demo === 'exclude';
  const demoVisible = demoCount > 0 && filters.demo !== 'exclude';

  const setupTypeName = (row: TradeListResult['rows'][number]) =>
    resolvedLanguage === 'fa'
      ? (row.setupTypeNameFa ?? row.setupTypeNameEn)
      : (row.setupTypeNameEn ?? row.setupTypeNameFa);

  const netLabel = (row: TradeListResult['rows'][number]) => {
    if (row.netPnlMicros !== null) return formatting.moneyMicros(row.netPnlMicros, row.currency);
    if (row.status === 'open' || row.status === 'partially_closed') return '—';
    return t('common.notAvailable');
  };

  return (
    <>
      <PageHeader
        eyebrow={t('journal.eyebrow')}
        title={t('journal.title')}
        description={t('journal.description')}
        actions={
          <>
            <Button onClick={refresh}>{t('journal.refresh')}</Button>
            <Button
              variant="primary"
              onClick={() => void openCreate()}
              disabled={!formOptions}
              data-testid="log-trade"
            >
              ＋ {t('shell.logTrade')}
            </Button>
          </>
        }
      />

      {showDemoBanner ? (
        <div className="notice-banner" role="note">
          <Badge tone="warning">{t('common.demo')}</Badge>
          <span>{t('journal.demoHidden', { count: demoCount })}</span>
          <Button size="sm" onClick={() => setFilter('demo', 'include')} data-testid="show-demo">
            {t('journal.showDemo')}
          </Button>
          <Button size="sm" variant="danger" onClick={() => setRemoveDemoOpen(true)}>
            {t('journal.removeDemo')}
          </Button>
        </div>
      ) : null}

      {demoVisible ? (
        <div className="notice-banner warning" role="note">
          <Badge tone="warning">{t('common.demo')}</Badge>
          <span>{t('journal.demoVisible')}</span>
          <Button size="sm" onClick={() => setFilter('demo', 'exclude')}>
            {t('journal.hideDemo')}
          </Button>
          <Button size="sm" variant="danger" onClick={() => setRemoveDemoOpen(true)}>
            {t('journal.removeDemo')}
          </Button>
        </div>
      ) : null}

      {loadError ? (
        <Card tone="warning">
          <p className="form-error" role="alert">
            {loadError}
          </p>
          <Button onClick={refresh}>{t('common.retry')}</Button>
        </Card>
      ) : null}

      <Card
        title={t('journal.title')}
        subtitle={
          rows ? t('journal.summary', { count: rows.total }) : loading ? t('common.loading') : ''
        }
        action={<Badge tone="muted">{t('journal.limit', { limit: rows?.limit ?? 500 })}</Badge>}
      >
        <div className="filter-bar" role="search">
          <input
            className="input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('journal.filters.searchPlaceholder')}
            aria-label={t('journal.filters.searchPlaceholder')}
          />
          <label className="inline-field">
            <span>{t('journal.filters.result')}</span>
            <select
              className="select"
              value={filters.result ?? 'all'}
              onChange={(event) =>
                setFilter('result', event.target.value as TradeListFilter['result'])
              }
              aria-label={t('journal.filters.result')}
            >
              <option value="all">{t('journal.filters.allResults')}</option>
              <option value="win">{t('journal.filters.win')}</option>
              <option value="loss">{t('journal.filters.loss')}</option>
              <option value="breakeven">{t('journal.filters.breakeven')}</option>
              <option value="open">{t('journal.filters.open')}</option>
              <option value="unknown">{t('journal.filters.unknown')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.status')}</span>
            <select
              className="select"
              value={filters.status ?? 'all'}
              onChange={(event) =>
                setFilter('status', event.target.value as TradeListFilter['status'])
              }
              aria-label={t('journal.filters.status')}
            >
              <option value="all">{t('journal.filters.allStatuses')}</option>
              <option value="open">{t('journal.filters.openStatus')}</option>
              <option value="partially_closed">{t('tradeForm.status.partially_closed')}</option>
              <option value="closed">{t('tradeForm.status.closed')}</option>
              <option value="draft">{t('tradeForm.status.draft')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.instrument')}</span>
            <select
              className="select"
              value={filters.instrumentId ?? ''}
              onChange={(event) => setFilter('instrumentId', event.target.value || null)}
              aria-label={t('journal.filters.instrument')}
            >
              <option value="">{t('journal.filters.allInstruments')}</option>
              {snapshot?.options.instruments.map((instrument) => (
                <option key={instrument.id} value={instrument.id}>
                  {instrument.symbol} · {instrument.marketVenue}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.assetClass')}</span>
            <select
              className="select"
              value={filters.assetClass ?? ''}
              onChange={(event) =>
                setFilter('assetClass', (event.target.value || null) as AssetClass | null)
              }
              aria-label={t('journal.filters.assetClass')}
            >
              <option value="">{t('journal.filters.allAssetClasses')}</option>
              <option value="futures">{t('journal.assetClass.futures')}</option>
              <option value="index_cfd">{t('journal.assetClass.index_cfd')}</option>
              <option value="forex">{t('journal.assetClass.forex')}</option>
              <option value="equity">{t('journal.assetClass.equity')}</option>
              <option value="other">{t('journal.assetClass.other')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.account')}</span>
            <select
              className="select"
              value={filters.accountId ?? ''}
              onChange={(event) => setFilter('accountId', event.target.value || null)}
              aria-label={t('journal.filters.account')}
            >
              <option value="">{t('journal.filters.allAccounts')}</option>
              {snapshot?.options.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.accountAlias}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.setupType')}</span>
            <select
              className="select"
              value={filters.setupTypeId ?? ''}
              onChange={(event) => setFilter('setupTypeId', event.target.value || null)}
              aria-label={t('journal.filters.setupType')}
            >
              <option value="">{t('journal.filters.allSetupTypes')}</option>
              {snapshot?.options.setupTypes.map((setupType) => (
                <option key={setupType.id} value={setupType.id}>
                  {resolvedLanguage === 'fa' ? setupType.nameFa : setupType.nameEn}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.source')}</span>
            <select
              className="select"
              value={filters.source ?? ''}
              onChange={(event) =>
                setFilter('source', (event.target.value || null) as TradeSource | null)
              }
              aria-label={t('journal.filters.source')}
            >
              <option value="">{t('journal.filters.allSources')}</option>
              <option value="manual">{t('journal.filters.manual')}</option>
              <option value="csv_import">{t('journal.filters.csv')}</option>
              <option value="mt5_riskpilot">{t('journal.filters.mt5')}</option>
              <option value="system">{t('journal.filters.system')}</option>
              <option value="demo">{t('journal.filters.demo')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.fromDate')}</span>
            <input
              className="input"
              type="date"
              value={filters.fromDate ?? ''}
              onChange={(event) => setFilter('fromDate', event.target.value || null)}
              aria-label={t('journal.filters.fromDate')}
            />
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.toDate')}</span>
            <input
              className="input"
              type="date"
              value={filters.toDate ?? ''}
              onChange={(event) => setFilter('toDate', event.target.value || null)}
              aria-label={t('journal.filters.toDate')}
            />
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.demoData')}</span>
            <select
              className="select"
              value={filters.demo ?? 'exclude'}
              onChange={(event) => setFilter('demo', event.target.value as TradeListFilter['demo'])}
              aria-label={t('journal.filters.demoData')}
            >
              <option value="exclude">{t('journal.filters.demoExclude')}</option>
              <option value="include">{t('journal.filters.demoInclude')}</option>
              <option value="only">{t('journal.filters.demoOnly')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.archived')}</span>
            <select
              className="select"
              value={filters.archived ?? 'exclude'}
              onChange={(event) =>
                setFilter('archived', event.target.value as TradeListFilter['archived'])
              }
              aria-label={t('journal.filters.archived')}
            >
              <option value="exclude">{t('journal.filters.archivedExclude')}</option>
              <option value="include">{t('journal.filters.archivedInclude')}</option>
              <option value="only">{t('journal.filters.archivedOnly')}</option>
            </select>
          </label>
          <label className="inline-field">
            <span>{t('journal.filters.sort')}</span>
            <select
              className="select"
              value={sort.field}
              onChange={(event) =>
                setSort((current) => ({
                  ...current,
                  field: event.target.value as TradeSort['field'],
                }))
              }
              aria-label={t('journal.filters.sort')}
            >
              <option value="openedAt">{t('journal.sort.openedAt')}</option>
              <option value="tradingDate">{t('journal.sort.tradingDate')}</option>
              <option value="netPnl">{t('journal.sort.netPnl')}</option>
              <option value="instrument">{t('journal.sort.instrument')}</option>
              <option value="status">{t('journal.sort.status')}</option>
              <option value="updatedAt">{t('journal.sort.updatedAt')}</option>
            </select>
          </label>
          <Button
            size="sm"
            onClick={() =>
              setSort((current) => ({
                ...current,
                direction: current.direction === 'asc' ? 'desc' : 'asc',
              }))
            }
            aria-label={t('journal.filters.sortDirection')}
          >
            {sort.direction === 'asc' ? '↑' : '↓'}
          </Button>
          <Button size="sm" variant="ghost" onClick={resetFilters}>
            {t('journal.filters.reset')}
          </Button>
        </div>

        {detailError ? (
          <p className="form-error" role="alert">
            {detailError}
          </p>
        ) : null}

        <div className="table-wrap">
          <table className="data-table" data-testid="trade-table">
            <caption className="sr-only">{t('journal.title')}</caption>
            <thead>
              <tr>
                <th>{t('journal.columns.tradeId')}</th>
                <th>{t('journal.columns.dateTime')}</th>
                <th>{t('journal.columns.instrument')}</th>
                <th>{t('journal.columns.direction')}</th>
                <th>{t('journal.columns.setup')}</th>
                <th>{t('journal.columns.location')}</th>
                <th className="numeric">{t('journal.columns.quantity')}</th>
                <th className="numeric">{t('journal.columns.risk')}</th>
                <th className="numeric">{t('journal.columns.netPnl')}</th>
                <th className="numeric">{t('journal.columns.realizedR')}</th>
                <th className="numeric">{t('journal.columns.execution')}</th>
                <th>{t('journal.columns.status')}</th>
                <th>{t('journal.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && !rows ? (
                <tr>
                  <td colSpan={13} className="table-message">
                    {t('common.loading')}
                  </td>
                </tr>
              ) : rows && rows.rows.length === 0 ? (
                <tr className="empty-row">
                  <td colSpan={13}>
                    <EmptyState
                      icon="▤"
                      title={t('journal.emptyTitle')}
                      body={t('journal.emptyBody')}
                    />
                  </td>
                </tr>
              ) : (
                rows?.rows.map((row) => (
                  <tr
                    key={row.id}
                    className={`clickable-row ${selected?.id === row.id ? 'selected' : ''}`}
                    tabIndex={0}
                    onClick={() => void selectTrade(row.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        void selectTrade(row.id);
                      }
                    }}
                  >
                    <td>
                      <Ltr title={row.id}>{row.id.slice(-8)}</Ltr>
                      {row.isDemo ? <Badge tone="warning">{t('common.demo')}</Badge> : null}
                      {row.archived ? (
                        <Badge tone="danger">{t('tradeDetail.archived')}</Badge>
                      ) : null}
                    </td>
                    <td>
                      <Ltr>
                        {row.openedAtUtc
                          ? formatting.dateTime(row.openedAtUtc)
                          : formatting.tradingDate(row.tradingDate)}
                      </Ltr>
                    </td>
                    <td>
                      <Ltr>{row.instrumentSymbol}</Ltr>
                      <div className="cell-sub">
                        {t(`journal.assetClass.${row.assetClass}` as never)} · {row.marketVenue}
                      </div>
                    </td>
                    <td>{t(`tradeForm.side.${row.side}`)}</td>
                    <td>{setupTypeName(row) ?? t('tradeForm.fields.unclassified')}</td>
                    <td>{row.entryLocation ?? t('common.notRecorded')}</td>
                    <td className="numeric">
                      <Ltr>
                        {formatting.quantityMicros(row.quantityOpenedMicros)} /{' '}
                        {formatting.quantityMicros(row.quantityClosedMicros)}
                      </Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>
                        {row.initialRiskMicros === null
                          ? t('common.notAvailable')
                          : formatting.moneyMicros(row.initialRiskMicros, row.currency)}
                      </Ltr>
                    </td>
                    <td
                      className={`numeric ${
                        row.netPnlMicros !== null && row.netPnlMicros < 0 ? 'negative' : ''
                      }`}
                      title={row.netPnlMicros === null ? t('journal.netUnknown') : undefined}
                    >
                      <Ltr>{netLabel(row)}</Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>
                        {row.realizedR === null
                          ? t('common.notAvailable')
                          : `${formatting.decimal(row.realizedR, 2)} R`}
                      </Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>
                        {row.executionScore === null
                          ? t('common.notAvailable')
                          : `${row.executionScore} / 10`}
                      </Ltr>
                    </td>
                    <td>
                      <Badge tone={positionStatusTone(row.status)}>
                        {t(tradeStatusKey(row.status) as never)}
                      </Badge>
                      <div className="cell-sub">
                        {t(`tradeForm.adherence.${row.ruleAdherence}` as never)}
                      </div>
                    </td>
                    <td>
                      <div className="table-action">
                        <Button
                          size="sm"
                          variant="ghost"
                          data-testid="view-trade"
                          onClick={(event) => {
                            event.stopPropagation();
                            void selectTrade(row.id);
                          }}
                        >
                          {t('journal.actions.view')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={row.archived}
                          onClick={(event) => {
                            event.stopPropagation();
                            void editTrade(row.id);
                          }}
                        >
                          {t('journal.actions.edit')}
                        </Button>
                        {row.archived ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(event) => {
                              event.stopPropagation();
                              void restore(row.id);
                            }}
                          >
                            {t('journal.actions.restore')}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(event) => {
                              event.stopPropagation();
                              void requestArchive(row.id);
                            }}
                          >
                            {t('journal.actions.archive')}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="note">{t('journal.phaseNote')}</p>
      </Card>

      {selected ? (
        <TradeDetailPanel
          detail={selected}
          bundle={reviewBundle}
          archived={selected.archived}
          onEdit={() => void openEdit(selected)}
          onEditReview={openReview}
          onOpenEvidence={() => openLinked('evidence')}
          onOpenPsychology={() => openLinked('psychology')}
          onArchive={() => void requestArchive(selected.id)}
          onRestore={() => void restore(selected.id)}
          onClose={() => {
            setSelected(null);
            setReviewBundle(null);
          }}
        />
      ) : null}

      {selected ? (
        <TradeReviewDialog
          open={reviewOpen}
          detail={selected}
          saving={reviewSaving}
          serverError={reviewError}
          onClose={() => setReviewOpen(false)}
          onSubmit={(input) => void submitReview(input)}
        />
      ) : null}

      {formOptions ? (
        <TradeFormDialog
          open={formOpen}
          mode={formMode}
          initial={formInitial}
          options={formOptions}
          saving={saving}
          serverError={formError}
          onClose={() => setFormOpen(false)}
          onSubmit={(input) => void submitForm(input)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={t('journal.archiveConfirmTitle')}
        body={t('journal.archiveConfirmBody')}
        confirmLabel={t('journal.actions.archive')}
        tone="danger"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => void confirmArchive()}
      />

      <ConfirmDialog
        open={removeDemoOpen}
        title={t('journal.removeDemoConfirmTitle')}
        body={t('journal.removeDemoConfirmBody')}
        confirmLabel={t('journal.removeDemo')}
        tone="danger"
        onCancel={() => setRemoveDemoOpen(false)}
        onConfirm={() => void removeDemo()}
      />
    </>
  );
}
