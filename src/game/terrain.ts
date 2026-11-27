import { fbm, mulberry32, smoothstep } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import { Landforms, type Mesa, type Pond, type StairSpec } from './landforms';

/** Authored layout of the Golden Scene ground: yards, stone paths, mesas with stairs, a frozen pond. */
export interface TerrainLayout {
  radius: number;
  flats: { x: number; z: number; r: number }[];
  /** first path is the main path; others are branches (paths on mesas follow the mesa top) */
  paths: [number, number][][];
  pathWidth: number;
  seed: number;
  mesas?: Mesa[];
  pond?: Pond;
  stairs?: StairSpec[];
}

const SNOW = hexToRgb8('#D8E5EF');
const SNOW_HI = hexToRgb8('#F5F3E8');
const PACKED = hexToRgb8('#C2D1E0');
const LIP = hexToRgb8('#C6D6E6');
const EARTH_A = hexToRgb8('#6E6470');
const EARTH_B = hexToRgb8('#80706F');
const PLINTH = hexToRgb8('#7B573F');
const PLINTH_TOP = hexToRgb8('#98765B');
const STONES: Rgb8[] = [hexToRgb8('#8F969F'), hexToRgb8('#9C9893'), hexToRgb8('#878E9A'), hexToRgb8('#A39C92')];

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): [number, number] {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return [Math.hypot(px - (ax + dx * t), pz - (az + dz * t)), t];
}

/** Catmull-Rom resample of the authored path control points. */
export function samplePath(points: [number, number][], step = 0.25): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

export class Terrain {
  readonly pathSamples: [number, number][][];
  readonly land: Landforms;

  constructor(readonly layout: TerrainLayout) {
    this.pathSamples = layout.paths.map((p) => samplePath(p, 0.2));
    this.land = new Landforms(layout.mesas ?? [], layout.pond ?? null, layout.stairs ?? [], (x, z) => this.height(x, z));
  }

  /** Distance (XZ) from the nearest path centre line. */
  pathDistance(x: number, z: number): number {
    let best = Infinity;
    for (const s of this.pathSamples) {
      for (let i = 0; i < s.length - 1; i++) {
        const [d] = distToSegment(x, z, s[i]![0], s[i]![1], s[i + 1]![0], s[i + 1]![1]);
        if (d < best) best = d;
      }
    }
    return best;
  }

  /** Walkable / placeable surface: mesa tops, stair flights, else the snow ground (incl. the pond bowl). */
  surfaceHeight(x: number, z: number): number {
    const m = this.land.mesaAt(x, z);
    if (m) return this.land.mesaTop(m, x, z);
    const st = this.land.stairHeight(x, z);
    if (st !== null) return st;
    return this.height(x, z);
  }

  /** Snow surface height at (x, z). */
  height(x: number, z: number): number {
    const L = this.layout;
    const seed = L.seed;
    let h = 0.16 * fbm(x * 0.21, z * 0.21, seed, 3) + 0.05 * fbm(x * 0.9, z * 0.9, seed + 5, 2);
    // soft back hill towards the far side of the view (-x, -z)
    const back = -(x + z) / Math.SQRT2;
    h += smoothstep(3.5, 11, back) * (1.1 + 0.5 * fbm(x * 0.15, z * 0.15, seed + 9, 2));
    // flattened yards and path corridor
    let flat = 0;
    for (const f of L.flats) flat = Math.max(flat, 1 - smoothstep(f.r * 0.75, f.r, Math.hypot(x - f.x, z - f.z)));
    const pd = this.pathDistance(x, z);
    flat = Math.max(flat, 1 - smoothstep(L.pathWidth * 0.6, L.pathWidth * 1.6, pd));
    h *= 1 - flat;
    // packed path sits a touch lower than the surrounding snow
    h -= (1 - smoothstep(0, L.pathWidth, pd)) * 0.05;
    // the frozen pond sits in a bowl below the meadow (flattened bottom under the ice sheet)
    h -= this.land ? this.land.pondDepth(x, z) : 0;
    // the snow surface rounds down slightly towards the diorama rim
    const r = Math.hypot(x, z);
    h -= smoothstep(this.edgeRadius(Math.atan2(z, x)) - 1.6, this.edgeRadius(Math.atan2(z, x)), r) * 0.3;
    return h;
  }

  /** Irregular rim radius of the round diorama base at angle theta. */
  edgeRadius(theta: number): number {
    const R = this.layout.radius;
    return R * (1 + 0.035 * Math.sin(3 * theta + 1.1) + 0.025 * Math.sin(7 * theta + 0.4) + 0.02 * fbm(Math.cos(theta) * 2, Math.sin(theta) * 2, this.layout.seed + 77, 2));
  }

