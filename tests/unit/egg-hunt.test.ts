import { describe, expect, it } from 'vitest';
import { buildEggMesh, EASTER_EGG_COUNT, EASTER_EGG_PALETTE } from '../../src/game/eggHunt';

describe('Easter egg hunt', () => {
  it('defines 60 collectible eggs with varied colours', () => {
    expect(EASTER_EGG_COUNT).toBe(60);
    expect(EASTER_EGG_PALETTE.length).toBeGreaterThanOrEqual(8);
    expect(new Set(EASTER_EGG_PALETTE).size).toBe(EASTER_EGG_PALETTE.length);
  });

  it('builds a finite low-poly egg mesh', () => {
    const mesh = buildEggMesh();
    expect(mesh.vertexCount).toBeGreaterThan(0);
    expect(mesh.triangleCount).toBeGreaterThan(0);
    expect(mesh.bounds.min[1]).toBeGreaterThanOrEqual(0);
    expect(mesh.bounds.max[1]).toBeGreaterThan(1);
  });
});
