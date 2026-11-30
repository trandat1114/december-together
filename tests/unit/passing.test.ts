import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { Villagers, type NavGraph, type Person, type Town } from '../../src/game/villagers';

/**
 * People walking towards each other on a sidewalk pass instead of bumping and sticking (owner 2026-11-29). Two
 * strollers are sent to the opposite ends of a straight walk, in a 1 m sidewalk and in open ground, and on the
 * sidewalk past someone standing; nobody may get stuck (held up over a second) and nobody may walk through anyone.
 */
const dt = 1 / 60;

function corridor(halfWidth: number): Town {
  const nodes = Array.from({ length: 11 }, (_, k) => ({ id: `n${k}`, x: -10 + k * 2, z: 0 }));
  const graph: NavGraph = { nodes, edges: nodes.slice(1).map((n, k) => [nodes[k]!.id, n.id] as [string, string]) };
  const p: [number, number] = [0, 0];
  return {
    graph,
    nodeFor: {},
    seats: [],
    stall: { queue: [p], face: [0, 1], vendor: p },
    fire: { x: 50, z: 50, radius: 1 },
    carol: { x: 50, z: 50, face: [50, 51], spacing: 0.7 },
    snowball: { teamA: [50, 50], teamB: [51, 50] },
    pond: { cx: 50, cz: 50, rx: 0, rz: 0 },
    shops: [],
    walkable: (_x, z) => Math.abs(z) <= halfWidth,
  };
}

type Inner = {
  setPosition(i: number, x: number, z: number): void;
  startWander(i: number): void;
  routeToNode(i: number, node: number): void;
  activitySpot: Int32Array;
  activityDuration: Float32Array;
  ghost: Float32Array;
};

function walkers(halfWidth: number, starts: [number, number, number][]): { v: Villagers; inner: Inner; x: (i: number) => number; z: (i: number) => number } {
  const world = new World(64);
  const c = registerCoreComponents(world);
  const cast: Person[] = starts.map((_, i) => ({ mesh: 1, scale: 0.72, seed: 300 + i, kind: 'adult', role: 'stroller' }));
  const v = new Villagers(world, c, () => 0, corridor(halfWidth), { people: cast }, { snowball: 2, cup: 3 });
  const inner = v as unknown as Inner;
  const x = (i: number): number => c.Transform.x[entityIndex(v.entities[i]!)]!;
  const z = (i: number): number => c.Transform.z[entityIndex(v.entities[i]!)]!;
  starts.forEach(([sx, sz], i) => inner.setPosition(i, sx, sz));
  return { v, inner, x, z };
}

/** Send person i strolling to node `goal` (-1: stand where they are). */
function send(inner: Inner, i: number, goal: number): void {
  inner.startWander(i);
  inner.activityDuration[i] = 999;
  if (goal >= 0) {
    inner.activitySpot[i] = goal;
    inner.routeToNode(i, goal);
  }
}

function run(halfWidth: number, starts: [number, number, number][], seconds: number): { minGap: number; stuck: number; reached: boolean[] } {
  const { v, inner, x, z } = walkers(halfWidth, starts);
  starts.forEach(([, , goal], i) => send(inner, i, goal));
  let minGap = Infinity;
  const reached = starts.map(() => false);
  for (let step = 0; step < seconds / dt; step += 1) {
    v.update(dt, step * dt, false);
    for (let i = 0; i < starts.length; i += 1) {
      const goal = starts[i]![2];
      if (goal >= 0 && Math.abs(x(i) - (-10 + goal * 2)) < 0.5) reached[i] = true;
      for (let j = i + 1; j < starts.length; j += 1) minGap = Math.min(minGap, Math.hypot(x(i) - x(j), z(i) - z(j)));
    }
  }
  return { minGap, stuck: v.stuckEvents, reached };
}

describe('passing', () => {
  it('two people meeting head-on on a 1 m sidewalk keep to their sides and pass', () => {
    const r = run(0.5, [[-8, 0, 10], [8, 0, 0]], 40);
    expect(r.stuck).toBe(0);
    expect(r.minGap).toBeGreaterThan(0.3);
    expect(r.reached).toEqual([true, true]);
  });

  it('meeting head-on in open ground they pass without slowing to a halt', () => {
    const r = run(3, [[-8, 0.05, 10], [8, -0.05, 0]], 40);
    expect(r.stuck).toBe(0);
    expect(r.minGap).toBeGreaterThan(0.35);
    expect(r.reached).toEqual([true, true]);
  });

  it('a walker goes round someone standing on the sidewalk', () => {
    const r = run(0.5, [[-8, 0, 10], [0, 0, -1]], 40);
    expect(r.stuck).toBe(0);
    expect(r.minGap).toBeGreaterThan(0.3);
    expect(r.reached[0]).toBe(true);
  });
});
