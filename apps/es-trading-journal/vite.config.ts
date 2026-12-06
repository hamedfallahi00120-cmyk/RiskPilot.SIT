import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// React Fast Refresh injects an inline preamble during development. Keep the packaged
// renderer on `script-src 'self'` and relax only the dev-server HTML.
function allowDevInlineScripts(): Plugin {
  return {
    name: 'allow-dev-inline-scripts',
    apply: 'serve',
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace(
          "connect-src 'self'",
          "connect-src 'self' ws://127.0.0.1:5173 http://127.0.0.1:5173",
        );
    },
  };
}

export default defineConfig({
  plugins: [react(), allowDevInlineScripts()],
  base: './',
  resolve: {
    alias: [
      {
        find: '@shared',
        replacement: fileURLToPath(new URL('./src/shared', import.meta.url)),
      },
      { find: '@domain', replacement: fileURLToPath(new URL('./domain', import.meta.url)) },
      { find: '@data', replacement: fileURLToPath(new URL('./data', import.meta.url)) },
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
    ],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
