import { expect, test } from '@playwright/test';

interface EggBridge {
  ready: boolean;
  frame?: number;
  setView?: (x: number, z: number, zoom: number) => void;
  eggHunt?: () => { found: number; total: number; remaining: number };
  eggSpots?: () => number[][];
  eggScreen?: (index: number) => [number, number] | null;
}

test('creates 60 eggs and collects one through a world click', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.removeItem('december-together:easter-eggs:v1'));
  await page.goto('/');
  await page.waitForFunction(() => {
    const bridge = (window as unknown as { __dt?: EggBridge }).__dt;
    return Boolean(bridge?.ready && (bridge.frame ?? 0) > 30 && bridge.eggHunt && bridge.eggSpots && bridge.eggScreen);
  }, null, { timeout: 45_000 });

  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __dt: EggBridge }).__dt.eggHunt!())).total).toBe(60);
  const first = await page.evaluate(() => (window as unknown as { __dt: EggBridge }).__dt.eggSpots!()[0]!);
  expect(first[2]).toBe(1);
  await page.evaluate((spot) => (window as unknown as { __dt: EggBridge }).__dt.setView?.(spot[0]!, spot[1]!, 2), first);
  await page.waitForTimeout(150);
  const screen = await page.evaluate(() => (window as unknown as { __dt: EggBridge }).__dt.eggScreen!(0));
  expect(screen).not.toBeNull();
  await page.mouse.click(screen![0], screen![1]);
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __dt: EggBridge }).__dt.eggHunt!())).found).toBe(1);
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __dt: EggBridge }).__dt.eggSpots!()[0]![2]))).toBe(0);
});
