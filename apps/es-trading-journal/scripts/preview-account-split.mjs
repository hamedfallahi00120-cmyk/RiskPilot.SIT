#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const input = process.argv[2];
if (!input) {
  console.error('Usage: npm run preview:split -- <path-to-journal.db>');
  process.exit(2);
}

// Keep the temporary bundle inside the project so Node resolves better-sqlite3.
const outDir = mkdtempSync(join(process.cwd(), 'node_modules', '.es-split-preview-'));
try {
  const outfile = join(outDir, 'preview.mjs');
  await build({
    entryPoints: [resolve('data/services/account-split-preview.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile,
    external: ['better-sqlite3'],
    logLevel: 'silent',
  });
  const module = await import(pathToFileURL(outfile).href);
  const report = module.buildAccountSplitPreview({ filename: resolve(input) });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
