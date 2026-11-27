// Runs Vitest with an upper-case Windows drive letter for both cwd and CLI path. A terminal opened as
// `d:\…` while modules resolve to `D:\…` makes Vitest load twice ("failed to find the current suite").
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const upper = (p) => p.replace(/^[a-z]:/, (d) => d.toUpperCase());
const require = createRequire(import.meta.url);
const cli = upper(require.resolve('vitest/package.json').replace(/package\.json$/, 'vitest.mjs'));
const r = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd: upper(process.cwd()), stdio: 'inherit' });
process.exit(r.status ?? 1);
