import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = join(process.cwd(), 'docs', 'phase-08');
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SCREENS = [
  'dashboard',
  'preparation',
  'journal',
  'evidence',
  'psychology',
  'analytics',
  'integration',
  'data',
  'settings',
];
const COMBINATIONS = [
  { name: 'en-light', language: 'en', theme: 'light', colorScheme: 'light' },
  { name: 'en-dark', language: 'en', theme: 'dark', colorScheme: 'dark' },
  { name: 'fa-light', language: 'fa', theme: 'light', colorScheme: 'light' },
  { name: 'fa-dark', language: 'fa', theme: 'dark', colorScheme: 'dark' },
];

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(BASE_URL);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Preview server did not start at ${BASE_URL}`);
}

const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1'], {
  stdio: 'ignore',
  detached: process.platform !== 'win32',
});

function stopServer() {
  if (!server.pid) return;
  try {
    if (process.platform === 'win32') process.kill(server.pid);
    else process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
}

let browser;
try {
  await mkdir(OUT_DIR, { recursive: true });
  await waitForServer();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });

  const results = [];
  for (const combination of COMBINATIONS) {
    const context = await browser.newContext({
      viewport: { width: 1024, height: 700 },
      colorScheme: combination.colorScheme,
      locale: combination.language === 'fa' ? 'fa-IR' : 'en-US',
    });
    const page = await context.newPage();
    await page.addInitScript(
      (preferences) => {
        window.__ES_JOURNAL_PREVIEW_PREFS__ = preferences;
      },
      {
        language: combination.language,
        theme: combination.theme,
        timezone: 'UTC',
        calendar: combination.language === 'fa' ? 'jalali' : 'gregorian',
        baseCurrency: 'USD',
        defaultInstrumentId: '',
        defaultSession: '',
        lastScreen: 'dashboard',
      },
    );

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#main-content');
    await page.evaluate(() => document.fonts.ready);

    for (const screen of SCREENS) {
      await page.click(`[data-screen="${screen}"]`);
      await page.waitForSelector(`[data-screen="${screen}"][aria-current="page"]`);
      await page.waitForTimeout(100);
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        dir: document.documentElement.dir,
        lang: document.documentElement.lang,
      }));
      results.push({
        combination: combination.name,
        screen,
        ...metrics,
        overflow: metrics.scrollWidth > metrics.innerWidth + 1,
      });
    }
    await context.close();
  }

  const failures = results.filter(
    (result) =>
      result.overflow ||
      result.dir !== (result.combination.startsWith('fa') ? 'rtl' : 'ltr') ||
      result.lang !== (result.combination.startsWith('fa') ? 'fa' : 'en'),
  );
  const payload = {
    measuredAtUtc: new Date().toISOString(),
    viewport: { width: 1024, height: 700 },
    checks: results.length,
    failures: failures.length,
    results,
  };
  await writeFile(
    join(OUT_DIR, 'narrow-window-results.json'),
    `${JSON.stringify(payload, null, 2)}\n`,
  );
  console.log(`UI_RELEASE_RESULTS ${JSON.stringify({ checks: results.length, failures })}`);
  if (failures.length > 0) process.exitCode = 1;
} finally {
  await browser?.close();
  stopServer();
}
