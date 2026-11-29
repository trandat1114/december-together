import { fbm, mulberry32, smoothstep } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';

/**
 * Raised landforms that give the diorama vertical depth (TUNIC-like layering, owner feedback 2026-11-27):
 * snow-topped mesas with faceted strata cliffs, stone stairs climbing them, and a sunken frozen pond.
 */
export interface Mesa {
  cx: number;
  cz: number;
  r: number;
  h: number;
  seed: number;
}
export interface Pond {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  rot: number;
  depth: number;
}
export interface StairSpec {
  mesa: number;
  /** direction (radians, atan2(z, x)) from the mesa centre to where the stairs meet the cliff */
  angle: number;
  width: number;
}

const SNOW = hexToRgb8('#DCE7F1');
const SNOW_LIP = hexToRgb8('#C9D7E8');
const ROSE_A = hexToRgb8('#B98079');
const ROSE_B = hexToRgb8('#A5706E');
const ROCK_A = hexToRgb8('#8C88A3');
const ROCK_B = hexToRgb8('#7A7693');
const ROCK_C = hexToRgb8('#6C6886');
const STEP = hexToRgb8('#9A95A8');
const STEP_SIDE = hexToRgb8('#7E7A92');
const ICE = hexToRgb8('#A6D2E8');
const ICE_RIM = hexToRgb8('#9BE6F7');

const RISE = 0.2;
const RUN = 0.27;

export class Landforms {
  constructor(
    readonly mesas: readonly Mesa[],
    readonly pond: Pond | null,
    readonly stairs: readonly StairSpec[],
    private readonly ground: (x: number, z: number) => number,
  ) {}

  /** Irregular (star-shaped) mesa outline radius at angle theta. */
  mesaRadius(m: Mesa, theta: number): number {
    return m.r * (1 + 0.11 * Math.sin(3 * theta + m.seed) + 0.06 * Math.sin(7 * theta + m.seed * 2.1) + 0.05 * fbm(Math.cos(theta) * 1.7, Math.sin(theta) * 1.7, m.seed, 2));
  }

  mesaTop(m: Mesa, x: number, z: number): number {
    return m.h + 0.05 * fbm(x * 0.6, z * 0.6, m.seed + 3, 2);
  }

  /** The mesa whose top covers (x, z), if any. */
  mesaAt(x: number, z: number): Mesa | null {
    for (const m of this.mesas) {
      const dx = x - m.cx;
      const dz = z - m.cz;
      if (Math.hypot(dx, dz) < this.mesaRadius(m, Math.atan2(dz, dx))) return m;
    }
    return null;
  }

  /** Geometry of one stair flight in world space. */
  stairFrame(s: StairSpec): { ax: number; az: number; dx: number; dz: number; tx: number; tz: number; length: number; steps: number; h: number } {
    const m = this.mesas[s.mesa]!;
    const r = this.mesaRadius(m, s.angle);
    const dx = Math.cos(s.angle);
    const dz = Math.sin(s.angle);
    const steps = Math.max(2, Math.round(m.h / RISE));
    return { ax: m.cx + dx * r, az: m.cz + dz * r, dx, dz, tx: -dz, tz: dx, length: steps * RUN, steps, h: m.h };
  }

  /** Walkable height on a stair flight (smooth ramp for walkers), or null when outside. */
  stairHeight(x: number, z: number): number | null {
    for (const s of this.stairs) {
      const f = this.stairFrame(s);
      const rx = x - f.ax;
      const rz = z - f.az;
      const along = rx * f.dx + rz * f.dz; // 0 at the cliff, grows outwards
      const across = rx * f.tx + rz * f.tz;
      if (along >= -0.05 && along <= f.length && Math.abs(across) <= s.width / 2) {
        const base = this.ground(f.ax + f.dx * f.length, f.az + f.dz * f.length);
        return base + (f.h - base) * (1 - along / f.length);
      }
    }
    return null;
  }

