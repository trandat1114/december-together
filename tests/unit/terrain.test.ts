import { describe, expect, it } from 'vitest';
import { TERRAINS } from '../../src/game/firstSnow';
import { Terrain, samplePath } from '../../src/game/terrain';

describe('Golden Scene terrain', () => {
  const TERRAIN = TERRAINS.main.layout;
  const t = new Terrain(TERRAIN);

  it('is deterministic for a fixed seed', () => {
    const a = new Terrain(TERRAIN).buildMesh(12, 32);
    const b = new Terrain(TERRAIN).buildMesh(12, 32);
    expect(a.vertexCount).toBe(b.vertexCount);
    expect(new Uint8Array(a.vertexData)).toEqual(new Uint8Array(b.vertexData));
  });

  it('flattens the cottage yard and the path so props sit on level snow', () => {
    for (const f of TERRAIN.flats) expect(Math.abs(t.height(f.x, f.z))).toBeLessThan(0.02);
    const [px, pz] = TERRAIN.paths[0]![2]!;
    expect(t.pathDistance(px, pz)).toBeLessThan(0.05);
    expect(Math.abs(t.height(px, pz))).toBeLessThan(0.08);
  });

  it('keeps the lobed, asymmetric rim within ±20% of the authored radius and not round', () => {
    let lo = Infinity;
    let hi = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      const r = t.edgeRadius(a);
      lo = Math.min(lo, r);
      hi = Math.max(hi, r);
      expect(r).toBeGreaterThan(TERRAIN.radius * 0.8);
      expect(r).toBeLessThan(TERRAIN.radius * 1.2);
    }
    expect(hi - lo).toBeGreaterThan(TERRAIN.radius * 0.08);
  });

  it('builds upward-facing snow (normals) and a valid index buffer', () => {
    const m = t.buildMesh(12, 32);
    const f = new Float32Array(m.vertexData);
    // first vertex is the centre of the snow surface
    expect(f[4]!).toBeGreaterThan(0.9);
    for (let i = 0; i < m.indexCount; i++) expect(m.indexData[i]!).toBeLessThan(m.vertexCount);
    expect(m.indexCount % 3).toBe(0);
  });

  it('resamples the path through its control points', () => {
    const path = TERRAIN.paths[0]!;
    const s = samplePath(path, 0.25);
    expect(s[0]).toEqual(path[0]);
    expect(s[s.length - 1]).toEqual(path[path.length - 1]);
  });
});
