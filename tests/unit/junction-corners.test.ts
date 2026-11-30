import { describe, expect, it } from 'vitest';
import { NET } from '../../src/game/firstSnow';

describe('junction corners', () => {
  it('treat the drawn curb-return asphalt as road and the curved sidewalk beyond it as footpath', () => {
    let checked = 0;
    for (const j of NET.junctions) {
      for (const c of j.corners) {
        // the curb return's middle (the mesh's quadratic Bezier from b to m round the curb-tangent intersection)
        const ax = -c.tbx;
        const az = -c.tbz;
        const mx = -c.tmx;
        const mz = -c.tmz;
        const det = ax * -mz - az * -mx;
        if (Math.abs(det) < 1e-3) continue;
        const t = ((c.mx - c.bx) * -mz - (c.mz - c.bz) * -mx) / det;
        if (!(t > 0 && t < c.tl * 2.5)) continue;
        const kx = c.bx + ax * t;
        const kz = c.bz + az * t;
        const px = 0.25 * c.bx + 0.5 * kx + 0.25 * c.mx;
        const pz = 0.25 * c.bz + 0.5 * kz + 0.25 * c.mz;
        // towards the sharp corner: asphalt; away from it, past the curb, on the sidewalk: not
        const ox = c.cx - px;
        const oz = c.cz - pz;
        const ol = Math.hypot(ox, oz) || 1;
        expect(NET.onJunctionAsphalt(px + (ox / ol) * 0.35, pz + (oz / ol) * 0.35)).toBe(true);
        expect(NET.onJunctionAsphalt(px - (ox / ol) * 0.5, pz - (oz / ol) * 0.5)).toBe(false);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});
