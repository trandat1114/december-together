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
  /** the main road's curb direction (away from the junction) at its tangent point (curved roads: not umx/umz) */
  tmx: number;
  tmz: number;
  /** the arriving road's curb direction (away from the junction) at its tangent point */
  tbx: number;
  tbz: number;
  /** the real curb polylines (x, z pairs) from near the corner to each tangent point (curved roads) */
  bEdge: number[];
  mEdge: number[];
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
const ISLAND_TOP = hexToRgb8('#8FA27F');
const SIGN_BLUE = hexToRgb8('#2F5FAF');
const POLE = hexToRgb8('#8C8A96');
/** splitter island (owner reference: roundabout interchange): nose radius, length behind the nose */
const SPLIT_R = 0.36;
const SPLIT_LEN = 4.2;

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

  /** Arc length of the sample nearest (x, z). */
  nearestS(x: number, z: number): number {
    let best = this.samples[0]!;
    let bd = Infinity;
    for (const p of this.samples) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best.s;
  }

  /** Lane points from arc length s0 to s1 travelling `dir` (wraps on closed roads). */
  laneRange(offset: number, dir: 1 | -1, s0: number, s1: number): [number, number][] {
    const n = this.samples.length;
    const idx = (s: number): number => {
      let bi = 0;
      for (let i = 0; i < n; i++) if (Math.abs(this.samples[i]!.s - s) < Math.abs(this.samples[bi]!.s - s)) bi = i;
      return bi;
    };
    const i1 = idx(s1);
    const out: [number, number][] = [];
    for (let i = idx(s0), guard = 0; guard <= n; i = (i + dir + n) % n, guard++) {
      const p = this.samples[i]!;
      out.push([p.x - p.tz * offset * dir, p.z + p.tx * offset * dir]);
      if (i === i1) break;
    }
    return out;
  }

  /** Lane centre line: offset to the right of travel; dir -1 drives the road backwards. */
  lane(offset: number, dir: 1 | -1): [number, number][] {
    const out = this.samples.map((p): [number, number] => [p.x - p.tz * offset * dir, p.z + p.tx * offset * dir]);
    return dir === 1 ? out : out.reverse();
  }
}

/**
 * A closed lane for traffic on an open spur road whose two ends sit on a closed host road (a satellite loop and the
 * boulevard): out along the spur, then back along the host between the two T-junctions; the right-angle turns are
 * rounded by resampling through a Catmull-Rom spline.
 */
export function spurLoopLane(spur: Road, host: Road, offset: number, dir: 1 | -1): [number, number][] {
  const a = spur.samples[0]!;
  const b = spur.samples[spur.samples.length - 1]!;
  const sA = host.nearestS(a.x, a.z);
  const sB = host.nearestS(b.x, b.z);
  const from = dir === 1 ? sB : sA;
  const to = dir === 1 ? sA : sB;
  const L = host.length;
  const hostDir: 1 | -1 = (((to - from) % L) + L) % L < L / 2 ? 1 : -1;
  const pts = [...spur.lane(offset, dir), ...host.laneRange(offset, hostDir, from, to)];
  const sparse = pts.filter((_, i) => i % 3 === 0);
  return splineSamples(sparse, true, STEP);
}

export class RoadNet {
  readonly roads: Road[];
  private readonly grid = new Map<number, number[]>();
  private readonly dist: Float64Array;

  readonly junctions: Junction[] = [];
  /** junctions run by traffic lights (traffic/signals.ts paints their stop lines): no give-way line or triangles */
  readonly signalised = new Set<number>();
  /** each corner's drawn asphalt outline and bounds (lazily, see cornerPolygon) */
  private readonly cornerPolys = new Map<JunctionCorner, { poly: Float64Array; minX: number; maxX: number; minZ: number; maxZ: number }>();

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

