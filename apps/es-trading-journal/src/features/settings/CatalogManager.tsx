import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetClass, QuantityUnit, TradingEnvironment } from '@domain/trading/types';
import { microsToDecimalString, parseDecimalToMicros } from '@domain/trading/units';
import type {
  AccountInput,
  AccountRecord,
  DemoStatus,
  InstrumentInput,
  InstrumentRecord,
  InstrumentSpecInput,
  InstrumentSpecRecord,
  SetupTypeRecord,
} from '@shared/trade-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Field } from '@/components/Field';
import { Ltr } from '@/components/Ltr';
import { Modal } from '@/components/Modal';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';

interface AccountFormState {
  displayName: string;
  accountAlias: string;
  broker: string;
  server: string;
  platform: string;
  environment: TradingEnvironment;
  baseCurrency: string;
  startingBalance: string;
  isDemo: boolean;
}

interface InstrumentFormState {
  symbol: string;
  displayName: string;
  assetClass: AssetClass;
  marketVenue: string;
  currency: string;
  quantityUnit: QuantityUnit;
  tickSize: string;
  tickValue: string;
  pointValue: string;
  multiplier: string;
  minQuantity: string;
  quantityStep: string;
  maxQuantity: string;
  notes: string;
}

interface SpecFormState {
  tickSize: string;
  tickValue: string;
  pointValue: string;
  multiplier: string;
  minQuantity: string;
  quantityStep: string;
  maxQuantity: string;
  notes: string;
}

const EMPTY_ACCOUNT: AccountFormState = {
  displayName: '',
  accountAlias: '',
  broker: '',
  server: '',
  platform: 'manual',
  environment: 'unknown',
  baseCurrency: 'USD',
  startingBalance: '0',
  isDemo: false,
};

const EMPTY_INSTRUMENT: InstrumentFormState = {
  symbol: '',
  displayName: '',
  assetClass: 'futures',
  marketVenue: '',
  currency: 'USD',
  quantityUnit: 'contract',
  tickSize: '',
  tickValue: '',
  pointValue: '',
  multiplier: '',
  minQuantity: '1',
  quantityStep: '1',
  maxQuantity: '',
  notes: '',
};

class CatalogFormError extends Error {}

function parsePositive(value: string, label: string): number {
  const micros = parseDecimalToMicros(value, { allowZero: false, label });
  if (micros === null) throw new CatalogFormError(`${label} is required.`);
  return micros;
}

function parseOptionalPositive(value: string, label: string): number | null {
  if (value.trim() === '') return null;
  return parsePositive(value, label);
}

function specToForm(spec: InstrumentSpecRecord | null): SpecFormState {
  if (!spec) {
    return {
      tickSize: '',
      tickValue: '',
      pointValue: '',
      multiplier: '',
      minQuantity: '1',
      quantityStep: '1',
      maxQuantity: '',
      notes: '',
    };
  }
  const toText = (value: number | null) => (value === null ? '' : microsToDecimalString(value));
  return {
    tickSize: toText(spec.tickSizeMicros),
    tickValue: toText(spec.tickValueMicros),
    pointValue: toText(spec.pointValueMicros),
    multiplier: toText(spec.contractMultiplierMicros),
    minQuantity: toText(spec.minQuantityMicros),
    quantityStep: toText(spec.quantityStepMicros),
    maxQuantity: toText(spec.maxQuantityMicros),
    notes: spec.notes ?? '',
  };
}

function specFromForm(form: SpecFormState): InstrumentSpecInput {
  return {
    tickSizeMicros: parsePositive(form.tickSize, 'Tick size'),
    tickValueMicros: parsePositive(form.tickValue, 'Tick value'),
    pointValueMicros: parseOptionalPositive(form.pointValue, 'Point value'),
    contractMultiplierMicros: parsePositive(form.multiplier, 'Contract multiplier'),
    minQuantityMicros: form.minQuantity.trim()
      ? parsePositive(form.minQuantity, 'Minimum quantity')
      : undefined,
    quantityStepMicros: form.quantityStep.trim()
      ? parsePositive(form.quantityStep, 'Quantity step')
      : undefined,
    maxQuantityMicros: parseOptionalPositive(form.maxQuantity, 'Maximum quantity'),
    notes: form.notes.trim() || null,
  };
}

