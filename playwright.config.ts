import { defineConfig } from '@playwright/test';

// Uses the locally installed Microsoft Edge (hardware GPU) rather than a downloaded browser.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  outputDir: 'tests/e2e/.results',
  reporter: [['list']],
  use: {
    channel: 'msedge',
    viewport: { width: 1280, height: 720 },
    baseURL: 'http://localhost:5173',
  },
  webServer: {
    command: 'npx vite --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
