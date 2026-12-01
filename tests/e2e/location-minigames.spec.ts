import { expect, test, type Page } from '@playwright/test';

interface Widget {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

interface Location {
  id: string;
  island: string;
  x: number;
  z: number;
}

interface Bridge {
  ready: boolean;
  frame?: number;
  setView?: (x: number, z: number, zoom: number) => void;
  locations?: () => Location[];
  locationScreen?: (index: number) => [number, number] | null;
  ui?: { widgets: Widget[] };
}

async function bridge(page: Page): Promise<Bridge> {
  return page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt);
}

async function visibleWidget(page: Page, id: string): Promise<Widget> {
  return page.evaluate((widgetId: string) => {
    const found = (window as unknown as { __dt: Bridge }).__dt.ui?.widgets.find((item) => item.id === widgetId && item.visible);
    if (!found) throw new Error(`Missing visible widget ${widgetId}`);
    return found;
  }, id);
}

async function clickWidget(page: Page, id: string): Promise<void> {
  const item = await visibleWidget(page, id);
  await page.mouse.click(item.x + item.w / 2, item.y + item.h / 2);
}

async function openActivity(page: Page, id: string): Promise<void> {
  const locations = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.locations?.() ?? []);
  const index = locations.findIndex((location) => location.id === id);
  expect(index, `Missing location ${id}`).toBeGreaterThanOrEqual(0);
  const location = locations[index]!;
  await page.evaluate((value) => (window as unknown as { __dt: Bridge }).__dt.setView?.(value.x, value.z, 2), location);
  await page.waitForTimeout(140);
  const point = await page.evaluate((locationIndex) => (window as unknown as { __dt: Bridge }).__dt.locationScreen?.(locationIndex) ?? null, index);
  expect(point).toBeTruthy();
  await page.mouse.click(point![0], point![1]);
  await expect.poll(async () => (await bridge(page)).ui?.widgets.some((item) => item.id === 'house-enter' && item.visible)).toBe(true);
  await clickWidget(page, 'house-enter');
  await expect.poll(async () => (await bridge(page)).ui?.widgets.some((item) => item.id === 'minigame-action' && item.visible)).toBe(true);
}

test('opens the bakery, church and woodcutting activities from authored locations', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => {
    const value = (window as unknown as { __dt?: Bridge }).__dt;
    return Boolean(value?.ready && (value.frame ?? 0) > 30 && value.ui && value.locations);
  }, null, { timeout: 45_000 });

  await openActivity(page, 'bakery_a');
  expect((await visibleWidget(page, 'minigame-action')).id).toBe('minigame-action');
  await clickWidget(page, 'minigame-exit');

  await openActivity(page, 'church_b');
  await clickWidget(page, 'minigame-exit');

  await openActivity(page, 'woodpile_a');
  await expect.poll(async () => (await bridge(page)).ui?.widgets.find((item) => item.id === 'minigame-action' && item.visible)?.label).toBe('Bổ củi');
  await page.screenshot({ path: 'tests/e2e/.results/woodcutting-minigame.png' });
  await clickWidget(page, 'minigame-action');
  await page.waitForTimeout(220);
  await page.screenshot({ path: 'tests/e2e/.results/woodcutting-active.png' });
  await clickWidget(page, 'minigame-exit');
});

