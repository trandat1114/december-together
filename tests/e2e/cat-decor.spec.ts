import { expect, test } from '@playwright/test';

interface Bridge {
  ready: boolean;
  frame?: number;
  catDecor?: () => number[][];
}

test('plaza cat vignette includes stockings and an animated yarn ball', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => {
    const bridge = (window as unknown as { __dt?: Bridge }).__dt;
    return Boolean(bridge?.ready && (bridge.frame ?? 0) > 30 && bridge.catDecor);
  }, null, { timeout: 45_000 });

  const spots = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.catDecor!());
  expect(spots).toHaveLength(3);
  for (const [x, z, visible] of spots) {
    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(z)).toBe(true);
    expect(visible).toBe(1);
  }
});
