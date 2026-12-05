import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = join(process.cwd(), 'docs', 'phase-02', 'ui-review');
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const COMBINATIONS = [
  { name: 'en-light', language: 'en', theme: 'light', colorScheme: 'light' },
  { name: 'en-dark', language: 'en', theme: 'dark', colorScheme: 'dark' },
  { name: 'fa-rtl-light', language: 'fa', theme: 'light', colorScheme: 'light' },
  { name: 'fa-rtl-dark', language: 'fa', theme: 'dark', colorScheme: 'dark' },
  { name: 'system-light', language: 'en', theme: 'system', colorScheme: 'light' },
  { name: 'system-dark', language: 'en', theme: 'system', colorScheme: 'dark' },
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
  stdio: 'inherit',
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
      viewport: { width: 1480, height: 980 },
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
        lastScreen: 'dashboard',
      },
    );

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#main-content');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);

    const dashboardFile = `dashboard-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, dashboardFile), fullPage: true });
    files.push(dashboardFile);

    await page.click('[data-screen="settings"]');
    await page.waitForSelector('[data-screen="settings"][aria-current="page"]');
    await page.waitForTimeout(250);
    const settingsFile = `settings-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, settingsFile), fullPage: true });
    files.push(settingsFile);

    await page.click('[data-screen="journal"]');
    await page.waitForSelector('[data-testid="trade-table"]');
    await page.waitForTimeout(200);
    const journalEmptyFile = `journal-empty-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, journalEmptyFile), fullPage: true });
    files.push(journalEmptyFile);

    await page.click('[data-screen="settings"]');
    await page.waitForSelector('[data-testid="seed-demo"]:not([disabled])');
    await page.click('[data-testid="seed-demo"]');
    await page.waitForTimeout(250);

    await page.click('[data-screen="journal"]');
    await page.waitForSelector('[data-testid="show-demo"]');
    await page.click('[data-testid="show-demo"]');
    await page.waitForSelector('[data-testid="view-trade"]');
    await page.waitForTimeout(200);
    const journalDemoFile = `journal-demo-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, journalDemoFile), fullPage: true });
    files.push(journalDemoFile);

    await page.click('[data-testid="view-trade"]');
    await page.waitForSelector('[data-testid="trade-detail"]');
    await page.waitForTimeout(150);
    const detailFile = `trade-detail-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, detailFile), fullPage: true });
    files.push(detailFile);

    await page.click('[data-testid="log-trade"]');
    await page.waitForSelector('#trade-date');
    await page.waitForTimeout(150);
    const formFile = `trade-form-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, formFile), fullPage: true });
    files.push(formFile);
    await page.click('.modal-close');

    await context.close();
  }

  await browser.close();
  await writeFile(
    join(OUT_DIR, 'manifest.json'),
    `${JSON.stringify(
      {
        generatedAtUtc: new Date().toISOString(),
        viewport: { width: 1480, height: 980 },
        previewUrl: BASE_URL,
        persistence: 'in-memory preview bridge (no localStorage, no SQLite writes)',
        demoData: 'synthetic demo records seeded through the preview UI and clearly labelled',
        combinations: COMBINATIONS,
        files,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`Captured ${files.length} screenshots in ${OUT_DIR}`);
} finally {
  stopServer();
}
