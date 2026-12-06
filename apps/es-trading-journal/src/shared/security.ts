/**
 * Renderer URL trust rules for IPC. The desktop shell must only accept IPC calls from
 * its own main frame: the packaged `dist/index.html` file or the configured Vite dev
 * server. Any other frame (including subframes and remote content) is rejected.
 */
export interface TrustedRendererOptions {
  readonly appEntryUrl?: string | null;
  readonly devServerUrl?: string | null;
}

function parseUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function withoutFragmentOrQuery(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = '';
  copy.search = '';
  return copy.href;
}

export function isTrustedRendererUrl(
  value: string | null | undefined,
  options: TrustedRendererOptions,
): boolean {
  const parsed = parseUrl(value);
  if (!parsed) return false;
  if (parsed.username !== '' || parsed.password !== '') return false;

  if (parsed.protocol === 'file:') {
    const entry = parseUrl(options.appEntryUrl);
    if (!entry || entry.protocol !== 'file:') return false;
    return withoutFragmentOrQuery(parsed) === withoutFragmentOrQuery(entry);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const devServer = parseUrl(options.devServerUrl);
  if (!devServer) return false;
  return parsed.origin === devServer.origin;
}
