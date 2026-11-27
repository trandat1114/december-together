/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// GitHub Pages serves under /december-together/; local dev serves at '/'.
export default defineConfig({
  base: process.env.DT_BASE ?? '/',
  build: {
    target: 'es2022',
    sourcemap: true,
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: 'index.html', benchmark: 'benchmark.html' } },
  },
  server: { port: 5173, strictPort: true },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
