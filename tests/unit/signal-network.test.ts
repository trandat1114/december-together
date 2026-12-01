import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { CrossingStates, type LevelCrossing } from '../../src/game/rail/crossings';
import { RailSystem } from '../../src/game/rail/rail';
import { RAIL_ROUTE, RAIL_ROUTE_INNER, RAIL_STATION_DISTANCE, RAIL_STATION_DISTANCE_INNER } from '../../src/game/rail/railMesh';
import { SignalAspect, TrafficSignals, townLaneGraph, townSignals } from '../../src/game/traffic/signals';
import { Traffic, type TrafficSpec } from '../../src/game/traffic/traffic';

/** Oriented boxes (centre, heading, half length, half width) overlap by more than `tol` (separating axis test). */
function overlap(a: number[], b: number[], tol: number): boolean {
  const axes = [a[2]!, b[2]!].flatMap((h) => [[Math.sin(h), Math.cos(h)], [Math.cos(h), -Math.sin(h)]]);
  const corners = (o: number[]): number[][] => {
    const f = [Math.sin(o[2]!), Math.cos(o[2]!)];
    const r = [Math.cos(o[2]!), -Math.sin(o[2]!)];
    const at = (u: number, v: number): number[] => [o[0]! + f[0]! * o[3]! * u + r[0]! * o[4]! * v, o[1]! + f[1]! * o[3]! * u + r[1]! * o[4]! * v];
    return [at(1, 1), at(1, -1), at(-1, -1), at(-1, 1)];
  };
  const ca = corners(a);
  const cb = corners(b);
  for (const [ax, az] of axes) {
    const pa = ca.map(([x, z]) => x! * ax! + z! * az!);
    const pb = cb.map(([x, z]) => x! * ax! + z! * az!);
    if (Math.min(...pa) > Math.max(...pb) - tol || Math.min(...pb) > Math.max(...pa) - tol) return false;
  }
  return true;
}

/**
 * The whole town traffic as life.ts wires it: 40 vehicles, cyclists, both trains with the level crossings, and the
 * traffic lights at the street junctions. Waiting at a red light and for a train is reported apart from the standstill
 * clock; everything else must keep moving (no standstill over 20 s, no breaker, no overlap, nobody on the tracks under
 * a train, nobody holding a junction box while it waits at a light). Every side road gets its green.
 */
describe('traffic with lights and trains on the real town network', () => {
  it('flows through the signalised junctions for four minutes', async () => {
    const { NET, railCrossings } = await import('../../src/game/firstSnow');
    const graph = townLaneGraph(NET);
    const plan = townSignals(NET, railCrossings());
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
    const signals = new TrafficSignals(plan);
    traffic.setSignals(plan.approaches);
    // cyclists on the kerb side of the ring and the planned local legacy roads, as in the vehicle-only probe
    const lanes = ['ring', 'ring_market', 'ring_hamlet', 'ring_workshop', 'ring_forest', 'ring_lake', 'ring_farm'].flatMap((id) => {
      const road = NET.roads.find((r) => r.spec.id === id);
      return road ? ([1, -1] as const).map((dir) => road.lane(id === 'ring' ? road.half - 0.35 : 0.98, dir)) : [];
    });
    const bikes = lanes.map((lane, k) => ({ lane, i: (k * 37) % lane.length, f: 0, v: 1.15 + (k % 3) * 0.1 }));
    const bikeXZ = new Float32Array(bikes.length * 2);
    const moveBikes = (step: number): void => {
      bikes.forEach((b, k) => {
        let d = b.v * step;
        while (d > 0) {
          const p = b.lane[b.i]!;
          const q = b.lane[(b.i + 1) % b.lane.length]!;
          const seg = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6;
          const left = seg * (1 - b.f);
          if (d < left) {
            b.f += d / seg;
            d = 0;
          } else {
            d -= left;
            b.f = 0;
            b.i = (b.i + 1) % b.lane.length;
          }
        }
        const p = b.lane[b.i]!;
        const q = b.lane[(b.i + 1) % b.lane.length]!;
        bikeXZ[k * 2] = p[0] + (q[0] - p[0]) * b.f;
        bikeXZ[k * 2 + 1] = p[1] + (q[1] - p[1]) * b.f;
      });
    };
    const flags = new Uint8Array(levelCrossings.length);
    const demand = new Uint8Array(plan.approaches.length);
    const scratch = new Float32Array(2 * 128);
    const barriers = new Float32Array(2 * 64);
    const trainXZ = new Float32Array(2 * 16);
    const T = c.Transform;
    const ids = traffic.entities.map((e) => entityIndex(e));
    const dt = 1 / 60;
    const seconds = Number(process.env.PROBE_SECONDS ?? 240);
    let underTrain = 0;
    let heldOnRed = 0;
    let overlaps = 0;
    const greens = plan.approaches.map(() => 0);
    const wasGreen = plan.approaches.map(() => false);
    for (let step = 0; step < 60 * seconds; step += 1) {
      moveBikes(dt);
      traffic.setBicycles(bikeXZ, bikes.length);
      rail.update(dt, step * dt);
      crossings.update(dt);
      crossings.flags(flags);
      traffic.setCrossingFlags(flags);
      const nr = Math.min(rail.carPositions(scratch), 48);
      barriers.set(scratch.subarray(0, nr * 2));
      const na = Math.min(rail.aheadPoints(scratch, 4, 3), 64 - nr);
      barriers.set(scratch.subarray(0, na * 2), nr * 2);
      traffic.setBarriers(barriers, nr + na);
      traffic.signalDemand(demand);
      signals.update(dt, demand);
      traffic.setSignalAspects(signals.aspects);
      traffic.update(dt, step * dt, new Float32Array(0), 0);
      plan.approaches.forEach((_, a) => {
        const green = signals.aspects[a] === SignalAspect.GREEN;
        if (green && !wasGreen[a]) greens[a] = greens[a]! + 1;
        wasGreen[a] = green;
      });
      if (step % 6 !== 0) continue;
      for (const d of traffic.diagnose()) if (d.box >= 0 && d.signal > 0) heldOnRed += 1;
      const bodies = ids.map((i, k) => [T.x[i]!, T.z[i]!, T.rotY[i]!, specs[k]!.halfLength!, specs[k]!.halfWidth!]);
      for (let a = 0; a < bodies.length; a += 1) {
        for (let b = a + 1; b < bodies.length; b += 1) if (overlap(bodies[a]!, bodies[b]!, 0.12)) overlaps += 1;
      }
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
    const sideGreens = plan.approaches.reduce((n, a, k) => n + (a.phase > 0 ? greens[k]! : 0), 0);
    const extra = { underTrain, heldOnRed, overlaps, sideGreens, approaches: plan.approaches.length };
    console.log('signal probe', worst, JSON.stringify({ ...stats, ...extra }));
    // every side road was served, the lights stopped vehicles, and nothing deadlocked
    expect(plan.approaches.every((a, k) => a.phase === 0 || greens[k]! > 0)).toBe(true);
    expect(stats.redStops).toBeGreaterThan(20);
    expect(stats.breakers).toBe(0);
    expect(stats.maxStill).toBeLessThan(20);
    expect(underTrain).toBe(0);
    expect(heldOnRed).toBe(0);
    expect(overlaps).toBe(0);
  }, 180_000);
});
