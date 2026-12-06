import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Modal } from '@/components/Modal';
import { createPreviewBridge } from '@/services/preview-bridge';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

const SCREEN_IDS = [
  'dashboard',
  'preparation',
  'journal',
  'evidence',
  'psychology',
  'analytics',
  'integration',
  'data',
  'settings',
] as const;

const LANGUAGES = ['en', 'fa'] as const;
const THEMES = ['light', 'dark', 'system'] as const;

describe('release QA language, direction, and theme matrix', () => {
  for (const language of LANGUAGES) {
    for (const theme of THEMES) {
      it(`renders every screen in ${language} / ${theme} without a render error`, async () => {
        installMatchMedia(theme === 'dark');
        const { unmount } = renderApp({ language, theme });

        await screen.findByRole('heading', { level: 1 });
        expect(document.documentElement.lang).toBe(language);
        expect(document.documentElement.dir).toBe(language === 'fa' ? 'rtl' : 'ltr');
        if (theme !== 'system') {
          await waitFor(() => expect(document.documentElement.dataset.theme).toBe(theme));
        }

        for (const id of SCREEN_IDS) {
          const navButton = document.querySelector<HTMLButtonElement>(`[data-screen="${id}"]`);
          expect(navButton).not.toBeNull();
          fireEvent.click(navButton!);
          await waitFor(() => expect(navButton).toHaveAttribute('aria-current', 'page'));
          const heading = await screen.findByRole('heading', { level: 1 });
          expect(heading.textContent?.trim().length).toBeGreaterThan(0);
          expect(document.querySelector('.error-surface')).toBeNull();
        }

        unmount();
      });
    }
  }
});

describe('release QA empty states', () => {
  it('shows explicit empty states instead of blank tables', async () => {
    renderApp({ language: 'en', theme: 'light' });
    await screen.findByRole('heading', { level: 1 });

    const open = async (id: string) => {
      fireEvent.click(document.querySelector<HTMLButtonElement>(`[data-screen="${id}"]`)!);
      await waitFor(() =>
        expect(document.querySelector(`[data-screen="${id}"]`)).toHaveAttribute(
          'aria-current',
          'page',
        ),
      );
    };

    await open('journal');
    expect(await screen.findByText('No trades recorded')).toBeInTheDocument();

    await open('analytics');
    expect(await screen.findByText('No closed positions match these filters')).toBeInTheDocument();

    await open('evidence');
    expect(
      await screen.findByText('No trades are available. Log a trade first.'),
    ).toBeInTheDocument();
  });
});

describe('release QA error, chart, and long-label states', () => {
  async function openScreen(id: string) {
    fireEvent.click(document.querySelector<HTMLButtonElement>(`[data-screen="${id}"]`)!);
    await waitFor(() =>
      expect(document.querySelector(`[data-screen="${id}"]`)).toHaveAttribute(
        'aria-current',
        'page',
      ),
    );
  }

  it('shows a retryable error when preferences cannot load', async () => {
    const bridge = createPreviewBridge();
    bridge.preferences.get = async () => {
      throw new Error('simulated preference read failure');
    };

    renderApp(undefined, bridge);

    expect(await screen.findByText('The workspace could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('renders the equity chart in Persian RTL with demo data', async () => {
    const bridge = createPreviewBridge({ language: 'fa', theme: 'dark' });
    await bridge.trades.seedDemo();
    renderApp({ language: 'fa', theme: 'dark' }, bridge);
    await screen.findByRole('heading', { level: 1 });

    await openScreen('analytics');
    const demoFilter = Array.from(document.querySelectorAll('select')).find((select) =>
      Array.from(select.options).some((option) => option.value === 'include'),
    );
    expect(demoFilter).toBeDefined();
    fireEvent.change(demoFilter!, { target: { value: 'include' } });

    const chart = await waitFor(() => {
      const element = document.querySelector<SVGSVGElement>('.analytics-chart svg[role="img"]');
      if (!element) throw new Error('The equity chart did not render.');
      return element;
    });
    expect(chart.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);
    expect(chart.parentElement).toHaveAttribute('dir', 'ltr');
  });

  it('renders a very long Persian account label without failing', async () => {
    const bridge = createPreviewBridge({ language: 'fa', theme: 'light' });
    const accounts = await bridge.accounts.list();
    const longName =
      'حساب معاملاتی با نام بسیار طولانی برای آزمون چیدمان رابط کاربری و برچسب‌های طولانی '.repeat(
        3,
      );
    accounts[0]!.displayName = longName;

    renderApp({ language: 'fa', theme: 'light' }, bridge);
    await screen.findByRole('heading', { level: 1 });
    await openScreen('preparation');

    await waitFor(() => expect(document.body.textContent).toContain(longName));
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('release QA dialog keyboard behaviour', () => {
  function ModalHarness() {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Open dialog
        </button>
        <Modal
          open={open}
          title="Release dialog"
          onClose={() => setOpen(false)}
          footer={<button type="button">Confirm</button>}
        >
          <label>
            First field
            <input />
          </label>
        </Modal>
      </div>
    );
  }

  it('focuses the first field, traps Tab, closes on Escape, and restores focus', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    trigger.focus();
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog');
    const input = screen.getByLabelText('First field');
    await waitFor(() => expect(input).toHaveFocus());

    const close = screen.getByRole('button', { name: 'Close' });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    confirm.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(trigger).toHaveFocus();
    expect(dialog).not.toBeInTheDocument();
  });
});