  /**
   * Round "winter model" diorama: polar snow surface, a rounded snow lip, faceted earth strata and a wooden plinth.
   */
  buildMesh(rings = 60, segments = 144): MeshData {
    const b = new MeshBuilder();
    const L = this.layout;
    const eps = 0.12;
    const normalAt = (x: number, z: number): number[] => {
      const nx = this.height(x - eps, z) - this.height(x + eps, z);
      const nz = this.height(x, z - eps) - this.height(x, z + eps);
      const ny = 2 * eps;
      const l = Math.hypot(nx, ny, nz);
      return [nx / l, ny / l, nz / l];
    };
    const snowColor = (x: number, z: number): Rgb8 => {
      const pd = this.pathDistance(x, z);
      const packed = 1 - smoothstep(L.pathWidth * 0.4, L.pathWidth * 1.1, pd);
      const ridge = smoothstep(-0.05, 0.25, fbm(x * 0.7, z * 0.7, L.seed + 31, 2));
      return [0, 1, 2].map((k) => {
        const base = SNOW[k]! + (SNOW_HI[k]! - SNOW[k]!) * ridge * 0.3;
        return Math.round(base + (PACKED[k]! - base) * packed * 0.55);
      }) as unknown as Rgb8;
    };
    // snow surface (centre + rings)
    const centre = b.vertex([0, this.height(0, 0), 0], normalAt(0, 0), snowColor(0, 0), MATERIAL.snow);
    const ringStart: number[] = [];
    const edge: { x: number; z: number; y: number; r: number; a: number }[] = [];
    for (let i = 1; i <= rings; i++) {
      ringStart.push(b.vertexCount);
      const t = i / rings;
      for (let j = 0; j < segments; j++) {
        const a = (j / segments) * Math.PI * 2;
        const R = this.edgeRadius(a);
        const r = R * t;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const y = this.height(x, z);
        b.vertex([x, y, z], normalAt(x, z), snowColor(x, z), MATERIAL.snow);
        if (i === rings) edge.push({ x, z, y, r: R, a });
      }
    }
    // triangles: CCW seen from +Y. Angle increases from +X towards +Z, which is clockwise seen from above,
    // so wind (inner_j, outer_j+1, outer_j) ... (verified by the normal of the first triangle).
    for (let j = 0; j < segments; j++) {
      const j1 = (j + 1) % segments;
      b.tri(centre, ringStart[0]! + j1, ringStart[0]! + j);
    }
    for (let i = 0; i < rings - 1; i++) {
      const a0 = ringStart[i]!;
      const a1 = ringStart[i + 1]!;
      for (let j = 0; j < segments; j++) {
        const j1 = (j + 1) % segments;
        b.tri(a0 + j, a0 + j1, a1 + j1);
        b.tri(a0 + j, a1 + j1, a1 + j);
      }
    }
    // rim: rounded snow lip, then faceted earth strata, then a wooden plinth (flat shaded quads)
    const rnd = mulberry32(L.seed + 991);
    const prof = (e: { x: number; z: number; y: number; r: number; a: number }, dr: number, y: number): number[] => {
      const k = (e.r + dr) / e.r;
      return [e.x * k, y, e.z * k];
    };
    const jitter = edge.map(() => (rnd() - 0.5) * 0.08);
    const bands: { dr0: number; y0: (e: (typeof edge)[number]) => number; dr1: number; y1: (e: (typeof edge)[number]) => number; c: (j: number) => Rgb8; cls: number }[] = [
      { dr0: 0, y0: (e) => e.y, dr1: 0.14, y1: (e) => e.y - 0.12, c: () => LIP, cls: MATERIAL.snow },
      { dr0: 0.14, y0: (e) => e.y - 0.12, dr1: 0.16, y1: (e) => e.y - 0.34, c: () => LIP, cls: MATERIAL.snow },
      { dr0: 0.16, y0: (e) => e.y - 0.34, dr1: 0.1, y1: () => -0.75, c: (j) => (j % 3 === 0 ? EARTH_B : EARTH_A), cls: MATERIAL.stone },
      { dr0: 0.1, y0: () => -0.75, dr1: 0.14, y1: () => -1.15, c: (j) => (j % 4 === 1 ? EARTH_A : EARTH_B), cls: MATERIAL.stone },
      { dr0: 0.14, y0: () => -1.15, dr1: 0.42, y1: () => -1.15, c: () => PLINTH_TOP, cls: MATERIAL.wood },
      { dr0: 0.42, y0: () => -1.15, dr1: 0.42, y1: () => -1.85, c: () => PLINTH, cls: MATERIAL.wood },
    ];
    for (const band of bands) {
      for (let j = 0; j < segments; j++) {
        const j1 = (j + 1) % segments;
        const e0 = edge[j]!;
        const e1 = edge[j1]!;
        const rock = band.cls === MATERIAL.stone;
        const p00 = prof(e0, band.dr0 + (rock ? jitter[j]! : 0), band.y0(e0));
        const p01 = prof(e1, band.dr0 + (rock ? jitter[j1]! : 0), band.y0(e1));
        const p10 = prof(e0, band.dr1 + (rock ? jitter[j]! * 0.6 : 0), band.y1(e0));
        const p11 = prof(e1, band.dr1 + (rock ? jitter[j1]! * 0.6 : 0), band.y1(e1));
        const c = band.c(j);
        // outward-facing (verified at angle 0: normal +X)
        b.flatTri(p00, p11, p10, c, band.cls);
        b.flatTri(p00, p01, p11, c, band.cls);
      }
    }
    return b.build();
  }

