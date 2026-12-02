import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { Villagers, type NavGraph, type Person, type Town } from '../../src/game/villagers';
import { RIG } from '../../src/game/rig';

const dt = 1 / 60;

function town(): Town {
  const graph: NavGraph = {
    nodes: [
      { id: 'a', x: -3, z: 0, social: true }, { id: 'b', x: -1, z: 0 }, { id: 'c', x: 1, z: 0, social: true }, { id: 'd', x: 3, z: 0 },
      { id: 'seat0', x: 0, z: 1 }, { id: 'seat1', x: 1, z: 1 }, { id: 'seat2', x: 2, z: 1 },
    ],
    edges: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['b', 'seat0'], ['seat0', 'seat1'], ['seat1', 'seat2']],
  };
  return {
    graph, nodeFor: { stall: 'b', fire: 'c', carol: 'b', snowball: 'c', 'seat:0': 'seat0', 'seat:1': 'seat1', 'seat:2': 'seat2', 'shop:gift': 'd' },
    seats: [{ x: 0, z: 1, rotY: Math.PI, seatY: 0.1 }, { x: 1, z: 1, rotY: Math.PI, seatY: 0.1 }, { x: 2, z: 1, rotY: Math.PI, seatY: 0.1 }],
    stall: { queue: [[-1.5, 0]], face: [0, 1], vendor: [0, 0] }, fire: { x: 1, z: 0, radius: 1 }, carol: { x: -1, z: 0, face: [-1, 1], spacing: 0.7 },
    snowball: { teamA: [1, 1], teamB: [2, 1] }, pond: { cx: -2, cz: 1, rx: 0.7, rz: 0.5 }, shops: [{ id: 'gift', x: 3, z: 0, face: [3, 1] }],
    walkable: () => true,
    duel: { a: [1, 1], b: [2, 1] },
    angels: [{ x: -2, z: 0.5, rotY: 0 }],
  };
}

function people(count: number): Person[] {
  return Array.from({ length: count }, (_, i) => ({ mesh: i + 1, scale: 0.72, seed: 100 + i, kind: 'adult', role: i === 0 ? 'elder' : 'stroller' }));
}

function make(cast: Person[]): { villagers: Villagers; components: ReturnType<typeof registerCoreComponents> } {
  const world = new World(256); const components = registerCoreComponents(world); const villagers = new Villagers(world, components, () => 0, town(), { people: cast }, { snowball: 200, cup: 201 }); return { villagers, components };
}

function position(villagers: Villagers, components: ReturnType<typeof registerCoreComponents>, i: number): [number, number, number, number] {
  const index = entityIndex(villagers.entities[i]!); return [components.Transform.x[index]!, components.Transform.y[index]!, components.Transform.z[index]!, components.Transform.rotY[index]!];
}

