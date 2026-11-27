import { defineConfig } from '@playwright/test';

// Each git worktree uses its own port (DT_PORT) so parallel agents never test each other's dev server.
const port = Number(process.env.DT_PORT ?? 5173);

// Uses the locally installed Microsoft Edge (hardware GPU) rather than a downloaded browser.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  outputDir: 'tests/e2e/.results',
  reporter: [['list']],
  // GPU-heavy specs share one adapter; more parallel browsers made the benchmark smoke test flaky
  workers: 3,
  use: {
    channel: 'msedge',
    viewport: { width: 1280, height: 720 },
    baseURL: `http://localhost:${port}`,
  },
  webServer: {
    // --bypass-lock: tests may run while the owner keeps `npm run dev` open on 5173
    command: `npx vite --port ${port} --strictPort --bypass-lock`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
