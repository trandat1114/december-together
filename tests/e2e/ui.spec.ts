import { expect, test, type Page } from '@playwright/test';

interface Widget {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  focused: boolean;
  value: string | number | boolean;
}

interface Bridge {
  ready: boolean;
  error?: string;
  frame?: number;
  ui?: { widgets: Widget[]; ambient: boolean };
}

async function bridge(page: Page): Promise<Bridge> {
  return page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt);
}

async function widget(page: Page, id: string): Promise<Widget> {
  return page.evaluate((widgetId: string) => {
    const state = (window as unknown as { __dt: Bridge }).__dt.ui;
    const found = state?.widgets.find((item) => item.id === widgetId);
    if (!found) throw new Error(`Missing widget ${widgetId}`);
    return found;
  }, id);
}

async function clickWidget(page: Page, id: string): Promise<void> {
  const item = await widget(page, id);
  await page.mouse.click(item.x + item.w / 2, item.y + item.h / 2);
}

test('canvas HUD controls, focus traversal and Ambient Mode remain accessible', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (message) => logs.push(`${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => logs.push(`pageerror: ${error.message}`));
  await page.goto('/');
  await page.waitForFunction(() => {
    const state = (window as unknown as { __dt?: Bridge }).__dt;
    return Boolean(state?.ready && (state.frame ?? 0) > 30 && state.ui);
  }, null, { timeout: 45_000 });

  const snowBefore = await widget(page, 'snow');
  expect(snowBefore.visible).toBe(true);
  await clickWidget(page, 'snow');
  await expect.poll(async () => (await widget(page, 'snow')).value).toBe('high');
  await expect.poll(async () => (await widget(page, 'snow')).label).toBe('Snow: High');

  await page.keyboard.press('Tab');
  await expect.poll(async () => (await bridge(page)).ui?.widgets.find((item) => item.focused)?.id).toBe('settings');

  await clickWidget(page, 'settings');
  await page.waitForFunction(() => (window as unknown as { __dt: Bridge }).__dt.ui?.widgets.some((item) => item.id === 'music-volume' && item.visible));
  await page.screenshot({ path: 'tests/e2e/.results/ui-settings.png' });

  await clickWidget(page, 'ambient');
  await page.waitForFunction(() => {
    const ui = (window as unknown as { __dt: Bridge }).__dt.ui;
    return Boolean(ui?.ambient && ui.widgets.some((item) => item.id === 'ambient-recover' && item.visible) && ui.widgets.filter((item) => item.id !== 'ambient-recover').every((item) => !item.visible));
  });
  await page.screenshot({ path: 'tests/e2e/.results/ui-ambient.png' });

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => {
    const ui = (window as unknown as { __dt: Bridge }).__dt.ui;
    return Boolean(ui && !ui.ambient && ui.widgets.some((item) => item.id === 'snow' && item.visible));
  });
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'tests/e2e/.results/ui-hud.png' });

  await clickWidget(page, 'sound');
  await page.waitForTimeout(150);
  const problems = logs.filter((line) => /^(error|pageerror)/i.test(line) || (/warning/i.test(line) && /webgpu|wgsl|validation/i.test(line)));
  expect(problems, logs.join('\n')).toEqual([]);
});
