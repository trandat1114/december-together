import { describe, expect, it } from 'vitest';
import { registerCoreComponents, World, entityIndex } from '../../src/engine/ecs';
import { LaneGraph } from '../../src/game/traffic/laneGraph';
import { Traffic, type TrafficSpec } from '../../src/game/traffic/traffic';

/** Oriented boxes (centre, heading, half length, half width) overlap by more than `tol` (separating axis test). */
function overlap(a: number[], b: number[], tol: number): boolean {
  const axes = [a[2]!, b[2]!].flatMap((h) => [[Math.sin(h), Math.cos(h)], [Math.cos(h), -Math.sin(h)]]);
  const corners = (o: number[]): number[][] => {
    const f = [Math.sin(o[2]!), Math.cos(o[2]!)];
    const r = [Math.cos(o[2]!), -Math.sin(o[2]!)];
    return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [o[0]! + f[0]! * o[3]! * u! + r[0]! * o[4]! * v!, o[1]! + f[1]! * o[3]! * u! + r[1]! * o[4]! * v!]);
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

describe('traffic on the real town network', () => {
  it('keeps 40 vehicles flowing for four minutes with cyclists: no standstill over 20 s, no overlap, smooth turns', async () => {
    const { NET } = await import('../../src/game/firstSnow');
    const graph = new LaneGraph(NET, 0.85);
    const world = new World(512);
    const c = registerCoreComponents(world);
    const sizes = [[0.97, 0.515], [1.15, 0.515], [1.67, 0.565]];
    const specs: TrafficSpec[] = Array.from({ length: 40 }, (_, i) => {
      const seed = 700 + i * 19;
      return { mesh: 1, speed: 1.35 + (i % 5) * 0.12, seed, start: graph.destination(seed), destination: graph.destination(seed + 131), halfLength: sizes[i % 3]![0], halfWidth: sizes[i % 3]![1] };
    });
    const traffic = new Traffic(world, c, () => 0, graph, specs);
    // cyclists riding the kerb side of the ring and the planned local legacy roads, slower than most cars
    const lanes = ['ring', 'ring_market', 'ring_hamlet', 'ring_workshop', 'ring_forest', 'ring_lake', 'ring_farm'].flatMap((id) => {
      const road = NET.roads.find((r) => r.spec.id === id);
      return road ? ([1, -1] as const).map((dir) => road.lane(id === 'ring' ? road.half - 0.35 : 0.98, dir)) : [];
    });
    const bikes = lanes.map((lane, k) => ({ lane, i: (k * 37) % lane.length, f: 0, v: 1.15 + (k % 3) * 0.1 }));
    const bikeXZ = new Float32Array(bikes.length * 2);
    const moveBikes = (dt: number): void => {
      bikes.forEach((b, k) => {
        let d = b.v * dt;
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
    const T = c.Transform;
    const ids = traffic.entities.map((e) => entityIndex(e));
    let overlaps = 0;
    let updateMs = 0;
    let maxYawRate = 0;
    const prevHeading = ids.map((i) => T.rotY[i]!);
    const dt = 1 / 60;
    const seconds = Number(process.env.PROBE_SECONDS ?? 240);
    for (let step = 0; step < 60 * seconds; step += 1) {
      moveBikes(dt);
      traffic.setBicycles(bikeXZ, bikes.length);
      const t0 = performance.now();
      traffic.update(dt, step * dt, new Float32Array(0), 0);
      updateMs += performance.now() - t0;
      if (process.env.TRAFFIC_DEBUG && step % 600 === 0 && step > 0) {
        const stuck = traffic.diagnose().filter((d) => d.still > 8);
        if (stuck.length) console.log(`t=${step / 60}s stuck`, JSON.stringify(stuck));
      }
      if (step % 6 === 0) {
        const boxes = ids.map((i, k) => [T.x[i]!, T.z[i]!, T.rotY[i]!, specs[k]!.halfLength!, specs[k]!.halfWidth!]);
        for (let a = 0; a < boxes.length; a += 1) for (let b = a + 1; b < boxes.length; b += 1) if (overlap(boxes[a]!, boxes[b]!, 0.12)) {
          overlaps += 1;
        }
      }
      ids.forEach((i, k) => {
        let d = T.rotY[i]! - prevHeading[k]!;
        d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
        maxYawRate = Math.max(maxYawRate, Math.abs(d) / dt);
        prevHeading[k] = T.rotY[i]!;
        expect(Number.isFinite(T.x[i]!) && Number.isFinite(T.z[i]!)).toBe(true);
      });
    }
    const stats = traffic.stats;
    console.log('network probe', traffic.worst >= 0 ? JSON.stringify(traffic.diagnose()[traffic.worst]) : '', JSON.stringify({ ...stats, updateMsPerStep: +(updateMs / (60 * seconds)).toFixed(3), overlaps, maxYawRate: Math.round(maxYawRate * 100) / 100, bikes: bikes.length }));
    expect(stats.maxStill).toBeLessThan(20);
    expect(overlaps).toBe(0);
    expect(stats.breakers).toBe(0);
    expect(stats.overtakes).toBeGreaterThan(0);
    expect(maxYawRate).toBeLessThan(3);
    // budget: 40 vehicles well under a millisecond per fixed step (lenient for slow CI machines)
    expect(updateMs / (60 * seconds)).toBeLessThan(2);
  }, 120_000);
});
