import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { SantaFlight, type SantaSpec } from '../../src/game/santa';

const dt = 1 / 60;
const roofs = [
  { x: 10, z: 0, roofY: 4, chimney: [10.6, 4.4, 0.3] as [number, number, number], front: [0, 1] as [number, number], door: [10, 2.4] as [number, number], doorY: 0 },
  { x: -12, z: 6, roofY: 4.5, chimney: [-12.4, 4.9, 6.2] as [number, number, number], front: [1, 0] as [number, number], door: [-9.8, 6] as [number, number], doorY: 0 },
  { x: 2, z: -14, roofY: 3.8, chimney: [2.5, 4.1, -14.2] as [number, number, number], front: [0, 1] as [number, number], door: [2, -11.8] as [number, number], doorY: 0 },
];

function makeSanta(seed: number): { flight: SantaFlight; c: ReturnType<typeof registerCoreComponents> } {
  const world = new World(512);
  const c = registerCoreComponents(world);
  const spec: SantaSpec = { sleigh: 1, reindeer: 2, santa: 3, sparkle: 4, rein: 5, gifts: [6], rooftops: roofs, obstacles: [{ x: 0, z: 0, top: 7, r: 2 }], start: [0, 7, 0], seed };
  return { flight: new SantaFlight(world, c, spec), c };
}

describe('SantaFlight v2 (house tour, trail-following team, reins)', () => {
  it('flies smoothly, keeps Santa in the sleigh while flying and visits every house in turn', () => {
    const { flight, c } = makeSanta(5);
    const sleigh = entityIndex(flight.entities[0]!);
    const santa = flight.entities.map((e) => entityIndex(e)).find((i) => c.Renderable.mesh[i] === 3)!;
    let px = c.Transform.x[sleigh]!;
    let pz = c.Transform.z[sleigh]!;
    let visits = 0;
    let last = flight.state;
    let maxJump = 0;
    let maxTurn = 0;
    let prevRot = c.Transform.rotY[sleigh]!;
    let prevY = c.Transform.y[sleigh]!;
    let maxDy = 0;
    for (let step = 0; step < 60 * 150; step++) {
      flight.update(dt, step * dt, false);
      const x = c.Transform.x[sleigh]!;
      const z = c.Transform.z[sleigh]!;
      expect(Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(c.Transform.y[sleigh]!)).toBe(true);
      maxJump = Math.max(maxJump, Math.hypot(x - px, z - pz));
      let dr = c.Transform.rotY[sleigh]! - prevRot;
      dr -= Math.round(dr / (Math.PI * 2)) * Math.PI * 2;
      maxTurn = Math.max(maxTurn, Math.abs(dr));
      prevRot = c.Transform.rotY[sleigh]!;
      maxDy = Math.max(maxDy, Math.abs(c.Transform.y[sleigh]! - prevY));
      prevY = c.Transform.y[sleigh]!;
      px = x;
      pz = z;
      const hidden = c.Renderable.flags[santa] === 0;
      if (hidden) expect(flight.state).toBe('delivering');
      // while Santa is down a chimney the sleigh waits right beside it (owner: "too far from the chimney")
      if (flight.state === 'delivering') {
        const near = Math.min(...roofs.map((r) => Math.hypot(r.chimney[0] - x, r.chimney[2] - z)));
        expect(near).toBeLessThan(1.0);
      }
      if (flight.state === 'flying') {
        expect(Math.hypot(c.Transform.x[santa]! - x, c.Transform.z[santa]! - z)).toBeLessThan(0.4);
        const dy = c.Transform.y[santa]! - c.Transform.y[sleigh]!;
        expect(dy).toBeGreaterThan(0.3);
        expect(dy).toBeLessThan(0.6);
      }
      if (last !== 'delivering' && flight.state === 'delivering') visits++;
      last = flight.state;
    }
    expect(maxJump).toBeLessThan(4.2 * dt * 1.6);
    expect(maxTurn).toBeLessThan(0.12);
    // no vertical jumps: climbs and glides are rate-limited (owner: reindeer jerked up and down)
    expect(maxDy).toBeLessThan(0.05);
    expect(visits).toBeGreaterThanOrEqual(3);
  });

  it('keeps the reindeer pairs spaced along the trail and draws the harness', () => {
    const { flight, c } = makeSanta(9);
    for (let step = 0; step < 60 * 4; step++) flight.update(dt, step * dt, false);
    const deer = flight.entities.map((e) => entityIndex(e)).filter((i) => c.Renderable.mesh[i] === 2);
    expect(deer.length).toBe(8);
    for (let p = 0; p < 3; p++) {
      const a = [(c.Transform.x[deer[p * 2]!]! + c.Transform.x[deer[p * 2 + 1]!]!) / 2, (c.Transform.z[deer[p * 2]!]! + c.Transform.z[deer[p * 2 + 1]!]!) / 2];
      const b = [(c.Transform.x[deer[p * 2 + 2]!]! + c.Transform.x[deer[p * 2 + 3]!]!) / 2, (c.Transform.z[deer[p * 2 + 2]!]! + c.Transform.z[deer[p * 2 + 3]!]!) / 2];
      const d = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
      expect(d).toBeGreaterThan(0.8);
      expect(d).toBeLessThan(1.3);
    }
    const beads = flight.entities.map((e) => entityIndex(e)).filter((i) => c.Renderable.mesh[i] === 5 && c.Renderable.flags[i] !== 0);
    expect(beads.length).toBeGreaterThan(20);
  });

  it('leaves a present at the door and is deterministic', () => {
    const a = makeSanta(3);
    const b = makeSanta(3);
    for (let step = 0; step < 60 * 70; step++) {
      a.flight.update(dt, step * dt, false);
      b.flight.update(dt, step * dt, false);
    }
    const la = new Float32Array(6);
    const lb = new Float32Array(6);
    a.flight.lights(la);
    b.flight.lights(lb);
    expect(Array.from(la)).toEqual(Array.from(lb));
    const gifts = a.flight.entities.map((e) => entityIndex(e)).filter((i) => a.c.Renderable.mesh[i] === 6 && a.c.Renderable.flags[i] !== 0);
    expect(gifts.length).toBeGreaterThanOrEqual(1);
  });
});
