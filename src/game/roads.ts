import { mulberry32 } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';

/**
 * Curved road network (owner feedback 2026-11-27: soft curves like a city builder, roads that let cars travel
 * between islands). Roads are Catmull-Rom splines resampled by arc length; the mesh has an asphalt carriageway
 * with snow-dusted edges, curbs, sidewalks, a dashed centre line, zebra crossings and plowed snowbanks.
 * Junctions are resolved by dropping curbs/sidewalks wherever they would cut across another carriageway; at every
 * T-junction (an open road ending on another) each corner gets a curb return: a filleted asphalt corner, a curved
 * curb and a curved sidewalk joining the two pavements, plus a stop line across the arriving road (owner feedback
 * 2026-11-27: junction assets so the roads meet naturally, no glitches).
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

/** One corner of a T-junction: fillet circle tangent to the arriving road's edge and the main road's edge. */
export interface JunctionCorner {
  /** sharp corner where the two curb lines meet */
  cx: number;
  cz: number;
  /** fillet centre and radius; tangent points on the arriving road (b) and the main road (m) */
  ox: number;
  oz: number;
  r: number;
  bx: number;
  bz: number;
  mx: number;
  mz: number;
  /** unit directions from the corner along each curb line, away from the junction */
  ubx: number;
  ubz: number;
  umx: number;
  umz: number;
  /** tangent length from the corner to each tangent point */
  tl: number;
  walk: number;
  arriving: number;
  main: number;
  /** side index (0 = -1, 1 = +1) of the sidewalk on each road */
  bSide: number;
  mSide: number;
}
export interface Junction {
  arriving: number;
  main: number;
  /** sample index range of the arriving road that lies inside the main carriageway (asphalt trimmed) */
  inside: [number, number];
  /** mouth sample on the arriving road and its direction into the junction */
  mouth: number;
  dx: number;
  dz: number;
  corners: JunctionCorner[];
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

