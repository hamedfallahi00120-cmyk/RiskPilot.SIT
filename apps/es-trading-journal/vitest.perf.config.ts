import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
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
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/perf/**/*.test.ts'],
    testTimeout: 300_000,
  },
});