  /** Follow a road's curb (offset side·half) from near (x, z) in direction (ux, uz) for `length`: end point, tangent, polyline. */
  private walkCurb(r: Road, x: number, z: number, ux: number, uz: number, side: number, length: number): { x: number; z: number; tx: number; tz: number; pts: number[] } {
    const n = r.samples.length;
    const start = this.nearestIndex(r, x, z);
    const dir = r.samples[start]!.tx * ux + r.samples[start]!.tz * uz >= 0 ? 1 : -1;
    const edge = (k: number): [number, number] => {
      const p = r.samples[((k % n) + n) % n]!;
      return [p.x - p.tz * side * r.half, p.z + p.tx * side * r.half];
    };
    let [px, pz] = [x, z];
    let acc = 0;
    const pts = [x, z];
    for (let k = 1; k < 60; k++) {
      const idx = start + dir * k;
      if (!r.spec.closed && (idx < 0 || idx >= n)) break;
      const [ex, ez] = edge(idx);
      const seg = Math.hypot(ex - px, ez - pz);
      if (seg < 1e-6) continue;
      if (acc + seg >= length) {
        const f = (length - acc) / seg;
        const fx = px + (ex - px) * f;
        const fz = pz + (ez - pz) * f;
        pts.push(fx, fz);
        return { x: fx, z: fz, tx: (ex - px) / seg, tz: (ez - pz) / seg, pts };
      }
      acc += seg;
      px = ex;
      pz = ez;
      pts.push(ex, ez);
    }
    return { x: x + ux * length, z: z + uz * length, tx: ux, tz: uz, pts: [x, z, x + ux * length, z + uz * length] };
  }

