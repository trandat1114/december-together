# Handoff: December Together (for Codex, local or remote)

This is the single entry point for whoever continues the work. Read it first, then the documents it links. Last updated 2026-11-29.

## 1. Rules (always)
- **Read first:** [CLAUDE.md](../CLAUDE.md), [docs/PRODUCT.md](../docs/PRODUCT.md), [planning/BACKLOG.md](BACKLOG.md), [planning/DT-21-world-v3.md](DT-21-world-v3.md).
- **Do not** push, publish, add paid services or commit secrets. Every new asset passes [docs/MODEL_CHECKLIST.md](../docs/MODEL_CHECKLIST.md); every placement follows [docs/DECOR_RULES.md](../docs/DECOR_RULES.md).
- **Code style:** TypeScript strict, readable formatting (≤ ~140 characters per line, one statement per line), doc comments on public API. Keep `src/game/villagers.ts` from growing into one-line classes; split helpers out if you touch it a lot.
- **Do not** kill the owner's `npm run dev` (port 5173). Tests use port 5191 (`DT_PORT=5191`; already set in `playwright.config`).
- **Commits:** small, with evidence. Never commit scratch specs (`tests/e2e/zz-*.spec.ts`), screenshots or anything from the system temp folder.
- **Owner approval** is required for golden art, public release, ART_BIBLE camera changes (DT-20) and the DT-21 scope expansion.

