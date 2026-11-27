import { test } from '@playwright/test';
// temporary art-review shots (scratch, not committed)
interface B { frame?: number; stats?: unknown; setView?: (x: number, z: number, zoom: number) => void }
const OUT = process.env.DT_SHOT_DIR ?? 'tests/e2e/.results';
const VIEWS = (process.env.DT_SHOTS ?? 'world:4:0:0.26').split(',').map((v) => { const [name, x, z, zoom] = v.split(':'); return { name: name!, x: +x!, z: +z!, zoom: +zoom! }; });
test.use({ viewport: { width: 1600, height: 900 } });
test('shots', async ({ page }) => {
  test.setTimeout(240_000);
  const logs: string[] = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  await page.goto(process.env.DT_UI ? '/' : '/?noui=1');
  await page.waitForFunction(() => ((window as unknown as { __dt?: B }).__dt?.frame ?? 0) > 60, null, { timeout: 90_000 }).catch(() => undefined);
  for (const v of VIEWS) {
    await page.evaluate(({ x, z, zoom }) => (window as unknown as { __dt: B }).__dt.setView?.(x, z, zoom), v);
    const f0 = await page.evaluate(() => (window as unknown as { __dt: B }).__dt.frame ?? 0);
    await page.waitForFunction((f) => ((window as unknown as { __dt: B }).__dt.frame ?? 0) > f + 30, f0);
    await page.screenshot({ path: `${OUT}/${v.name}.png` });
  }
  console.log('stats:', JSON.stringify(await page.evaluate(() => (window as unknown as { __dt: B }).__dt.stats)));
  console.log(logs.filter((l) => /error|warn/i.test(l)).slice(0, 20).join('\n'));
});
