import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = join(process.cwd(), 'docs', 'phase-03', 'ui-review');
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
        lastScreen: 'preparation',
      },
    );

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#plan-p2p3');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);

    const emptyFile = `preparation-empty-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, emptyFile), fullPage: true });
    files.push(emptyFile);

    await page.fill(
      '#plan-p2p3',
      combination.language === 'fa' ? 'P3 بالای محدوده روز قبل' : 'P3 above prior day range',
    );
    await page.selectOption('#plan-condition', 'trend');
    await page.selectOption('#plan-structure', 'balanced');
    await page.locator('.subpanel .btn').first().click();
    const levelInputs = page.locator('.subpanel .level-row input');
    await levelInputs.nth(0).fill('ONH');
    await levelInputs.nth(1).fill('5010');
    await page.selectOption('[data-testid="checklist-state-key_levels"]', 'yes');
    await page.fill(
      '[data-testid="checklist-note-key_levels"]',
      combination.language === 'fa' ? 'سطوح علامت خورد' : 'Levels marked',
    );
    await page.click('.page-actions .btn-primary');
    await page.waitForSelector('.toast-success');

    const filledFile = `preparation-filled-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, filledFile), fullPage: true });
    files.push(filledFile);

    await page.click('[data-screen="dashboard"]');
    await page.waitForSelector('#main-content');
    await page.click('[data-screen="preparation"]');
    await page.waitForSelector('#plan-p2p3');
    const reopenedValue = await page.inputValue('#plan-p2p3');
    if (reopenedValue.trim() === '') throw new Error('Saved plan did not reopen with its values.');
    await page.waitForTimeout(200);
    const reopenedFile = `preparation-reopened-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, reopenedFile), fullPage: true });
    files.push(reopenedFile);

    await page.click('[data-screen="settings"]');
    await page.waitForSelector('#catalog-key');
    await page.waitForTimeout(200);
    const settingsFile = `settings-catalogue-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, settingsFile), fullPage: true });
    files.push(settingsFile);

    await context.close();
  }

  await browser.close();
  await writeFile(
    join(OUT_DIR, 'manifest.json'),
    `${JSON.stringify(
      {
        generatedAtUtc: new Date().toISOString(),
        viewport: { width: 1480, height: 1100 },
        previewUrl: BASE_URL,
        persistence: 'in-memory preview bridge (no localStorage, no SQLite writes)',
        demoData: 'none: all preparation records in these screenshots are entered through the UI',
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
