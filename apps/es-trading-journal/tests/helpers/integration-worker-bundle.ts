import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export interface IntegrationWorkerBundle {
  path: string;
  cleanup(): void;
}

/**
 * Bundles the real worker entry the same way `scripts/build-electron.mjs` does. The output
 * lives under the app root so the external `better-sqlite3` require resolves normally.
 */
export async function buildIntegrationWorkerBundle(): Promise<IntegrationWorkerBundle> {
  const appRoot = process.cwd();
  const directory = mkdtempSync(join(appRoot, '.worker-test-'));
  const path = join(directory, 'integration-worker.cjs');
  // The esbuild CLI runs in its own process: the jsdom test environment breaks the JS API's
  // Uint8Array realm check.
  execFileSync(
    process.execPath,
    [
      join(appRoot, 'node_modules/esbuild/bin/esbuild'),
      join(appRoot, 'electron/integration-worker.ts'),
      '--bundle',
      '--platform=node',
      '--format=cjs',
      '--target=node22',
      '--external:electron',
      '--external:better-sqlite3',
      `--alias:@shared=${join(appRoot, 'src/shared')}`,
      `--alias:@domain=${join(appRoot, 'domain')}`,
      `--alias:@data=${join(appRoot, 'data')}`,
      `--outfile=${path}`,
      '--log-level=silent',
    ],
    { stdio: 'pipe' },
  );
  return {
    path,
    cleanup: () => rmSync(directory, { recursive: true, force: true }),
  };
}
