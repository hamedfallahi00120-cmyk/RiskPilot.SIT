import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import type { EsJournalBridge } from '@shared/ipc';
import type { TradeInputPayload } from '@shared/trade-schemas';
import type { TradeLegInput } from '@shared/trade-types';
import { installMatchMedia } from '../helpers/match-media';
import { renderApp } from '../helpers/render-app';

const price = (dollars: number) => Math.round(dollars * 1_000_000);
const qty = (units: number) => Math.round(units * 1_000_000);

async function openAnalyticsWithDemo() {
  installMatchMedia(false);
  const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
  await bridge.trades.seedDemo();
  const user = userEvent.setup();
  renderApp({ language: 'en', theme: 'light' }, bridge);
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: /Performance Analytics/ }));
  await screen.findByRole('heading', { level: 1, name: 'Performance Analytics' });
  return { user, bridge };
}

async function openAnalytics(bridge: EsJournalBridge) {
  installMatchMedia(false);
  const user = userEvent.setup();
  renderApp({ language: 'en', theme: 'light' }, bridge);
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: /Performance Analytics/ }));
  await screen.findByRole('heading', { level: 1, name: 'Performance Analytics' });
  return user;
}

function leg(
  side: 'buy' | 'sell',
  units: number,
  dollars: number,
  minute: number,
  executionType: TradeLegInput['executionType'] = 'entry',
): TradeLegInput {
  return {
    executionType,
    side,
    quantityMicros: qty(units),
    priceMicros: price(dollars),
    occurredAtUtc: `2026-12-01T14:${String(minute).padStart(2, '0')}:00.000Z`,
    commissionMicros: null,
    feeMicros: null,
    externalOrderId: null,
    externalDealId: null,
    notes: null,
  };
}

async function seedEsTrade(bridge: EsJournalBridge, accountId: string) {
  const { options } = await bridge.trades.options();
  const instrument = options.instruments.find((item) => item.symbol === 'ES');
  const setup = options.setupTypes[0];
  if (!instrument || !setup) throw new Error('Preview ES fixture is missing.');
  const payload: TradeInputPayload = {
    tradingDate: '2026-12-01',
    sessionName: options.sessions[0]?.name ?? 'New York Open',
    accountId,
    instrumentId: instrument.id,
    side: 'long',
    setupTypeId: setup.id,
    entryLocation: 'Daily VWAP',
    contextQuality: 'high',
    marketCondition: 'Trend',
    thesisText: null,
    invalidationText: null,
    initialStopPriceMicros: price(4998),
    plannedEntryPriceMicros: null,
    plannedStopPriceMicros: null,
    externalPositionId: null,
    commissionMicros: 2_500_000,
    feeMicros: 0,
    swapMicros: null,
    legs: [leg('buy', 1, 5000, 10), leg('sell', 1, 5001, 20, 'exit')],
    context: {
      absorption: true,
      damPressure: false,
      bigTrades: false,
      domConfirmation: false,
      footprintConfirmation: false,
      priceReaction: false,
      volumeProfileContext: null,
      vwapContext: null,
      auctionContext: null,
      notes: null,
    },
    review: {
      executionScore: 8,
      ruleAdherence: 'followed',
      setupQualityScore: null,
      contextAccuracyScore: null,
      exitReason: null,
      decisiveEvidence: null,
      whatHappened: null,
      lessonLearned: null,
      reviewNotes: null,
      whatWentWell: null,
      whatToImprove: null,
    },
  };
  await bridge.trades.create(payload);
}

async function createAccount(
  bridge: EsJournalBridge,
  accountAlias: string,
  baseCurrency: string,
  startingBalanceMicros = 5_000_000_000,
) {
  return bridge.accounts.create({
    displayName: accountAlias,
    accountAlias,
    baseCurrency,
    startingBalanceMicros,
  });
}

function metricCard(label: string): HTMLElement {
  const labelElement = screen
    .getAllByText(label)
    .find((element) => element.closest('.metric-card'));
  expect(labelElement).toBeDefined();
  return labelElement!.closest('.metric-card') as HTMLElement;
}

