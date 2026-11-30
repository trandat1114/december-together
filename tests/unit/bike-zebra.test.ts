import { describe, expect, it } from 'vitest';
import { registerCoreComponents, World } from '../../src/engine/ecs';
import { Bicycles } from '../../src/game/bicycles';

/**
 * A cyclist stops before a zebra while someone crosses or waits at its kerb, and rides on once it is clear (owner
 * 2026-11-29: a cyclist pushed through someone crossing; neither could get on).
 */
const dt = 1 / 60;

function bikeOnStraight(): { bikes: Bicycles; xz: Float32Array } {
  const world = new World(32);
  const c = registerCoreComponents(world);
  // a long straight lane along +x at z = 0.98 (the kerb side of a 3.2 m road centred on z = 0), closed far away
  const lane: [number, number][] = [[-40, 0.98], [40, 0.98], [40, 30], [-40, 30]];
  const bikes = new Bicycles(world, c, () => 0, [{ bike: 1, rider: { mesh: 2, scale: 0.8 }, lane, speed: 1.4, startT: 0 }]);
  bikes.setZebras([{ x: 0, z: 0, tx: 1, tz: 0, half: 1.6 }]);
  return { bikes, xz: new Float32Array(2) };
}

describe('cyclists at zebras', () => {
  it('stop before the stripes while someone is on them, then ride on', () => {
    const { bikes, xz } = bikeOnStraight();
    const person = new Float32Array([0, 0.9]);
    let stoppedAt = Infinity;
    let maxX = -Infinity;
    for (let step = 0; step < 60 * 60; step += 1) {
      // the person stands on the zebra for the first 50 s, then has crossed (off the stripes, well clear)
      const t = step * dt;
      if (t > 50) person.set([0, 6]);
      bikes.update(dt, new Float32Array(0), 0, person, 1, false);
      bikes.positions(xz);
      maxX = Math.max(maxX, xz[0]!);
      if (t > 40 && t < 50) stoppedAt = Math.min(stoppedAt, -xz[0]!);
    }
    // waited short of the stripes (they span x = ±0.65) the whole time someone was on them, and never edged through
    expect(stoppedAt).toBeGreaterThan(0.65);
    // and went on once the zebra was clear
    expect(maxX).toBeGreaterThan(5);
  });

  it('do not stop for someone walking by well away from the zebra', () => {
    const { bikes, xz } = bikeOnStraight();
    const person = new Float32Array([0, 5]);
    let maxX = -Infinity;
    for (let step = 0; step < 60 * 40; step += 1) {
      bikes.update(dt, new Float32Array(0), 0, person, 1, false);
      bikes.positions(xz);
      maxX = Math.max(maxX, xz[0]!);
    }
    expect(maxX).toBeGreaterThan(5);
  });
});
