import { mulberry32 } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';

/**
 * Curved road network (owner feedback 2026-11-27: soft curves like a city builder, roads that let cars travel
 * between islands). Roads are Catmull-Rom splines resampled by arc length; the mesh has an asphalt carriageway
 * with snow-dusted edges, curbs, sidewalks, a dashed centre line, zebra crossings and plowed snowbanks.
 * Junctions are resolved by dropping curbs/sidewalks wherever they would cut across another carriageway.
 */
export interface RoadSpec {
  id: string;
  pts: [number, number][];
  closed: boolean;
  /** carriageway width */
  width: number;
  /** sidewalk width on each side (0 = none) */
  walk: number;
  dashed?: boolean;
}
export interface RoadSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  s: number;
}

export const ROAD_Y = 0.03;
export const WALK_Y = 0.11;
const STEP = 0.35;
const CELL = 2;
const REACH = 4.5;

const ASPHALT: Rgb8[] = [hexToRgb8('#565266'), hexToRgb8('#5D586C'), hexToRgb8('#514D61')];
const SNOW = hexToRgb8('#DDE6F0');
const CURB = hexToRgb8('#C9C4D1');
const WALK: Rgb8[] = [hexToRgb8('#A7A2B3'), hexToRgb8('#AEA8BC'), hexToRgb8('#A39DB2')];
const LINE = hexToRgb8('#E6E0CF');
const STRIPE = hexToRgb8('#EDE6D6');
const BANK = hexToRgb8('#DCE7F1');

const mix = (a: Rgb8, b: Rgb8, k: number): Rgb8 => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * k)) as unknown as Rgb8;

