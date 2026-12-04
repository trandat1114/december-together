import { expect, test } from '@playwright/test';

interface Bridge {
  ready: boolean;
  motorbikeStory?: () => { state: string; passengerTransferred: boolean } | null;
  bikeStates?: () => number[][];
  bikeExhaust?: () => number[];
  bikeFlames?: () => number[];
  bikeStunts?: () => number[][];
  bikesXZ?: () => number[][];
  setView?: (x: number, z: number, zoom: number) => void;
}

test('plays the Thanh Hưng, cô Năm and nhanle01 motorbike story', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean((window as unknown as { __dt?: Bridge }).__dt?.ready), null, { timeout: 45_000 });
  await expect.poll(
    async () => (await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.bikeExhaust?.()?.some((count) => count > 0) ?? false)),
    { timeout: 8_000 },
  ).toBe(true);
  await page.evaluate(() => {
    const bridge = (window as unknown as { __dt: Bridge }).__dt;
    const first = bridge.bikesXZ?.()?.[0];
    if (first) bridge.setView?.(first[0]!, first[1]!, 2.2);
  });
  await page.waitForTimeout(180);
  await page.screenshot({ path: 'tests/e2e/.results/motorbike-exhaust.png' });
  await expect.poll(
    async () => (await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.motorbikeStory?.()?.state ?? 'missing')),
    { timeout: 15_000 },
  ).toBe('complete');

  const result = await page.evaluate(() => {
    const bridge = (window as unknown as { __dt: Bridge }).__dt;
    return { story: bridge.motorbikeStory?.() ?? null, poses: bridge.bikeStates?.() ?? [], bikeDebug: bridge.bikesXZ?.() ?? [] };
  });
  expect(result.story?.passengerTransferred).toBe(true);
  expect(result.poses.some((pose) => pose[2] === 17)).toBe(true);
  expect(result.bikeDebug.at(-1)?.[2]).toBeGreaterThan(result.bikeDebug[0]?.[2] ?? 0);
  await expect.poll(
    async () => (await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.bikeFlames?.()?.some((count) => count > 0) ?? false)),
    { timeout: 5_000 },
  ).toBe(true);
  const stunt = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.bikeStunts?.()?.at(-1) ?? []);
  expect(stunt[1]).toBe(1);
  await page.evaluate(() => {
    const bridge = (window as unknown as { __dt: Bridge }).__dt;
    const first = bridge.bikesXZ?.()?.[0];
    if (first) bridge.setView?.(first[0]!, first[1]!, 2.2);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'tests/e2e/.results/motorbike-story.png' });
});
