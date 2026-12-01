import { describe, expect, it } from 'vitest';
import { buildWoodcutAxe, buildWoodcutLog } from '../../src/game/woodcutting3d';

describe('woodcutting 3D props', () => {
  it('builds a finite low-poly axe and log with usable bounds', () => {
    for (const mesh of [buildWoodcutAxe(), buildWoodcutLog()]) {
      expect(mesh.vertexCount).toBeGreaterThan(0);
      expect(mesh.triangleCount).toBeGreaterThan(0);
      for (const value of [...mesh.bounds.min, ...mesh.bounds.max]) expect(Number.isFinite(value)).toBe(true);
      expect(mesh.bounds.max[0]).toBeGreaterThan(mesh.bounds.min[0]);
      expect(mesh.bounds.max[1]).toBeGreaterThan(mesh.bounds.min[1]);
      expect(mesh.bounds.max[2]).toBeGreaterThan(mesh.bounds.min[2]);
    }
  });
});