  /** 0 outside the pond, 1 at its centre (elliptic distance). */
  pondDistance(x: number, z: number): number {
    const p = this.pond;
    if (!p) return Infinity;
    const c = Math.cos(-p.rot);
    const s = Math.sin(-p.rot);
    const lx = (x - p.cx) * c - (z - p.cz) * s;
    const lz = (x - p.cx) * s + (z - p.cz) * c;
    return Math.hypot(lx / p.rx, lz / p.rz);
  }

  /** Bowl subtracted from the ground so the frozen pond sits below the meadow. */
  pondDepth(x: number, z: number): number {
    const p = this.pond;
    if (!p) return 0;
    return p.depth * (1 - smoothstep(0.62, 1.12, this.pondDistance(x, z)));
  }

  /** Mesa caps, snow lips, faceted strata cliffs and stair flights in one mesh. */
  buildCliffs(segments = 72): MeshData {
    const b = new MeshBuilder();
    const rnd = mulberry32(911);
    for (const m of this.mesas) {
      // ---- snow cap: rings from centre to edge, smooth normals, slight undulation
      const rings = [0, 0.3, 0.6, 0.85, 1];
      const ringStart: number[] = [];
      for (const t of rings) {
        ringStart.push(b.vertexCount);
        const count = t === 0 ? 1 : segments;
        for (let j = 0; j < count; j++) {
          const a = (j / segments) * Math.PI * 2;
          const R = this.mesaRadius(m, a) * t;
          const x = m.cx + Math.cos(a) * R;
          const z = m.cz + Math.sin(a) * R;
          const y = this.mesaTop(m, x, z) - (t === 1 ? 0.02 : 0);
          const n = t === 1 ? [Math.cos(a) * 0.35, 0.94, Math.sin(a) * 0.35] : [0, 1, 0];
          b.vertex([x, y, z], n, SNOW, MATERIAL.snow);
        }
      }
      for (let j = 0; j < segments; j++) b.tri(ringStart[0]!, ringStart[1]! + ((j + 1) % segments), ringStart[1]! + j);
      for (let r = 1; r < rings.length - 1; r++) {
        const a0 = ringStart[r]!;
        const a1 = ringStart[r + 1]!;
        for (let j = 0; j < segments; j++) {
          const j1 = (j + 1) % segments;
          b.tri(a0 + j, a0 + j1, a1 + j1);
          b.tri(a0 + j, a1 + j1, a1 + j);
        }
      }
      // ---- rim: snow lip, rose earth band, two lilac rock bands down into the ground (flat, faceted)
      const edge = Array.from({ length: segments }, (_, j) => {
        const a = (j / segments) * Math.PI * 2;
        const R = this.mesaRadius(m, a);
        const x = m.cx + Math.cos(a) * R;
        const z = m.cz + Math.sin(a) * R;
        return { a, R, x, z, top: this.mesaTop(m, x, z) - 0.02, base: this.ground(x, z) - 0.25, j1: rnd() - 0.5, j2: rnd() - 0.5 };
      });
      type E = (typeof edge)[number];
      const at = (e: E, dr: number, y: number): number[] => [e.x + Math.cos(e.a) * dr, y, e.z + Math.sin(e.a) * dr];
      const bands: { p0: (e: E) => number[]; p1: (e: E) => number[]; c: (j: number) => Rgb8; cls: number }[] = [
        { p0: (e) => at(e, 0, e.top), p1: (e) => at(e, 0.1, e.top - 0.1), c: () => SNOW_LIP, cls: MATERIAL.snow },
        { p0: (e) => at(e, 0.1, e.top - 0.1), p1: (e) => at(e, 0.06, e.top - 0.2), c: () => SNOW_LIP, cls: MATERIAL.snow },
        { p0: (e) => at(e, 0.04, e.top - 0.2), p1: (e) => at(e, 0.02 + e.j1 * 0.05, e.top - 0.42), c: (j) => (j % 3 === 0 ? ROSE_B : ROSE_A), cls: MATERIAL.stone },
        { p0: (e) => at(e, 0.02 + e.j1 * 0.05, e.top - 0.42), p1: (e) => at(e, 0.05 + e.j2 * 0.09, (e.top + e.base) / 2 - 0.1), c: (j) => (j % 4 === 1 ? ROCK_B : ROCK_A), cls: MATERIAL.stone },
        { p0: (e) => at(e, 0.05 + e.j2 * 0.09, (e.top + e.base) / 2 - 0.1), p1: (e) => at(e, 0.1 + e.j1 * 0.06, e.base), c: (j) => (j % 2 ? ROCK_C : ROCK_B), cls: MATERIAL.stone },
      ];
      for (const band of bands) {
        for (let j = 0; j < segments; j++) {
          const e0 = edge[j]!;
          const e1 = edge[(j + 1) % segments]!;
          const a0 = band.p0(e0);
          const a1 = band.p0(e1);
          const b0 = band.p1(e0);
          const b1 = band.p1(e1);
          b.flatTri(a0, b1, b0, band.c(j), band.cls);
          b.flatTri(a0, a1, b1, band.c(j), band.cls);
        }
      }
    }
    for (const s of this.stairs) this.buildStair(b, s);
    return b.build();
  }

