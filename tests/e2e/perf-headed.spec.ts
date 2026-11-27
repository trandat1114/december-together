import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

/**
 * Headed performance measurement of the actual game (PERFORMANCE.md: final numbers come from a headed browser).
 * Opt-in: DT_HEADED=1 npx playwright test tests/e2e/perf-headed.spec.ts
 * Protocol: 3 s warmup, then 3 samples × 5 s per preset, reading the in-game profiler (rolling window).
 */
interface Bridge {
  frame?: number;
  stats?: Record<string, unknown>;
  ui?: { widgets: { id: string; x: number; y: number; w: number; h: number; value: unknown }[] };
}

test.skip(process.env.DT_HEADED !== '1', 'headed measurement is opt-in (DT_HEADED=1)');
test.use({ headless: false, viewport: { width: 1920, height: 1080 } });

test('headed Golden Scene performance (cozy and high snow)', async ({ page, browserName }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.waitForFunction(() => ((window as unknown as { __dt?: Bridge }).__dt?.frame ?? 0) > 60, null, { timeout: 45_000 });
  const env = await page.evaluate(() => ({
    ua: navigator.userAgent,
    dpr: devicePixelRatio,
    canvas: [(document.getElementById('gpu') as HTMLCanvasElement).width, (document.getElementById('gpu') as HTMLCanvasElement).height],
    adapter: (window as unknown as { __dt: { adapter: unknown } }).__dt.adapter,
  }));
  const rows: Record<string, unknown>[] = [];
  const snowWidget = async () =>
    page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.ui!.widgets.find((w) => w.id === 'snow')!);
  for (const preset of ['Cozy', 'High']) {
    // cycle the Snow button until the preset is active (Off -> Low -> Cozy -> High)
    for (let i = 0; i < 4 && !String((await snowWidget()).value).toLowerCase().includes(preset.toLowerCase()); i++) {
      const w = await snowWidget();
      await page.mouse.click(w.x + w.w / 2, w.y + w.h / 2);
      await page.waitForTimeout(150);
    }
    await page.mouse.move(10, 10);
    await page.waitForTimeout(3000); // warmup
    for (let s = 0; s < 3; s++) {
      await page.waitForTimeout(5000);
      const stats = await page.evaluate(() => (window as unknown as { __dt: Bridge }).__dt.stats);
      rows.push({ preset, sample: s + 1, ...stats });
    }
  }
  const result = {
    schema: 'dt-13.perf.v1',
    measuredAt: new Date().toISOString(),
    browser: browserName,
    headed: true,
    environment: env,
    protocol: 'warmup 3 s; 3 samples x 5 s per preset; values are the in-game profiler rolling window (last 600 frames) at the end of each sample',
    notes: [
      'Display FPS is capped by the monitor refresh / compositor.',
      'GPU pass times come from timestamp-query and are quantized by the browser (65.536 µs observed).',
      'allocatedBytesEstimate counts engine-tracked buffers/textures only; it is not VRAM usage.',
    ],
    rows,
  };
  // written outside Playwright's outputDir, which is wiped at the start of every run
  await writeFile('planning/evidence/DT-13-perf-headed.json', `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  await page.screenshot({ path: 'planning/evidence/DT-13-perf-headed.png' });
  expect(rows.length).toBe(6);
});
