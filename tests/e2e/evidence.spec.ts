import { expect, test } from '@playwright/test';

interface Bridge {
  ready: boolean;
  error?: string;
  frame?: number;
  stats?: Record<string, unknown>;
  setView?: (x: number, z: number, zoom: number) => void;
}

// Art-review evidence (ART_BIBLE §8/§11): actual engine renders at near / default / far zoom, 1920×1080, no UI.
const VIEWS = [
  { name: 'far', x: 0.2, z: 0.4, zoom: 0.68 },
  { name: 'default', x: -0.2, z: -0.4, zoom: 1.2 },
  { name: 'near', x: -1.2, z: -1.1, zoom: 2.3 },
] as const;

test.use({ viewport: { width: 1920, height: 1080 } });

test('engine evidence screenshots at near/default/far', async ({ page }) => {
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  await page.goto('/?evidence=1');
  await page.waitForFunction(() => ((window as unknown as { __dt?: Bridge }).__dt?.frame ?? 0) > 60, null, { timeout: 45_000 });
  for (const v of VIEWS) {
    await page.evaluate(({ x, z, zoom }) => (window as unknown as { __dt: Bridge }).__dt.setView?.(x, z, zoom), v);
    const f0 = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.frame ?? 0);
    await page.waitForFunction((f) => ((window as unknown as { __dt: Bridge }).__dt.frame ?? 0) > f + 20, f0);
    await page.screenshot({ path: `tests/e2e/.results/evidence-${v.name}.png` });
  }
  const stats = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.stats);
  console.log('stats:', JSON.stringify(stats));
  expect(logs.filter((l) => /^error/.test(l) || /webgpu|wgsl|validation/i.test(l)), logs.join('\n')).toEqual([]);
});
