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
  /** height of the soft back hill (default 1; 0 = flat island) */
  hill?: number;
  /** road centre lines (local) whose corridor is flattened to y = 0 */
  flatLines?: [number, number][][];
  flatLineR?: number;
  /** floating island (reference: low-poly floating diorama): frozen shelf ring + faceted rock underside */
  float?: { shelf: number; depth: number };
  /** surface colours of a snowless island (world v3: the tropical sand); default is snow */
  ground?: { base: string; hi: string; packed: string; lip: string };
}

/** Irregular rim radius of an island (shared by the terrain and the world plan before terrains exist). */
export function edgeRadiusOf(R: number, seed: number, theta: number): number {
  // broad lobes (phases from the seed; the main island's are authored so the camera side bulges) + fine wobble
  const [p1, p2, p3] = seed === 1225 ? [0.7, -1.22, 2.0] : [(seed * 0.731) % 6.283, (seed * 1.37) % 6.283, (seed * 2.11) % 6.283];
  const lobes = 0.07 * Math.sin(theta + p1) + 0.045 * Math.sin(2 * theta + p2) + 0.03 * Math.sin(3 * theta + p3);
  return R * (1 + lobes + 0.03 * Math.sin(5 * theta + 1.1 + seed) + 0.02 * Math.sin(7 * theta + 0.4) + 0.02 * fbm(Math.cos(theta) * 2, Math.sin(theta) * 2, seed + 77, 2));
}

const SNOW = hexToRgb8('#D8E5EF');
const SNOW_HI = hexToRgb8('#F5F3E8');
const PACKED = hexToRgb8('#C2D1E0');
const LIP = hexToRgb8('#C6D6E6');
const EARTH_A = hexToRgb8('#6E6470');
const EARTH_B = hexToRgb8('#80706F');
const PLINTH = hexToRgb8('#7B573F');
const PLINTH_TOP = hexToRgb8('#98765B');
const SHELF = hexToRgb8('#9ECBE2');
const SHELF_SIDE = hexToRgb8('#6F97B5');
const ROCK: Rgb8[] = [hexToRgb8('#B88E8C'), hexToRgb8('#A07E8E'), hexToRgb8('#8A7896'), hexToRgb8('#776E92'), hexToRgb8('#66628A'), hexToRgb8('#585682')];
const ICICLE = hexToRgb8('#BFE3F2');
const WET_SAND = hexToRgb8('#C9AE7C');
const REEF_FOAM = hexToRgb8('#BFEFE6');
const REEF_SHALLOW = hexToRgb8('#45C4C4');
const REEF_DEEP = hexToRgb8('#2C8DAA');
const REEF_SIDE = hexToRgb8('#2E6F8C');
const STONES: Rgb8[] = [hexToRgb8('#8F969F'), hexToRgb8('#9C9893'), hexToRgb8('#878E9A'), hexToRgb8('#A39C92')];

/** Distance from a point to a segment (no allocation: this runs for every height and path query). */
function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  const ex = px - (ax + dx * t);
  const ez = pz - (az + dz * t);
  return Math.sqrt(ex * ex + ez * ez);
}

