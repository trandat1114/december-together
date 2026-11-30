import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { CrossingStates, type LevelCrossing } from '../../src/game/rail/crossings';
import { RailSystem } from '../../src/game/rail/rail';
import { RAIL_ROUTE, RAIL_ROUTE_INNER, RAIL_STATION_DISTANCE, RAIL_STATION_DISTANCE_INNER } from '../../src/game/rail/railMesh';
import { LaneGraph } from '../../src/game/traffic/laneGraph';
import { Traffic, type TrafficSpec } from '../../src/game/traffic/traffic';

/**
 * The real town network with both trains and the level crossings (life.ts wiring without the renderer): vehicles wait
 * at the crossings for the trains, never stand on the tracks while a train passes, and the network keeps flowing.
 * Time spent waiting for a train is reported apart from the standstill clock (it can legitimately exceed 20 s).
 */
describe('traffic and trains on the real town network', () => {
  it('waits for the trains at the level crossings without deadlock or anyone on the tracks under a train', async () => {
    const { NET, railCrossings } = await import('../../src/game/firstSnow');
    const graph = new LaneGraph(NET, 0.85);
    const world = new World(1024);
    const c = registerCoreComponents(world);
    const sizes = [[0.97, 0.515], [1.15, 0.515], [1.67, 0.565]];
    const specs: TrafficSpec[] = Array.from({ length: 40 }, (_, i) => {
      const seed = 700 + i * 19;
      const [halfLength, halfWidth] = sizes[i % 3]!;
      const route = { start: graph.destination(seed), destination: graph.destination(seed + 131) };
      return { mesh: 1, speed: 1.35 + (i % 5) * 0.12, seed, ...route, halfLength, halfWidth };
    });
    const traffic = new Traffic(world, c, () => 0, graph, specs);
    const consist = [{ mesh: 1, length: 3.4 }, { mesh: 1, length: 3.6 }, { mesh: 1, length: 3.6 }, { mesh: 1, length: 3.6 }];
    const rail = new RailSystem(world, c, () => 0, [
      { id: 'town-loop-outer', points: RAIL_ROUTE, closed: true, blocks: 12 },
      { id: 'town-loop-inner', points: RAIL_ROUTE_INNER, closed: true, blocks: 12 },
    ], [
      { id: 'main-station-outer', track: 'town-loop-outer', distance: RAIL_STATION_DISTANCE, dwell: 7 },
      { id: 'main-station-inner', track: 'town-loop-inner', distance: RAIL_STATION_DISTANCE_INNER, dwell: 7 },
    ], [
      { mesh: 1, speed: 3.2, seed: 901, track: 'town-loop-outer', startT: 0.1, cars: consist, gap: 0.35 },
      { mesh: 1, speed: 3.0, seed: 907, track: 'town-loop-inner', startT: 0.58, cars: consist, gap: 0.35 },
    ]);
    const levelCrossings: LevelCrossing[] = railCrossings().map(([x, z, rx, rz, half, road]) => ({ x, z, rx, rz, half, road }));
    const crossings = new CrossingStates(levelCrossings, rail);
    traffic.setCrossings(levelCrossings);
    const flags = new Uint8Array(levelCrossings.length);
    const scratch = new Float32Array(2 * 128);
    const barriers = new Float32Array(2 * 64);
    const trainXZ = new Float32Array(2 * 16);
    const T = c.Transform;
    const ids = traffic.entities.map((e) => entityIndex(e));
    const dt = 1 / 60;
    const seconds = Number(process.env.PROBE_SECONDS ?? 240);
    let underTrain = 0;
    let boxHeld = 0;
    let closures = 0;
    const wasClosed = levelCrossings.map(() => false);
    for (let step = 0; step < 60 * seconds; step += 1) {
      rail.update(dt, step * dt);
      crossings.update(dt);
      crossings.flags(flags);
      traffic.setCrossingFlags(flags);
      // the same safety net as life.ts: the trains and the track just ahead of them are hard obstacles
      const nr = Math.min(rail.carPositions(scratch), 48);
      barriers.set(scratch.subarray(0, nr * 2));
      const na = Math.min(rail.aheadPoints(scratch, 4, 3), 64 - nr);
      barriers.set(scratch.subarray(0, na * 2), nr * 2);
      traffic.setBarriers(barriers, nr + na);
      traffic.update(dt, step * dt, new Float32Array(0), 0);
      levelCrossings.forEach((cr, k) => {
        const closed = crossings.closed(k);
        if (closed && !wasClosed[k]) closures += 1;
        wasClosed[k] = closed;
      });
      if (step % 6 !== 0) continue;
      // samples of a vehicle holding a junction box while it waits for a train (others may need that box)
      for (const d of traffic.diagnose()) if (d.box >= 0 && d.train > 0) boxHeld += 1;
      // a vehicle on the tracks (its centre within the ballast, on the carriageway) while a train car is on the road
      const nt = rail.carPositions(trainXZ);
      for (const cr of levelCrossings) {
        let train = false;
        for (let k = 0; k < nt; k += 1) if (Math.hypot(trainXZ[k * 2]! - cr.x, trainXZ[k * 2 + 1]! - cr.z) < cr.half + 1.9) train = true;
        if (!train) continue;
        for (const i of ids) {
          const dx = T.x[i]! - cr.x;
          const dz = T.z[i]! - cr.z;
          if (Math.abs(dx * cr.rx + dz * cr.rz) < 2.0 && Math.abs(-dx * cr.rz + dz * cr.rx) < cr.road) underTrain += 1;
        }
      }
    }
    const stats = traffic.stats;
    const worst = traffic.worst >= 0 ? JSON.stringify(traffic.diagnose()[traffic.worst]) : '';
    console.log('crossing probe', worst, JSON.stringify({ ...stats, closures, underTrain, boxHeld, crossings: levelCrossings.length }));
    expect(closures).toBeGreaterThan(4);
    expect(stats.railStops).toBeGreaterThan(0);
    expect(underTrain).toBe(0);
    // nobody waits for a train while holding a junction box (the deterministic run has none)
    expect(boxHeld).toBe(0);
    expect(stats.breakers).toBe(0);
    // standstill other than waiting for a train
    expect(stats.maxStill).toBeLessThan(20);
  }, 180_000);
});
