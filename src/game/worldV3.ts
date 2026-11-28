import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';

/**
 * World v3 procedural pieces that must fit the road network exactly (the Blender assets cover the rest):
 * a tunnel mountain (cliff base, faceted peaks with snow, stone portals where a road or the railway runs in),
 * a parking lot with painted bays, and a paved forecourt.
 */
const ROCK: Rgb8[] = [hexToRgb8('#8A7896'), hexToRgb8('#776E92'), hexToRgb8('#66628A'), hexToRgb8('#7E6E8C'), hexToRgb8('#6E6688')];
const CLIFF: Rgb8[] = [hexToRgb8('#5E5878'), hexToRgb8('#565070'), hexToRgb8('#625A7A')];
const SNOW = hexToRgb8('#E4ECF4');
const SNOW_SHADE = hexToRgb8('#C9D6E6');
const PORTAL = hexToRgb8('#9C98A8');
const PORTAL_DARK = hexToRgb8('#7C788C');
const HOLE = hexToRgb8('#14121E');
const ASPHALT = hexToRgb8('#4A4C5E');
const ASPHALT_EDGE = hexToRgb8('#8E8CA0');
const PAINT = hexToRgb8('#E8E6EE');
const TILE: Rgb8[] = [hexToRgb8('#B6B2C4'), hexToRgb8('#ABA7BA'), hexToRgb8('#BEBACB')];

type V3 = readonly number[];

/** A triangle whose normal is turned towards `hint` (no back-face culling in the renderer, but lighting needs it). */
function face(b: MeshBuilder, p0: V3, p1: V3, p2: V3, color: Rgb8, cls: number, hint: V3): void {
  const ux = p1[0]! - p0[0]!, uy = p1[1]! - p0[1]!, uz = p1[2]! - p0[2]!;
  const vx = p2[0]! - p0[0]!, vy = p2[1]! - p0[1]!, vz = p2[2]! - p0[2]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * hint[0]! + ny * hint[1]! + nz * hint[2]! >= 0) b.flatTri(p0, p1, p2, color, cls);
  else b.flatTri(p0, p2, p1, color, cls);
}

function quad(b: MeshBuilder, a: V3, c: V3, d: V3, e: V3, color: Rgb8, cls: number, hint: V3): void {
  face(b, a, c, d, color, cls, hint);
  face(b, a, d, e, color, cls, hint);
}

/** An oriented box: centre (x, z), long axis (tx, tz), half length hl, half width hw, from y0 to y1. */
function obox(b: MeshBuilder, x: number, z: number, tx: number, tz: number, hl: number, hw: number, y0: number, y1: number, top: Rgb8, side: Rgb8, cls: number): void {
  const nx = -tz;
  const nz = tx;
  const P = (u: number, v: number, y: number): number[] => [x + tx * u + nx * v, y, z + tz * u + nz * v];
  const c = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]] as const;
  quad(b, P(c[0][0], c[0][1], y1), P(c[1][0], c[1][1], y1), P(c[2][0], c[2][1], y1), P(c[3][0], c[3][1], y1), top, cls, [0, 1, 0]);
  for (let k = 0; k < 4; k += 1) {
    const [u0, v0] = c[k]!;
    const [u1, v1] = c[(k + 1) % 4]!;
    const mu = (u0 + u1) / 2;
    const mv = (v0 + v1) / 2;
    const hint = [tx * mu + nx * mv, 0, tz * mu + nz * mv];
    quad(b, P(u0, v0, y0), P(u1, v1, y0), P(u1, v1, y1), P(u0, v0, y1), side, cls, hint);
  }
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export interface TunnelPortal {
  /** where the carriageway (or track) centre meets the cliff, local to the mountain centre */
  x: number;
  z: number;
  /** direction into the mountain along the road */
  dx: number;
  dz: number;
  /** opening width and height */
  width: number;
  height: number;
}

export interface MountainSpec {
  /** base radius of the cliff ring */
  radius: number;
  /** cliff height (portals cut into it) */
  wall: number;
  /** peaks: local x, z, radius of influence, height above the cliff top */
  peaks: [number, number, number, number][];
  portals: TunnelPortal[];
  seed: number;
  /** stretch of the base outline along local x (1 = round) */
  stretch?: number;
}

/** Base radius of the cliff ring at local polar angle `a` (in the unstretched frame). */
export function mountainRim(spec: MountainSpec, a: number): number {
  return spec.radius * (1 + 0.07 * Math.sin(a * 3 + spec.seed) + 0.05 * Math.sin(a * 5 + spec.seed * 2.3));
}

/** A local point lies within the mountain's base (plus `pad`). */
export function insideMountain(spec: MountainSpec, lx: number, lz: number, pad = 0): boolean {
  const x = lx / (spec.stretch ?? 1);
  return Math.hypot(x, lz) < mountainRim(spec, Math.atan2(lz, x)) + pad;
}

/**
 * Where a polyline (a road or track centre, local to the mountain) runs into the mountain: one portal per crossing of
 * the base outline, pointing inwards along the line.
 */
