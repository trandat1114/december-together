import { expect, test } from '@playwright/test';

interface Bridge {
  ready: boolean;
  error?: string;
  frame?: number;
  stats?: Record<string, number>;
  adapter?: Record<string, unknown>;
}

test('Golden Scene renders frames on a real WebGPU adapter without validation errors', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  await page.goto('/');
  await page.waitForFunction(() => {
    const b = (window as unknown as { __dt?: Bridge }).__dt;
    return !!b && (b.error !== undefined || (b.frame ?? 0) > 90);
  }, null, { timeout: 45_000 });
  const state = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt);
  console.log('dt state:', JSON.stringify({ ...state }));
  await page.screenshot({ path: 'tests/e2e/.results/golden-scene.png' });
  const problems = logs.filter((l) => /^(error|pageerror)/.test(l) || /webgpu|wgsl|validation/i.test(l));
  expect(problems, logs.join('\n')).toEqual([]);
  expect(state.ready).toBe(true);
  expect(state.frame ?? 0).toBeGreaterThan(90);
});