  private nearestIndex(r: Road, x: number, z: number): number {
    let best = 0;
    let bd = Infinity;
    r.samples.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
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
    // wide curb returns (owner: long vehicles must not turn sharply); acute corners of an oblique junction get a
    // tighter fillet so the return stays short
    const r = Math.max(walk * 0.6, Math.min(walk + 3.5, 5.4 * Math.tan(phi / 2)));
    const tl = r / Math.tan(phi / 2);
    if (tl > 8.5) return null;
    let bx = ubx + umx;
    let bz = ubz + umz;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const dc = r / Math.sin(phi / 2);
    // walk along both real curbs from the corner by the tangent length (the ring and the avenues are curved)
    const mw = this.walkCurb(M, cx, cz, umx, umz, sigma, tl);
    const bw = this.walkCurb(B, cx, cz, ubx, ubz, side, tl);
    // which side index each sidewalk is on: the corner lies on the arriving road's `side` and the main road's sigma side
    return {
      cx, cz, ox: cx + bx * dc, oz: cz + bz * dc, r,
      bx: bw.x, bz: bw.z, mx: mw.x, mz: mw.z, tmx: mw.tx, tmz: mw.tz, tbx: bw.tx, tbz: bw.tz, bEdge: bw.pts, mEdge: mw.pts,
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
          if (along < c.tl - 0.02 && along > -3 && across < 1.2) return true;
        }
        if (c.main === ri && c.mSide === sideIdx) {
          const along = (x - c.cx) * c.umx + (z - c.cz) * c.umz;
          const across = Math.abs((x - c.cx) * -c.umz + (z - c.cz) * c.umx);
          if (along < c.tl - 0.02 && along > -3 && across < 1.2) return true;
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

  /** On the filleted asphalt of a junction corner (between the sharp corner and the curb return): road, not footpath. */
  onJunctionAsphalt(x: number, z: number): boolean {
    for (const j of this.junctions) {
      for (const c of j.corners) {
        const g = this.cornerPolygon(c);
        if (x < g.minX || x > g.maxX || z < g.minZ || z > g.maxZ) continue;
        // even-odd point in polygon
        const P = g.poly;
        let inside = false;
        for (let i = 0, k = P.length - 2; i < P.length; k = i, i += 2) {
          const xi = P[i]!;
          const zi = P[i + 1]!;
          const xk = P[k]!;
          const zk = P[k + 1]!;
          if (zi > z !== zk > z && x < ((xk - xi) * (z - zi)) / (zk - zi) + xi) inside = !inside;
        }
        if (inside) return true;
      }
    }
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
          // no snow-dusted edge where this edge runs across another carriageway (junction mouths), nor on a road
          // without sidewalks (a parking aisle: the bays carry on its surface)
          const outer = edge || j === 1 || j === lat.length - 2;
          const open = outer && (walk <= 0 || plain[i * 2 + (j < lat.length / 2 ? 0 : 1)] === 1 || this.onRoad(x, z, -0.05, r.index));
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

      // ---- plowed snowbanks along the outer edge of the sidewalks (not on bridges, not at junctions, not along a
      // parking aisle)
      for (let i = 0; i < n && walk > 0; i += 2) {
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
      this.buildSeamUnderlay(b, j);
      const A = this.roads[j.arriving]!;
      const q = A.samples[j.mouth]!;
      const y = ROAD_Y + Math.max(j.arriving, j.main) * 0.002 + 0.006;
      // solid stop line across the arriving lane (lane offsets are +normal, as Road.lane), 0.45 back from the mouth
      const nx = -j.dz;
      const nz = j.dx;
      const bx = q.x - j.dx * 0.45;
      const bz = q.z - j.dz * 0.45;
      const P = (o: number, l: number): number[] => [bx + nx * o - j.dx * l, y, bz + nz * o - j.dz * l];
      // no splitter island where an access road meets a parking aisle (a road without sidewalks)
      const split = A.half >= 1.2 && this.roads[j.main]!.spec.walk > 0;
      const sr = Math.min(0.55, A.half * 0.28);
      const inner = split ? sr + 0.12 : 0.06;
      if (!this.signalised.has(this.junctions.indexOf(j))) {
        upTri(b, P(inner, -0.08), P(inner, 0.08), P(A.half - 0.15, 0.08), STRIPE, MATERIAL.snow);
        upTri(b, P(inner, -0.08), P(A.half - 0.15, 0.08), P(A.half - 0.15, -0.08), STRIPE, MATERIAL.snow);
        // give-way triangles painted before it
        for (let o = inner + 0.24; o < A.half - 0.3; o += 0.42) upTri(b, P(o - 0.13, 0.55), P(o + 0.13, 0.55), P(o, 0.95), STRIPE, MATERIAL.snow);
      }
      // a lane arrow on the way in, pointing at the junction
      {
        const lo = (inner + A.half) / 2;
        const a0 = 2.3;
        upTri(b, P(lo - 0.045, a0 + 0.55), P(lo + 0.045, a0 + 0.55), P(lo + 0.045, a0), STRIPE, MATERIAL.snow);
        upTri(b, P(lo - 0.045, a0 + 0.55), P(lo + 0.045, a0), P(lo - 0.045, a0), STRIPE, MATERIAL.snow);
        upTri(b, P(lo - 0.17, a0), P(lo + 0.17, a0), P(lo, a0 - 0.3), STRIPE, MATERIAL.snow);
      }
      if (split) this.buildSplitter(b, q.x, q.z, j.dx, j.dz, ROAD_Y + Math.max(j.arriving, j.main) * 0.002, sr);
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
  /**
   * The curb return of a junction corner: a quadratic Bezier from the tangent point on the arriving road's curb (b) to
   * the one on the main road's curb (m), its control point where the two real curb tangents meet. The corner mesh and
   * the asphalt test (onJunctionAsphalt) share it, so what looks like road is road.
   */
  private curbReturn(c: JunctionCorner): { kx: number; kz: number; P: (t: number) => [number, number] } {
    const ax = -c.tbx;
    const az = -c.tbz;
    const mx = -c.tmx;
    const mz = -c.tmz;
    const det = ax * -mz - az * -mx;
    let kx = c.cx;
    let kz = c.cz;
    if (Math.abs(det) > 1e-3) {
      const rx = c.mx - c.bx;
      const rz = c.mz - c.bz;
      const t = (rx * -mz - rz * -mx) / det;
      if (t > 0 && t < c.tl * 2.5) {
        kx = c.bx + ax * t;
        kz = c.bz + az * t;
      }
    }
    const P = (t: number): [number, number] => {
      const u = 1 - t;
      return [u * u * c.bx + 2 * u * t * kx + t * t * c.mx, u * u * c.bz + 2 * u * t * kz + t * t * c.mz];
    };
    return { kx, kz, P };
  }

  /** The corner's asphalt outline: the arriving curb from the sharp corner, the curb return, the main curb back. */
  private cornerPolygon(c: JunctionCorner): { poly: Float64Array; minX: number; maxX: number; minZ: number; maxZ: number } {
    const cached = this.cornerPolys.get(c);
    if (cached) return cached;
    const { P } = this.curbReturn(c);
    const pts: number[] = [...c.bEdge];
    for (let k = 1; k <= 16; k++) pts.push(...P(k / 16));
    for (let k = c.mEdge.length - 4; k >= 0; k -= 2) pts.push(c.mEdge[k]!, c.mEdge[k + 1]!);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let k = 0; k < pts.length; k += 2) {
      minX = Math.min(minX, pts[k]!);
      maxX = Math.max(maxX, pts[k]!);
      minZ = Math.min(minZ, pts[k + 1]!);
      maxZ = Math.max(maxZ, pts[k + 1]!);
    }
    const out = { poly: Float64Array.from(pts), minX, maxX, minZ, maxZ };
    this.cornerPolys.set(c, out);
    return out;
  }

  /** The curb return sampled at `segs + 1` points, each with its unit normal pointing into the land. */
  private curbCurve(c: JunctionCorner, segs: number): { kx: number; kz: number; curve: { x: number; z: number; nx: number; nz: number }[] } {
    const { kx, kz, P } = this.curbReturn(c);
    const tangent = (t: number): [number, number] => {
      const u = 1 - t;
      const tx = 2 * u * (kx - c.bx) + 2 * t * (c.mx - kx);
      const tz = 2 * u * (kz - c.bz) + 2 * t * (c.mz - kz);
      const tl = Math.hypot(tx, tz) || 1;
      return [tx / tl, tz / tl];
    };
    // the normal points into the land (away from the control point). Decide its side once, at the middle of the
    // curve: at the two tangent points the control point lies on the tangent line itself, so a per-point test there
    // is a coin toss, and a flipped end put its curb and sidewalk lead-in out on the carriageway
    const [mx0, mz0] = P(0.5);
    const [mtx, mtz] = tangent(0.5);
    const sense = -mtz * (mx0 - kx) + mtx * (mz0 - kz) < 0 ? -1 : 1;
    const curve = Array.from({ length: segs + 1 }, (_, k) => {
      const t = k / segs;
      const [x, z] = P(t);
      const [tx, tz] = tangent(t);
      return { x, z, nx: -tz * sense, nz: tx * sense };
    });
    return { kx, kz, curve };
  }

  /**
   * The middle of a corner's curved sidewalk, from the arriving road's side round to the main road's: the walking
   * line round a junction corner for the villagers' walk graphs (town.ts).
   */
  cornerWalk(c: JunctionCorner, segs = 6): [number, number][] {
    const off = 0.14 + (c.walk - 0.14) / 2;
    return this.curbCurve(c, segs).curve.map((p): [number, number] => [p.x + p.nx * off, p.z + p.nz * off]);
  }

  private buildCorner(b: MeshBuilder, c: JunctionCorner): void {
    const yR = ROAD_Y + Math.max(c.arriving, c.main) * 0.002 + 0.003;
    const yW = WALK_Y + Math.max(c.arriving, c.main) * 0.002 + 0.004;
    const segs = 12;
    const { kx, kz, curve } = this.curbCurve(c, segs);
    const at = (k: number, off: number, y: number): number[] => [curve[k]!.x + curve[k]!.nx * off, y, curve[k]!.z + curve[k]!.nz * off];
    const corner = [kx, yR, kz];
    const tone = ASPHALT[0]!;
    const up = (p0: number[], p1: number[], p2: number[], color: Rgb8): void => upTri(b, p0, p1, p2, color, MATERIAL.stone);
    const face = (p0: number[], p1: number[], p2: number[], p3: number[], towards: number[], color: Rgb8): void => {
      const mxp = (p0[0]! + p2[0]!) / 2;
      const mzp = (p0[2]! + p2[2]!) / 2;
      const ux = p1[0]! - p0[0]!, uy = p1[1]! - p0[1]!, uz = p1[2]! - p0[2]!;
      const vx = p3[0]! - p0[0]!, vy = p3[1]! - p0[1]!, vz = p3[2]! - p0[2]!;
      const fx = uy * vz - uz * vy;
      const fz = ux * vy - uy * vx;
      if (fx * (towards[0]! - mxp) + fz * (towards[2]! - mzp) > 0) {
        b.flatTri(p0, p1, p2, color, MATERIAL.stone);
        b.flatTri(p0, p2, p3, color, MATERIAL.stone);
      } else {
        b.flatTri(p0, p2, p1, color, MATERIAL.stone);
        b.flatTri(p0, p3, p2, color, MATERIAL.stone);
      }
    };
    // cover the asphalt between the corner and both real (curved) curbs, so no snow shows through
    for (const pts of [c.bEdge, c.mEdge]) {
      for (let k = 0; k + 3 < pts.length; k += 2) up(corner, [pts[k]!, yR, pts[k + 1]!], [pts[k + 2]!, yR, pts[k + 3]!], tone);
    }
    for (let k = 0; k < segs; k++) {
      up(corner, at(k, 0, yR), at(k + 1, 0, yR), tone);
      face(at(k, 0, yR), at(k + 1, 0, yR), at(k + 1, 0, yW), at(k, 0, yW), corner, CURB);
      up(at(k, 0, yW), at(k + 1, 0, yW), at(k + 1, 0.14, yW), CURB);
      up(at(k, 0, yW), at(k + 1, 0.14, yW), at(k, 0.14, yW), CURB);
      const w = WALK[k % WALK.length]!;
      up(at(k, 0.14, yW), at(k + 1, 0.14, yW), at(k + 1, c.walk, yW), w);
      up(at(k, 0.14, yW), at(k + 1, c.walk, yW), at(k, c.walk, yW), w);
      face(at(k, c.walk, yW), at(k + 1, c.walk, yW), at(k + 1, c.walk, -0.3), at(k, c.walk, -0.3), at(k, c.walk + 1, 0), WALK[0]!);
    }
    // straight lead-ins over both pavements (cover the gap to the last whole sidewalk quad), along each real curb
    for (const [k, ux, uz] of [[0, c.tbx, c.tbz], [segs, c.tmx, c.tmz]] as [number, number, number][]) {
      const nx = curve[k]!.nx;
      const nz = curve[k]!.nz;
      const tx0 = curve[k]!.x;
      const tz0 = curve[k]!.z;
      const L = 0.5;
      const pt = (along: number, off: number, y: number): number[] => [tx0 + ux * along + nx * off, y, tz0 + uz * along + nz * off];
      face(pt(0, 0, yR), pt(L, 0, yR), pt(L, 0, yW), pt(0, 0, yW), [tx0 - nx, 0, tz0 - nz], CURB);
      up(pt(0, 0, yW), pt(L, 0, yW), pt(L, 0.14, yW), CURB);
      up(pt(0, 0, yW), pt(L, 0.14, yW), pt(0, 0.14, yW), CURB);
      up(pt(0, 0.14, yW), pt(L, 0.14, yW), pt(L, c.walk, yW), WALK[1]!);
      up(pt(0, 0.14, yW), pt(L, c.walk, yW), pt(0, c.walk, yW), WALK[1]!);
    }
  }

  /**
   * Asphalt laid just under the carriageways along every line where two junction surfaces meet: each corner's two
   * curb lines (the corner fill against the arriving and the main road) and the main road's curb line across the
   * mouth (main road against the arriving road's last strip). Those surfaces share the line but not its vertices, so
   * the rasteriser leaves hairline gaps there, and the snow under the road showed through as dotted light lines
   * across the junction (owner 2026-11-29: "broken junctions"). Below the roads it is hidden except in those gaps.
   */
  private buildSeamUnderlay(b: MeshBuilder, j: Junction): void {
    const y = ROAD_Y - 0.004;
    const half = 0.35;
    const strip = (pts: number[]): void => {
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const x0 = pts[k]!;
        const z0 = pts[k + 1]!;
        const x1 = pts[k + 2]!;
        const z1 = pts[k + 3]!;
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1e-4) continue;
        // overlap the next piece a little along the line too, so the strip itself has no gaps at the bends
        const ux = ((x1 - x0) / len) * 0.05;
        const uz = ((z1 - z0) / len) * 0.05;
        const nx = (-(z1 - z0) / len) * half;
        const nz = ((x1 - x0) / len) * half;
        const a = [x0 - ux + nx, y, z0 - uz + nz];
        const c = [x1 + ux + nx, y, z1 + uz + nz];
        const d = [x1 + ux - nx, y, z1 + uz - nz];
        const e = [x0 - ux - nx, y, z0 - uz - nz];
        upTri(b, a, c, d, ASPHALT[0]!, MATERIAL.stone);
        upTri(b, a, d, e, ASPHALT[0]!, MATERIAL.stone);
      }
    };
    for (const c of j.corners) {
      strip(c.bEdge);
      strip(c.mEdge);
    }
    if (j.corners.length === 2) strip([j.corners[0]!.cx, j.corners[0]!.cz, j.corners[1]!.cx, j.corners[1]!.cz]);
  }

  /**
   * Splitter island on an arriving road: a raised teardrop between the way in and the way out, nose 0.35 back from the
   * main road's edge, snow-dusted grass on top, a kerb all round, a painted outline and a blue keep-right sign at the nose.
   */
  private buildSplitter(b: MeshBuilder, qx: number, qz: number, dx: number, dz: number, yR: number, SPLIT_R: number): void {
    const nx = -dz;
    const nz = dx;
    const nose = 0.35;
    const yTop = yR + 0.1;
    // outline of the island (t back from the mouth, half-width w): round nose, straight body, long taper
    const half = (t: number): number => {
      const u = t - nose;
      if (u < SPLIT_R) return Math.sqrt(Math.max(0, SPLIT_R * SPLIT_R - (SPLIT_R - u) * (SPLIT_R - u)));
      if (u < 1.2) return SPLIT_R;
      return SPLIT_R * Math.max(0.12, 1 - (u - 1.2) / (SPLIT_LEN - 1.2));
    };
    const steps = 16;
    const ts = Array.from({ length: steps + 1 }, (_, k) => nose + (SPLIT_LEN * k) / steps);
    const at = (t: number, w: number, y: number): number[] => [qx - dx * t + nx * w, y, qz - dz * t + nz * w];
    for (let k = 0; k < steps; k++) {
      const t0 = ts[k]!;
      const t1 = ts[k + 1]!;
      const w0 = half(t0);
      const w1 = half(t1);
      // painted outline on the asphalt, the kerb faces, the top
      for (const s of [-1, 1]) {
        upTri(b, at(t0, s * (w0 + 0.1), yR + 0.004), at(t1, s * (w1 + 0.1), yR + 0.004), at(t1, s * w1, yR + 0.004), STRIPE, MATERIAL.snow);
        upTri(b, at(t0, s * (w0 + 0.1), yR + 0.004), at(t1, s * w1, yR + 0.004), at(t0, s * w0, yR + 0.004), STRIPE, MATERIAL.snow);
        const p0 = at(t0, s * w0, yR);
        const p1 = at(t1, s * w1, yR);
        const p2 = at(t1, s * w1, yTop);
        const p3 = at(t0, s * w0, yTop);
        this.quad(b, p0, p1, p2, p3, CURB, s > 0 ? 1 : -1);
      }
      const top = mix(ISLAND_TOP, SNOW, 0.42 + 0.08 * Math.sin(k * 1.7));
      upTri(b, at(t0, -w0, yTop), at(t1, -w1, yTop), at(t1, w1, yTop), top, MATERIAL.default);
      upTri(b, at(t0, -w0, yTop), at(t1, w1, yTop), at(t0, w0, yTop), top, MATERIAL.default);
    }
    // keep-right sign on a pole at the nose, facing the traffic coming in
    const sx = qx - dx * (nose + 0.3);
    const sz = qz - dz * (nose + 0.3);
    const pole = (w: number, y0: number, y1: number, c: Rgb8): void => {
      const pts = [[-w, -w], [w, -w], [w, w], [-w, w]].map(([u, v]) => [sx + nx * u! + dx * v!, sz + nz * u! + dz * v!]);
      for (let k = 0; k < 4; k++) {
        const a = pts[k]!;
        const c2 = pts[(k + 1) % 4]!;
        this.quad(b, [a[0]!, y0, a[1]!], [c2[0]!, y0, c2[1]!], [c2[0]!, y1, c2[1]!], [a[0]!, y1, a[1]!], c, 1);
        this.quad(b, [a[0]!, y0, a[1]!], [c2[0]!, y0, c2[1]!], [c2[0]!, y1, c2[1]!], [a[0]!, y1, a[1]!], c, -1);
      }
    };
    pole(0.025, yTop, yTop + 0.78, POLE);
    const cy = yTop + 0.85;
    const disc: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      disc.push([sx + nx * Math.cos(a) * 0.17 - dx * 0.03, cy + Math.sin(a) * 0.17, sz + nz * Math.cos(a) * 0.17 - dz * 0.03]);
    }
    const centre = [sx - dx * 0.03, cy, sz - dz * 0.03];
    for (let k = 0; k < 10; k++) {
      b.flatTri(centre, disc[k]!, disc[(k + 1) % 10]!, SIGN_BLUE, MATERIAL.metal);
      b.flatTri(centre, disc[(k + 1) % 10]!, disc[k]!, SIGN_BLUE, MATERIAL.metal);
    }
    // the white arrow on the sign (down and to the right)
    const ax = (u: number, v: number): number[] => [sx + nx * u - dx * 0.035, cy + v, sz + nz * u - dz * 0.035];
    b.flatTri(ax(-0.04, 0.09), ax(0.06, -0.06), ax(-0.06, -0.02), STRIPE, MATERIAL.snow);
    b.flatTri(ax(-0.04, 0.09), ax(-0.06, -0.02), ax(0.06, -0.06), STRIPE, MATERIAL.snow);
    b.flatTri(ax(0.1, -0.1), ax(0.0, -0.08), ax(0.08, 0.0), STRIPE, MATERIAL.snow);
    b.flatTri(ax(0.1, -0.1), ax(0.08, 0.0), ax(0.0, -0.08), STRIPE, MATERIAL.snow);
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
