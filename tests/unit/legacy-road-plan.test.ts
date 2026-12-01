import { describe, expect, it } from 'vitest';
import { BRIDGES, LEGACY_ISLANDS, LEGACY_MAIN_LINKS, NEW_ISLANDS, ROADS, islandById } from '../../src/game/islands';

function turn(a: [number, number], b: [number, number], c: [number, number]): number {
  const h0 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const h1 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = h1 - h0;
  d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
  return Math.abs(d);
}

describe('legacy island road replan', () => {
  it('removes the old cross-island loop roads and gives every island one direct main-island link', () => {
    const ids = new Set(ROADS.map((road) => road.id));
    expect(ids.has('R1')).toBe(false);
    expect(ids.has('R2')).toBe(false);
    for (const island of LEGACY_ISLANDS) {
      expect(ids.has(`ring_${island}`)).toBe(true);
      expect(ids.has(`link_${island}`)).toBe(true);
    }
    expect(LEGACY_MAIN_LINKS).toHaveLength(LEGACY_ISLANDS.length);
    expect(BRIDGES).toEqual([
      ...LEGACY_MAIN_LINKS,
      ...NEW_ISLANDS.map((island) => ['main', island]),
    ]);
    expect([...ids].some((id) => id.startsWith('dock_'))).toBe(false);
  });

  it('keeps legacy road control points on land and avoids hard control-point kinks', () => {
    for (const road of ROADS) {
      if (!road.id.startsWith('ring_') && !road.id.startsWith('link_')) continue;
      const island = road.id.slice(road.id.startsWith('ring_') ? 5 : 5);
      if (island === 'main') continue;
      const I = islandById(island as typeof LEGACY_ISLANDS[number]);
      if (road.id.startsWith('ring_')) for (const [x, z] of road.pts) expect(Math.hypot(x - I.cx, z - I.cz)).toBeLessThan(I.radius + 0.01);
      for (let k = 1; k + 1 < road.pts.length; k += 1) expect(turn(road.pts[k - 1]!, road.pts[k]!, road.pts[k + 1]!)).toBeLessThan(0.9);
    }
  });
});
