# Product and locked decisions

December Together is a peaceful, handcrafted miniature Christmas village, not a general-purpose SDK. No leaderboard, streaks or mandatory tasks. Target release Christmas 2026; prefer a polished local experience to incomplete online features.

## Locked
- Warm Winter Miniatures: art-directed stylized low-poly, real 3D geometry under isometric orthographic camera, selectively pixel-inspired materials, TUNIC as artistic quality reference (not a copy).
- Continuous default snowfall, snow-covered geometry, warm amber windows, decorated central tree, cool winter ambient, atmospheric light, cozy instrumental music and environmental ambience.
- TypeScript, Vite, native WebGPU and WGSL, data-oriented ECS, render extraction, GPU-driven rendering/compute, full-canvas visible game UI, Web Audio API, custom profiler and isolated benchmark. No Three.js/PixiJS/Babylon.js/other graphics engines. Nonvisual accessibility/IME/input bridge allowed; unsupported GPU fallback may be HTML.
- Smooth camera, Ambient Mode (recoverable controls), reduced motion/snow intensity, sound control. User can disable falling snow for accessibility.
- Claude leads and actively implements; Codex executes scoped tasks; local Blender MCP and Playwright. Art quality reviewed from actual images; owner approves golden art before mass production.
- Zero incremental monetary expenditure beyond existing Claude/Codex usage. No paid assets, APIs, plugins, cloud rendering, domain or paid infrastructure. Local free tools; no new billing. Existing hardware, electricity, Internet and time excluded. Use verifiable redistribution-compatible licenses; never assume engine license covers assets.

## Scope
P0: environment/MCP, golden cottage and Golden Scene, native engine/ECS, camera, geometry, GLB, lighting, GPU snow, smoke, initial licensed soundtrack, minimal canvas UI, Ambient Mode, baseline profiler/benchmark. Golden Scene: cottage, at least three pines, hero tree, lantern, snow terrain/stone path, fence, gifts, snowman, chimney smoke. Render in browser, not static image.

P1: larger authored village, select plot, snap/preview/place/rotate/delete/undo, IndexedDB versioned save/load, import/export JSON, improved music/lighting, adaptive quality, touch/keyboard, expanded benchmark workloads. Optional local wishes. Public community conditional: authoritative ownership/occupancy, asset whitelist, text moderation, report/removal, rate limits, deletion, no personal contact details, verified free-tier quotas; disable public writes if unresolved. Do not imply local data is shared.

P2 deferred: realtime multiplayer, interiors/complex dynamic GI, fully GPU ECS, generalized SDK, independent packages, custom studio orchestration, proprietary asset format, physical snow accumulation. No P2 work while P0 remains.

## Repository direction
Single Vite app with `src/engine/{core,ecs,gpu,renderer,math,input,ui,audio,assets,world,effects,profiler}`, `src/game`, `src/benchmark`, `shaders`, `assets`, `tools`, `tests`. Create folders only as implemented; use internal modules, not premature packages. Preserve functioning existing architecture if justified. No paid integrations or speculative microservices.
