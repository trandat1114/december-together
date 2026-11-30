# December Benchmark — evidence, not promises
Separate benchmark app or path `#/benchmark` under Pages. Default game never auto-starts stress tests. Opt-in with clear workload, duration, progress, Stop/Escape; increase gradually with bounds based on adapter limits and measured budgets. Stop on device loss, validation errors, memory cap, sustained poor responsiveness, user cancellation or hidden tab. Do not override browser safety settings or attempt to crash browser. Avoid unbounded allocation or queueing. Resource cleanup and normal mode recovery must be tested.

## Web cache strategy

Production registers `public/sw.js` under the Vite base path. The service worker uses network-first for HTML so a new deployment is picked up, and cache-first for hashed JavaScript/CSS, fonts and runtime GLB assets so repeat visits avoid downloading the same files. The first visit still downloads and parses the scene; the benefit appears on later visits and while returning offline. Development does not register the worker, preventing stale local files from masking source changes.

The cache version in `public/sw.js` is bumped when the cache contract or asset format changes. Old versioned caches are deleted during activation. GitHub Pages remains a static host, so service-worker caching is the reliable layer here; it does not replace server-side HTTP cache headers.

| Suite | Proposed sweep (cap per adapter) |
|---|---|
| Sprites | 1k, 10k, 100k, 500k, 1M |
| GPU particles | 2k, 10k, 50k, 250k, 1M |
| ECS simulation | 1k, 10k, 100k, 1M CPU entities |
| Mesh world | 1k, 10k, 100k instances |
| Lights | 16, 64, 256, 1024 input lights; cap visible lights |
| UI | 1k, 10k, 100k primitives |
| Resolution | 720p, 1080p, 1440p, 4K if feasible |
| Camera/streaming | fixed deterministic pan/zoom trace |
| Endurance | bounded 2–5 minute normal workload |

Proposed protocol: fixed seed, resolution, quality, browser version, adapter info if exposed, commit, power mode (record only), 3s warmup + 10s sampling ×3 repeats with cooldown; cap total run time. Stop early if frame time exceeds configurable threshold or memory allocation estimate exceeds budget. Report number of valid samples, median of repeats, p50/p95/p99 frame time, average FPS (= frames / elapsed), 1% low defined as reciprocal mean of slowest 1% frame times, CPU simulation/encoding durations, draw calls, visible instances and engine-tracked allocated bytes (not actual VRAM usage). GPU timestamp-query optional; if absent report unavailable, never label CPU estimates GPU time. Resolve timestamp buffer, async readback on ring with proper alignment, not every frame. Record if precision is reduced. Display FPS constrained by refresh/compositor; separate bounded offscreen workload test measures completed batches per time using async completion outside hot loop, not equivalent to on-screen FPS.

Targets: 60 FPS (16.67ms), 120 (8.33ms), 144 (6.94ms), 240 (4.17ms) on suitable hardware; p95 target <=16.67ms for 60 FPS normal scene as aspirational gate, not a guarantee. Test Windows desktop GPU and Apple Silicon if available, browser/version and resolution recorded. Compare baseline and optimized workloads identical; avoid comparing unlike metrics. Export JSON and CSV; create result schema with null metrics for unsupported measurements. Never fabricate data. If CI software adapter only, label software and do not infer hardware throughput.
