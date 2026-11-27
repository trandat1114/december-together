import { expect, test } from '@playwright/test';

interface Bridge {
  ready: boolean;
  frame?: number;
  boots?: number;
  audioLevel?: () => number;
  simulateDeviceLoss?: () => void;
  ui?: { widgets: { id: string; x: number; y: number; w: number; h: number; visible: boolean; value: unknown }[] };
}

test('music and ambience produce sound after the Sound button gesture', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  await page.goto('/');
  await page.waitForFunction(() => ((window as unknown as { __dt: Bridge }).__dt.frame ?? 0) > 30);
  // no audio before a user gesture (no autoplay)
  expect(await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.audioLevel?.() ?? -1)).toBe(0);
  const sound = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.ui!.widgets.find((w) => w.id === 'sound')!);
  await page.mouse.click(sound.x + sound.w / 2, sound.y + sound.h / 2);
  // first notes are soft; sample the master bus for a few seconds and keep the peak RMS
  let peak = 0;
  for (let i = 0; i < 40 && peak < 0.002; i++) {
    await page.waitForTimeout(100);
    peak = Math.max(peak, await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.audioLevel!()));
  }
  console.log('peak master RMS:', peak.toFixed(5));
  expect(peak).toBeGreaterThan(0.002);
  expect(peak).toBeLessThan(0.5); // never loud: limiter + conservative mix
  expect(logs.filter((l) => /^error/.test(l)), logs.join('\n')).toEqual([]);
});

test('recovers once from a GPU device loss and keeps rendering', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  await page.goto('/');
  await page.waitForFunction(() => ((window as unknown as { __dt: Bridge }).__dt.frame ?? 0) > 30);
  const a11yBefore = await page.locator('#a11y button, #a11y input').count();
  await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.simulateDeviceLoss!());
  await page.waitForFunction(() => {
    const b = (window as unknown as { __dt: Bridge }).__dt;
    return b.ready && (b.boots ?? 0) >= 2 && (b.frame ?? 0) > 30;
  }, null, { timeout: 20_000 });
  const boots = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.boots);
  expect(boots).toBe(2);
  expect(logs.some((l) => l.includes('recreating the renderer'))).toBe(true);
  // the fallback message must stay hidden after a successful recovery
  expect(await page.locator('#fallback.show').count()).toBe(0);
  // exactly one set of accessibility bridge controls after recovery (old HUD disposed)
  const a11yAfter = await page.locator('#a11y button, #a11y input').count();
  console.log('a11y controls before/after recovery:', a11yBefore, a11yAfter);
  expect(a11yBefore).toBeGreaterThan(0);
  expect(a11yAfter).toBe(a11yBefore);
  await page.screenshot({ path: 'tests/e2e/.results/after-device-recovery.png' });
});