  private buildStair(b: MeshBuilder, s: StairSpec): void {
    const f = this.stairFrame(s);
    const w = s.width / 2;
    const base = this.ground(f.ax + f.dx * f.length, f.az + f.dz * f.length);
    const P = (along: number, across: number, y: number): number[] => [f.ax + f.dx * along + f.tx * across, y, f.az + f.dz * along + f.tz * across];
    const box = (a0: number, a1: number, c0: number, c1: number, y0: number, y1: number, top: Rgb8, side: Rgb8, topCls: number): void => {
      const v = (a: number, c: number, y: number): number[] => P(a, c, y);
      // top
      b.flatTri(v(a0, c0, y1), v(a1, c1, y1), v(a1, c0, y1), top, topCls);
      b.flatTri(v(a0, c0, y1), v(a0, c1, y1), v(a1, c1, y1), top, topCls);
      // outward-facing riser (along = a1 side) and the two side faces
      b.flatTri(v(a1, c0, y0), v(a1, c0, y1), v(a1, c1, y1), side, MATERIAL.stone);
      b.flatTri(v(a1, c0, y0), v(a1, c1, y1), v(a1, c1, y0), side, MATERIAL.stone);
      // side faces: winding flipped on c1 so both face outwards
      b.flatTri(v(a0, c0, y0), v(a0, c0, y1), v(a1, c0, y1), side, MATERIAL.stone);
      b.flatTri(v(a0, c0, y0), v(a1, c0, y1), v(a1, c0, y0), side, MATERIAL.stone);
      b.flatTri(v(a0, c1, y0), v(a1, c1, y1), v(a0, c1, y1), side, MATERIAL.stone);
      b.flatTri(v(a0, c1, y0), v(a1, c1, y0), v(a1, c1, y1), side, MATERIAL.stone);
    };
    for (let i = 0; i < f.steps; i++) {
      const y1 = base + (f.h - base) * ((f.steps - i) / f.steps);
      const a0 = i * RUN - 0.06;
      const a1 = (i + 1) * RUN;
      box(a0, a1, -w, w, base - 0.2, y1, STEP, STEP_SIDE, MATERIAL.stone);
      // snow lying at the back of each tread
      box(a0 + 0.02, a0 + RUN * 0.45, -w + 0.06, w - 0.12, y1, y1 + 0.035, SNOW, SNOW_LIP, MATERIAL.snow);
    }
    // stone cheeks on both sides of the flight
    for (const c of [-w - 0.14, w + 0.14]) {
      for (let i = 0; i < f.steps; i++) {
        const y1 = base + (f.h - base) * ((f.steps - i) / f.steps) + 0.12;
        box(i * RUN - 0.06, (i + 1) * RUN, c - 0.12, c + 0.12, base - 0.2, y1, ROCK_A, ROCK_B, MATERIAL.stone);
      }
    }
  }

