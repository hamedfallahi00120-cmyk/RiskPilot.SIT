import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = join(process.cwd(), 'docs', 'phase-06', 'ui-review');
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const COMBINATIONS = [
  { name: 'en-light', language: 'en', theme: 'light', colorScheme: 'light' },
  { name: 'en-dark', language: 'en', theme: 'dark', colorScheme: 'dark' },
  { name: 'fa-rtl-light', language: 'fa', theme: 'light', colorScheme: 'light' },
  { name: 'fa-rtl-dark', language: 'fa', theme: 'dark', colorScheme: 'dark' },
];

const LABELS = {
  en: {
    createBackup: 'Create full backup',
    exportJson: 'Export archival JSON',
    chooseImport: 'Choose a JSON export…',
    chooseBackup: 'Choose and validate a backup…',
    stage: 'Stage this backup',
  },
  fa: {
    createBackup: 'ساخت پشتیبان کامل',
    exportJson: 'خروجی JSON آرشیوی',
    chooseImport: 'انتخاب فایل JSON…',
    chooseBackup: 'انتخاب و بررسی فایل پشتیبان…',
    stage: 'آماده‌سازی این پشتیبان',
  },
};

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

async function dismissToast(page) {
  await page
    .waitForSelector('.toast-success', { state: 'detached', timeout: 10000 })
    .catch(() => {});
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
    const labels = LABELS[combination.language];
    const context = await browser.newContext({
      viewport: { width: 1480, height: 1200 },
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
        lastScreen: 'data',
      },
    );

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="create-backup"]');
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({
      content:
        '.topbar, .sidebar { position: static !important; } .toast-stack { display: none !important; }',
    });

    await page.getByRole('button', { name: labels.createBackup }).click();
    await dismissToast(page);
    await page.getByRole('button', { name: labels.exportJson }).click();
    await dismissToast(page);
    await page.getByRole('button', { name: labels.chooseImport }).click();
    await page.waitForSelector('[data-testid="import-preview"]');
    const importFile = `data-management-import-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, importFile), fullPage: true });
    files.push(importFile);

    await page.getByRole('button', { name: labels.chooseBackup }).click();
    await page.waitForSelector('[data-testid="validation-panel"]');
    const validationFile = `data-management-validation-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, validationFile), fullPage: true });
    files.push(validationFile);

    await page.getByRole('button', { name: labels.stage }).click();
    await page.waitForSelector('[data-testid="apply-restore"]');
    await page.waitForTimeout(300);
    const mainFile = `data-management-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, mainFile), fullPage: true });
    files.push(mainFile);

    await context.close();
  }

  await browser.close();
  await writeFile(
    join(OUT_DIR, 'manifest.json'),
    `${JSON.stringify(
      {
        phase: 6,
        generatedAtUtc: new Date().toISOString(),
        viewport: { width: 1480, height: 1200 },
        previewUrl: BASE_URL,
        persistence: 'in-memory preview bridge (no localStorage, no SQLite writes)',
        note: 'The preview bridge simulates backup, validation, staging, export, and import results. Real archive validation and restore are covered by the integration tests.',
        combinations: COMBINATIONS.map((combination) => ({
          ...combination,
          direction: combination.language === 'fa' ? 'rtl' : 'ltr',
        })),
        screens: {
          'data-management':
            'Data Management with export cards, backup history, validation report, staged restore, import preview, and version information.',
          'data-management-validation':
            'Validation report for a simulated backup with compatibility, schema, evidence count, and no issues.',
          'data-management-import':
            'Import preview with table-level new/duplicate/conflict/incomplete/invalid counts.',
        },
        files,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`Captured ${files.length} Phase 6 screenshots in ${OUT_DIR}`);
} finally {
  await stopServer();
}