export function findPortals(spec: MountainSpec, pts: readonly (readonly [number, number])[], closed: boolean, width: number, height: number): TunnelPortal[] {
  const out: TunnelPortal[] = [];
  const n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const ia = insideMountain(spec, a[0], a[1]);
    if (ia === insideMountain(spec, b[0], b[1])) continue;
    let o = ia ? b : a;
    let q = ia ? a : b;
    const dx = q[0] - o[0];
    const dz = q[1] - o[1];
    for (let k = 0; k < 12; k += 1) {
      const m: [number, number] = [(o[0] + q[0]) / 2, (o[1] + q[1]) / 2];
      if (insideMountain(spec, m[0], m[1])) q = m;
      else o = m;
    }
    out.push({ x: o[0], z: o[1], dx, dz, width, height });
  }
  return out;
}

/**
 * A mountain a road (or the railway) runs through: a steep faceted cliff ring, a craggy multi-peak top with snow
 * above the snow line, and at each portal a stone headwall with a dark arched opening facing out along the road.
 * Whatever runs inside is hidden by the rock, so vehicles vanish into one portal and come out of the other.
 */
export function buildTunnelMountain(spec: MountainSpec): MeshData {
  const b = new MeshBuilder();
  const N = 28;
  const st = spec.stretch ?? 1;
  const rimR = (a: number): number => mountainRim(spec, a);
  const base: [number, number][] = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2;
    const r = rimR(a);
    return [Math.cos(a) * r * st, Math.sin(a) * r];
  });
  // cliff: leans in a little, with a broken top edge
  const topK = 0.86;
  const topY = (i: number): number => spec.wall * (0.85 + 0.3 * hash(spec.seed + i));
  for (let i = 0; i < N; i += 1) {
    const j = (i + 1) % N;
    const [x0, z0] = base[i]!;
    const [x1, z1] = base[j]!;
    const out = [(x0 + x1) / 2, 0, (z0 + z1) / 2];
    quad(b, [x0, -0.25, z0], [x1, -0.25, z1], [x1 * topK, topY(j), z1 * topK], [x0 * topK, topY(i), z0 * topK], CLIFF[i % CLIFF.length]!, MATERIAL.stone, out);
  }
  // the top: a polar grid from the cliff top to the centre, heights from the peaks
  const height = (x: number, z: number, fallback: number): number => {
    let h = fallback;
    for (const [px, pz, pr, ph] of spec.peaks) {
      const d = Math.hypot(x - px, z - pz) / pr;
      if (d < 1) h = Math.max(h, spec.wall + ph * (1 - d) ** 1.25);
    }
    return h;
  };
  const rings = 6;
  const grid: number[][][] = [];
  for (let k = 0; k <= rings; k += 1) {
    const t = 1 - k / rings;
    const row: number[][] = [];
    for (let i = 0; i < N; i += 1) {
      const [bx, bz] = base[i]!;
      const x = bx * topK * t;
      const z = bz * topK * t;
      const jitter = k > 0 && k < rings ? (hash(spec.seed * 7 + k * 31 + i) - 0.5) * 0.5 : 0;
      const y = k === 0 ? topY(i) : height(x, z, spec.wall + 0.6 * k) + jitter;
      row.push([x, y, z]);
    }
    grid.push(row);
  }
  const snowLine = spec.wall + Math.max(...spec.peaks.map((p) => p[3])) * 0.55;
  for (let k = 0; k < rings; k += 1) {
    for (let i = 0; i < N; i += 1) {
      const j = (i + 1) % N;
      const a = grid[k]![i]!;
      const c = grid[k]![j]!;
      const d = grid[k + 1]![j]!;
      const e = grid[k + 1]![i]!;
      for (const tri of [[a, c, d], [a, d, e]] as V3[][]) {
        const my = (tri[0]![1]! + tri[1]![1]! + tri[2]![1]!) / 3;
        const snowy = my > snowLine || (my > snowLine - 1.2 && hash(i * 13 + k) > 0.5);
        const color = snowy ? (hash(i + k * 5) > 0.5 ? SNOW : SNOW_SHADE) : ROCK[(i + k * 3) % ROCK.length]!;
        face(b, tri[0]!, tri[1]!, tri[2]!, color, snowy ? MATERIAL.snow : MATERIAL.stone, [0, 1, 0]);
      }
    }
  }
  // portals: a stone headwall standing proud of the cliff, an arch ring and a dark opening
  for (const p of spec.portals) {
    const len = Math.hypot(p.dx, p.dz) || 1;
    const dx = p.dx / len;
    const dz = p.dz / len;
    // across the road
    const ax = -dz;
    const az = dx;
    const cx = p.x - dx * 0.45;
    const cz = p.z - dz * 0.45;
    const hw = p.width / 2;
    const wallW = hw + 1.1;
    const wallH = Math.max(p.height + 1.0, spec.wall * 0.95);
    const out = [-dx, 0, -dz];
    const P = (u: number, y: number, back = 0): number[] => [cx + ax * u + dx * back, y, cz + az * u + dz * back];
    // headwall with the opening cut out: left jamb, right jamb, lintel band (arched in steps)
    quad(b, P(-wallW, -0.1), P(-hw, -0.1), P(-hw, wallH), P(-wallW, wallH), PORTAL, MATERIAL.stone, out);
    quad(b, P(hw, -0.1), P(wallW, -0.1), P(wallW, wallH), P(hw, wallH), PORTAL, MATERIAL.stone, out);
    const steps = 8;
    for (let s = 0; s < steps; s += 1) {
      const u0 = -hw + (2 * hw * s) / steps;
      const u1 = -hw + (2 * hw * (s + 1)) / steps;
      const arch = (u: number): number => p.height - 0.9 + 0.9 * Math.sqrt(Math.max(0, 1 - (u / hw) ** 2));
      quad(b, P(u0, arch(u0)), P(u1, arch(u1)), P(u1, wallH), P(u0, wallH), PORTAL, MATERIAL.stone, out);
      // the dark mouth behind the arch
      quad(b, P(u0, 0.0, 0.25), P(u1, 0.0, 0.25), P(u1, arch(u1), 0.25), P(u0, arch(u0), 0.25), HOLE, MATERIAL.default, out);
      // arch ring stones
      quad(b, P(u0, arch(u0) - 0.02, -0.06), P(u1, arch(u1) - 0.02, -0.06), P(u1, arch(u1) + 0.28, -0.06), P(u0, arch(u0) + 0.28, -0.06), PORTAL_DARK, MATERIAL.stone, out);
    }
    // jamb returns into the rock, the coping on top and a little snow
    for (const sgn of [-1, 1]) {
      quad(b, P(sgn * hw, 0, 0), P(sgn * hw, 0, 1.4), P(sgn * hw, p.height - 0.9, 1.4), P(sgn * hw, p.height - 0.9, 0), PORTAL_DARK, MATERIAL.stone, [ax * -sgn, 0, az * -sgn]);
      quad(b, P(sgn * wallW, -0.1, 0), P(sgn * wallW, -0.1, 1.6), P(sgn * wallW, wallH, 1.6), P(sgn * wallW, wallH, 0), PORTAL_DARK, MATERIAL.stone, [ax * sgn, 0, az * sgn]);
    }
    quad(b, P(-wallW - 0.1, wallH, -0.15), P(wallW + 0.1, wallH, -0.15), P(wallW + 0.1, wallH, 1.6), P(-wallW - 0.1, wallH, 1.6), SNOW, MATERIAL.snow, [0, 1, 0]);
    quad(b, P(-wallW - 0.1, wallH - 0.18, -0.15), P(wallW + 0.1, wallH - 0.18, -0.15), P(wallW + 0.1, wallH, -0.15), P(-wallW - 0.1, wallH, -0.15), PORTAL_DARK, MATERIAL.stone, out);
  }
  return b.build();
}