/** Catmull-Rom through the control points, resampled at even arc length. */
export function splineSamples(pts: readonly [number, number][], closed: boolean, step = STEP): [number, number][] {
  const n = pts.length;
  const get = (i: number): [number, number] => (closed ? pts[((i % n) + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!);
  const segs = closed ? n : n - 1;
  const dense: [number, number][] = [];
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const m = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.05));
    for (let k = 0; k < m; k++) {
      const t = k / m;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  dense.push(closed ? dense[0]! : pts[n - 1]!);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1]! + Math.hypot(dense[i]![0] - dense[i - 1]![0], dense[i]![1] - dense[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  const count = Math.max(2, Math.round(total / step));
  const out: [number, number][] = [];
  let j = 0;
  for (let k = 0; k < (closed ? count : count + 1); k++) {
    const s = (k / count) * total;
    while (j < cum.length - 2 && cum[j + 1]! < s) j++;
    const span = cum[j + 1]! - cum[j]! || 1;
    const u = Math.min(1, Math.max(0, (s - cum[j]!) / span));
    out.push([dense[j]![0] + (dense[j + 1]![0] - dense[j]![0]) * u, dense[j]![1] + (dense[j + 1]![1] - dense[j]![1]) * u]);
  }
  return out;
}

export class Road {
  readonly samples: RoadSample[] = [];
  readonly length: number;

  constructor(
    readonly spec: RoadSpec,
    readonly index: number,
  ) {
    const pts = splineSamples(spec.pts, spec.closed);
    const n = pts.length;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const prev = pts[spec.closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!;
      const next = pts[spec.closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      const dx = next[0] - prev[0];
      const dz = next[1] - prev[1];
      const l = Math.hypot(dx, dz) || 1;
      if (i > 0) s += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
      this.samples.push({ x: pts[i]![0], z: pts[i]![1], tx: dx / l, tz: dz / l, s });
    }
    this.length = spec.closed ? s + Math.hypot(pts[0]![0] - pts[n - 1]![0], pts[0]![1] - pts[n - 1]![1]) : s;
  }

  get half(): number {
    return this.spec.width / 2;
  }

  /** Sample nearest to arc length s. */
  at(s: number): RoadSample {
    const L = this.length;
    const ss = this.spec.closed ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
    let best = this.samples[0]!;
    for (const p of this.samples) if (Math.abs(p.s - ss) < Math.abs(best.s - ss)) best = p;
    return best;
  }

  /** Lane centre line: offset to the right of travel; dir -1 drives the road backwards. */
  lane(offset: number, dir: 1 | -1): [number, number][] {
    const out = this.samples.map((p): [number, number] => [p.x - p.tz * offset * dir, p.z + p.tx * offset * dir]);
    return dir === 1 ? out : out.reverse();
  }
}

export class RoadNet {
  readonly roads: Road[];
  private readonly grid = new Map<number, number[]>();
  private readonly dist: Float64Array;

  constructor(
    specs: RoadSpec[],
    readonly crossings: { road: string; s: number }[] = [],
  ) {
    this.roads = specs.map((s, i) => new Road(s, i));
    this.dist = new Float64Array(this.roads.length);
    for (const r of this.roads) {
      const n = r.samples.length;
      const segs = r.spec.closed ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const a = r.samples[i]!;
        const b = r.samples[(i + 1) % n]!;
        const x0 = Math.floor((Math.min(a.x, b.x) - REACH) / CELL);
        const x1 = Math.floor((Math.max(a.x, b.x) + REACH) / CELL);
        const z0 = Math.floor((Math.min(a.z, b.z) - REACH) / CELL);
        const z1 = Math.floor((Math.max(a.z, b.z) + REACH) / CELL);
        for (let cx = x0; cx <= x1; cx++) {
          for (let cz = z0; cz <= z1; cz++) {
            const key = cellKey(cx, cz);
            let list = this.grid.get(key);
            if (!list) this.grid.set(key, (list = []));
            list.push(r.index * 65536 + i);
          }
        }
      }
    }
  }

  road(id: string): Road | undefined {
    return this.roads.find((r) => r.spec.id === id);
  }

  /** Distance from (x, z) to each road centre line (Infinity beyond reach); returns the shared buffer. */
  distances(x: number, z: number): Float64Array {
    const d = this.dist;
    d.fill(Infinity);
    const list = this.grid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return d;
    for (const code of list) {
      const ri = Math.floor(code / 65536);
      const i = code - ri * 65536;
      const r = this.roads[ri]!;
      const a = r.samples[i]!;
      const b = r.samples[(i + 1) % r.samples.length]!;
      const v = segDist(x, z, a.x, a.z, b.x, b.z);
      if (v < d[ri]!) d[ri] = v;
    }
    return d;
  }

  /** On a carriageway (optionally ignoring one road). */
  onRoad(x: number, z: number, margin = 0, except = -1): boolean {
    const d = this.distances(x, z);
    for (let i = 0; i < d.length; i++) if (i !== except && d[i]! <= this.roads[i]!.half + margin) return true;
    return false;
  }

  /** On a carriageway or sidewalk. */
  paved(x: number, z: number, margin = 0): boolean {
    const d = this.distances(x, z);
    for (let i = 0; i < d.length; i++) if (d[i]! <= this.roads[i]!.half + this.roads[i]!.spec.walk + margin) return true;
    return false;
  }

  /** Nearest road and its sample index, for snapping. */
  nearest(x: number, z: number): { road: Road; i: number; d: number } | null {
    let best: { road: Road; i: number; d: number } | null = null;
    for (const r of this.roads) {
      for (let i = 0; i < r.samples.length; i++) {
        const p = r.samples[i]!;
        const d = Math.hypot(p.x - x, p.z - z);
        if (!best || d < best.d) best = { road: r, i, d };
      }
    }
    return best;
  }

  /**
   * Build the road surfaces. `deck(x, z)` tells whether a point is on a bridge span (no snowbanks there).
   */
  build(deck: (x: number, z: number) => boolean = () => false): MeshData {
    const b = new MeshBuilder();
    const rnd = mulberry32(5150);
    const up = [0, 1, 0];
    for (const r of this.roads) {
      const S = r.samples;
      const n = S.length;
      const hw = r.half;
      const walk = r.spec.walk;
      const yR = ROAD_Y + r.index * 0.002;
      const yW = WALK_Y + r.index * 0.002;
      const P = (i: number, o: number): [number, number] => [S[i]!.x - S[i]!.tz * o, S[i]!.z + S[i]!.tx * o];
      const steps = r.spec.closed ? n : n - 1;
      // junction flags per sample and side: the curb line lies on another carriageway
      const cut: [boolean, boolean][] = S.map((_, i) => [-1, 1].map((side) => {
        const [x, z] = P(i, side * (hw + 0.12));
        const [x2, z2] = P(i, side * (hw + walk * 0.6));
        return this.onRoad(x, z, 0.3, r.index) || this.onRoad(x2, z2, 0.3, r.index);
      }) as [boolean, boolean]);
      const centreCut = S.map((p) => this.onRoad(p.x, p.z, 0.2, r.index));

      // ---- asphalt: four lateral columns, snow-dusted edges, darker wheel tracks
      const lat = [-hw, -hw + 0.42, -0.62, 0.62, hw - 0.42, hw];
      const base: number[] = [];
      for (let i = 0; i < n; i++) {
        base.push(b.vertexCount);
        const tone = ASPHALT[Math.floor(rnd() * ASPHALT.length)]!;
        for (let j = 0; j < lat.length; j++) {
          const [x, z] = P(i, lat[j]!);
          const edge = j === 0 || j === lat.length - 1;
          const k = edge ? 0.55 + rnd() * 0.3 : j === 1 || j === lat.length - 2 ? 0.12 + rnd() * 0.15 : rnd() * 0.08;
          b.vertex([x, yR, z], up, mix(tone, SNOW, k), MATERIAL.stone);
        }
      }
      for (let i = 0; i < steps; i++) {
        const a0 = base[i]!;
        const a1 = base[(i + 1) % n]!;
        for (let j = 0; j < lat.length - 1; j++) {
          b.tri(a0 + j, a1 + j + 1, a1 + j);
          b.tri(a0 + j, a0 + j + 1, a1 + j + 1);
        }
      }
      // winding: lateral offsets grow along (−tz, tx); (i, i+1', i+1) has cross(b−a, c−a) pointing up (+Y)

      // ---- curbs and sidewalks (dropped at junctions)
      if (walk > 0) {
        for (const sideIdx of [0, 1]) {
          const side = sideIdx === 0 ? -1 : 1;
          for (let i = 0; i < steps; i++) {
            const i1 = (i + 1) % n;
            if (cut[i]![sideIdx] || cut[i1]![sideIdx]) continue;
            const q = (o: number, y: number, i_: number): number[] => {
              const [x, z] = P(i_, side * o);
              return [x, y, z];
            };
            const tone = mix(WALK[Math.floor(rnd() * WALK.length)]!, SNOW, rnd() < 0.35 ? 0.4 + rnd() * 0.4 : rnd() * 0.12);
            // curb face (towards the road) and curb top
            this.quad(b, q(hw, yR, i), q(hw, yR, i1), q(hw, yW, i1), q(hw, yW, i), CURB, side);
            this.quad(b, q(hw, yW, i), q(hw, yW, i1), q(hw + 0.14, yW, i1), q(hw + 0.14, yW, i), CURB, side);
            // pavement and outer skirt
            this.quad(b, q(hw + 0.14, yW, i), q(hw + 0.14, yW, i1), q(hw + walk, yW, i1), q(hw + walk, yW, i), tone, side);
            this.quad(b, q(hw + walk, yW, i), q(hw + walk, yW, i1), q(hw + walk, -0.3, i1), q(hw + walk, -0.3, i), WALK[0]!, side);
          }
        }
      }

      // ---- dashed centre line
      if (r.spec.dashed) {
        for (let i = 0; i < steps; i += 4) {
          const i1 = Math.min(i + 2, r.spec.closed ? i + 2 : n - 1) % n;
          if (centreCut[i] || centreCut[i1]) continue;
          const q = (o: number, i_: number): number[] => {
            const [x, z] = P(i_, o);
            return [x, yR + 0.004, z];
          };
          this.quad(b, q(-0.05, i), q(-0.05, i1), q(0.05, i1), q(0.05, i), LINE, 1, MATERIAL.snow);
        }
      }

      // ---- plowed snowbanks along the outer edge of the sidewalks (not on bridges, not at junctions)
      for (let i = 0; i < n; i += 2) {
        for (const sideIdx of [0, 1]) {
          if (cut[i]![sideIdx] || rnd() < 0.45) continue;
          const side = sideIdx === 0 ? -1 : 1;
          const [x, z] = P(i, side * (hw + walk + 0.18));
          if (deck(x, z) || this.paved(x, z, 0.05)) continue;
          mound(b, x, z, 0.26 + rnd() * 0.12, 0.08 + rnd() * 0.08, BANK);
        }
      }
    }

    // ---- zebra crossings
    for (const c of this.crossings) {
      const r = this.road(c.road);
      if (!r) continue;
      const p = r.at(c.s);
      const y = ROAD_Y + r.index * 0.002 + 0.005;
      const nx = -p.tz;
      const nz = p.tx;
      for (let o = -r.half + 0.3; o <= r.half - 0.3 + 1e-6; o += 0.44) {
        const corner = (a: number, l: number): number[] => [p.x + nx * (o + a) + p.tx * l, y, p.z + nz * (o + a) + p.tz * l];
        this.quad(b, corner(-0.12, -0.65), corner(-0.12, 0.65), corner(0.12, 0.65), corner(0.12, -0.65), STRIPE, 1, MATERIAL.snow);
      }
    }
    return b.build();
  }

  /** Quad that faces up / outwards regardless of the side it was generated on. */
  private quad(b: MeshBuilder, p0: number[], p1: number[], p2: number[], p3: number[], c: Rgb8, side: number, cls: number = MATERIAL.stone): void {
    if (side > 0) {
      b.flatTri(p0, p2, p1, c, cls);
      b.flatTri(p0, p3, p2, c, cls);
    } else {
      b.flatTri(p0, p1, p2, c, cls);
      b.flatTri(p0, p2, p3, c, cls);
    }
  }
}

function cellKey(cx: number, cz: number): number {
  return (cx + 2048) * 4096 + (cz + 2048);
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function mound(b: MeshBuilder, x: number, z: number, r: number, h: number, c: Rgb8): void {
  const n = 6;
  const top = b.vertex([x, WALK_Y + h, z], [0, 1, 0], c, MATERIAL.snow);
  const ring: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    ring.push(b.vertex([x + Math.cos(a) * r, 0.0, z + Math.sin(a) * r * 0.75], [Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6], c, MATERIAL.snow));
  }
  for (let k = 0; k < n; k++) b.tri(top, ring[(k + 1) % n]!, ring[k]!);
}
