import { fbm, mulberry32, smoothstep } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';

/** Authored layout of the Golden Scene ground: flattened yards, a winding stone path, a soft back hill. */
export interface TerrainLayout {
  radius: number;
  flats: { x: number; z: number; r: number }[];
  path: [number, number][];
  pathWidth: number;
  seed: number;
}

const SNOW = hexToRgb8('#D8E5EF');
const SNOW_HI = hexToRgb8('#F5F3E8');
const PACKED = hexToRgb8('#C2D1E0');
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
  readonly pathSamples: [number, number][];

  constructor(readonly layout: TerrainLayout) {
    this.pathSamples = samplePath(layout.path, 0.2);
  }

  /** Distance (XZ) from the path centre line. */
  pathDistance(x: number, z: number): number {
    let best = Infinity;
    const s = this.pathSamples;
    for (let i = 0; i < s.length - 1; i++) {
      const [d] = distToSegment(x, z, s[i]![0], s[i]![1], s[i + 1]![0], s[i + 1]![1]);
      if (d < best) best = d;
    }
    return best;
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
    // island edge falls away into the night fog
    const r = Math.hypot(x, z);
    h -= smoothstep(L.radius - 2.5, L.radius + 1.5, r) * 2.6;
    return h;
  }

  buildMesh(size = 30, res = 72): MeshData {
    const b = new MeshBuilder();
    const half = size / 2;
    const step = size / res;
    const H: number[] = [];
    for (let j = 0; j <= res; j++) for (let i = 0; i <= res; i++) H.push(this.height(-half + i * step, -half + j * step));
    const h = (i: number, j: number): number => H[Math.min(res, Math.max(0, j)) * (res + 1) + Math.min(res, Math.max(0, i))]!;
    const L = this.layout;
    for (let j = 0; j <= res; j++) {
      for (let i = 0; i <= res; i++) {
        const x = -half + i * step;
        const z = -half + j * step;
        const nx = h(i - 1, j) - h(i + 1, j);
        const nz = h(i, j - 1) - h(i, j + 1);
        const ny = 2 * step;
        const nl = Math.hypot(nx, ny, nz);
        const pd = this.pathDistance(x, z);
        const packed = 1 - smoothstep(L.pathWidth * 0.4, L.pathWidth * 1.1, pd);
        const ridge = smoothstep(0.08, 0.25, h(i, j) - (h(i - 1, j) + h(i + 1, j) + h(i, j - 1) + h(i, j + 1)) / 4 + 0.15);
        const c: Rgb8 = [0, 1, 2].map((k) => {
          const base = SNOW[k]! + (SNOW_HI[k]! - SNOW[k]!) * ridge * 0.35;
          return Math.round(base + (PACKED[k]! - base) * packed * 0.55);
        }) as unknown as Rgb8;
        b.vertex([x, h(i, j), z], [nx / nl, ny / nl, nz / nl], c, MATERIAL.snow);
      }
    }
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const a = j * (res + 1) + i;
        const bb = a + 1;
        const c = a + res + 1;
        const d = c + 1;
        // CCW seen from above (+Y)
        b.tri(a, c, bb);
        b.tri(bb, c, d);
      }
    }
    return b.build();
  }

  /** Flat irregular stepping stones along the path, lightly dusted with snow on some. */
  buildPathStones(): MeshData {
    const b = new MeshBuilder();
    const rnd = mulberry32(this.layout.seed * 13 + 7);
    const s = samplePath(this.layout.path, 0.46);
    for (let i = 0; i < s.length; i++) {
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
    return b.build();
  }

  private stone(b: MeshBuilder, cx: number, cz: number, r: number, rnd: () => number, color: Rgb8): void {
    const n = 6 + Math.floor(rnd() * 3);
    const rot = rnd() * Math.PI;
    const y0 = this.height(cx, cz) - 0.02;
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