## 2. Commands
| Purpose | Command |
|---|---|
| Typecheck | `npx tsc --noEmit` (or `node node_modules/typescript/bin/tsc --noEmit`) |
| Unit tests | `node tools/vitest.mjs run` (34 files / 127 tests; `world-overlap` and `walk-graph` build the real scene headlessly) |
| Character mesh guard | `node tools/asset-factory/coplanar_check.mjs` (exposed coplanar overlaps, duplicate/degenerate triangles) |
| E2E (headed WebGPU, Edge) | `DT_PORT=5191 npx playwright test` (6 pass, 1 skipped) |
| Build | `npm run build` |
| Blender asset (Blender 5.3; on the owner's PC at `C:/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe`) | `"<Blender>/blender.exe" -b --factory-startup --python tools/asset-factory/build.py -- --family <f> --variant <v> --views iso --ortho <n> --target-z <z>`, then `python tools/asset-factory/manifest.py` |
| Screenshots | Make a temporary spec that calls `window.__dt.setView(x, z, zoom)` and `page.screenshot`; delete the spec afterwards. |

Dev bridge (`window.__dt`, dev builds only):
- `setView(x, z, zoom)`
- `stats` (worked out when read; reading it every frame costs ~1.3 ms)
- `stuckEvents()`: walkers held up over a second that slipped through, all towns (probes)
- `santa()`
- `bike(i)`
- `people()`: x, z, rotY, sway ×N
- `activities()`: villager activity counts
- `snowmen()`
- `cars()`: x, z per vehicle
- `peopleDebug()`: activity, pose mode and value per person (same order as `people()`)
- `crossings()`, `trainWaits()`: level-crossing states and vehicles waiting for a train
- `signals()`: traffic-light controllers and their aspects

## 3. Map of the code
| Area | Files |
|---|---|
| Scene layout (all islands, vignettes, placement rules) | `src/game/firstSnow.ts` (large: layout methods per island, `offRoad`, `inDoorZone`, `lamp`, `place`, `placeWithSockets`, `stonePath`, `walkable`) |
| Islands, road specs, bridges, terrain layouts | `src/game/islands.ts`, `src/game/terrain.ts` |
| Road mesh, junctions (curb returns, splitter islands), road queries | `src/game/roads.ts` |
| Villager AI (needs, activities, carols, slide, carousel ride, snowman build, swing, duel, feed, skate, escape-road, passing) | `src/game/villagers.ts`, `src/game/pathfind.ts`, `src/game/town.ts` (walk graphs: five towns; `joinCutOff`, `settle`; guarded by `walk-graph.test.ts`) |
| Scenery dressing (gardens, groves, ground cover) | `src/game/dressing.ts`, assets `tools/asset-factory/flora.py`; overlap audit `tests/unit/world-overlap.test.ts`; report [REPORT-2026-11-30.md](REPORT-2026-11-30.md) |
| Crowds and ambient life | `audience.ts` (carol crowd), `promenade.ts` (strollers), `campfire.ts` (picnic circle), `pigeons.ts`, `bicycles.ts`, `leaves.ts`, `santa.ts` |
| Traffic v2 (checkpoint 865d8bc) | `src/game/traffic/laneGraph.ts`, `src/game/traffic/traffic.ts`; old `src/game/vehicles.ts` kept for regression |
| Rail | `src/game/rail/rail.ts` (fixed blocks, multi-car consists on bogies, `carPositions`/`aheadPoints` for level crossings), `src/game/rail/railMesh.ts` (rim route, track, station, crossing signs) |
| Island Line + commuters (DT-23) | `src/game/rail/islandLine.ts` (elevated loop, stations, viaduct, `nearIslandLine`, `inLineStation`), `src/game/commuters.ts` (walk to station, wait, board, ride, alight), a second `RailSystem` in `life.ts` (`islandRail`; never a barrier for road traffic) |
| Landmarks (DT-22) | `src/game/landmarks.ts` (Ferris wheel, light tunnel, tiki torch, sandcastle, turtle, lookout, sign, balloon), `src/game/balloons.ts` (routes), `src/game/meshKit.ts` (shared flat-shaded helpers); shader classes 12 water, 13 spinZ; frame `climate` + `aurora`; report [REPORT-2026-11-29.md](REPORT-2026-11-29.md) |
| World v3 | `src/game/worldV3.ts` (tunnel mountain with portals, `mountainHeight`, parking lot, forecourt); in `firstSnow.ts`: `layoutMall`, `layoutEcoIsland`, `layoutTropicalIsland`, `railTunnel`, `wildlife`, `fitAround`/`rectFree`; assets in `tools/asset-factory/worldv3.py` (mall_a, palm_a/b, beachhut_a, parasol_a, deer_a, fox_a, rabbit_a) and `transit.py` (train_a/b) |
| Wiring | `src/game/life.ts` (who spawns), `src/main.ts` (camera, weather, dev bridge) |
| Shaders | `src/engine/renderer/shaders/mesh.wgsl` (rig poses, bulbs twinkle cls 11, NaN-safe normals), `sky.wgsl` |
| Asset factory | `tools/asset-factory/*.py`; runtime GLBs in `assets/runtime`, manifest in `assets/manifest.json` |

## 4. Done (summary; details in [REPORT-2026-11-27.md](REPORT-2026-11-27.md))
- **World:**
  - Floating archipelago; main island r 68 with a lobed rim; plaza r 14 with a wide roundabout.
  - Organic closed boulevard; satellite loops R1/R2 as right-angle spurs.
  - Curb returns and splitter islands; no S-bent avenues.
  - Farm island (plots, greenhouses, lights) and forest island planned.
- **Town:**
  - Grand lit tree; cathedral with twin spires.
  - Carol stage with choir robes and crowd.
  - Market stalls (cocoa, ornaments, knitwear, toys).
  - Carousel with rideable bobbing horses; playground (slide, swing, seesaw, spring riders); cotton-candy cart.
  - Snowman yards (BUILD activity); picnic lawn with campfire circle; reindeer pens that wander; falling leaves.
- **Villagers:**
  - Needs-driven AI (DT-17a) with fixes: turn budget, pose blending, seated height on benches and FEED, idle separation, head-on pass-through, escape off carriageways, junction asphalt not walkable, skaters walk to the ice.
- **Traffic v2 and rail:**
  - 40 vehicles on a lane graph with A*, reservations and pedestrian yielding.
  - Lane graph fix (2026-11-28): junction connectors enter and leave at the mouth in the right lanes, cul-de-sacs turn back, and destinations come only from the largest strongly connected part. Before: 187/200 routes failed and A* re-ran every sub-step (36 fps). After: 0 failures, about 120 fps. A unit test guards it.
  - Railway on the main island rim: double track, rails flush at level crossings, crossing signs with red lamps.
  - Station at 205° aligned to the track; two red trains (Blender loco + 3 cars each, cars on bogies); cars yield to trains at crossings.
  - Rail tunnel: a mountain with portals over the tracks at the back of the main island (bearing chosen clear of crossings and the station).
- **World v3 islands (2026-11-28):**
  - Each new island: a straight link from the boulevard over its bridge into a roundabout (r 6).
  - Mall (r 22): Blender mall facing the camera over a forecourt, two parking lots with parked cars, an open-air Christmas market, a tree with presents.
  - Tropical: sand ground, turquoise lagoon, palms, tiki bar with torches, parasols with loungers; snow particles fade out over the island (`WeatherEffects.setClearZone`).
  - Eco reserve: the island road tunnels through a mountain (portals found from the ring road), ranger lodge, 5 deer, 3 foxes and 6 rabbits wandering (rabbits hop).
- **Docs:** MODEL_CHECKLIST, DECOR_RULES, DT-20 camera-rotation plan (awaiting approval), DT-21 plan.

## 5. Open work (priority order, each with acceptance)
Status key: ☐ todo · ◐ partial · ✓ done. Update this table when you finish something.

| # | Task | Status | Acceptance |
|---|---|---|---|
| 1 | **New islands placement and road links.** Keep the new islands clear of others. Link each by a straight radial road spur from the boulevard (T-junction at right angles) over its bridge to a small roundabout or loop on the island. | ✓ (links and rings; the lane graph reaches every island) | No island overlaps another (centre distance > r1 + r2 + 6). Every bridge carries a road. The lane graph reaches every island. Screenshots of each link. |
| 2 | **Tropical island.** A real warm biome: sand beach, palms (new asset), a turquoise lagoon with reef and fish/turtles, beach huts. Local climate bubble: no snowfall, no snow caps, warm light inside its radius. | ◐ (done: sand, bioluminescent lagoon, glowing reef ring, warm climate tint, palms, tiki bar and torches, string lights, bonfire, sandcastle, turtles, no snowfall. Todo: villagers, fish) | Close and far screenshots show no snow on the island; snow particles skip it; it reads as summer at night with warm lights. |
| 3 | **Mall island.** A proper mall (Blender asset: glass atrium, storefronts, signage, lights), car park with parked cars, plaza; shoppers via villager SHOP spots. | ◐ (done: planned layout `MALL_PLAN` (2026-11-29): access road from the roundabout to a parking street with 12 bays and turning aprons that traffic drives into, mall facing the aisle over a forecourt, Ferris wheel balancing it on the left, market and light tunnel below the wheel. 2026-11-30: the mall and the eco reserve have their own towns (9 and 7 villagers). Todo: cars that pull into a bay and park; the forecourt is a footprint, so shoppers use the market and the wheel instead) | Asset passes MODEL_CHECKLIST; villagers visit; cars park/route there. |
| 4 | **Eco reserve island.** Mountain mass with a **rail + road tunnel** (portals); forest and trails; animals: deer, fox, rabbit, birds, bear (simple rigged or bobbing meshes that wander); ranger hut; reserve signs. | ◐ (done: ridged massif with pines, road tunnel, lodge, lookout tower, reserve sign, deer/fox/rabbit wander; the rail tunnel is on the main rim instead. Todo: birds, bear, gravel trails) | Animals wander without leaving the island; tunnels are used by the train and cars; no clipping. |
| 5 | **Traffic v2 polish.** Cubic Bézier turn connectors (smooth turns through junctions); real two-lane arterials with lane change and overtake (MOBIL-like, ≥ 8 m from junctions); roundabout one-way with yield; vehicles never overlap or deadlock. | ◐ (v3 2026-11-29: IDM, Bezier turns, box reservation, cyclist passing; vehicle-only probe passes; browser worst 42 s at the forest one-lane box. Traffic lights at the 9 boulevard T-junctions, demand-actuated (`traffic/signals.ts`, `signal-network.test.ts`). Todo: pedestrian signal phases, cyclists obeying lights and crossings) | Unit: no overlap, no NaN, heading rate ≤ 3 rad/s. Headed 4-minute probe: no vehicle still for more than 20 s (bus dwell excepted). |
| 6 | **Rail v2.** Station on a chosen island (owner: "nhà ga chính ở đảo tùy chọn"); passing loop and single-track sections with section locking; tunnel through the eco mountain; bridges or viaducts between islands; level crossings with barriers or grade separation where rail meets road. | ◐ (done: rim double track, station on the main island, tunnel, crossing signs, consists, Island Line with 8 satellite stations and commuters, booms that lower with flashing lamps and vehicles/villagers waiting at the line (`rail/crossings.ts`, 2026-11-29). Todo: cyclists, commuters and crowds waiting at crossings, passing loop and section locking, the 1-hour block probe) | 1-hour simulation: never the same block, no deadlock, stops within 0.2 m. Headed screenshots of tunnel, station and a crossing. |
| 7 | **Network-wide road smoothness.** Minimum centre-line radius 10 m on arterials and 6 m on locals; no sharp kinks at bridge ends; every road end meets another at 75°–105°. Fix the thin light sliver at strongly curved corners (`buildCorner` fill vs curb). | ◐ (2026-11-29: seam lines across junctions and flipped curb-return ends fixed, walk graph follows the corners. Todo: the radius / angle report) | Automated check over `NET.roads` (radius / angle report) plus screenshots of every junction. |
| 8 | **Re-layout houses and vignettes** after 1–7 (DECOR_RULES): door zones clear; nothing on roads; gifts only round real trees. | ◐ (2026-11-30: overlap audit over the real scene, 70 → 0; every island dressed; owner art review pending) | Screenshot pass at zoom 1.6 over all islands; no rule violation. |
| 9 | **Verification debt.** (2026-11-29: people on carriageways measured 0 per sample after the escape fix; 2026-11-30: stuck walkers ~170 → 25 a minute after the walk-graph fixes. Satellite towns have no zebra crossings, so people there never cross their road) Watch the main-island snowball fight in the browser (kids at the forts); bench sitting heights on all bench types; Tũn and Su separation; pedestrians never on carriageways (probe: count people with `NET.onRoad` and not on a crossing). | ☐ | Probe numbers and screenshots in the report. |
| 10 | **DT-20 camera rotation.** Only after owner approval. Plan in [DT-20-camera-rotate.md](DT-20-camera-rotate.md). | ☐ blocked | Per the plan. |

Owner decisions pending (do not decide for them):
- golden art approval;
- music audition and licences;
- GitHub push / Pages;
- the DT-21 scope expansion;
- DT-20 rotation.

## 6. How to report
Append a dated section to [REPORT-2026-11-27.md](REPORT-2026-11-27.md) (or a new `REPORT-<date>.md`) with what changed, the commands run with their results, probe numbers and screenshot paths. Update the table in §5. Keep it short and factual; never claim evidence you did not produce.
