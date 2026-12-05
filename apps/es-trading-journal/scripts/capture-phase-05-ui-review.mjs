import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = join(process.cwd(), 'docs', 'phase-05', 'ui-review');
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const COMBINATIONS = [
  { name: 'en-light', language: 'en', theme: 'light', colorScheme: 'light' },
  { name: 'en-dark', language: 'en', theme: 'dark', colorScheme: 'dark' },
  { name: 'fa-rtl-light', language: 'fa', theme: 'light', colorScheme: 'light' },
  { name: 'fa-rtl-dark', language: 'fa', theme: 'dark', colorScheme: 'dark' },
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

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const server = spawn(npmCommand, ['run', 'preview', '--', '--host', '127.0.0.1'], {
  stdio: 'ignore',
  detached: process.platform !== 'win32',
});

async function stopServer() {
  if (!server.pid) return;
  try {
    if (process.platform === 'win32') process.kill(server.pid);
    else process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

async function logClosedTrade(page) {
  await page.click('[data-screen="journal"]');
  await page.waitForSelector('[data-testid="log-trade"]');
  await page.click('[data-testid="log-trade"]');
  await page.waitForSelector('#trade-stop');
  await page.fill('input[id="entries.0-price"]', '5000');
  await page.fill('#trade-stop', '4998');
  await page.fill('#trade-commission', '2.5');
  await page.fill('#trade-fee', '0');
  await page.locator('.fill-list-head .btn').nth(1).click();
  await page.waitForSelector('input[id="exits.0-price"]');
  await page.fill('input[id="exits.0-price"]', '5001');
  await page.click('.modal-actions .btn-primary');
  await page.waitForSelector('.trade-detail');
}

try {
  await mkdir(OUT_DIR, { recursive: true });
  await waitForServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--no-sandbox'],
  });
  const files = [];

  for (const combination of COMBINATIONS) {
    const context = await browser.newContext({
      viewport: { width: 1480, height: 1100 },
      deviceScaleFactor: 1,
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
        lastScreen: 'settings',
      },
    );

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="seed-demo"]');
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({
      content: '.topbar, .sidebar { position: static !important; }',
    });

    await logClosedTrade(page);
    await page
      .waitForSelector('.toast-success', { state: 'detached', timeout: 10000 })
      .catch(() => {});
    await page.click('[data-screen="dashboard"]');
    await page.waitForSelector('#dashboard-futures');
    await page.waitForFunction(() => document.body.innerText.includes('47.50'));
    const dashboardFile = `dashboard-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, dashboardFile), fullPage: true });
    files.push(dashboardFile);

    await page.click('[data-screen="settings"]');
    await page.waitForSelector('[data-testid="seed-demo"]');
    await page.click('[data-testid="seed-demo"]');
    await page
      .waitForSelector('.toast-success', { state: 'detached', timeout: 10000 })
      .catch(() => {});

    await page.click('[data-screen="analytics"]');
    await page.waitForSelector('.empty-state, .analytics-dataset');
    if (combination.name === 'en-light') {
      await page.screenshot({
        path: join(OUT_DIR, 'analytics-empty-en-light.png'),
        fullPage: true,
      });
      files.push('analytics-empty-en-light.png');
    }

    const demoLabel = combination.language === 'fa' ? 'داده نمایشی' : 'Demo data';
    await page.getByLabel(demoLabel).selectOption('only');
    await page.waitForSelector('.analytics-dataset');
    await page.waitForTimeout(400);
    const file = `analytics-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, file), fullPage: true });
    files.push(file);

    await page.locator('details.analytics-details summary').last().click();
    await page.waitForTimeout(200);
    const definitionsFile = `analytics-definitions-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, definitionsFile), fullPage: true });
    files.push(definitionsFile);

    await context.close();
  }

  await browser.close();
  await writeFile(
    join(OUT_DIR, 'manifest.json'),
    `${JSON.stringify(
      {
        phase: 5,
        generatedAtUtc: new Date().toISOString(),
        viewport: { width: 1480, height: 1100 },
        previewUrl: BASE_URL,
        persistence: 'in-memory preview bridge (no localStorage, no SQLite writes)',
        demoData:
          'Dashboard uses one real closed trade; analytics screens use synthetic demo records filtered to Demo only',
        combinations: COMBINATIONS.map((combination) => ({
          ...combination,
          direction: combination.language === 'fa' ? 'rtl' : 'ltr',
        })),
        screens: {
          dashboard:
            'Dashboard summary for one real closed trade. Demo records are excluded by default.',
          'analytics-empty': 'Analytics empty state with demo data excluded by default.',
          analytics:
            'Performance Analytics with demo-only data, metric cards, N/coverage, equity curve, breakdowns, quality matrix, psychology, and trace.',
          'analytics-definitions':
            'Expanded metric definitions table with formula, unit, required fields, counting unit, and missing-data treatment.',
        },
        files,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`Captured ${files.length} Phase 5 screenshots in ${OUT_DIR}`);
} finally {
  await stopServer();
}