  /**
   * Open lagoon water (warm islands): rings from a deep centre to turquoise shallows and a foam line at the bank, as
   * material class 12 (reflections, caustics, bioluminescent glow strongest along the shore).
   */
  buildLagoon(segments = 72): MeshData {
    const b = new MeshBuilder();
    const p = this.pond;
    if (!p) return b.build();
    const y = -p.depth + 0.16;
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const pt = (k: number, scale: number): number[] => {
      const a = (k / segments) * Math.PI * 2;
      const lx = Math.cos(a) * p.rx * scale;
      const lz = Math.sin(a) * p.rz * scale;
      return [p.cx + lx * c - lz * s, y, p.cz + lx * s + lz * c];
    };
    const up = [0, 1, 0];
    // the bank meets the water at about 0.82 of the radii (pondDepth), so the shallows and the glowing foam line sit there
    const rings: [number, Rgb8, number][] = [[0, hexToRgb8('#17587A'), 0.1], [0.4, hexToRgb8('#1F7896'), 0.2], [0.62, hexToRgb8('#2C9AB0'), 0.35], [0.74, hexToRgb8('#45BFC2'), 0.9], [0.8, hexToRgb8('#9EE6DA'), 1.7], [0.92, hexToRgb8('#C6F2E6'), 1.8]];
    const em = (g: number): number[] => [60, 220, 235, Math.round(g * 16)];
    const centre = b.vertex([p.cx, y, p.cz], up, rings[0]![1], MATERIAL.water, em(rings[0]![2]));
    let prev: number[] = [];
    for (let r = 1; r < rings.length; r++) {
      const [scale, col, g] = rings[r]!;
      const ring = Array.from({ length: segments }, (_, k) => b.vertex(pt(k, scale), up, col, MATERIAL.water, em(g)));
      for (let k = 0; k < segments; k++) {
        const k1 = (k + 1) % segments;
        if (r === 1) b.tri(centre, ring[k1]!, ring[k]!);
        else {
          b.tri(prev[k]!, ring[k1]!, ring[k]!);
          b.tri(prev[k]!, prev[k1]!, ring[k1]!);
        }
      }
      prev = ring;
    }
    return b.build();
  }

  /** Flat frozen pond sheet with a bright rim line (TUNIC-like water edge, in ice). */
  /** The frozen pond; `colors` turns it into open water (the tropical lagoon). */
  buildIce(segments = 64, colors?: { body: string; rim: string }): MeshData {
    const body = colors ? hexToRgb8(colors.body) : ICE;
    const rim = colors ? hexToRgb8(colors.rim) : ICE_RIM;
    const b = new MeshBuilder();
    const p = this.pond;
    if (!p) return b.build();
    const y = -p.depth + 0.13;
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const pt = (k: number, scale: number, yy: number): number[] => {
      const a = (k / segments) * Math.PI * 2;
      const lx = Math.cos(a) * p.rx * scale;
      const lz = Math.sin(a) * p.rz * scale;
      return [p.cx + lx * c - lz * s, yy, p.cz + lx * s + lz * c];
    };
    const centre = b.vertex([p.cx, y, p.cz], [0, 1, 0], body, MATERIAL.ice);
    const ring = b.vertexCount;
    for (let k = 0; k < segments; k++) b.vertex(pt(k, 0.82, y), [0, 1, 0], body, MATERIAL.ice);
    for (let k = 0; k < segments; k++) b.tri(centre, ring + ((k + 1) % segments), ring + k);
    // bright rim band hugging the bank
    for (let k = 0; k < segments; k++) {
      const k1 = (k + 1) % segments;
      b.flatTri(pt(k, 0.8, y + 0.006), pt(k1, 0.8, y + 0.006), pt(k1, 0.87, y + 0.03), rim, MATERIAL.ice);
      b.flatTri(pt(k, 0.8, y + 0.006), pt(k1, 0.87, y + 0.03), pt(k, 0.87, y + 0.03), rim, MATERIAL.ice);
    }
    return b.build();
  }
}
