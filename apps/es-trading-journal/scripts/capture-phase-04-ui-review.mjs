import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = join(process.cwd(), 'docs', 'phase-04', 'ui-review');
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

async function logClosedTrade(page) {
  await page.click('[data-screen="journal"]');
  await page.waitForSelector('[data-testid="log-trade"]');
  await page.click('[data-testid="log-trade"]');
  await page.waitForSelector('#trade-stop');
  await page.fill('input[id="entries.0-price"]', '5000');
  await page.fill('#trade-stop', '4998');
  await page.click('.advanced-block summary');
  await page.fill('#trade-thesis', 'Buyers defended value at the daily VWAP.');
  await page.fill('#trade-invalidation', 'Acceptance below the VWAP low.');
  await page.fill('#trade-commission', '2.5');
  await page.fill('#trade-fee', '0');
  await page.locator('.fill-list-head .btn').nth(1).click();
  await page.waitForSelector('input[id="exits.0-price"]');
  await page.fill('input[id="exits.0-price"]', '5001');
  await page.click('.modal-actions .btn-primary');
  await page.waitForSelector('.trade-detail');
}

async function recordReview(page) {
  await page.click('[data-testid="edit-review"]');
  await page.waitForSelector('#review-execution-score');
  await page.fill('#review-execution-score', '8');
  await page.selectOption('#review-rule-adherence', 'followed');
  await page.fill('#review-decisive-evidence', 'Absorption at the daily VWAP');
  await page.fill('#review-what-happened', 'Price held the level and expanded');
  await page.fill('#review-lesson-learned', 'Wait for the second test before sizing up');
  await page.click('.modal-actions .btn-primary');
  await page.waitForSelector('#review-execution-score', { state: 'detached' });
}

async function recordPsychology(page) {
  await page.click('[data-screen="psychology"]');
  await page.waitForSelector('#psychology-state');
  await page.selectOption('#psychology-state', 'calm_focused');
  await page.fill('#psychology-confidence', '7');
  await page.fill('#psychology-patience', '8');
  await page.fill('#psychology-pressure', '4');
  await page.fill('#psychology-focus', '9');
  await page.check('input[name="flag-fomo"][value="no"]');
  await page.check('input[name="flag-hesitation"][value="yes"]');
  await page.fill('#psychology-thoughts', 'Waited for the second test.');
  await page.locator('.form-actions .btn-primary').click();
  await page.waitForSelector('.toast-success');
}

async function attachEvidence(page) {
  await page.click('[data-screen="evidence"]');
  await page.waitForSelector('[data-testid="attach-evidence"]');
  await page.selectOption('#evidence-type', 'footprint_entry');
  await page.fill('#evidence-notes', 'Absorption and delta at the level');
  await page.click('[data-testid="attach-evidence"]');
  await page.waitForSelector('.evidence-card');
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
        lastScreen: 'journal',
      },
    );

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-screen="journal"]');
    await page.evaluate(() => document.fonts.ready);
    await logClosedTrade(page);

    await recordReview(page);
    await page.waitForTimeout(6000);
    const detailFile = `trade-review-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, detailFile), fullPage: true });
    files.push(detailFile);

    await page.click('[data-testid="edit-review"]');
    await page.waitForSelector('#review-execution-score');
    const dialogFile = `review-dialog-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, dialogFile), fullPage: true });
    files.push(dialogFile);
    await page.click('.modal-actions .btn:not(.btn-primary)');
    await page.waitForSelector('#review-execution-score', { state: 'detached' });

    await recordPsychology(page);
    await page.waitForTimeout(6000);
    const psychologyFile = `psychology-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, psychologyFile), fullPage: true });
    files.push(psychologyFile);

    await attachEvidence(page);
    await page.waitForTimeout(6000);
    const evidenceFile = `evidence-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, evidenceFile), fullPage: true });
    files.push(evidenceFile);

    await page.click('[data-testid="preview-evidence"]');
    await page.waitForSelector('.evidence-preview-image');
    const previewFile = `evidence-preview-${combination.name}.png`;
    await page.screenshot({ path: join(OUT_DIR, previewFile), fullPage: true });
    files.push(previewFile);

    await context.close();
  }

  await browser.close();
  await writeFile(
    join(OUT_DIR, 'manifest.json'),
    `${JSON.stringify(
      {
        phase: 4,
        generatedAtUtc: new Date().toISOString(),
        viewport: { width: 1480, height: 1100 },
        previewUrl: BASE_URL,
        persistence: 'in-memory preview bridge (no localStorage, no SQLite writes)',
        demoData:
          'none: the trade, review, psychology check-in, and evidence are entered through the UI',
        combinations: COMBINATIONS.map((combination) => ({
          ...combination,
          direction: combination.language === 'fa' ? 'rtl' : 'ltr',
        })),
        screens: {
          'trade-review': 'Journal trade detail after saving a post-trade review.',
          'review-dialog':
            'Post-trade review dialog with process class and financial outcome separated.',
          psychology:
            'Psychology check-in for the before-entry phase with tri-state behaviour flags.',
          evidence: 'Managed evidence list for the trade with metadata and integrity state.',
          'evidence-preview': 'Evidence preview modal.',
        },
        files,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  console.log(`Captured ${files.length} Phase 4 screenshots in ${OUT_DIR}`);
} finally {
  stopServer();
}
