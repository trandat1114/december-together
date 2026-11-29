# Execution backlog — critical path first

Continuing agents start at [HANDOFF.md](HANDOFF.md) (current state, commands, open work with acceptance).

Status as of 2026-11-27 (evidence: [REPORT-2026-11-27.md](REPORT-2026-11-27.md)): **done** DT-01–04, DT-06, DT-09–12 · **first pass** DT-08, DT-21 · **awaiting owner approval** DT-05, DT-07, DT-13 (scored 78/100 = refine) · **partial / not started** DT-14–20. Claude updates status only with evidence. P0 is the first vertical slice, P1 is release expansion. Tasks can overlap only when file/scene ownership is independent. Dates are target windows, not promises.

| ID | Priority / lead | Dependency | Acceptance evidence |
|---|---|---|---|
| DT-01 | P0 Claude | — | Git status/checkpoint; audit report; tested or blocked Blender/Codex/Playwright connections; no billing or secrets |
| DT-02 | P0 Claude | DT-01 | Open reference images, record observations and rules; consistent reference camera/palette |
| DT-03 | P0 Codex | DT-01 | Single Vite TS app, strict checks, test/build scripts; real GPU adapter/device/canvas, error handling and triangle screenshot |
| DT-04 | P0 Codex | DT-03 | Typed-array ECS with generation IDs, fixed timestep, render extraction; unit tests; instanced geometry and depth |
| DT-05 | P0 Claude + Codex | DT-02 | Three original cottage blockouts; contact sheet; concrete critique; refined golden candidate with .blend/GLB and manifest; owner approves visual design |
| DT-06 | P0 Codex | DT-04 | Orthographic pan/zoom, pick ray, resize, GLB subset loader, material support; test assets and screenshots |
| DT-07 | P0 Claude + Codex | DT-05, DT-06 | Golden cottage in runtime, pine variants, hero tree, lantern, terrain/path, fence/gifts/snowman; licenses, previews and actual runtime validation; no mass production before approval |
| DT-08 | P0 Claude + Codex | DT-06 | Stylized lighting, depth-tested shadows, warm emissive and light spill, tone mapping; comparison screenshots |
| DT-09 | P0 Codex | DT-06 | GPU compute snowfall with depth layers/wind, smoke; adjust density/reduced motion; actual render and measured particle counts |
| DT-10 | P0 Claude + Codex | DT-01 | Original or licensed instrumental loop and ambience; provenance; Web Audio mixer, gesture activation, mute and controls |
| DT-11 | P0 Codex | DT-06, DT-10 | Canvas text, controls, input/focus, Ambient Mode; browser interaction tests; nonvisual accessibility bridge |
| DT-12 | P0 Codex | DT-04, DT-09 | Opt-in baseline benchmark with Stop, bounds, profiler, actual metrics and unavailable fields; no fabricated data |
| DT-13 | P0 Claude | DT-07–12 | Golden Scene The First Snow running in actual browser; review rubric, screenshots, camera/audio/snow/UI, measured performance and owner approval |
| DT-14 | P1 Claude + Codex | DT-13 | Handcrafted larger village, consistent approved art; modular variants, composition review |
| DT-15 | P1 Codex | DT-13 | Local plot builder: preview/snap/occupancy/rotate/delete/undo, IndexedDB versioned save/load and validated JSON import/export |
| DT-16 | P1 Codex | DT-12–14 | Extend bounded benchmark suite; compare CPU/GPU, improve measured bottlenecks, capability/adaptive quality tests |
| DT-17 | P1 Claude | DT-13 | Expand soundtrack and ambience with verified rights, improve lighting and accessibility; review on supported devices |
| DT-18 | P1 Claude | DT-13 | Public community feasibility gate only: verified costs, moderation and privacy; default local; implement only after owner approval |
| DT-19 | P0 release gate / Claude | DT-13; completed P1 selected for release | Build/typecheck/tests, licenses, HTTPS Pages subpath, actual hardware smoke, screenshots, known limitations; owner approves release |
| DT-20 | P1 Codex + Claude | DT-13 | 3D camera rotation (45° snap, optional free rotate, Q/E/R, right-drag, twist, compass) per [DT-20-camera-rotate.md](DT-20-camera-rotate.md); content audit for all view directions; owner approves ART_BIBLE §2 change first |
| DT-23 | P1 Claude | DT-21 | Traffic v3, people on sidewalks, wide junctions, Island Line with stations and commuters per [REPORT-2026-11-29.md](REPORT-2026-11-29.md); owner review |
| DT-22 | P1 Claude | DT-21 | Signature landmark and night-light identity per island (aurora, balloons, Ferris wheel, bioluminescent lagoon, rebuilt eco massif) per [REPORT-2026-11-29.md](REPORT-2026-11-29.md); owner art review |
| DT-21 | P1 / recovery checkpoint | owner scope approval | World-v3 scaffolding, directed traffic first pass, fixed-block double rail loop, three new procedural islands, local evidence; complete passing-loop/tunnel/long-duration traffic probe and owner review |

## Target windows
Nov 27–Dec 3: environment, visual reference, engine foundation and blockouts. Dec 4–10: art refinement, renderer, snow, lighting, audio. Dec 11–17: Golden Scene approval and builder if ready. Dec 18–23: quality, performance, release preparation. Dec 24–25: launch if gates pass. If behind schedule, ship approved local experience; never fake benchmark/online status. P2 is explicitly deferred in PRODUCT.

## Task report format
ID / assignee / status / dependencies / scope and reference IDs / changed files / executed commands / actual results / visual evidence / metrics / known defects / next action. Save short reports under planning only when work occurs. Approval decisions require owner input, not agent self-certification.
