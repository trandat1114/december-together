import { expect, test, type Page } from '@playwright/test';

interface Widget {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  enabled: boolean;
}

interface Bridge {
  ready: boolean;
  frame?: number;
  setView?: (x: number, z: number, zoom: number) => void;
  cameraYaw?: () => number;
  houses?: () => { id: string; island: string; x: number; z: number }[];
  houseScreen?: (index: number) => [number, number] | null;
  ui?: { widgets: Widget[] };
}

async function state(page: Page): Promise<Bridge> {
  return page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt);
}

async function widget(page: Page, id: string): Promise<Widget> {
  return page.evaluate((widgetId: string) => {
    const found = (window as unknown as { __dt: Bridge }).__dt.ui?.widgets.find((item) => item.id === widgetId && item.visible);
    if (!found) throw new Error(`Missing visible widget ${widgetId}`);
    return found;
  }, id);
}

async function clickWidget(page: Page, id: string): Promise<void> {
  const item = await widget(page, id);
  await page.mouse.click(item.x + item.w / 2, item.y + item.h / 2);
}

test('rotates the village and opens a saved house interior editor', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => {
    const value = (window as unknown as { __dt?: Bridge }).__dt;
    return Boolean(value?.ready && (value.frame ?? 0) > 30 && value.ui);
  }, null, { timeout: 45_000 });

  const before = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.cameraYaw?.() ?? 0);
  await page.keyboard.press('e');
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.cameraYaw?.() ?? 0)).toBe(before + 1);
  await page.keyboard.press('r');
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.cameraYaw?.() ?? 0)).toBe(0);

  const house = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.houses?.()[0]);
  expect(house).toBeTruthy();
  await page.evaluate((value) => (window as unknown as { __dt: Bridge }).__dt.setView?.(value.x, value.z, 2), house!);
  await page.waitForTimeout(150);
  const point = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.houseScreen?.(0) ?? null);
  expect(point).toBeTruthy();
  await page.mouse.click(point![0], point![1]);
  await expect.poll(async () => (await state(page)).ui?.widgets.some((item) => item.id === 'house-enter' && item.visible)).toBe(true);

  await clickWidget(page, 'house-decorate');
  await expect.poll(async () => (await state(page)).ui?.widgets.some((item) => item.id === 'interior-room' && item.visible)).toBe(true);
  await clickWidget(page, 'furniture-lamp');
  const room = await widget(page, 'interior-room');
  await page.mouse.click(room.x + room.w * 0.1, room.y + room.h * 0.22);
  await expect.poll(async () => (await state(page)).ui?.widgets.some((item) => item.id === 'interior-item-lamp-1' && item.visible)).toBe(true);
  await clickWidget(page, 'interior-rotate');
  await page.screenshot({ path: 'tests/e2e/.results/house-interior-editor.png' });

  await clickWidget(page, 'interior-back');
  await expect.poll(async () => (await state(page)).ui?.widgets.some((item) => item.id === 'snow' && item.visible)).toBe(true);
});
