# December Engine — technical architecture

```mermaid
graph TD
 Input[Browser input and audio bridge] --> Runtime[Fixed timestep game runtime]
 Runtime --> ECS[Data-oriented ECS / typed arrays]
 ECS --> Extract[Render extraction / dirty tracking]
 Extract --> GPU[GPU storage buffers and compute passes]
 GPU --> Draw[Instanced indirect render + UI]
 Draw --> Canvas[Native WebGPU canvas]
```

TypeScript strict, Vite, single application with internal modules (see PRODUCT). No graphics framework. Keep shaders adjacent to owning subsystem. No engine code exists yet.

## ECS contract
Entity ID + generation to reject stale handles; free list, typed arrays, sparse-set or archetype after profiling. Components Transform (x,y,z,rotation,scale), Renderable (mesh/material/flags), Light, Animation, Plot, Building, Collider, AudioEmitter, NetworkSync optional. Dense iteration, no per-frame allocation in hot loops. Structural mutations deferred to safe boundary. Fixed simulation step 60Hz, cap catch-up steps (e.g. 4) and clamp long deltas; interpolate presentation. Update input → actions → placement/collision → animation/audio events → extraction. Render independent of simulation. ECS never imports GPU API. GPU-only snow particles are not CPU entities.

## World and camera
Y-up, right-handed world, XZ ground. Orthographic 45° yaw / 35.264° elevation. One tile = one world unit. Chunk initial 16×16 or 32×32 chosen after test. Camera inverse view-projection generates picking ray; intersect ground plane, then test object bounds and plot occupancy. Depth-tested solid geometry; deterministic selection priority. Use spatial index for picking; no GPU readback on hover. Camera zoom around cursor; clamp world extents; resize and capped DPR. Serialization uses stable asset IDs and integer/quantized coordinates; version migration and bounds checks.

## Threading
Start main-thread WebGPU for bring-up, then feature-probe OffscreenCanvas worker path; use one dedicated worker for runtime/ECS/UI/render if supported. Main thread handles DOM host, pointer/keyboard forwarding, IME/accessibility and Web Audio. Transfer canvas once; check worker support before transfer or replace canvas on recovery. Do not require SharedArrayBuffer; if later use, cross-origin isolation headers and deployment feasibility must be verified (Pages does not offer arbitrary response headers). Keep a compatible main-thread path. Pause/reduce work when hidden; no infinite loops. Device loss: stop loop, clean up, recreate once with bounded retry, show unsupported/error message and preserve local state.

## Interfaces (planned)
`Engine.start(canvas, config)`, `Engine.dispose()`, `World.create/destroy/query`, `Renderer.extract(world, camera)`, `AssetManager.load(id)`, `InputQueue.push(event)`, `UI.dispatch(event)`, `Profiler.snapshot()`. Actual names can change by ADR. Feature detection: secure context, navigator.gpu, adapter, required limits/features, device, GPUCanvasContext. Optional features must have fallback. Request only necessary features and limits; no forced unsafe browser flags. Monitor uncaptured errors, validation scopes and resource lifetime.

## Rendering pipeline
## Bring-up sequence
Device + canvas configuration → triangle → instanced mesh + camera → depth → shared vertex-color materials → terrain/GLB import → directional shadows → emissive lighting → snow compute → UI pass → post effects. Validate each step in actual browser before complexity. No fake rendering or screenshot substitute.

## Frame graph (target)
Extract changed data CPU → compute cull/compact and indirect args (optional) → shadow maps → opaque terrain/buildings → alpha-tested props → lighting (forward shading initially, capped local lights) → sorted transparent particles/water → bloom/tone map/color grade → UI composite → present. Merge passes where bandwidth wins. Avoid expensive deferred renderer until measured. Use HDR intermediate if supported/budgeted, correct linear lighting and sRGB conversions. Depth convention must be documented and tested. Soft shadows PCF and contact AO optional quality tiers. Avoid full-resolution bloom; use downsampled buffers. No unrestricted per-object dynamic lights: pool closest visible lights; emulate window emission and light pools for distant homes.

## GPU data path
Mesh groups keyed by pipeline/material/mesh, instanced draw. Static geometry immutable; dirty transform ranges coalesced. Use GPU storage buffers with explicit WGSL alignment/layout tests, typed arrays/DataView, correct offsets and usage. Compute culling produces visible indices + indirect args, reset counters each frame. Avoid relying on multi-draw or optional indirect-first-instance; group with bind offsets/zero firstInstance where necessary. Start CPU culling and direct instancing as reference; add compute only after benchmark. No sync readback per frame. Use bounded staging/ring buffers and resource retirement; cache pipelines, bind groups and samplers; compile asynchronously before interactive frames. Chunk streaming, atlas/array use, LOD hysteresis. No per-frame shader compile.

## Snow / weather P0
Default cozy snowfall, GPU storage state (pos, velocity, lifetime, seed) and compute update; ping-pong or independent in-place update with no cross-invocation race. Wrap/spawn within camera-relative world volume, deterministic seeded variations, wind slow noise, velocity varied. Far/background, world depth-tested and foreground layers; depth testing against roofs, transparent billboards with depth write off, alpha blend; cap overdraw. Soft small flake silhouettes, occasional illumination near lanterns; avoid all flakes equally bright or overlay only. Snow cap geometry on roofs/trees; accumulation and footprints optional later. Smoke shader/particles separate. Reduced-motion setting can reduce or turn off falling snow for accessibility; default always on. Initial particle budgets follow ART_BIBLE: low 500–1,000, cozy 2,000–5,000, high 8,000–15,000 world-space particles; adaptive based on measurements, not a guarantee. Stress snow separate from game.

## Quality tiers
Low: reduced DPR/shadows/snow count, no bloom or expensive effects. Medium: soft shadows and modest bloom. High: more shadow detail/particles; optional fog. UI rendered at appropriate resolution separately if dynamic world resolution changes. Use frame pacing hysteresis, no rapid oscillation, allow manual selection. Do not change aesthetic palette across tiers.

## Full-canvas UI
All visible in-game UI drawn in WebGPU on primary canvas, including menus, toolbar, plot inspector, minimap, settings, benchmark, loading screen after GPU init. Host HTML only mounts canvas, supplies fallback/unsupported message, IME/clipboard and accessibility bridge. Use retained-mode layout, explicit focus tree, dirty layout recomputation, draw command list and batch by texture/pipeline while preserving z order. MSDF atlas for Latin + Vietnamese glyphs, fallback font coverage and shaping; use licensed font; verify Vietnamese accents. UI screen-space pass after world tone map, scissor clipping, rounded rectangle SDF, text/icon quads, hover and pressed state. DOM bridge may use visually hidden semantic controls but no duplicated visible UI.

Widgets P0: Button, Toggle, Slider, Panel, Text, focus indicator, audio controls, escape/back, settings and Ambient Mode. P1: Icon, Tooltip, Modal, ScrollList, build tray, plot status, input with IME, minimap and wishes when needed. World clicks must not pass through modal/UI. Pointer capture for dragging, keyboard navigation, high contrast, reduce motion, larger text, sound mute. Browser zoom and resizing must not break hit-testing: logical coordinates vs backing resolution. Test mouse, keyboard, touch and Vietnamese input. Audio activation requires click/key gesture. Expose a dev-only test bridge with widget IDs, bounds, state and metrics; Playwright drives actual canvas coordinates and checks screenshots. Never expose arbitrary code execution through bridge. Production build disables test bridge.