/**
 * A parking lot: asphalt with a pale kerb, a row of painted bays along local x (cars nose in along -z). Centred.
 */
export function buildParkingLot(length: number, depth: number, bays: number): MeshData {
  const b = new MeshBuilder();
  const hl = length / 2;
  const hd = depth / 2;
  obox(b, 0, 0, 1, 0, hl + 0.15, hd + 0.15, -0.05, 0.05, ASPHALT_EDGE, ASPHALT_EDGE, MATERIAL.stone);
  obox(b, 0, 0, 1, 0, hl, hd, -0.05, 0.065, ASPHALT, ASPHALT, MATERIAL.stone);
  const bay = length / bays;
  for (let k = 0; k <= bays; k += 1) {
    const x = -hl + k * bay;
    obox(b, x, -hd * 0.25, 1, 0, 0.04, hd * 0.68, 0.065, 0.072, PAINT, PAINT, MATERIAL.stone);
  }
  // the aisle line at the open side
  obox(b, 0, hd * 0.45, 1, 0, hl - 0.1, 0.04, 0.065, 0.072, PAINT, PAINT, MATERIAL.stone);
  return b.build();
}

/** A paved forecourt of staggered stone tiles (local x along the length). */
export function buildForecourt(length: number, depth: number, seed: number): MeshData {
  const b = new MeshBuilder();
  const hl = length / 2;
  const hd = depth / 2;
  obox(b, 0, 0, 1, 0, hl + 0.1, hd + 0.1, -0.05, 0.05, ASPHALT_EDGE, ASPHALT_EDGE, MATERIAL.stone);
  const s = 0.9;
  let row = 0;
  for (let z = -hd + s / 2; z < hd; z += s, row += 1) {
    for (let x = -hl + (row % 2 ? s : s / 2); x < hl; x += s) {
      const w = Math.min(s * 0.46, hl - Math.abs(x));
      if (w < 0.1) continue;
      obox(b, x, z, 1, 0, w, s * 0.46, 0.05, 0.075, TILE[Math.floor(hash(seed + x * 3.1 + z * 7.7) * TILE.length)]!, TILE[0]!, MATERIAL.stone);
    }
  }
  return b.build();
}
