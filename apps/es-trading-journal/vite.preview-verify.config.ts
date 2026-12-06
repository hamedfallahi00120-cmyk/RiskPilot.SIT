import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.ts';

export default mergeConfig(
  base,
  defineConfig({
    server: {
      host: '0.0.0.0',
      port: 12000,
      strictPort: true,
      allowedHosts: ['work-1-gydvkimglkaxrwwr.prod-runtime.all-hands.dev'],
    },
  }),
);
