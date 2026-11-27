import { defineConfig } from '@playwright/test';

// Each git worktree uses its own port (DT_PORT) so parallel agents never test each other's dev server.
const port = Number(process.env.DT_PORT ?? 5173);

// Uses the locally installed Microsoft Edge (hardware GPU) rather than a downloaded browser.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  outputDir: 'tests/e2e/.results',
  reporter: [['list']],
  use: {
    channel: 'msedge',
    viewport: { width: 1280, height: 720 },
    baseURL: `http://localhost:${port}`,
  },
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
