/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { staticHost } from './static-host';

/** Set when the website and the API have different addresses, as on GitHub Pages. */
const API_URL = process.env.VITE_API_URL;

export default defineConfig(({ mode }) => ({
  plugins: [react(), API_URL ? staticHost(API_URL) : null],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: loadEnv(mode, '.', 'API_').API_PROXY_TARGET || 'http://127.0.0.1:8000', changeOrigin: false },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) return 'react';
          if (id.includes('@tanstack')) return 'data';
          if (id.includes('@radix-ui') || id.includes('cmdk') || id.includes('sonner')) return 'ui';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    globals: true,
  },
}));
