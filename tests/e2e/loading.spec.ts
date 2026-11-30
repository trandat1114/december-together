import { expect, test } from '@playwright/test';

test('shows boot progress while runtime assets are loading', async ({ page }) => {
  let delayed = false;
  await page.route('**/*.glb', async (route) => {
    if (!delayed) {
      delayed = true;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });

  await page.goto('/');

  const screen = page.locator('#loading-screen');
  await expect(screen).toBeVisible();
  await expect(screen).toHaveAttribute('aria-busy', 'true');
  await expect(screen.locator('[data-loading-message]')).not.toHaveText('');

  await page.waitForFunction(() => {
    const state = (window as unknown as { __dt?: { ready?: boolean; frame?: number } }).__dt;
    return Boolean(state?.ready && (state.frame ?? 0) > 10);
  }, null, { timeout: 45_000 });
  await expect(screen).toHaveAttribute('data-state', 'ready');
  await expect(screen).toHaveAttribute('aria-busy', 'false');
  await expect(screen.locator('[data-loading-percent]')).toHaveText('100%');
});
