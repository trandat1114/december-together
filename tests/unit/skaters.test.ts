import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { Villagers, type NavGraph, type Person, type Town } from '../../src/game/villagers';

/**
 * Skaters glide round their pond (2026-11-30: the lake island's skaters stood frozen on the ice; their skating
 * velocity was never applied, and every three seconds each counted as a stuck walker).
 */
const dt = 1 / 60;
const POND = { cx: 0, cz: 0, rx: 3.96, rz: 2.42 };

function rink(): Town {
  const nodes = [{ id: 'a', x: -8, z: -6 }, { id: 'b', x: 8, z: -6 }];
  const graph: NavGraph = { nodes, edges: [['a', 'b']] };
  const far: [number, number] = [50, 50];
  return {
    graph,
    nodeFor: {},
    seats: [],
    stall: { queue: [far], face: [50, 51], vendor: far },
    fire: { x: 50, z: 50, radius: 1 },
    carol: { x: 50, z: 50, face: [50, 51], spacing: 0.7 },
    snowball: { teamA: [50, 50], teamB: [51, 50] },
    pond: POND,
    shops: [],
    walkable: () => true,
  };
}

describe('skaters', () => {
  it('glide round the pond and stay on the ice', () => {
    const world = new World(64);
    const c = registerCoreComponents(world);
    const cast: Person[] = [0, 1, 2, 3].map((i) => ({ mesh: 1, scale: 0.72, seed: 700 + i, kind: 'adult', role: 'skater' }));
    const v = new Villagers(world, c, () => 0, rink(), { people: cast }, { snowball: 2, cup: 3 });
    const x = (i: number): number => c.Transform.x[entityIndex(v.entities[i]!)]!;
    const z = (i: number): number => c.Transform.z[entityIndex(v.entities[i]!)]!;
    const travelled = [0, 0, 0, 0];
    let worstRim = 0;
    let lx = [0, 1, 2, 3].map(x);
    let lz = [0, 1, 2, 3].map(z);
    for (let step = 0; step < 60 * 25; step += 1) {
      v.update(dt, step * dt, false);
      for (let i = 0; i < 4; i++) {
        if (v.debug(i).activity !== 'skate') continue;
        travelled[i]! += Math.hypot(x(i) - lx[i]!, z(i) - lz[i]!);
        const q = Math.hypot((x(i) - POND.cx) / POND.rx, (z(i) - POND.cz) / POND.rz);
        worstRim = Math.max(worstRim, q);
      }
      lx = [0, 1, 2, 3].map(x);
      lz = [0, 1, 2, 3].map(z);
    }
    // every skater went at least most of a lap (about 20 m at 0.9 m/s over 25 s), never left the loop's ice
    for (const d of travelled) expect(d).toBeGreaterThan(12);
    expect(worstRim).toBeLessThan(1.3);
    expect(v.stuckEvents).toBe(0);
  });
});
