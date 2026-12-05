import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createPreviewBridge } from '@/services/preview-bridge';
import { installMatchMedia } from '../helpers/match-media';
import { renderApp } from '../helpers/render-app';

async function openAnalyticsWithDemo() {
  installMatchMedia(false);
  const bridge = createPreviewBridge({ language: 'en', theme: 'light' });
  await bridge.trades.seedDemo();
  const user = userEvent.setup();
  renderApp({ language: 'en', theme: 'light' }, bridge);
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(screen.getByRole('button', { name: /Performance Analytics/ }));
  await screen.findByRole('heading', { level: 1, name: 'Performance Analytics' });
  return { user };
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
