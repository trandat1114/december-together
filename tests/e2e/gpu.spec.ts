import { expect, test } from '@playwright/test';

test('WebGPU adapter, device and first frame', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  await page.goto('/');
  await page.waitForFunction(() => (window as unknown as { __dt?: unknown }).__dt !== undefined, null, {
    timeout: 30_000,
  });
  const state = await page.evaluate(() => (window as unknown as { __dt: unknown }).__dt);
  console.log('dt state:', JSON.stringify(state));
  await page.screenshot({ path: 'tests/e2e/.results/gpu-first-frame.png' });
  expect(logs.filter((l) => l.startsWith('error')), logs.join('\n')).toEqual([]);
  expect((state as { ready: boolean }).ready).toBe(true);
});