export function CatalogManager() {
  const { t } = useTranslation();
  const { bridge } = usePreferences();
  const formatting = useFormatting();
  const { notify } = useToast();

  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [instruments, setInstruments] = useState<InstrumentRecord[]>([]);
  const [setupTypes, setSetupTypes] = useState<SetupTypeRecord[]>([]);
  const [demo, setDemo] = useState<DemoStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<TradeBridgeError | null>(null);
  const [accountForm, setAccountForm] = useState<AccountFormState>(EMPTY_ACCOUNT);
  const [instrumentForm, setInstrumentForm] = useState<InstrumentFormState>(EMPTY_INSTRUMENT);
  const [setupTypeForm, setSetupTypeForm] = useState({ nameEn: '', nameFa: '' });
  const [setupTypeEdit, setSetupTypeEdit] = useState<SetupTypeRecord | null>(null);
  const [setupTypeEditForm, setSetupTypeEditForm] = useState({ nameEn: '', nameFa: '' });
  const [setupTypeArchive, setSetupTypeArchive] = useState<SetupTypeRecord | null>(null);
  const [specTarget, setSpecTarget] = useState<InstrumentRecord | null>(null);
  const [specForm, setSpecForm] = useState<SpecFormState>(specToForm(null));
  const [accountArchive, setAccountArchive] = useState<AccountRecord | null>(null);
  const [instrumentArchive, setInstrumentArchive] = useState<InstrumentRecord | null>(null);
  const [removeDemoOpen, setRemoveDemoOpen] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const [accountList, instrumentList, setupTypeList, tradeOptions] = await Promise.all([
        bridge.accounts.list(),
        bridge.instruments.list(),
        bridge.setupTypes.list(),
        bridge.trades.options(),
      ]);
      setAccounts(accountList);
      setInstruments(instrumentList);
      setSetupTypes(setupTypeList);
      setDemo(tradeOptions.demo);
    } catch (error) {
      notify({
        type: 'error',
        messageKey: 'settings.catalog.loadError',
        values: { message: error instanceof Error ? error.message : '' },
      });
    } finally {
      setBusy(false);
    }
  }, [bridge, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (operation: () => Promise<void>, successKey: string) => {
    setBusy(true);
    setFormError(null);
    try {
      await operation();
      notify({ type: 'success', messageKey: successKey });
      await load();
    } catch (error) {
      if (error instanceof TradeBridgeError) setFormError(error);
      else {
        setFormError(
          new TradeBridgeError({
            code: 'DATABASE_ERROR',
            message: t('settings.catalog.saveError'),
          }),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const createAccount = () => {
    let startingBalanceMicros: number;
    try {
      startingBalanceMicros =
        parseDecimalToMicros(accountForm.startingBalance, { allowZero: true }) ?? 0;
    } catch {
      setFormError(
        new TradeBridgeError({
          code: 'VALIDATION_FAILED',
          message: t('settings.catalog.invalidStartingBalance'),
          fieldErrors: {
            startingBalance: t('settings.catalog.invalidStartingBalance'),
          },
        }),
      );
      return;
    }
    const payload: AccountInput = {
      displayName: accountForm.displayName.trim(),
      accountAlias: accountForm.accountAlias.trim(),
      broker: accountForm.broker.trim() || null,
      server: accountForm.server.trim() || null,
      platform: accountForm.platform.trim() || 'manual',
      environment: accountForm.environment,
      baseCurrency: accountForm.baseCurrency.trim().toUpperCase(),
      startingBalanceMicros,
      isDemo: accountForm.isDemo,
    };
    void run(async () => {
      await bridge.accounts.create(payload);
      setAccountForm(EMPTY_ACCOUNT);
    }, 'settings.catalog.accountSaved');
  };

  const createInstrument = () => {
    let payload: InstrumentInput;
    try {
      payload = {
        symbol: instrumentForm.symbol.trim().toUpperCase(),
        displayName: instrumentForm.displayName.trim(),
        assetClass: instrumentForm.assetClass,
        marketVenue: instrumentForm.marketVenue.trim(),
        currency: instrumentForm.currency.trim().toUpperCase(),
        quantityUnit: instrumentForm.quantityUnit,
        spec: specFromForm(instrumentForm),
      };
    } catch (error) {
      setFormError(
        new TradeBridgeError({
          code: 'VALIDATION_FAILED',
          message: error instanceof Error ? error.message : t('settings.catalog.saveError'),
        }),
      );
      return;
    }
    void run(async () => {
      await bridge.instruments.create(payload);
      setInstrumentForm(EMPTY_INSTRUMENT);
    }, 'settings.catalog.instrumentSaved');
  };

  const createSetupType = () => {
    void run(async () => {
      await bridge.setupTypes.create({
        nameEn: setupTypeForm.nameEn.trim(),
        nameFa: setupTypeForm.nameFa.trim(),
        descriptionEn: null,
        descriptionFa: null,
      });
      setSetupTypeForm({ nameEn: '', nameFa: '' });
    }, 'settings.catalog.setupTypeSaved');
  };

  const openSetupTypeEdit = (setupType: SetupTypeRecord) => {
    setSetupTypeEdit(setupType);
    setSetupTypeEditForm({ nameEn: setupType.nameEn, nameFa: setupType.nameFa });
    setFormError(null);
  };

  const saveSetupTypeEdit = () => {
    if (!setupTypeEdit) return;
    const target = setupTypeEdit;
    void run(async () => {
      await bridge.setupTypes.update(target.id, {
        nameEn: setupTypeEditForm.nameEn.trim(),
        nameFa: setupTypeEditForm.nameFa.trim(),
      });
      setSetupTypeEdit(null);
    }, 'settings.catalog.setupTypeUpdated');
  };

  const openSpec = (instrument: InstrumentRecord) => {
    setSpecTarget(instrument);
    setSpecForm(specToForm(instrument.spec));
    setFormError(null);
  };

  const saveSpec = () => {
    if (!specTarget) return;
    let spec: InstrumentSpecInput;
    try {
      spec = specFromForm(specForm);
    } catch (error) {
      setFormError(
        new TradeBridgeError({
          code: 'VALIDATION_FAILED',
          message: error instanceof Error ? error.message : t('settings.catalog.saveError'),
        }),
      );
      return;
    }
    void run(async () => {
      await bridge.instruments.versionSpec(specTarget.id, spec);
      setSpecTarget(null);
    }, 'settings.catalog.specSaved');
  };

  const errors = formError?.fieldErrors ?? {};

  return (
    <>
      {formError ? (
        <div className="form-error" role="alert">
          {formError.message}
          {Object.keys(errors).length > 0 ? (
            <ul className="error-list">
              {Object.entries(errors).map(([key, message]) => (
                <li key={key}>{message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="settings-grid">
        <Card
          title={t('settings.catalog.accountsTitle')}
          subtitle={t('settings.catalog.accountsBody')}
        >
          <div className="table-wrap">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>{t('settings.catalog.accountAlias')}</th>
                  <th>{t('settings.catalog.displayName')}</th>
                  <th>{t('settings.catalog.platform')}</th>
                  <th>{t('settings.catalog.environment')}</th>
                  <th>{t('settings.catalog.currency')}</th>
                  <th>{t('journal.columns.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="table-message">
                      {t('settings.catalog.noAccounts')}
                    </td>
                  </tr>
                ) : (
                  accounts.map((account) => (
                    <tr key={account.id}>
                      <td>
                        <Ltr>{account.accountAlias}</Ltr>
                        {account.isDemo ? <Badge tone="warning">{t('common.demo')}</Badge> : null}
                      </td>
                      <td>{account.displayName}</td>
                      <td>
                        <Ltr>{account.platform}</Ltr>
                      </td>
                      <td>{t(`settings.catalog.environments.${account.environment}` as never)}</td>
                      <td>
                        <Ltr>{account.baseCurrency}</Ltr>
                      </td>
                      <td>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={account.isDemo}
                          onClick={() => setAccountArchive(account)}
                        >
                          {t('journal.actions.archive')}
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <details className="advanced-block" open>
            <summary>{t('settings.catalog.addAccount')}</summary>
            <div className="form-grid">
              <Field label={t('settings.catalog.displayName')} htmlFor="account-display">
                <input
                  id="account-display"
                  className="input"
                  value={accountForm.displayName}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, displayName: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('settings.catalog.accountAlias')} htmlFor="account-alias">
                <input
                  id="account-alias"
                  className="input ltr"
                  dir="ltr"
                  value={accountForm.accountAlias}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, accountAlias: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('settings.catalog.broker')} htmlFor="account-broker">
                <input
                  id="account-broker"
                  className="input"
                  value={accountForm.broker}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, broker: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('settings.catalog.server')} htmlFor="account-server">
                <input
                  id="account-server"
                  className="input"
                  value={accountForm.server}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, server: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('settings.catalog.platform')} htmlFor="account-platform">
                <input
                  id="account-platform"
                  className="input"
                  value={accountForm.platform}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, platform: event.target.value }))
                  }
                />
              </Field>
              <Field label={t('settings.catalog.environment')} htmlFor="account-environment">
                <select
                  id="account-environment"
                  className="select"
                  value={accountForm.environment}
                  onChange={(event) =>
                    setAccountForm((current) => ({
                      ...current,
                      environment: event.target.value as TradingEnvironment,
                    }))
                  }
                >
                  {(['demo', 'live', 'prop', 'backtest', 'unknown'] as const).map((value) => (
                    <option key={value} value={value}>
                      {t(`settings.catalog.environments.${value}` as never)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={t('settings.catalog.demoAccount')}
                htmlFor="account-demo"
                hint={t('settings.catalog.demoAccountHint')}
              >
                <input
                  id="account-demo"
                  type="checkbox"
                  checked={accountForm.isDemo}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, isDemo: event.target.checked }))
                  }
                />
              </Field>
              <Field label={t('settings.catalog.currency')} htmlFor="account-currency">
                <input
                  id="account-currency"
                  className="input ltr"
                  dir="ltr"
                  maxLength={3}
                  value={accountForm.baseCurrency}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, baseCurrency: event.target.value }))
                  }
                />
              </Field>
              <Field
                label={t('settings.catalog.startingBalance')}
                htmlFor="account-balance"
                hint={t('settings.catalog.startingBalanceHint')}
                error={errors.startingBalance}
              >
                <input
                  id="account-balance"
                  className="input ltr"
                  dir="ltr"
                  inputMode="decimal"
                  value={accountForm.startingBalance}
                  onChange={(event) =>
                    setAccountForm((current) => ({
                      ...current,
                      startingBalance: event.target.value,
                    }))
                  }
                />
              </Field>
              <div className="form-actions">
                <Button variant="primary" onClick={createAccount} disabled={busy}>
                  {t('settings.catalog.addAccount')}
                </Button>
              </div>
            </div>
          </details>
        </Card>

        <Card title={t('settings.catalog.demoTitle')} subtitle={t('settings.catalog.demoBody')}>
          <dl className="kv-list">
            <div>
              <dt>{t('settings.catalog.demoCount')}</dt>
              <dd>
                <Ltr>{demo?.demoPositions ?? 0}</Ltr>
              </dd>
            </div>
            <div>
              <dt>{t('settings.catalog.demoAlias')}</dt>
              <dd>
                <Ltr>{demo?.demoAccountAlias ?? t('common.notSet')}</Ltr>
              </dd>
            </div>
          </dl>
          <div className="data-actions">
            <Button
              data-testid="seed-demo"
              disabled={busy || (demo?.demoPositions ?? 0) > 0}
              onClick={() =>
                void run(async () => {
                  await bridge.trades.seedDemo();
                }, 'settings.catalog.demoSeeded')
              }
            >
              {t('settings.catalog.seedDemo')}
            </Button>
            <Button
              variant="danger"
              disabled={busy || !demo?.canRemove}
              onClick={() => setRemoveDemoOpen(true)}
            >
              {t('journal.removeDemo')}
            </Button>
          </div>
          <p className="note">{t('settings.catalog.demoNote')}</p>
        </Card>
      </div>

      <Card
        title={t('settings.catalog.instrumentsTitle')}
        subtitle={t('settings.catalog.instrumentsBody')}
      >
        <div className="table-wrap">
          <table className="data-table compact">
            <thead>
              <tr>
                <th>{t('journal.columns.instrument')}</th>
                <th>{t('settings.catalog.assetClass')}</th>
                <th>{t('settings.catalog.marketVenue')}</th>
                <th>{t('settings.catalog.currency')}</th>
                <th className="numeric">{t('settings.catalog.tickSize')}</th>
                <th className="numeric">{t('settings.catalog.tickValue')}</th>
                <th className="numeric">{t('settings.catalog.multiplier')}</th>
                <th>{t('settings.catalog.specValidFrom')}</th>
                <th>{t('journal.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {instruments.length === 0 ? (
                <tr>
                  <td colSpan={9} className="table-message">
                    {t('settings.catalog.noInstruments')}
                  </td>
                </tr>
              ) : (
                instruments.map((instrument) => (
                  <tr key={instrument.id}>
                    <td>
                      <Ltr>{instrument.symbol}</Ltr>
                      <div className="cell-sub">{instrument.displayName}</div>
                    </td>
                    <td>{t(`journal.assetClass.${instrument.assetClass}` as never)}</td>
                    <td>
                      <Ltr>{instrument.marketVenue}</Ltr>
                    </td>
                    <td>
                      <Ltr>{instrument.currency}</Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>
                        {instrument.spec
                          ? formatting.priceMicros(instrument.spec.tickSizeMicros)
                          : t('common.notAvailable')}
                      </Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>
                        {instrument.spec
                          ? formatting.moneyMicros(
                              instrument.spec.tickValueMicros,
                              instrument.currency,
                            )
                          : t('common.notAvailable')}
                      </Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>
                        {instrument.spec
                          ? formatting.decimal(
                              instrument.spec.contractMultiplierMicros / 1_000_000,
                              2,
                            )
                          : t('common.notAvailable')}
                      </Ltr>
                    </td>
                    <td>
                      <Ltr>
                        {instrument.spec
                          ? formatting.dateTime(instrument.spec.validFromUtc)
                          : t('common.notAvailable')}
                      </Ltr>
                    </td>
                    <td>
                      <div className="table-action">
                        <Button size="sm" variant="ghost" onClick={() => openSpec(instrument)}>
                          {t('settings.catalog.newSpec')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setInstrumentArchive(instrument)}
                        >
                          {t('journal.actions.archive')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <details className="advanced-block">
          <summary>{t('settings.catalog.addInstrument')}</summary>
          <div className="form-grid three">
            <Field label={t('settings.catalog.symbol')} htmlFor="instrument-symbol">
              <input
                id="instrument-symbol"
                className="input ltr"
                dir="ltr"
                value={instrumentForm.symbol}
                onChange={(event) =>
                  setInstrumentForm((current) => ({ ...current, symbol: event.target.value }))
                }
              />
            </Field>
            <Field label={t('settings.catalog.displayName')} htmlFor="instrument-display">
              <input
                id="instrument-display"
                className="input"
                value={instrumentForm.displayName}
                onChange={(event) =>
                  setInstrumentForm((current) => ({
                    ...current,
                    displayName: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t('settings.catalog.assetClass')} htmlFor="instrument-asset">
              <select
                id="instrument-asset"
                className="select"
                value={instrumentForm.assetClass}
                onChange={(event) =>
                  setInstrumentForm((current) => ({
                    ...current,
                    assetClass: event.target.value as AssetClass,
                  }))
                }
              >
                {(['futures', 'index_cfd', 'forex', 'equity', 'other'] as const).map((value) => (
                  <option key={value} value={value}>
                    {t(`journal.assetClass.${value}` as never)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('settings.catalog.marketVenue')} htmlFor="instrument-venue">
              <input
                id="instrument-venue"
                className="input ltr"
                dir="ltr"
                value={instrumentForm.marketVenue}
                onChange={(event) =>
                  setInstrumentForm((current) => ({
                    ...current,
                    marketVenue: event.target.value,
                  }))
                }
              />
            </Field>
            <Field label={t('settings.catalog.currency')} htmlFor="instrument-currency">
              <input
                id="instrument-currency"
                className="input ltr"
                dir="ltr"
                maxLength={3}
                value={instrumentForm.currency}
                onChange={(event) =>
                  setInstrumentForm((current) => ({ ...current, currency: event.target.value }))
                }
              />
            </Field>
            <Field label={t('settings.catalog.quantityUnit')} htmlFor="instrument-unit">
              <select
                id="instrument-unit"
                className="select"
                value={instrumentForm.quantityUnit}
                onChange={(event) =>
                  setInstrumentForm((current) => ({
                    ...current,
                    quantityUnit: event.target.value as QuantityUnit,
                  }))
                }
              >
                {(['contract', 'lot', 'share', 'unit'] as const).map((value) => (
                  <option key={value} value={value}>
                    {t(`settings.catalog.quantityUnits.${value}` as never)}
                  </option>
                ))}
              </select>
            </Field>
            {(
              [
                ['tickSize', t('settings.catalog.tickSize')],
                ['tickValue', t('settings.catalog.tickValue')],
                ['pointValue', t('settings.catalog.pointValue')],
                ['multiplier', t('settings.catalog.multiplier')],
                ['minQuantity', t('settings.catalog.minQuantity')],
                ['quantityStep', t('settings.catalog.quantityStep')],
                ['maxQuantity', t('settings.catalog.maxQuantity')],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label} htmlFor={`instrument-${key}`}>
                <input
                  id={`instrument-${key}`}
                  className="input ltr"
                  dir="ltr"
                  inputMode="decimal"
                  value={instrumentForm[key]}
                  onChange={(event) =>
                    setInstrumentForm((current) => ({ ...current, [key]: event.target.value }))
                  }
                />
              </Field>
            ))}
            <Field
              label={t('settings.catalog.specNotes')}
              htmlFor="instrument-notes"
              className="field-full"
            >
              <textarea
                id="instrument-notes"
                className="textarea"
                rows={2}
                value={instrumentForm.notes}
                onChange={(event) =>
                  setInstrumentForm((current) => ({ ...current, notes: event.target.value }))
                }
              />
            </Field>
            <div className="form-actions">
              <Button variant="primary" onClick={createInstrument} disabled={busy}>
                {t('settings.catalog.addInstrument')}
              </Button>
            </div>
          </div>
          <p className="note">{t('settings.catalog.specNote')}</p>
        </details>
      </Card>

      <Card
        title={t('settings.catalog.setupTypesTitle')}
        subtitle={t('settings.catalog.setupTypesBody')}
      >
        <div className="catalog-term-list">
          {setupTypes.map((setupType) => (
            <div className="catalog-term-row" key={setupType.id}>
              <span>
                {setupType.nameEn} · {setupType.nameFa}
              </span>
              <span>
                {setupType.isSystem ? (
                  <Badge tone="muted">{t('settings.catalog.systemSetupType')}</Badge>
                ) : null}
                {setupType.isActive ? null : (
                  <Badge tone="muted">{t('settings.catalog.archived')}</Badge>
                )}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || setupType.isSystem}
                onClick={() => openSetupTypeEdit(setupType)}
              >
                {t('settings.catalog.edit')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || setupType.isSystem || !setupType.isActive}
                onClick={() => setSetupTypeArchive(setupType)}
              >
                {t('settings.catalog.archive')}
              </Button>
            </div>
          ))}
        </div>
        <div className="form-grid">
          <Field label={t('settings.catalog.setupTypeNameEn')} htmlFor="setup-type-en">
            <input
              id="setup-type-en"
              className="input ltr"
              dir="ltr"
              value={setupTypeForm.nameEn}
              onChange={(event) =>
                setSetupTypeForm((current) => ({ ...current, nameEn: event.target.value }))
              }
            />
          </Field>
          <Field label={t('settings.catalog.setupTypeNameFa')} htmlFor="setup-type-fa">
            <input
              id="setup-type-fa"
              className="input"
              dir="rtl"
              value={setupTypeForm.nameFa}
              onChange={(event) =>
                setSetupTypeForm((current) => ({ ...current, nameFa: event.target.value }))
              }
            />
          </Field>
          <div className="form-actions">
            <Button variant="primary" onClick={createSetupType} disabled={busy}>
              {t('settings.catalog.addSetupType')}
            </Button>
          </div>
        </div>
      </Card>

      <Modal
        open={Boolean(setupTypeEdit)}
        title={t('settings.catalog.editSetupTypeTitle')}
        eyebrow={t('settings.catalog.setupTypesTitle')}
        onClose={() => setSetupTypeEdit(null)}
        footer={
          <>
            <Button
              variant="primary"
              onClick={saveSetupTypeEdit}
              disabled={
                busy ||
                setupTypeEditForm.nameEn.trim() === '' ||
                setupTypeEditForm.nameFa.trim() === ''
              }
            >
              {t('common.save')}
            </Button>
            <Button onClick={() => setSetupTypeEdit(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <Field label={t('settings.catalog.setupTypeNameEn')} htmlFor="setup-type-edit-en">
            <input
              id="setup-type-edit-en"
              className="input ltr"
              dir="ltr"
              value={setupTypeEditForm.nameEn}
              onChange={(event) =>
                setSetupTypeEditForm((current) => ({ ...current, nameEn: event.target.value }))
              }
            />
          </Field>
          <Field label={t('settings.catalog.setupTypeNameFa')} htmlFor="setup-type-edit-fa">
            <input
              id="setup-type-edit-fa"
              className="input"
              dir="rtl"
              value={setupTypeEditForm.nameFa}
              onChange={(event) =>
                setSetupTypeEditForm((current) => ({ ...current, nameFa: event.target.value }))
              }
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(specTarget)}
        title={t('settings.catalog.newSpecTitle', {
          symbol: specTarget?.symbol ?? '',
        })}
        eyebrow={t('settings.catalog.instrumentsTitle')}
        onClose={() => setSpecTarget(null)}
        footer={
          <>
            <Button variant="primary" onClick={saveSpec} disabled={busy}>
              {t('common.save')}
            </Button>
            <Button onClick={() => setSpecTarget(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <p className="field-hint">{t('settings.catalog.newSpecHint')}</p>
        <div className="form-grid">
          {(
            [
              ['tickSize', t('settings.catalog.tickSize')],
              ['tickValue', t('settings.catalog.tickValue')],
              ['pointValue', t('settings.catalog.pointValue')],
              ['multiplier', t('settings.catalog.multiplier')],
              ['minQuantity', t('settings.catalog.minQuantity')],
              ['quantityStep', t('settings.catalog.quantityStep')],
              ['maxQuantity', t('settings.catalog.maxQuantity')],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label} htmlFor={`spec-${key}`}>
              <input
                id={`spec-${key}`}
                className="input ltr"
                dir="ltr"
                inputMode="decimal"
                value={specForm[key]}
                onChange={(event) =>
                  setSpecForm((current) => ({ ...current, [key]: event.target.value }))
                }
              />
            </Field>
          ))}
          <Field
            label={t('settings.catalog.specNotes')}
            htmlFor="spec-notes"
            className="field-full"
          >
            <textarea
              id="spec-notes"
              className="textarea"
              rows={2}
              value={specForm.notes}
              onChange={(event) =>
                setSpecForm((current) => ({ ...current, notes: event.target.value }))
              }
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(accountArchive)}
        title={t('settings.catalog.archiveAccountTitle')}
        body={t('settings.catalog.archiveAccountBody')}
        confirmLabel={t('journal.actions.archive')}
        tone="danger"
        onCancel={() => setAccountArchive(null)}
        onConfirm={() => {
          const target = accountArchive;
          setAccountArchive(null);
          if (target) {
            void run(async () => {
              await bridge.accounts.archive(target.id);
            }, 'settings.catalog.accountArchived');
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(instrumentArchive)}
        title={t('settings.catalog.archiveInstrumentTitle')}
        body={t('settings.catalog.archiveInstrumentBody')}
        confirmLabel={t('journal.actions.archive')}
        tone="danger"
        onCancel={() => setInstrumentArchive(null)}
        onConfirm={() => {
          const target = instrumentArchive;
          setInstrumentArchive(null);
          if (target) {
            void run(async () => {
              await bridge.instruments.archive(target.id);
            }, 'settings.catalog.instrumentArchived');
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(setupTypeArchive)}
        title={t('settings.catalog.archiveSetupTypeTitle')}
        body={t('settings.catalog.archiveSetupTypeBody')}
        confirmLabel={t('settings.catalog.archive')}
        tone="danger"
        onCancel={() => setSetupTypeArchive(null)}
        onConfirm={() => {
          const target = setupTypeArchive;
          setSetupTypeArchive(null);
          if (target) {
            void run(async () => {
              await bridge.setupTypes.archive(target.id);
            }, 'settings.catalog.setupTypeArchived');
          }
        }}
      />

      <ConfirmDialog
        open={removeDemoOpen}
        title={t('journal.removeDemoConfirmTitle')}
        body={t('journal.removeDemoConfirmBody')}
        confirmLabel={t('journal.removeDemo')}
        tone="danger"
        onCancel={() => setRemoveDemoOpen(false)}
        onConfirm={() => {
          setRemoveDemoOpen(false);
          void run(async () => {
            await bridge.trades.removeDemo();
          }, 'settings.catalog.demoRemoved');
        }}
      />
    </>
  );
}
