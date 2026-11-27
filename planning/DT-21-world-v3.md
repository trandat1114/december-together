# DT-21: World v3 (islands, transport network, rail, new islands)

Owner request 2026-11-27, summarised:
- **Islands and roads.** Re-arrange the islands and roads into one well-connected network: smooth curves, no sharp angles, junctions big enough for vehicles to turn naturally.
- **Three new islands:** shopping mall; wild eco-tourism with mountains, many animals and a reserve; a Hawaii-climate island (warm summer sun) for marine life, even at Christmas.
- **Railway.** A network round the town with 2 red trains that never collide and one main station, plus a tunnel through a mountain for the train and one for the road.
- **Traffic.** Vehicles drive any route (not fixed loops), change lane to overtake slower vehicles, and never deadlock.
- **Afterwards:** re-place houses and vignettes, following [DECOR_RULES.md](../docs/DECOR_RULES.md).

Owner approval is still needed for the expanded scope (beyond P1 in PRODUCT.md) and before release. Budget: zero spend.

## Local recovery checkpoint — 2026-11-27

The handoff was recovered from this file after the Claude session reached its time limit. A local first pass is implemented and verified, but this task is not release-complete:

| Area | Local result | Remaining gap |
|---|---|---|
| Traffic | Directed `LaneGraph` + A* routing, pedestrian yielding, junction reservations, 40 deterministic vehicles and bounded overtaking in `src/game/traffic/` | Straight connector edges, no long-duration no-standstill probe yet |
| Rail | Fixed-block `RailSystem`, station dwell, two parallel loop tracks, two procedural red trains and station/rail meshes | Passing-loop switching and real mountain tunnel remain |
| New islands | Mall, eco reserve and tropical procedural first-pass meshes/layouts integrated into `FirstSnowScene` | Art review, richer wildlife species and local weather bubble remain |
| Verification | Typecheck, 21 unit-test files / 89 tests, production build and headed WebGPU E2E pass | Owner review and broader hardware coverage remain |

Files changed for the checkpoint are listed in `planning/REPORT-2026-11-27.md`. No push or publication was performed.

## Architecture
| Layer | Owner | Contract |
|---|---|---|
| Island plan + road geometry (`islands.ts`, `roads.ts`) | Claude | `RoadSpec` per road. Arterials are 2+2 lanes (6.4 m); locals are 1+1 (3.2 m). Minimum centre-line curve radius: 10 m on arterials, 6 m on locals. Junction corner radius = walk + 2.5 m. Every road end meets another road at 75°–105° (no Y-forks). |
| Lane graph (`traffic/laneGraph.ts`) | **Codex DT-21b** | Built from `RoadNet`: one lane polyline per direction per lane, plus turn connectors (cubic Bézier) at every junction and roundabout entry/exit. |
| Traffic (`traffic/traffic.ts`) | **Codex DT-21b** | Vehicles route (A*) between random destinations over the lane graph and follow the vehicle ahead (IDM). They change lane to overtake slower vehicles, use junction conflict zones with first-come reservation and roundabout yield, and yield to people and bikes with deadlock breakers. Output per vehicle: x, z, heading. Deterministic; at least 40 vehicles within 0.5 ms per step. |
| Rail logic (`rail/rail.ts`) | **Codex DT-21c** | Track graph from polylines (double-track loop, station platform tracks, passing loop). Fixed blocks with reservation: a train enters a block only after reserving it and the next stopping distance. Two trains, never in the same block. Station dwell, acceleration and braking. Output: each car's x, y, z, heading. |
| Rail and road geometry, tunnels, mountains, station, trains (assets and meshes) | Claude | Track mesh (ballast, sleepers, rails), viaduct and bridge decks, a tunnel portal through the eco-island mountain, a station building, a red train (locomotive + 3 cars, Blender). |
| New islands | Claude | **Mall:** mall building, parking, plaza. **Eco reserve:** mountains with a tunnel, forest, wildlife (deer, fox, rabbit, birds, bear), ranger hut, trails. **Tropical:** a local warm "climate bubble" with no snow, sand, palms, lagoon, reef, fish, turtles, beach huts. |
| Re-layout + rules | Claude | Houses and vignettes placed after the network; [DECOR_RULES.md](../docs/DECOR_RULES.md); evidence screenshots. |

## Phases
1. **World plan v3 (Claude)**
   - Place 10 islands: main + 6 existing + 3 new.
   - Arterial ring through the islands; spurs and locals.
   - Rail alignment and tunnels.
   - Re-layout.
2. **Traffic v2 (Codex DT-21b, in parallel)**
   - Tests run against synthetic road nets.
   - Claude integrates it on the v3 network.
3. **Rail (Codex DT-21c logic, in parallel; Claude assets)**
   - Integrate.
   - Verify no collision in a 1-hour simulation.
4. **New island content (Claude)**
5. **Evidence (Claude)**
   - Run the probes: no vehicle standing more than 20 s; no train conflict; no person on the carriageway.
   - Take screenshots, update the report.
   - Owner review.
