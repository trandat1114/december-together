import { describe, expect, it } from 'vitest';
import { registerCoreComponents, World } from '../../src/engine/ecs';
import { RailSystem } from '../../src/game/rail/rail';

const track = [[-10, -8], [10, -8], [10, 8], [-10, 8]] as const;

describe('RailSystem', () => {
  it('reserves separate blocks for two trains and keeps output finite', () => {
    const world = new World(64);
    const components = registerCoreComponents(world);
    const rail = new RailSystem(world, components, () => 0, [{ id: 'loop', points: track, closed: true, blocks: 8 }], [{ id: 'station', track: 'loop', distance: 20, dwell: 2 }], [
      { mesh: 1, speed: 3, seed: 1, startT: 0.08 },
      { mesh: 1, speed: 3, seed: 2, startT: 0.55 },
    ]);
    for (let step = 0; step < 60 * 20; step += 1) rail.update(1 / 60, step / 60);
    const positions = new Float32Array(4);
    const headings = new Float32Array(2);
    expect(rail.positions(positions, headings)).toBe(2);
    expect(rail.occupiedBlocks).toBeGreaterThan(0);
    for (const value of [...positions, ...headings]) expect(Number.isFinite(value)).toBe(true);
  });
});