async function logClosedLong(user: ReturnType<typeof userEvent.setup>) {
  await user.click(document.querySelector('[data-screen="journal"]') as HTMLElement);
  await screen.findByRole('heading', { level: 1, name: 'Trade Journal' });
  const logButton = await screen.findByRole('button', { name: /Log trade/ });
  await waitFor(() => expect(logButton).not.toBeDisabled());
  await user.click(logButton);

  const dialog = await screen.findByRole('dialog');
  const price = within(dialog).getByLabelText('Price');
  await user.clear(price);
  await user.type(price, '5000');
  await user.clear(within(dialog).getByLabelText('Initial stop'));
  await user.type(within(dialog).getByLabelText('Initial stop'), '4998');
  await user.clear(within(dialog).getByLabelText('Commission'));
  await user.type(within(dialog).getByLabelText('Commission'), '2.5');
  await user.clear(within(dialog).getByLabelText('Fees'));
  await user.type(within(dialog).getByLabelText('Fees'), '0');

  await user.click(within(dialog).getByRole('button', { name: /Add exit/ }));
  await user.type(within(dialog).getAllByLabelText('Price')[1]!, '5001');
  await user.click(within(dialog).getByRole('button', { name: 'Save trade' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('performance analytics UI', () => {
  it('summarizes real closed positions on the dashboard and keeps demo records out', async () => {
    installMatchMedia(false);
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    await bridge.trades.seedDemo();
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' }, bridge);
    await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
    await logClosedLong(user);

    await user.click(document.querySelector('[data-screen="dashboard"]') as HTMLElement);
    await screen.findByRole('heading', { level: 2, name: 'Futures' });

    const netCard = metricCard('Net P/L');
    expect(within(netCard).getByText('$47.50')).toBeInTheDocument();
    expect(within(netCard).getByText('N 1 / 1 · coverage 100%')).toBeInTheDocument();
    expect(screen.queryByText('$140.00')).not.toBeInTheDocument();

    const recent = screen.getByRole('table');
    expect(within(recent).getByText('ES')).toBeInTheDocument();
    expect(within(recent).getByText('$47.50')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Demo data'), 'only');
    await waitFor(() =>
      expect(within(metricCard('Net P/L')).getByText('$140.00')).toBeInTheDocument(),
    );
    expect(within(metricCard('Net P/L')).getByText('N 3 / 3 · coverage 100%')).toBeInTheDocument();
  });

  it('excludes demo records by default and renders metrics with N and coverage', async () => {
    const { user } = await openAnalyticsWithDemo();

    expect(await screen.findByText('No closed positions match these filters')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Demo data'), 'only');
    await screen.findByRole('heading', { level: 2, name: 'Futures' });

    expect(
      screen.getAllByText(
        'Demo records are included in this view. They are synthetic and labelled.',
      ).length,
    ).toBeGreaterThan(0);

    const netCard = metricCard('Net P/L');
    expect(within(netCard).getByText('$140.00')).toBeInTheDocument();
    expect(within(netCard).getByText('N 3 / 3 · coverage 100%')).toBeInTheDocument();
    expect(within(netCard).getByText('Small sample')).toBeInTheDocument();

    const averageWinCard = metricCard('Average win');
    expect(within(averageWinCard).getByText('N 2 / 3 · coverage 67%')).toBeInTheDocument();
    expect(within(averageWinCard).getByText('Incomplete coverage')).toBeInTheDocument();
  });

  it('keeps single-account analytics unchanged and labels the selected account', async () => {
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const [manual] = await bridge.accounts.list();
    await bridge.accounts.update(manual!.id, {
      displayName: manual!.displayName,
      accountAlias: manual!.accountAlias,
      baseCurrency: manual!.baseCurrency,
      startingBalanceMicros: 10_000_000_000,
    });
    await seedEsTrade(bridge, manual!.id);
    const user = await openAnalytics(bridge);

    await user.selectOptions(
      screen.getByLabelText('Account'),
      await screen.findByRole('option', { name: 'preview-manual' }),
    );
    expect(
      await screen.findByText('Single-account report for preview-manual.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('analytics-account-coverage')).toBeNull();
    const card = metricCard('Maximum drawdown %');
    expect(within(card).queryByText('n/a')).toBeNull();
  });

  it('allows all-account percentages when a combined starting equity is configured', async () => {
    const bridge = createPreviewBridge(
      { language: 'en', theme: 'light' },
      { combinedStartingEquity: { amountMicros: 20_000_000_000, currency: 'USD' } },
    );
    const [manual] = await bridge.accounts.list();
    await createAccount(bridge, 'second-usd', 'USD');
    await seedEsTrade(bridge, manual!.id);
    await openAnalytics(bridge);

    expect(await screen.findByText('2 included of 2 in scope')).toBeInTheDocument();
    expect(screen.queryByText('Drawdown % blocked')).toBeNull();
    const card = metricCard('Maximum drawdown %');
    expect(within(card).queryByText('n/a')).toBeNull();
  });

  it('blocks all-account percentages without a combined starting equity', async () => {
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const [manual] = await bridge.accounts.list();
    await createAccount(bridge, 'second-usd', 'USD');
    await seedEsTrade(bridge, manual!.id);
    await openAnalytics(bridge);

    expect(await screen.findByText('2 included of 2 in scope')).toBeInTheDocument();
    expect(screen.getByText('Drawdown % blocked')).toBeInTheDocument();
    expect(
      screen.getByText(/Percentage drawdown is blocked because more than one account is in scope/),
    ).toBeInTheDocument();
    const card = metricCard('Maximum drawdown %');
    expect(within(card).getByText('n/a')).toBeInTheDocument();
  });

  it('blocks mixed-currency money metrics and does not infer a starting equity', async () => {
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
    const [manual] = await bridge.accounts.list();
    const eur = await createAccount(bridge, 'second-eur', 'EUR');
    await seedEsTrade(bridge, manual!.id);
    await seedEsTrade(bridge, eur.id);
    await openAnalytics(bridge);

    expect(await screen.findByText('2 included of 2 in scope')).toBeInTheDocument();
    expect(screen.getByText(/Multiple currencies are present in this dataset/)).toBeInTheDocument();
    expect(screen.getByText('Drawdown % blocked')).toBeInTheDocument();
    expect(within(metricCard('Net P/L')).getByText('n/a')).toBeInTheDocument();
  });

  it('discloses an unavailable account instead of treating it as empty', async () => {
    const unavailableAccounts: Record<
      string,
      { code: 'ACCOUNT_DATABASE_UNAVAILABLE'; message: string }
    > = {};
    const bridge = createPreviewBridge({ language: 'en', theme: 'light' }, { unavailableAccounts });
    const [manual] = await bridge.accounts.list();
    const second = await createAccount(bridge, 'second-usd', 'USD');
    unavailableAccounts[second.id] = {
      code: 'ACCOUNT_DATABASE_UNAVAILABLE',
      message: 'The account database is unavailable.',
    };
    await seedEsTrade(bridge, manual!.id);
    await openAnalytics(bridge);

    expect(await screen.findByText('1 included of 2 in scope')).toBeInTheDocument();
    const table = screen.getByTestId('analytics-account-coverage');
    const row = within(table).getByText('second-usd').closest('tr');
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText('Excluded')).toBeInTheDocument();
    expect(
      within(row as HTMLElement).getByText('The account database is unavailable.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Drawdown % blocked')).toBeInTheDocument();
  });

  it('shows formula documentation and traceable full position IDs', async () => {
    const { user } = await openAnalyticsWithDemo();
    await user.selectOptions(screen.getByLabelText('Demo data'), 'only');
    await screen.findByRole('heading', { level: 2, name: 'Futures' });

    await user.click(screen.getByText('Metric definitions'));
    const definitions = screen.getByText('Metric definitions').closest('details');
    expect(definitions).not.toBeNull();
    expect(within(definitions as HTMLElement).getByText('Profit factor')).toBeInTheDocument();
    expect(
      within(definitions as HTMLElement).getByText('net_profit ÷ net_loss'),
    ).toBeInTheDocument();

    await user.click(screen.getByText('Source records'));
    const trace = screen.getByText('Source records').closest('details');
    expect(trace).not.toBeNull();
    expect(within(trace as HTMLElement).getByText('Showing 3 of 3 positions.')).toBeInTheDocument();

    const rows = within(trace as HTMLElement).getAllByRole('row');
    expect(rows).toHaveLength(4);
    const positionId = within(rows[1]!).getAllByRole('cell')[0]?.textContent ?? '';
    expect(positionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});
