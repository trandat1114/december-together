import { describe, expect, it } from 'vitest';
import { buildInteriorFurniture, buildInteriorRoom, buildInteriorSelectionRing } from '../../src/game/interior3d';
import { furnitureDefinitions } from '../../src/game/interior';

describe('3D interior kit', () => {
  it('builds a room shell, selection ring and one mesh per furniture category', () => {
    const room = buildInteriorRoom();
    const ring = buildInteriorSelectionRing();
    expect(room.triangleCount).toBeGreaterThan(20);
    expect(ring.triangleCount).toBeGreaterThan(4);
    expect(room.bounds.min[0]).toBeLessThan(-4.9);
    expect(room.bounds.max[0]).toBeGreaterThan(4.9);
    expect(room.bounds.max[1]).toBeGreaterThan(3);
    for (const definition of furnitureDefinitions()) {
      const furniture = buildInteriorFurniture(definition.kind);
      expect(furniture.vertexCount, definition.kind).toBeGreaterThan(0);
      expect(furniture.triangleCount, definition.kind).toBeGreaterThan(4);
    }
  });
});