/** A polyline cut into runs of segments, each with its bounding box, so far runs are skipped exactly. */
interface Run {
  pts: [number, number][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
const RUN = 12;
function runsOf(lines: [number, number][][]): Run[] {
  const out: Run[] = [];
  for (const l of lines) {
    for (let i = 0; i < l.length - 1; i += RUN) {
      const pts = l.slice(i, Math.min(l.length, i + RUN + 1));
      const xs = pts.map((p) => p[0]);
      const zs = pts.map((p) => p[1]);
      out.push({ pts, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    }
  }
  return out;
}
/** Nearest distance from (x, z) to any run, or `cap` when none is closer. */
function runsDistance(runs: Run[], x: number, z: number, cap: number): number {
  let best = cap;
  for (const r of runs) {
    const bx = Math.max(r.minX - x, 0, x - r.maxX);
    const bz = Math.max(r.minZ - z, 0, z - r.maxZ);
    if (bx * bx + bz * bz >= best * best) continue;
    const p = r.pts;
    for (let i = 0; i < p.length - 1; i++) {
      const d = distToSegment(x, z, p[i]![0], p[i]![1], p[i + 1]![0], p[i + 1]![1]);
      if (d < best) best = d;
    }
  }
  return best;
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
  private readonly flatSamples: [number, number][][];
  /** the same lines in boxed runs (pathDistance and lineDistance skip far runs; results are exact) */
  private readonly pathRuns: Run[];
  private readonly flatRuns: Run[];

  constructor(readonly layout: TerrainLayout) {
    this.pathSamples = layout.paths.map((p) => samplePath(p, 0.2));
    // coarse copies of the road lines (every ~1 unit) keep the flattening query cheap
    this.flatSamples = (layout.flatLines ?? []).map((l) => l.filter((_, i) => i % 3 === 0 || i === l.length - 1));
    this.pathRuns = runsOf(this.pathSamples);
    this.flatRuns = runsOf(this.flatSamples);
    this.land = new Landforms(layout.mesas ?? [], layout.pond ?? null, layout.stairs ?? [], (x, z) => this.height(x, z));
  }

  /** Distance (XZ) from the nearest path centre line. */
  pathDistance(x: number, z: number): number {
    return runsDistance(this.pathRuns, x, z, Infinity);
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
    // flattened yards and path corridor first: where the ground is fully flat the noise is multiplied by zero, so it
    // is not computed at all (walkers ask for this height every step; the result is the same)
    let flat = 0;
    for (const f of L.flats) flat = Math.max(flat, 1 - smoothstep(f.r * 0.75, f.r, Math.hypot(x - f.x, z - f.z)));
    const pd = this.pathDistance(x, z);
    flat = Math.max(flat, 1 - smoothstep(L.pathWidth * 0.6, L.pathWidth * 1.6, pd));
    if (flat < 1 && this.flatSamples.length) {
      const fr = L.flatLineR ?? 2.6;
      const fd = this.lineDistance(x, z, fr + 1.6);
      flat = Math.max(flat, 1 - smoothstep(fr, fr + 1.6, fd));
    }
    let h = 0;
    if (flat < 1) {
      h = 0.16 * fbm(x * 0.21, z * 0.21, seed, 3) + 0.05 * fbm(x * 0.9, z * 0.9, seed + 5, 2);
      // soft back hill towards the far side of the view (-x, -z)
      const hill = smoothstep(3.5, 11, -(x + z) / Math.SQRT2);
      if (hill > 0) h += hill * (1.1 + 0.5 * fbm(x * 0.15, z * 0.15, seed + 9, 2)) * (L.hill ?? 1);
      h *= 1 - flat;
    }
    // packed path sits a touch lower than the surrounding snow
    h -= (1 - smoothstep(0, L.pathWidth, pd)) * 0.05;
    // the frozen pond sits in a bowl below the meadow (flattened bottom under the ice sheet)
    h -= this.land ? this.land.pondDepth(x, z) : 0;
    // the snow surface rounds down slightly towards the diorama rim
    const r = Math.hypot(x, z);
    const edge = this.edgeRadius(Math.atan2(z, x));
    h -= smoothstep(edge - 1.6, edge, r) * (L.float ? 0.12 : 0.3);
    return h;
  }

  /** Distance to the nearest flattened road line (capped at `cap` for speed). */
  private lineDistance(x: number, z: number, cap: number): number {
    return runsDistance(this.flatRuns, x, z, cap);
  }

  /** Irregular rim radius of the round diorama base at angle theta. */
  edgeRadius(theta: number): number {
    return edgeRadiusOf(this.layout.radius, this.layout.seed, theta);
  }

  /**
   * Round "winter model" diorama: polar snow surface, a rounded snow lip, faceted earth strata and a wooden plinth.
   */
  /** the surface palette: snow, or the layout's own ground (sand) */
  private palette?: { base: Rgb8; hi: Rgb8; packed: Rgb8; lip: Rgb8; cls: number };
  private get colors(): { base: Rgb8; hi: Rgb8; packed: Rgb8; lip: Rgb8; cls: number } {
    if (this.palette) return this.palette;
    const G = this.layout.ground;
    this.palette = G
      ? { base: hexToRgb8(G.base), hi: hexToRgb8(G.hi), packed: hexToRgb8(G.packed), lip: hexToRgb8(G.lip), cls: MATERIAL.stone }
      : { base: SNOW, hi: SNOW_HI, packed: PACKED, lip: LIP, cls: MATERIAL.snow };
    return this.palette;
  }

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
        const base = this.colors.base[k]! + (this.colors.hi[k]! - this.colors.base[k]!) * ridge * 0.3;
        return Math.round(base + (this.colors.packed[k]! - base) * packed * 0.55);
      }) as unknown as Rgb8;
    };
    // snow surface (centre + rings)
    const centre = b.vertex([0, this.height(0, 0), 0], normalAt(0, 0), snowColor(0, 0), this.colors.cls);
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
        b.vertex([x, y, z], normalAt(x, z), snowColor(x, z), this.colors.cls);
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
    if (L.float) {
      this.buildFloatingBase(b, edge, rnd);
      return b.build();
    }
    const bands: { dr0: number; y0: (e: (typeof edge)[number]) => number; dr1: number; y1: (e: (typeof edge)[number]) => number; c: (j: number) => Rgb8; cls: number }[] = [
      { dr0: 0, y0: (e) => e.y, dr1: 0.14, y1: (e) => e.y - 0.12, c: () => this.colors.lip, cls: this.colors.cls },
      { dr0: 0.14, y0: (e) => e.y - 0.12, dr1: 0.16, y1: (e) => e.y - 0.34, c: () => this.colors.lip, cls: this.colors.cls },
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

  /**
   * Floating-island underside (owner reference: low-poly floating diorama): rounded snow lip, a frozen shelf ring
   * (the "water" layer), its icy side with icicles, then a faceted rock cone tapering to a point far below.
   */
  private buildFloatingBase(b: MeshBuilder, edge: { x: number; z: number; y: number; r: number; a: number }[], rnd: () => number): void {
    const L = this.layout;
    const shelf = L.float!.shelf;
    const depth = L.float!.depth;
    const n = edge.length;
    const P = (e: (typeof edge)[number], dr: number, y: number, k = 1): number[] => {
      const f = ((e.r + dr) / e.r) * k;
      return [e.x * f, y, e.z * f];
    };
    // outward-facing band between an upper and a lower ring (same winding as the diorama rim)
    const band = (upper: (j: number) => number[], lower: (j: number) => number[], c: (j: number) => Rgb8, cls: number): void => {
      for (let j = 0; j < n; j++) {
        const j1 = (j + 1) % n;
        b.flatTri(upper(j), lower(j1), lower(j), c(j), cls);
        b.flatTri(upper(j), upper(j1), lower(j1), c(j), cls);
      }
    };
    const E = (j: number): (typeof edge)[number] => edge[j]!;
    band((j) => P(E(j), 0, E(j).y), (j) => P(E(j), 0.18, E(j).y - 0.16), () => this.colors.lip, this.colors.cls);
    band((j) => P(E(j), 0.18, E(j).y - 0.16), (j) => P(E(j), 0.24, -0.32), () => this.colors.lip, this.colors.cls);
    // frozen shelf (flat ring, faces up) and its icy side; a warm island has a ring of shallow glowing reef water
    const warm = !!L.ground;
    if (warm) {
      // wet sand where the waves reach, then the reef water: foam, shallows and a deeper blue edge, all softly glowing
      band((j) => P(E(j), 0.24, -0.32), (j) => P(E(j), 0.34, -0.36), () => WET_SAND, MATERIAL.stone);
      const water = (dr0: number, dr1: number, c: Rgb8, g: number): void => {
        for (let j = 0; j < n; j++) {
          const j1 = (j + 1) % n;
          const em = [60, 220, 235, Math.round(g * 16)];
          const v = (e: (typeof edge)[number], dr: number): number => b.vertex(P(e, dr, -0.38), [0, 1, 0], c, MATERIAL.water, em);
          const a0 = v(E(j), dr0);
          const a1 = v(E(j1), dr0);
          const b0 = v(E(j), dr1);
          const b1 = v(E(j1), dr1);
          b.tri(a0, b1, b0);
          b.tri(a0, a1, b1);
        }
      };
      water(0.34, 0.55, REEF_FOAM, 1.1);
      water(0.55, shelf * 0.6, REEF_SHALLOW, 0.55);
      water(shelf * 0.6, shelf, REEF_DEEP, 0.3);
      band((j) => P(E(j), shelf, -0.38), (j) => P(E(j), shelf + 0.05, -0.85), () => REEF_SIDE, MATERIAL.stone);
    } else {
      band((j) => P(E(j), 0.24, -0.32), (j) => P(E(j), shelf, -0.32), () => SHELF, MATERIAL.ice);
      band((j) => P(E(j), shelf, -0.32), (j) => P(E(j), shelf + 0.05, -0.85), () => SHELF_SIDE, MATERIAL.stone);
    }
    // faceted rock cone: rings shrink with depth; facets grouped in threes for big planes
    // bulging upper strata, then a long taper (reads below the island from the isometric camera)
    const rings = [
      { k: 1.0, y: -0.85, dr: shelf + 0.05 },
      { k: 0.97, y: -0.85 - depth * 0.14, dr: shelf - 0.2 },
      { k: 0.86, y: -0.85 - depth * 0.36, dr: shelf - 0.6 },
      { k: 0.62, y: -0.85 - depth * 0.62, dr: shelf - 1.0 },
      { k: 0.3, y: -0.85 - depth * 0.86, dr: 0 },
    ];
    const jit: number[][] = rings.map((_, ri) => {
      const out: number[] = [];
      let v = 0;
      for (let j = 0; j < n; j++) {
        if (j % 3 === 0) v = ri === 0 ? 0 : (rnd() - 0.5) * 0.16;
        out.push(v);
      }
      return out;
    });
    const ringPt = (ri: number, j: number): number[] => {
      const R = rings[ri]!;
      const k = R.k + jit[ri]![j]!;
      return P(E(j), R.dr, R.y + (ri > 0 ? jit[ri]![j]! * depth * 0.4 : 0), k);
    };
    for (let ri = 0; ri < rings.length - 1; ri++) {
      for (let j = 0; j < n; j++) {
        const j1 = (j + 1) % n;
        const shade = ROCK[Math.min(ROCK.length - 1, ri + (Math.floor(j / 3) % 2))]!;
        b.flatTri(ringPt(ri, j), ringPt(ri + 1, j1), ringPt(ri + 1, j), shade, MATERIAL.stone);
        b.flatTri(ringPt(ri, j), ringPt(ri, j1), ringPt(ri + 1, j1), shade, MATERIAL.stone);
      }
    }
    const tip = [0, -0.85 - depth, 0];
    const last = rings.length - 1;
    for (let j = 0; j < n; j++) b.flatTri(ringPt(last, j), ringPt(last, (j + 1) % n), tip, ROCK[ROCK.length - 1]!, MATERIAL.stone);
    // icicles hanging from the shelf edge (none on a warm island)
    for (let j = 0; j < n; j += 2) {
      if (warm || rnd() < 0.45) continue;
      const e = E(j);
      const q = P(e, shelf + 0.02, 0);
      const x = q[0]!;
      const z = q[2]!;
      const len = 0.25 + rnd() * 0.55;
      const w = 0.07 + rnd() * 0.05;
      const ca = Math.cos(e.a);
      const sa = Math.sin(e.a);
      const t0 = [x + sa * w, -0.84, z - ca * w];
      const t1 = [x - sa * w, -0.84, z + ca * w];
      const t2 = [x - ca * w, -0.84, z - sa * w];
      const point = [x, -0.84 - len, z];
      b.flatTri(t0, t1, point, ICICLE, MATERIAL.ice);
      b.flatTri(t1, t2, point, ICICLE, MATERIAL.ice);
      b.flatTri(t2, t0, point, ICICLE, MATERIAL.ice);
    }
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
