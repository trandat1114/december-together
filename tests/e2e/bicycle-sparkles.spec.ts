import { expect, test } from '@playwright/test';

interface Bridge {
  ready: boolean;
  frame?: number;
  bikeSparkles?: () => number[];
  bikeStates?: () => number[][];
}

test('Mỹ Ngọc and Thùy Trang bicycles emit star sparkles while moving', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => {
    const bridge = (window as unknown as { __dt?: Bridge }).__dt;
    return Boolean(bridge?.ready && (bridge.frame ?? 0) > 30 && bridge.bikeSparkles);
  }, null, { timeout: 45_000 });

  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.bikeSparkles!()[2] ?? 0))).toBeGreaterThan(0);
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.bikeSparkles!()[3] ?? 0))).toBeGreaterThan(0);
});

test('every bicycle keeps rider and passenger in the correct riding pose', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => {
    const bridge = (window as unknown as { __dt?: Bridge }).__dt;
    return Boolean(bridge?.ready && (bridge.frame ?? 0) > 30 && bridge.bikeStates);
  }, null, { timeout: 45_000 });

  const states = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.bikeStates!());
  expect(states.length).toBeGreaterThan(0);
  for (const [riderMode, riderValue, passengerMode, passengerValue] of states) {
    expect(riderMode).toBe(16);
    expect(riderValue).toBeGreaterThan(0.9);
    if (passengerMode === -1) {
      expect(passengerValue).toBe(-1);
    } else {
      expect(passengerMode).toBe(17);
      expect(passengerValue).toBeGreaterThan(0.9);
    }
  }
  for (const state of states) expect(state[4]).toBe(1);
});
