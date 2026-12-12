import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(appRoot, 'dist-electron');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const alias = {
  '@shared': join(appRoot, 'src/shared'),
  '@domain': join(appRoot, 'domain'),
  '@data': join(appRoot, 'data'),
};

await build({
  entryPoints: [join(appRoot, 'electron/main.ts')],
  outfile: join(outDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  external: ['electron', 'better-sqlite3'],
  alias,
  logLevel: 'info',
});

await build({
  entryPoints: [join(appRoot, 'electron/preload.ts')],
  outfile: join(outDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  external: ['electron'],
  alias,
  logLevel: 'info',
});

await build({
  entryPoints: [join(appRoot, 'electron/integration-worker.ts')],
  outfile: join(outDir, 'integration-worker.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  external: ['electron', 'better-sqlite3'],
  alias,
  logLevel: 'info',
});

cpSync(join(appRoot, 'data/migrations'), join(outDir, 'migrations'), { recursive: true });