  readonly junctions: Junction[] = [];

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
    this.findJunctions();
  }

  /** Nearest sample of a road to (x, z). */
  private nearestOn(r: Road, x: number, z: number): RoadSample {
    let best = r.samples[0]!;
    let bd = Infinity;
    for (const p of r.samples) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** T-junctions: an open road's end lying on another carriageway at a clear angle (tangent merges are skipped). */
  private findJunctions(): void {
    for (const B of this.roads) {
      if (B.spec.closed) continue;
      const S = B.samples;
      const n = S.length;
      for (const end of [0, n - 1]) {
        const e = S[end]!;
        const d = this.distances(e.x, e.z);
        for (const M of this.roads) {
          if (M === B || d[M.index]! > M.half + 0.6) continue;
          const step = end === 0 ? 1 : -1;
          // walk inwards until the centre leaves the main carriageway
          let iq = end;
          while (iq + step >= 0 && iq + step < n && this.distances(S[iq]!.x, S[iq]!.z)[M.index]! < M.half + 0.05) iq += step;
          const q = S[iq]!;
          const dx = -q.tx * step;
          const dz = -q.tz * step;
          const m = this.nearestOn(M, q.x, q.z);
          const cosA = Math.abs(dx * m.tx + dz * m.tz);
          if (cosA > 0.8) continue; // tangent merge: the carriageways simply overlap
          const inside: [number, number] = end === 0 ? [0, iq] : [iq, n - 1];
          const junction: Junction = { arriving: B.index, main: M.index, inside, mouth: iq, dx, dz, corners: [] };
          for (const side of [-1, 1]) {
            const corner = this.corner(B, M, q, dx, dz, side);
            if (corner) junction.corners.push(corner);
          }
          this.junctions.push(junction);
        }
      }
    }
  }

  private corner(B: Road, M: Road, q: RoadSample, dx: number, dz: number, side: number): JunctionCorner | null {
    const hb = B.half;
    // the arriving road's curb line on this side: E + t·d
    const ex = q.x - q.tz * side * hb;
    const ez = q.z + q.tx * side * hb;
    const m = this.nearestOn(M, ex + dx * hb, ez + dz * hb);
    const nmx = -m.tz;
    const nmz = m.tx;
    const sigma = (q.x - m.x) * nmx + (q.z - m.z) * nmz >= 0 ? 1 : -1;
    const mex = m.x + nmx * sigma * M.half;
    const mez = m.z + nmz * sigma * M.half;
    // intersect E + t·d with Me + u·tm
    const det = dx * -m.tz - dz * -m.tx;
    if (Math.abs(det) < 1e-4) return null;
    const rx = mex - ex;
    const rz = mez - ez;
    const t = (rx * -m.tz - rz * -m.tx) / det;
    const cx = ex + dx * t;
    const cz = ez + dz * t;
    const ubx = -dx;
    const ubz = -dz;
    const sideDot = (-q.tz * side) * m.tx + (q.tx * side) * m.tz;
    const umx = sideDot >= 0 ? m.tx : -m.tx;
    const umz = sideDot >= 0 ? m.tz : -m.tz;
    const cosPhi = Math.max(-1, Math.min(1, ubx * umx + ubz * umz));
    const phi = Math.acos(cosPhi);
    if (phi < 0.35 || phi > Math.PI - 0.15) return null;
    const walk = Math.max(B.spec.walk, M.spec.walk);
    if (walk <= 0) return null;
    // acute corners of an oblique junction get a tighter fillet so the return stays short
    const r = Math.max(walk * 0.6, Math.min(walk + 0.75, 3.2 * Math.tan(phi / 2)));
    const tl = r / Math.tan(phi / 2);
    if (tl > 5) return null;
    let bx = ubx + umx;
    let bz = ubz + umz;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const dc = r / Math.sin(phi / 2);
    // which side index each sidewalk is on: the corner lies on the arriving road's `side` and the main road's sigma side
    return {
      cx, cz, ox: cx + bx * dc, oz: cz + bz * dc, r,
      bx: cx + ubx * tl, bz: cz + ubz * tl, mx: cx + umx * tl, mz: cz + umz * tl,
      ubx, ubz, umx, umz, tl, walk,
      arriving: B.index, main: M.index, bSide: side < 0 ? 0 : 1, mSide: sigma < 0 ? 0 : 1,
    };
  }

  /** A curb point of road `ri` on side `sideIdx` falls inside a junction corner (sidewalk replaced by the return). */
  private inCorner(ri: number, sideIdx: number, x: number, z: number): boolean {
    for (const j of this.junctions) {
      for (const c of j.corners) {
        if (c.arriving === ri && c.bSide === sideIdx) {
          const along = (x - c.cx) * c.ubx + (z - c.cz) * c.ubz;
          const across = Math.abs((x - c.cx) * -c.ubz + (z - c.cz) * c.ubx);
          if (along < c.tl - 0.02 && along > -3 && across < 0.8) return true;
        }
        if (c.main === ri && c.mSide === sideIdx) {
          const along = (x - c.cx) * c.umx + (z - c.cz) * c.umz;
          const across = Math.abs((x - c.cx) * -c.umz + (z - c.cz) * c.umx);
          if (along < c.tl - 0.02 && along > -3 && across < 0.8) return true;
        }
      }
    }
    return false;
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
      const cut: [boolean, boolean][] = S.map((_, i) => [-1, 1].map((side, sideIdx) => {
        const [x, z] = P(i, side * (hw + 0.12));
        const [x2, z2] = P(i, side * (hw + walk * 0.6));
        return this.onRoad(x, z, 0.3, r.index) || this.onRoad(x2, z2, 0.3, r.index) || this.inCorner(r.index, sideIdx, x, z);
      }) as [boolean, boolean]);
      const centreCut = S.map((p) => this.onRoad(p.x, p.z, 0.2, r.index));
      // the end of an arriving road that lies inside the main carriageway is left to the main road's asphalt
      const trimmed = new Uint8Array(n);
      // plain asphalt (no snow-dusted edges) where the curb returns take over the edges
      const plain = new Uint8Array(n * 2); // per sample and side (0 = -1, 1 = +1)
      // the main road's edges stay plain across a junction mouth and its corners as well
      for (const j of this.junctions) {
        if (j.main !== r.index) continue;
        for (const c of j.corners) {
          const reach = c.tl + 0.8;
          for (let i = 0; i < n; i++) if (Math.hypot(S[i]!.x - c.cx, S[i]!.z - c.cz) < reach + hw) plain[i * 2 + c.mSide] = 1;
        }
      }
      for (const j of this.junctions) {
        if (j.arriving !== r.index) continue;
        const [a0, a1] = j.inside;
        for (let i = a0; i <= a1; i++) if (i !== j.mouth) trimmed[i] = 1;
        const reach = Math.max(0, ...j.corners.map((c) => c.tl)) + 0.7;
        const sm = S[j.mouth]!.s;
        for (let i = 0; i < n; i++) if (Math.abs(S[i]!.s - sm) < reach) plain[i * 2] = plain[i * 2 + 1] = 1;
      }
      // no centre dashes over zebra crossings
      const zebra = new Uint8Array(n);
      for (const c of this.crossings) {
        if (c.road !== r.spec.id) continue;
        for (let i = 0; i < n; i++) {
          let ds = Math.abs(S[i]!.s - c.s);
          if (r.spec.closed) ds = Math.min(ds, r.length - ds);
          if (ds < 1.1) zebra[i] = 1;
        }
      }

      // ---- asphalt: four lateral columns, snow-dusted edges, darker wheel tracks
      const lat = [-hw, -hw + 0.42, -0.62, 0.62, hw - 0.42, hw];
      const base: number[] = [];
      for (let i = 0; i < n; i++) {
        base.push(b.vertexCount);
        const tone = ASPHALT[Math.floor(rnd() * ASPHALT.length)]!;
        for (let j = 0; j < lat.length; j++) {
          const [x, z] = P(i, lat[j]!);
          const edge = j === 0 || j === lat.length - 1;
          // no snow-dusted edge where this edge runs across another carriageway (junction mouths)
          const open = (edge || j === 1 || j === lat.length - 2) && (plain[i * 2 + (j < lat.length / 2 ? 0 : 1)] === 1 || this.onRoad(x, z, -0.05, r.index));
          const k = open ? rnd() * 0.06 : edge ? 0.55 + rnd() * 0.3 : j === 1 || j === lat.length - 2 ? 0.12 + rnd() * 0.15 : rnd() * 0.08;
          b.vertex([x, yR, z], up, mix(tone, SNOW, k), MATERIAL.stone);
        }
      }
      for (let i = 0; i < steps; i++) {
        if (trimmed[i] && trimmed[(i + 1) % n]) continue;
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
          if (centreCut[i] || centreCut[i1] || zebra[i] || zebra[i1]) continue;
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

    // ---- junctions: curb returns and stop lines
    for (const j of this.junctions) {
      for (const c of j.corners) this.buildCorner(b, c);
      const A = this.roads[j.arriving]!;
      const q = A.samples[j.mouth]!;
      const y = ROAD_Y + Math.max(j.arriving, j.main) * 0.002 + 0.006;
      // solid stop line across the arriving lane (lane offsets are +normal, as Road.lane), 0.45 back from the mouth
      const nx = -j.dz;
      const nz = j.dx;
      const bx = q.x - j.dx * 0.45;
      const bz = q.z - j.dz * 0.45;
      const P = (o: number, l: number): number[] => [bx + nx * o - j.dx * l, y, bz + nz * o - j.dz * l];
      upTri(b, P(0.06, -0.08), P(0.06, 0.08), P(A.half - 0.15, 0.08), STRIPE, MATERIAL.snow);
      upTri(b, P(0.06, -0.08), P(A.half - 0.15, 0.08), P(A.half - 0.15, -0.08), STRIPE, MATERIAL.snow);
      // give-way triangles painted before it
      for (let o = 0.3; o < A.half - 0.3; o += 0.42) upTri(b, P(o - 0.13, 0.55), P(o + 0.13, 0.55), P(o, 0.95), STRIPE, MATERIAL.snow);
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

  /**
   * Curb return for one junction corner: filleted asphalt between the sharp corner and the arc, a curved curb and
   * a curved sidewalk band (with short lead-ins over the straight pavements so no gap shows), and an outer skirt.
   */
  private buildCorner(b: MeshBuilder, c: JunctionCorner): void {
    const yR = ROAD_Y + Math.max(c.arriving, c.main) * 0.002 + 0.003;
    const yW = WALK_Y + Math.max(c.arriving, c.main) * 0.002 + 0.004;
    const a0 = Math.atan2(c.bz - c.oz, c.bx - c.ox);
    let a1 = Math.atan2(c.mz - c.oz, c.mx - c.ox);
    let sweep = a1 - a0;
    sweep -= Math.round(sweep / (Math.PI * 2)) * Math.PI * 2;
    a1 = a0 + sweep;
    const segs = Math.max(4, Math.ceil(Math.abs(sweep) / 0.12));
    const ring = (rad: number, y: number): number[][] => Array.from({ length: segs + 1 }, (_, k) => {
      const a = a0 + (sweep * k) / segs;
      return [c.ox + Math.cos(a) * rad, y, c.oz + Math.sin(a) * rad];
    });
    const curbOut = ring(c.r, yR);
    const curbTopO = ring(c.r, yW);
    const curbTopI = ring(c.r - 0.14, yW);
    const walkI = ring(Math.max(0.05, c.r - c.walk), yW);
    const skirt = ring(Math.max(0.05, c.r - c.walk), -0.3);
    const up = (p0: number[], p1: number[], p2: number[], color: Rgb8): void => upTri(b, p0, p1, p2, color, MATERIAL.stone);
    const facing = (p0: number[], p1: number[], p2: number[], p3: number[], towards: number[], color: Rgb8): void => {
      // vertical quad whose normal points towards `towards`
      const mx = (p0[0]! + p2[0]!) / 2;
      const mz = (p0[2]! + p2[2]!) / 2;
      const ux = p1[0]! - p0[0]!, uy = p1[1]! - p0[1]!, uz = p1[2]! - p0[2]!;
      const vx = p3[0]! - p0[0]!, vy = p3[1]! - p0[1]!, vz = p3[2]! - p0[2]!;
      const nx = uy * vz - uz * vy;
      const nz = ux * vy - uy * vx;
      const out = nx * (towards[0]! - mx) + nz * (towards[2]! - mz) > 0;
      if (out) {
        b.flatTri(p0, p1, p2, color, MATERIAL.stone);
        b.flatTri(p0, p2, p3, color, MATERIAL.stone);
      } else {
        b.flatTri(p0, p2, p1, color, MATERIAL.stone);
        b.flatTri(p0, p3, p2, color, MATERIAL.stone);
      }
    };
    const corner = [c.cx, yR, c.cz];
    const tone = ASPHALT[0]!;
    for (let k = 0; k < segs; k++) {
      // asphalt fillet (fan from the sharp corner)
      up(corner, curbOut[k]!, curbOut[k + 1]!, tone);
      // curb face towards the road, curb top, pavement, outer skirt
      facing(curbOut[k]!, curbOut[k + 1]!, curbTopO[k + 1]!, curbTopO[k]!, corner, CURB);
      up(curbTopO[k]!, curbTopO[k + 1]!, curbTopI[k + 1]!, CURB);
      up(curbTopO[k]!, curbTopI[k + 1]!, curbTopI[k]!, CURB);
      const w = WALK[k % WALK.length]!;
      up(curbTopI[k]!, curbTopI[k + 1]!, walkI[k + 1]!, w);
      up(curbTopI[k]!, walkI[k + 1]!, walkI[k]!, w);
      facing(walkI[k]!, walkI[k + 1]!, skirt[k + 1]!, skirt[k]!, [c.ox, 0, c.oz], WALK[0]!);
    }
    // straight lead-ins over both pavements (cover the gap to the last whole sidewalk quad)
    for (const [tx, tz, ux, uz] of [[c.bx, c.bz, c.ubx, c.ubz], [c.mx, c.mz, c.umx, c.umz]] as [number, number, number, number][]) {
      let nx = c.ox - tx;
      let nz = c.oz - tz;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      const L = 0.5;
      const pt = (along: number, off: number, y: number): number[] => [tx + ux * along + nx * off, y, tz + uz * along + nz * off];
      facing(pt(0, 0, yR), pt(L, 0, yR), pt(L, 0, yW), pt(0, 0, yW), [tx - nx, 0, tz - nz], CURB);
      up(pt(0, 0, yW), pt(L, 0, yW), pt(L, 0.14, yW), CURB);
      up(pt(0, 0, yW), pt(L, 0.14, yW), pt(0, 0.14, yW), CURB);
      up(pt(0, 0.14, yW), pt(L, 0.14, yW), pt(L, c.walk, yW), WALK[1]!);
      up(pt(0, 0.14, yW), pt(L, c.walk, yW), pt(0, c.walk, yW), WALK[1]!);
    }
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

/** Triangle emitted with an upward normal whatever the order of its corners. */
function upTri(b: MeshBuilder, p0: number[], p1: number[], p2: number[], color: Rgb8, cls: number): void {
  const ny = (p1[2]! - p0[2]!) * (p2[0]! - p0[0]!) - (p1[0]! - p0[0]!) * (p2[2]! - p0[2]!);
  if (ny >= 0) b.flatTri(p0, p1, p2, color, cls);
  else b.flatTri(p0, p2, p1, color, cls);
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
