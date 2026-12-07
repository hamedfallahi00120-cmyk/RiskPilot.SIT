import { describe, expect, it } from 'vitest';
import type { AccountRecord, InstrumentRecord, SetupTypeRecord } from '@shared/trade-types';
import {
  buildTradeFormOptions,
  createEmptyForm,
  formToInput,
  previewAggregate,
  TradeFormValidationError,
  type TradeFormOptions,
} from '@/features/journal/trade-form-state';

const price = (dollars: number) => Math.round(dollars * 1_000_000);

const instrument: InstrumentRecord = {
  id: '018f0000-0000-7000-8000-000000000001',
  symbol: 'ES',
  displayName: 'E-mini S&P 500 Futures',
  assetClass: 'futures',
  marketVenue: 'CME',
  currency: 'USD',
  quantityUnit: 'contract',
  isActive: true,
  spec: {
    id: '018f0000-0000-7000-8000-000000000011',
    tickSizeMicros: 250_000,
    tickValueMicros: 12_500_000,
    pointValueMicros: 50_000_000,
    contractMultiplierMicros: 50_000_000,
    minQuantityMicros: 1_000_000,
    quantityStepMicros: 1_000_000,
    maxQuantityMicros: null,
    validFromUtc: '2020-01-01T00:00:00.000Z',
    validToUtc: null,
    source: 'reference_default',
    notes: null,
  },
  createdAtUtc: '2026-01-01T00:00:00.000Z',
  updatedAtUtc: '2026-01-01T00:00:00.000Z',
};

const account: AccountRecord = {
  id: '018f0000-0000-7000-8000-000000000201',
  displayName: 'Manual account',
  broker: null,
  server: null,
  platform: 'manual',
  environment: 'live',
  accountAlias: 'manual',
  baseCurrency: 'USD',
  startingBalanceMicros: 0,
  isActive: true,
  isDemo: false,
  createdAtUtc: '2026-01-01T00:00:00.000Z',
  updatedAtUtc: '2026-01-01T00:00:00.000Z',
};

const setupType: SetupTypeRecord = {
  id: '018f0000-0000-7000-8000-000000000101',
  nameEn: 'Absorption Reversal',
  nameFa: 'بازگشت جذب',
  descriptionEn: null,
  descriptionFa: null,
  isSystem: true,
  isActive: true,
  sortOrder: 1,
};

const options: TradeFormOptions = {
  accounts: [account],
  instruments: [instrument],
  setupTypes: [setupType],
  sessions: [
    {
      id: '018f0000-0000-7000-8000-000000000301',
      name: 'New York Open',
      timezone: 'America/New_York',
      startLocalTime: null,
      endLocalTime: null,
      isActive: true,
      sortOrder: 1,
    },
  ],
  defaults: {
    accountId: account.id,
    instrumentId: instrument.id,
    sessionName: 'New York Open',
  },
};

function closedLongForm() {
  const form = createEmptyForm(options);
  form.entries[0] = {
    ...form.entries[0]!,
    quantity: '1',
    price: '5000',
    occurredAtLocal: '2026-12-01T09:30',
  };
  form.exits = [
    {
      quantity: '1',
      price: '5001',
      occurredAtLocal: '2026-12-01T09:45',
      externalOrderId: '',
      externalDealId: '',
      notes: '',
    },
  ];
  form.initialStopPrice = '4998';
  form.commission = '2.5';
  form.fee = '0';
  return form;
}