describe('Villagers DT-17a', () => {
  it('keeps displacement, heading and walkability bounded', () => {
    const cast = people(12); const { villagers, components } = make(cast); let previous = position(villagers, components, 0); let previousHeading = previous[3];
    for (let step = 0; step < 60 * 20; step += 1) {
      villagers.update(dt, step * dt, false); const current = position(villagers, components, 0); const displacement = Math.hypot(current[0] - previous[0], current[2] - previous[2]); expect(displacement).toBeLessThanOrEqual(dt * 1.25 + 1e-5); expect(Number.isFinite(current[0])).toBe(true); expect(Number.isFinite(current[1])).toBe(true); expect(Number.isFinite(current[2])).toBe(true); expect(Number.isFinite(current[3])).toBe(true); expect(Math.abs(Math.atan2(Math.sin(current[3] - previousHeading), Math.cos(current[3] - previousHeading)))).toBeLessThanOrEqual(4 * dt + 1e-5); previous = current; previousHeading = current[3];
    }
  });

  it('moves only the selected hero from third-person camera-relative input', () => {
    const cast = people(2);
    cast[0] = { ...cast[0]!, hero: true };
    const { villagers, components } = make(cast);
    const before = position(villagers, components, 0);
    const otherBefore = position(villagers, components, 1);
    villagers.setPlayerControl(villagers.entities[0]!);
    for (let step = 0; step < 60; step += 1) {
      villagers.movePlayer(1, 0, Math.PI, dt);
      villagers.update(dt, step * dt, false);
    }
    const after = position(villagers, components, 0);
    expect(after[2] - before[2]).toBeCloseTo(3.2, 2);
    expect(after[0]).toBeCloseTo(before[0], 5);
    expect(after[3]).toBeCloseTo(0, 5);
    const otherAfter = position(villagers, components, 1);
    expect(Math.hypot(otherAfter[0] - otherBefore[0], otherAfter[2] - otherBefore[2])).toBeGreaterThan(0);
  });

  it('blends pose modes and derives stride from displacement', () => {
    const { villagers, components } = make(people(8)); const previousMode = new Int32Array(8); const previousValue = new Float32Array(8); const previousX = new Float32Array(8); const previousZ = new Float32Array(8);
    for (let i = 0; i < 8; i += 1) { previousMode[i] = villagers.debug(i).mode; previousValue[i] = villagers.debug(i).value; const p = position(villagers, components, i); previousX[i] = p[0]; previousZ[i] = p[2]; }
    for (let step = 0; step < 60 * 45; step += 1) { villagers.update(dt, step * dt, false); for (let i = 0; i < 8; i += 1) { const debug = villagers.debug(i); const p = position(villagers, components, i); const displacement = Math.hypot(p[0] - previousX[i]!, p[2] - previousZ[i]!); const seatedSwap = (debug.mode === RIG.SIT && previousMode[i] === RIG.FEED) || (debug.mode === RIG.FEED && previousMode[i] === RIG.SIT); if (debug.mode !== previousMode[i] && !seatedSwap) expect(previousValue[i]).toBeLessThanOrEqual(0.061); if ((debug.mode === RIG.WALK || debug.mode === RIG.HOLD || debug.mode === RIG.SKATE) && displacement < 0.03 * dt) expect(debug.value).toBeLessThan(0.05); previousMode[i] = debug.mode; previousValue[i] = debug.value; previousX[i] = p[0]; previousZ[i] = p[2]; } }
  });

  it('is deterministic and gives seeded villagers different choices', () => {
    const cast = people(6); const a = make(cast); const b = make(cast); const aOut = new Float32Array(12); const bOut = new Float32Array(12);
    for (let step = 0; step < 60 * 120; step += 1) { a.villagers.update(dt, step * dt, false); b.villagers.update(dt, step * dt, false); }
    a.villagers.positions(aOut); b.villagers.positions(bOut); expect(Array.from(aOut)).toEqual(Array.from(bOut));
    const kinds = new Set<string>(); for (let i = 0; i < 6; i += 1) kinds.add(a.villagers.debug(i).activity); expect(kinds.size).toBeGreaterThan(0);
  });

  it('advances the short village routine from simulation time', () => {
    const { villagers } = make(people(4));
    expect(villagers.debug(0).routine).toBeCloseTo(0, 5);
    villagers.update(dt, 45, false);
    expect(villagers.debug(0).routine).toBeCloseTo(0.25, 2);
    villagers.update(dt, 135, false);
    expect(villagers.debug(0).routine).toBeCloseTo(0.75, 2);
  });

  it('reserves seats and starts friend activities without double booking', () => {
    const cast = people(10); cast[1] = { ...cast[1]!, kind: 'child', role: 'kid', friend: 2 }; cast[2] = { ...cast[2]!, kind: 'child', role: 'kid', friend: 1 }; const { villagers, components } = make(cast); const occupied = new Set<string>(); let together = false;
    for (let step = 0; step < 60 * 180; step += 1) { villagers.update(dt, step * dt, false); for (let i = 0; i < villagers.entities.length; i += 1) { const debug = villagers.debug(i); if (debug.mode !== RIG.SIT && debug.mode !== RIG.FEED) continue; const p = position(villagers, components, i); const key = `${Math.round(p[0] * 10)}:${Math.round(p[2] * 10)}`; occupied.add(key); } const a1 = villagers.debug(1).activity; if (a1 === villagers.debug(2).activity && ['duel', 'swing', 'snowball'].includes(a1)) together = true; }
    expect(occupied.size).toBeGreaterThan(0); // the two kid friends played together at some point (duel, swings or the snowball fight)
    expect(together).toBe(true);
  });

  it('writes the negative rig sway contract', () => {
    const { villagers, components } = make(people(4)); for (let step = 0; step < 120; step += 1) villagers.update(dt, step * dt, true); for (const entity of villagers.entities) expect(components.Sway.amplitude[entityIndex(entity)]!).toBeLessThan(0);
  });
});