  /** Flat irregular stepping stones along the path, lightly dusted with snow on some. */
  buildPathStones(): MeshData {
    const b = new MeshBuilder();
    const rnd = mulberry32(this.layout.seed * 13 + 7);
    for (const path of this.layout.paths) this.stonesAlong(b, samplePath(path, 0.46), rnd);
    return b.build();
  }

  private stonesAlong(b: MeshBuilder, s: [number, number][], rnd: () => number): void {
    for (let i = 0; i < s.length; i++) {
      if (this.land.stairHeight(s[i]![0], s[i]![1]) !== null) continue;
      const [px, pz] = s[i]!;
      const next = s[Math.min(s.length - 1, i + 1)]!;
      const prev = s[Math.max(0, i - 1)]!;
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const tl = Math.hypot(tx, tz) || 1;
      const sx = -tz / tl;
      const sz = tx / tl;
      const pair = rnd() < 0.45;
      const offsets = pair ? [-0.2, 0.22] : [(rnd() - 0.5) * 0.18];
      for (const o of offsets) {
        const cx = px + sx * o + (rnd() - 0.5) * 0.06;
        const cz = pz + sz * o + (rnd() - 0.5) * 0.06;
        const r = (pair ? 0.15 : 0.2) + rnd() * 0.06;
        this.stone(b, cx, cz, r, rnd, STONES[Math.floor(rnd() * STONES.length)]!);
      }
    }
  }

  private stone(b: MeshBuilder, cx: number, cz: number, r: number, rnd: () => number, color: Rgb8): void {
    const n = 6 + Math.floor(rnd() * 3);
    const rot = rnd() * Math.PI;
    const y0 = this.surfaceHeight(cx, cz) - 0.02;
    const top = y0 + 0.07 + rnd() * 0.02;
    const ring: [number, number][] = [];
    for (let k = 0; k < n; k++) {
      const a = rot + (k / n) * Math.PI * 2;
      const rr = r * (0.78 + rnd() * 0.3);
      ring.push([cx + Math.cos(a) * rr * 1.15, cz + Math.sin(a) * rr]);
    }
    const inset = 0.82;
    const topRing = ring.map(([x, z]) => [cx + (x - cx) * inset, top, cz + (z - cz) * inset] as const);
    // top face (fan, CCW from above)
    const c = [cx, top + 0.005, cz];
    for (let k = 0; k < n; k++) {
      const p = topRing[k]!;
      const q = topRing[(k + 1) % n]!;
      b.flatTri(c, [q[0], q[1], q[2]], [p[0], p[1], p[2]], color, MATERIAL.stone);
    }
    // bevelled sides
    for (let k = 0; k < n; k++) {
      const p = ring[k]!;
      const q = ring[(k + 1) % n]!;
      const pt = topRing[k]!;
      const qt = topRing[(k + 1) % n]!;
      const pb = [p[0], y0, p[1]];
      const qb = [q[0], y0, q[1]];
      const dark: Rgb8 = [Math.round(color[0] * 0.86), Math.round(color[1] * 0.86), Math.round(color[2] * 0.88)];
      b.flatTri(pb, [pt[0], pt[1], pt[2]], [qt[0], qt[1], qt[2]], dark, MATERIAL.stone);
      b.flatTri(pb, [qt[0], qt[1], qt[2]], qb, dark, MATERIAL.stone);
    }
  }
}