describe('trade form state', () => {
  it('creates a fast-entry form with the configured defaults', () => {
    const form = createEmptyForm(options);
    expect(form.instrumentId).toBe(instrument.id);
    expect(form.accountId).toBe(account.id);
    expect(form.sessionName).toBe('New York Open');
    expect(form.side).toBe('long');
    expect(form.entries).toHaveLength(1);
    expect(form.exits).toHaveLength(0);
    expect(form.commission).toBe('');
    expect(form.fee).toBe('');
    expect(form.context.absorption).toBe('');
  });

  it('converts a closed long into micros and a single full exit', () => {
    const input = formToInput(closedLongForm());

    expect(input.instrumentId).toBe(instrument.id);
    expect(input.accountId).toBe(account.id);
    expect(input.initialStopPriceMicros).toBe(price(4998));
    expect(input.commissionMicros).toBe(2_500_000);
    expect(input.feeMicros).toBe(0);
    expect(input.legs).toHaveLength(2);
    expect(input.legs.find((leg) => leg.executionType === 'entry')).toMatchObject({
      side: 'buy',
      quantityMicros: 1_000_000,
      priceMicros: price(5000),
    });
    expect(input.legs.find((leg) => leg.executionType === 'exit')).toMatchObject({
      side: 'sell',
      executionType: 'exit',
      priceMicros: price(5001),
    });
  });

  it('keeps blank costs unknown and previews net P/L as unknown', () => {
    const form = closedLongForm();
    form.commission = '';
    form.fee = '';
    const input = formToInput(form);
    expect(input.commissionMicros).toBeNull();
    expect(input.feeMicros).toBeNull();

    const aggregate = previewAggregate(form, instrument);
    expect(aggregate?.grossPnlMicros).toBe(50_000_000);
    expect(aggregate?.netPnlMicros).toBeNull();
  });

  it('previews a partially closed position and marks the exit as partial', () => {
    const form = closedLongForm();
    form.entries = [
      form.entries[0]!,
      {
        ...form.entries[0]!,
        quantity: '1',
        occurredAtLocal: '2026-12-01T09:31',
      },
    ];
    form.exits[0] = { ...form.exits[0]!, quantity: '1' };

    const input = formToInput(form);
    expect(input.legs.find((leg) => leg.executionType === 'partial_exit')).toBeDefined();
    const aggregate = previewAggregate(form, instrument);
    expect(aggregate?.status).toBe('partially_closed');
    expect(aggregate?.quantityOpenedMicros).toBe(2_000_000);
    expect(aggregate?.quantityClosedMicros).toBe(1_000_000);
  });

  it('preserves unknown, yes, and no as distinct evidence values', () => {
    const form = closedLongForm();
    form.context.absorption = 'yes';
    form.context.damPressure = 'no';

    const input = formToInput(form);
    expect(input.context).toMatchObject({
      absorption: true,
      damPressure: false,
      bigTrades: null,
      domConfirmation: null,
      footprintConfirmation: null,
      priceReaction: null,
    });
  });

  it('omits context and review when nothing was recorded', () => {
    const input = formToInput(closedLongForm());
    expect(input.context).toBeNull();
    expect(input.review).toBeNull();
  });

  it('reports field-level validation errors without saving', () => {
    const form = closedLongForm();
    form.entries[0] = { ...form.entries[0]!, price: '' };

    try {
      formToInput(form);
      throw new Error('Expected validation to fail.');
    } catch (error) {
      expect(error).toBeInstanceOf(TradeFormValidationError);
      expect((error as TradeFormValidationError).fieldErrors['entries.0.price']).toBe(
        'Price is required.',
      );
    }
  });

  it('surfaces aggregate errors in the live preview', () => {
    const form = closedLongForm();
    form.exits[0] = { ...form.exits[0]!, quantity: '2' };
    const aggregate = previewAggregate(form, instrument);
    expect(aggregate?.errors.map((issue) => issue.code)).toContain('OVER_CLOSED');
  });
});

describe('buildTradeFormOptions', () => {
  const defaults = {
    accountId: account.id,
    instrumentId: instrument.id,
    sessionName: 'New York Open',
  };
  const inactiveSetupType: SetupTypeRecord = {
    ...setupType,
    id: '018f0000-0000-7000-8000-000000000102',
    nameEn: 'Archived Setup',
    isSystem: false,
    isActive: false,
  };

  it('keeps active default and user-created setup types for new trades', () => {
    const custom: SetupTypeRecord = {
      ...setupType,
      id: '018f0000-0000-7000-8000-000000000103',
      nameEn: 'Custom Setup',
      isSystem: false,
    };
    const built = buildTradeFormOptions(
      {
        accounts: options.accounts,
        instruments: options.instruments,
        setupTypes: [...options.setupTypes, custom],
        sessions: options.sessions,
        currencies: ['USD'],
      },
      defaults,
    );

    expect(built.setupTypes.map((item) => item.nameEn)).toEqual([
      'Absorption Reversal',
      'Custom Setup',
    ]);
  });

  it('omits inactive setup types from new trades', () => {
    const built = buildTradeFormOptions(
      {
        accounts: options.accounts,
        instruments: options.instruments,
        setupTypes: [...options.setupTypes, inactiveSetupType],
        sessions: options.sessions,
        currencies: ['USD'],
      },
      defaults,
    );

    expect(built.setupTypes.map((item) => item.id)).not.toContain(inactiveSetupType.id);
  });

  it('keeps a referenced inactive setup type available when editing', () => {
    const built = buildTradeFormOptions(
      {
        accounts: options.accounts,
        instruments: options.instruments,
        setupTypes: options.setupTypes,
        sessions: options.sessions,
        currencies: ['USD'],
      },
      defaults,
      [inactiveSetupType],
    );

    expect(built.setupTypes.map((item) => item.id)).toContain(inactiveSetupType.id);
  });
});

