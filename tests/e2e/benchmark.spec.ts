import { expect, test } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test('benchmark smoke run completes with measured or unavailable metrics', async ({ page }) => {
  const full = process.env.DT_BENCHMARK_FULL === '1';
  test.setTimeout(full ? 270_000 : 60_000);
  const logs: string[] = [];
  page.on('console', (message) => logs.push(`${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => logs.push(`pageerror: ${error.message}`));

  await page.goto(full ? '/benchmark.html' : '/benchmark.html?smoke=1');
  await page.waitForFunction(() => Boolean((window as unknown as { __dtBenchmark?: { ready?: boolean } }).__dtBenchmark?.ready), null, { timeout: 45_000 });
  if (full) await page.locator('#start').click();
  await page.waitForFunction((expectedRows) => {
    const state = (window as unknown as { __dtBenchmark?: { ready?: boolean; running?: boolean; results?: { rows: unknown[] } } }).__dtBenchmark;
    return Boolean(state?.ready && !state.running && state.results?.rows.length === expectedRows);
  }, full ? 12 : 3, { timeout: full ? 265_000 : 45_000 });

  const state = await page.evaluate(() => (window as unknown as { __dtBenchmark: { results: { rows: Array<Record<string, unknown>> } } }).__dtBenchmark.results);
  const resultName = full ? 'benchmark-full' : 'benchmark-smoke';
  await writeFile(`tests/e2e/.results/${resultName}.json`, JSON.stringify(state, null, 2), 'utf8');
  await page.screenshot({ path: `tests/e2e/.results/${resultName}.png`, fullPage: true });

  const problems = logs.filter((line) => /^(error|pageerror)/.test(line));
  expect(problems, logs.join('\n')).toEqual([]);
  expect(state.rows).toHaveLength(full ? 12 : 3);
  for (const row of state.rows) {
    if (!full) {
      expect(row.status).toBe('ok');
      expect(typeof row.avgFps).toBe('number');
      expect(row.gpu === null || typeof row.gpu === 'object').toBe(true);
    }
  }
});

