import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../helpers/render-app';
import { installMatchMedia } from '../helpers/match-media';

async function openPsychology(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'Welcome to your trading analysis workspace' });
  await user.click(document.querySelector<HTMLButtonElement>('[data-screen="psychology"]')!);
}

describe('Psychology screen empty state', () => {
  it('explains that a trade must be recorded before a check-in can be entered', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openPsychology(user);

    await screen.findByRole('heading', { level: 1, name: 'Psychology & Discipline' });
    expect(await screen.findByText('No trades are available yet.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Psychology information is entered per trade. Record a trade in the Trade Journal first, then return here to add its check-in.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Add a short observation now. It can be edited or cleared later.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('psychology-trade-select')).not.toBeInTheDocument();
  });

  it('keeps the Log trade button and navigates to the Trade Journal', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'en', theme: 'light' });
    await openPsychology(user);

    const logTrade = await screen.findByRole('button', { name: 'Log trade' });
    await user.click(logTrade);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Trade Journal' }),
    ).toBeInTheDocument();
  });

  it('renders the corrected empty state in Persian RTL', async () => {
    installMatchMedia(false);
    const user = userEvent.setup();
    renderApp({ language: 'fa', theme: 'light' });
    await screen.findByRole('heading', { name: 'به فضای تحلیل معاملات خوش آمدید' });
    await user.click(document.querySelector<HTMLButtonElement>('[data-screen="psychology"]')!);

    await screen.findByRole('heading', { level: 1, name: 'روان‌شناسی و انضباط' });
    expect(document.documentElement.dir).toBe('rtl');
    expect(await screen.findByText('هنوز معامله‌ای موجود نیست.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'اطلاعات روان‌شناسی برای هر معامله جداگانه ثبت می‌شود. ابتدا معامله را در ژورنال معاملات ثبت کنید، سپس برای افزودن بررسی آن به اینجا بازگردید.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('همین حالا یک مشاهده کوتاه اضافه کنید. بعداً قابل ویرایش یا پاک کردن است.'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ثبت معامله' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'ژورنال معاملات' }),
    ).toBeInTheDocument();
  });
});
