import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isTrustedRendererUrl } from '@shared/security';

const appRoot = process.cwd();
const appEntryUrl = 'file:///opt/es-trading-journal/dist/index.html';

describe('renderer URL trust', () => {
  it('accepts only the packaged entry file and the configured dev origin', () => {
    const options = { appEntryUrl, devServerUrl: 'http://127.0.0.1:5173' };

    expect(isTrustedRendererUrl(appEntryUrl, options)).toBe(true);
    expect(isTrustedRendererUrl(`${appEntryUrl}?v=1#screen`, options)).toBe(true);
    expect(isTrustedRendererUrl('http://127.0.0.1:5173/', options)).toBe(true);
    expect(isTrustedRendererUrl('http://127.0.0.1:5173/journal', options)).toBe(true);
  });

  it('rejects remote, sibling-file, credentialed, and malformed URLs', () => {
    const options = { appEntryUrl, devServerUrl: 'http://127.0.0.1:5173' };

    expect(isTrustedRendererUrl('https://example.com/', options)).toBe(false);
    expect(isTrustedRendererUrl('http://127.0.0.1:5174/', options)).toBe(false);
    expect(isTrustedRendererUrl('http://localhost:5173/', options)).toBe(false);
    expect(isTrustedRendererUrl('file:///opt/es-trading-journal/dist/other.html', options)).toBe(
      false,
    );
    expect(isTrustedRendererUrl('file:///tmp/index.html', options)).toBe(false);
    expect(isTrustedRendererUrl('http://user:pass@127.0.0.1:5173/', options)).toBe(false);
    expect(isTrustedRendererUrl('javascript:alert(1)', options)).toBe(false);
    expect(isTrustedRendererUrl('data:text/html,hello', options)).toBe(false);
    expect(isTrustedRendererUrl('not a url', options)).toBe(false);
    expect(isTrustedRendererUrl('', options)).toBe(false);
  });

  it('does not trust a file URL when no packaged entry is configured', () => {
    expect(isTrustedRendererUrl(appEntryUrl, {})).toBe(false);
    expect(isTrustedRendererUrl('http://127.0.0.1:5173/', { devServerUrl: null })).toBe(false);
  });
});

describe('IPC and shell security invariants', () => {
  const sourceDirs = ['electron', 'data', 'domain', 'src'];
  const sourceFiles = sourceDirs.flatMap((dir) =>
    readdirSync(join(appRoot, dir), { recursive: true })
      .map((entry) => String(entry))
      .filter((entry) => entry.endsWith('.ts') || entry.endsWith('.tsx'))
      .map((entry) => join(appRoot, dir, entry)),
  );

  it('routes every IPC handler through the trusted sender wrapper', () => {
    const electronDir = join(appRoot, 'electron');
    const files = readdirSync(electronDir).filter((name) => name.endsWith('.ts'));
    const offenders = files.filter((name) => {
      if (name === 'ipc-security.ts') return false;
      const source = readFileSync(join(electronDir, name), 'utf8');
      return source.includes('ipcMain.handle(');
    });
    expect(offenders).toEqual([]);
  });

  it('registers every bridge handler through secureHandle', () => {
    const electronDir = join(appRoot, 'electron');
    // These modules never touch ipcMain: the preload bridge and the integration worker thread.
    const nonIpcModules = new Set([
      'ipc-security.ts',
      'preload.ts',
      'integration-worker.ts',
      'integration-worker-host.ts',
    ]);
    const files = readdirSync(electronDir).filter((name) => name.endsWith('.ts'));
    const offenders = files.filter((name) => {
      if (nonIpcModules.has(name)) return false;
      const source = readFileSync(join(electronDir, name), 'utf8');
      return /ipcMain\s*\./.test(source) || !source.includes('secureHandle(');
    });
    expect(offenders).toEqual([]);

    const wrapper = readFileSync(join(electronDir, 'ipc-security.ts'), 'utf8');
    expect(wrapper).toContain('assertTrustedIpcSender(event)');
  });

  it('does not open network listeners, external apps, or dynamic code paths', () => {
    const forbidden = [
      /createServer\s*\(/,
      /\.listen\s*\(/,
      /shell\.openExternal\s*\(/,
      /\beval\s*\(/,
      /new\s+Function\s*\(/,
      /child_process/,
    ];
    const findings: string[] = [];
    for (const file of sourceFiles) {
      const source = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        if (pattern.test(source)) findings.push(`${file}: ${pattern}`);
      }
    }
    expect(findings).toEqual([]);
  });

  it('keeps a restrictive renderer CSP and denies navigation and webviews', () => {
    const html = readFileSync(join(appRoot, 'index.html'), 'utf8');
    expect(html).toContain("script-src 'self'");
    expect(html).toContain("connect-src 'self'");
    expect(html).not.toContain('5173');
    expect(html).toContain("object-src 'none'");
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain("form-action 'none'");
    expect(html).not.toContain('frame-ancestors');

    const main = readFileSync(join(appRoot, 'electron', 'main.ts'), 'utf8');
    expect(main).toContain('setPermissionCheckHandler');
    expect(main).toContain('will-attach-webview');
    expect(main).toContain("frame-ancestors 'none'");
    expect(main).toContain('webviewTag: false');
    expect(main).toContain('contextIsolation: true');
    expect(main).toContain('nodeIntegration: false');
    expect(main).toContain('sandbox: true');
  });
});
