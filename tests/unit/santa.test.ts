import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { SantaFlight, type SantaSpec } from '../../src/game/santa';

const dt = 1 / 60;

function makeSanta(seed: number): { flight: SantaFlight; components: ReturnType<typeof registerCoreComponents> } {
  const world = new World(128); const components = registerCoreComponents(world);
  const route: [number, number, number][] = [[-6, 7, -6], [6, 8, -6], [6, 7, 6], [-6, 8, 6]];
  const spec: SantaSpec = { sleigh: 1, reindeer: 2, santa: 3, sparkle: 4, route, rooftops: [{ x: 0, z: 0, roofY: 3, chimney: [0, 4, 0] }], seed };
  return { flight: new SantaFlight(world, components, spec), components };
}

describe('SantaFlight', () => {
  it('keeps a continuous route, stable reindeer formation, and deterministic lights', () => {
    const a = makeSanta(42); const b = makeSanta(42); const previous = new Float32Array(6); a.flight.lights(previous); let sawDelivering = false; let sawFullVisit = false; let maxJump = 0;
    for (let step = 0; step < 60 * 100; step += 1) {
      a.flight.update(dt, step * dt, false); b.flight.update(dt, step * dt, false); const current = new Float32Array(6); const other = new Float32Array(6); a.flight.lights(current); b.flight.lights(other); expect(Array.from(current)).toEqual(Array.from(other));
      const jump = Math.hypot(current[3]! - previous[3]!, current[4]! - previous[4]!, current[5]! - previous[5]!); maxJump = Math.max(maxJump, jump); expect(jump).toBeLessThanOrEqual(4.5 * dt * 1.7); previous.set(current);
      sawDelivering ||= a.flight.state === 'delivering'; if (sawDelivering && a.flight.state === 'flying') sawFullVisit = true;
      const santaIndex = entityIndex(a.flight.entities[9]!); const santaHidden = a.components.Renderable.flags[santaIndex] === 0; if (santaHidden) expect(a.flight.state).toBe('delivering'); else expect(a.components.Renderable.flags[santaIndex]).toBe(0b11);
      for (let pair = 0; pair < 4; pair += 1) { const left = entityIndex(a.flight.entities[1 + pair * 2]!); const right = entityIndex(a.flight.entities[2 + pair * 2]!); expect(Math.hypot(a.components.Transform.x[left]! - a.components.Transform.x[right]!, a.components.Transform.z[left]! - a.components.Transform.z[right]!)).toBeGreaterThan(0.55); }
    }
    expect(maxJump).toBeGreaterThan(0); expect(sawDelivering).toBe(true); expect(sawFullVisit).toBe(true);
  });

  it('shrinks and recycles sparkle entities without NaN', () => {
    const { flight, components } = makeSanta(7); let sawShrink = false; let sawRecycle = false; const previous = new Float32Array(48); previous.fill(-1);
    for (let step = 0; step < 60 * 75; step += 1) {
      flight.update(dt, step * dt, false);
      for (let i = 0; i < 48; i += 1) { const entity = flight.entities[10 + i]!; const index = entityIndex(entity); const scale = components.Transform.scale[index]!; const previousScale = previous[i]!; if (components.Renderable.flags[index] !== 0) { if (previousScale >= 0 && scale < previousScale) sawShrink = true; previous[i] = scale } else if (previousScale >= 0) { sawRecycle = true; previous[i] = -1 } expect(Number.isFinite(scale)).toBe(true); expect(Number.isFinite(components.Transform.x[index]!)).toBe(true); expect(Number.isFinite(components.Transform.y[index]!)).toBe(true); expect(Number.isFinite(components.Transform.z[index]!)).toBe(true); }
    }
    expect(sawShrink).toBe(true); expect(sawRecycle).toBe(true);
  }, 15000);
  it('keeps Santa seated in the sleigh while flying', () => {
    const { flight, components: c } = makeSanta(7);
    for (let step = 0; step < 120; step += 1) flight.update(dt, step * dt, false);
    expect(flight.state).toBe('flying');
    const sleigh = entityIndex(flight.entities[0]!);
    const santa = flight.entities.map((e) => entityIndex(e)).find((i) => c.Renderable.mesh[i] === 3)!;
    expect(c.Renderable.flags[santa]).toBe(0b11);
    expect(Math.hypot(c.Transform.x[santa]! - c.Transform.x[sleigh]!, c.Transform.z[santa]! - c.Transform.z[sleigh]!)).toBeLessThan(0.4);
    expect(c.Transform.y[santa]! - c.Transform.y[sleigh]!).toBeGreaterThan(0.2);
    expect(c.Transform.y[santa]! - c.Transform.y[sleigh]!).toBeLessThan(0.7);
  });
});
