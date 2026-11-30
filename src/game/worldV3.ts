import { fbm } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import { face, hash, obox, quad, type V3 } from './meshKit';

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
const ASPHALT_EDGE = hexToRgb8('#8E8CA0');
/** the parking surfaces share the roads' asphalt tone (roads.ts), so an aisle and its bays read as one surface */
const LOT_ASPHALT = hexToRgb8('#58546A');
const KERB = hexToRgb8('#C9C4D1');
const KERB_SIDE = hexToRgb8('#A7A2B3');
const PAINT = hexToRgb8('#E8E6EE');
const TILE: Rgb8[] = [hexToRgb8('#B6B2C4'), hexToRgb8('#ABA7BA'), hexToRgb8('#BEBACB')];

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

/** Height of the mountain's upper surface at a local point (stretched frame), without the cliff. */
export function mountainHeight(spec: MountainSpec, x: number, z: number): number {
  let h = spec.wall + 0.35;
  for (const [px, pz, pr, ph] of spec.peaks) {
    const d = Math.hypot(x - px, z - pz) / pr;
    if (d >= 1) continue;
    // ridged noise breaks each peak into crags and gullies
    const ridge = 1 - Math.abs(fbm(x * 0.42 + px, z * 0.42 + pz, spec.seed + 3, 3));
    h = Math.max(h, spec.wall + ph * (1 - d) ** 1.45 * (0.78 + 0.32 * ridge));
  }
  return h + fbm(x * 0.8, z * 0.8, spec.seed + 11, 2) * 0.35;
}

/** Highest surface point (local), e.g. for a summit beacon. */
export function mountainSummit(spec: MountainSpec): [number, number, number] {
  let best: [number, number, number] = [0, mountainHeight(spec, 0, 0), 0];
  for (const [px, pz, pr] of spec.peaks) {
    for (let k = 0; k < 25; k += 1) {
      const x = px + (hash(spec.seed + k) - 0.5) * pr * 0.4;
      const z = pz + (hash(spec.seed * 3 + k) - 0.5) * pr * 0.4;
      const y = mountainHeight(spec, x, z);
      if (y > best[1]) best = [x, y, z];
    }
  }
  return best;
}

/**
 * A mountain a road (or the railway) runs through: a leaning, broken cliff band, then craggy ridged peaks meshed as
 * evenly sized facets (rings with fewer points towards the top, zipped together, so no star of slivers at the
 * summit), rock coloured by slope, snow on high ground and flat ledges, and at each portal a stone headwall with a
 * dark arched opening facing out along the road. Whatever runs inside is hidden by the rock.
 */
export function buildTunnelMountain(spec: MountainSpec): MeshData {
  const b = new MeshBuilder();
  const N = 40;
  const st = spec.stretch ?? 1;
  const rimR = (a: number): number => mountainRim(spec, a);
  const outline = (a: number, k: number): [number, number] => [Math.cos(a) * rimR(a) * st * k, Math.sin(a) * rimR(a) * k];
  const topK = 0.84;
  const midK = 0.95;
  const topY = (i: number): number => spec.wall * (0.72 + 0.5 * hash(spec.seed + i * 1.7));
  // cliff in two leaning bands with a broken top edge; facets grouped in pairs for big readable planes
  for (let i = 0; i < N; i += 1) {
    const j = (i + 1) % N;
    const a0 = (i / N) * Math.PI * 2;
    const a1 = (j / N) * Math.PI * 2;
    const [x0, z0] = outline(a0, 1);
    const [x1, z1] = outline(a1, 1);
    const [m0x, m0z] = outline(a0, midK);
    const [m1x, m1z] = outline(a1, midK);
    const [t0x, t0z] = outline(a0, topK);
    const [t1x, t1z] = outline(a1, topK);
    const out = [(x0 + x1) / 2, 0, (z0 + z1) / 2];
    const my0 = topY(i) * 0.48;
    const my1 = topY(j) * 0.48;
    const shade = CLIFF[Math.floor(i / 2) % CLIFF.length]!;
    quad(b, [x0, -0.25, z0], [x1, -0.25, z1], [m1x, my1, m1z], [m0x, my0, m0z], shade, MATERIAL.stone, out);
    quad(b, [m0x, my0, m0z], [m1x, my1, m1z], [t1x, topY(j), t1z], [t0x, topY(i), t0z], ROCK[(Math.floor(i / 2) + 1) % ROCK.length]!, MATERIAL.stone, out);
  }
  // the upper surface: rings from the cliff top inwards, each with fewer points, zipped into even facets
  const rings = 11;
  const ring: { pts: number[][]; ang: number[] }[] = [];
  for (let k = 0; k < rings; k += 1) {
    const t = 1 - k / rings;
    const n = k === 0 ? N : Math.max(6, Math.round(N * t * 0.92));
    const off = k === 0 ? 0 : hash(spec.seed * 5 + k) * ((Math.PI * 2) / n) * 0.9;
    const pts: number[][] = [];
    const ang: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const a = off + (i / n) * Math.PI * 2;
      if (k === 0) {
        const [x, z] = outline(a, topK);
        pts.push([x, topY(i), z]);
      } else {
        const tj = t * (1 + (hash(spec.seed * 7 + k * 31 + i) - 0.5) * 0.12);
        const [x, z] = outline(a, topK * tj);
        pts.push([x, mountainHeight(spec, x, z), z]);
      }
      ang.push(a);
    }
    ring.push({ pts, ang });
  }
  const snowLine = spec.wall + Math.max(...spec.peaks.map((p) => p[3])) * 0.5;
  const facet = (p0: V3, p1: V3, p2: V3, seed: number): void => {
    const ux = p1[0]! - p0[0]!, uy = p1[1]! - p0[1]!, uz = p1[2]! - p0[2]!;
    const vx = p2[0]! - p0[0]!, vy = p2[1]! - p0[1]!, vz = p2[2]! - p0[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
    const my = (p0[1]! + p1[1]! + p2[1]!) / 3;
    const n = fbm(p0[0]! * 0.7, p0[2]! * 0.7, spec.seed + 23, 2);
    const snowy = (my > snowLine + n * 1.4 && up > 0.4) || (up > 0.86 && my > spec.wall + 0.9);
    const color = snowy ? (up > 0.72 ? SNOW : SNOW_SHADE) : up < 0.5 ? CLIFF[Math.floor(hash(seed) * CLIFF.length)]! : ROCK[Math.floor(hash(seed + 0.5) * ROCK.length)]!;
    face(b, p0, p1, p2, color, snowy ? MATERIAL.snow : MATERIAL.stone, [0, 1, 0]);
  };
  for (let k = 0; k < rings - 1; k += 1) {
    const A = ring[k]!;
    const B = ring[k + 1]!;
    const nA = A.pts.length;
    const nB = B.pts.length;
    const angA = (i: number): number => (i < nA ? A.ang[i]! : A.ang[i - nA]! + Math.PI * 2);
    const angB = (j: number): number => (j < nB ? B.ang[j]! : B.ang[j - nB]! + Math.PI * 2);
    let i = 0;
    let j = 0;
    while (i < nA || j < nB) {
      if (j >= nB || (i < nA && angA(i + 1) <= angB(j + 1))) {
        facet(A.pts[i % nA]!, A.pts[(i + 1) % nA]!, B.pts[j % nB]!, k * 101 + i);
        i += 1;
      } else {
        facet(A.pts[i % nA]!, B.pts[(j + 1) % nB]!, B.pts[j % nB]!, k * 101 + j + 50);
        j += 1;
      }
    }
  }
  const last = ring[rings - 1]!.pts;
  const apex = [0, mountainHeight(spec, 0, 0), 0];
  for (let i = 0; i < last.length; i += 1) facet(last[i]!, last[(i + 1) % last.length]!, apex, 900 + i);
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
    const wallW = hw + 0.55;
    const wallH = p.height + 0.75;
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
      quad(b, P(sgn * wallW, -0.1, 0), P(sgn * wallW, -0.1, 1.1), P(sgn * wallW, wallH, 1.1), P(sgn * wallW, wallH, 0), PORTAL_DARK, MATERIAL.stone, [ax * sgn, 0, az * sgn]);
      // a rock shoulder leaning on each side of the headwall, so it sits in the mountain rather than on it
      quad(b, P(sgn * wallW, -0.1, 0.1), P(sgn * (wallW + 1.3), -0.1, 1.2), P(sgn * (wallW + 0.5), wallH * 0.8, 1.3), P(sgn * wallW, wallH, 0.4), CLIFF[1]!, MATERIAL.stone, [ax * sgn - dx * 0.6, 0.4, az * sgn - dz * 0.6]);
    }
    quad(b, P(-wallW - 0.1, wallH, -0.15), P(wallW + 0.1, wallH, -0.15), P(wallW + 0.1, wallH, 1.1), P(-wallW - 0.1, wallH, 1.1), SNOW, MATERIAL.snow, [0, 1, 0]);
    // a rock buttress from the headwall's back edge up into the slope, so the portal is cut into the mountain
    const apexL = P(-hw * 0.4, 0, 4.2);
    const apexR = P(hw * 0.4, 0, 4.2);
    const ya = Math.max(wallH + 0.6, mountainHeight(spec, (apexL[0]! + apexR[0]!) / 2, (apexL[2]! + apexR[2]!) / 2) - 0.2);
    apexL[1] = ya;
    apexR[1] = ya;
    const backL = P(-wallW, wallH, 1.1);
    const backR = P(wallW, wallH, 1.1);
    const footL = P(-(wallW + 1.3), -0.1, 1.2);
    const footR = P(wallW + 1.3, -0.1, 1.2);
    quad(b, backL, backR, apexR, apexL, ROCK[2]!, MATERIAL.stone, [-dx, 1.2, -dz]);
    face(b, backL, apexL, footL, CLIFF[0]!, MATERIAL.stone, [-ax - dx * 0.5, 0.5, -az - dz * 0.5]);
    face(b, backR, footR, apexR, CLIFF[2]!, MATERIAL.stone, [ax - dx * 0.5, 0.5, az - dz * 0.5]);
    face(b, footL, apexL, P(-(wallW + 0.8), -0.1, 4.6), CLIFF[1]!, MATERIAL.stone, [-ax, 0.3, -az]);
    face(b, footR, P(wallW + 0.8, -0.1, 4.6), apexR, CLIFF[1]!, MATERIAL.stone, [ax, 0.3, az]);
    quad(b, P(-wallW - 0.1, wallH - 0.18, -0.15), P(wallW + 0.1, wallH - 0.18, -0.15), P(wallW + 0.1, wallH, -0.15), P(-wallW - 0.1, wallH, -0.15), PORTAL_DARK, MATERIAL.stone, out);
  }
  return b.build();
}

/** Top of the parking surfaces: just under a road's carriageway, so the aisle's asphalt wins where they meet. */
export const LOT_TOP = 0.05;

/**
 * A row of parking bays opening onto an aisle (a road without sidewalks): asphalt in the road's tone, painted
 * dividers, a wheel stop per bay, a pale back kerb and the plowed snow behind it. Local x runs along the row; the
 * aisle edge is at z = -depth/2 (the pad tucks 0.12 under it) and cars nose in towards +z. Centred.
 */
export function buildParkingBays(length: number, depth: number, bays: number): MeshData {
  const b = new MeshBuilder();
  const hl = length / 2;
  const hd = depth / 2;
  obox(b, 0, -0.06, 1, 0, hl, hd + 0.06, -0.3, LOT_TOP, LOT_ASPHALT, ASPHALT_EDGE, MATERIAL.stone);
  const bay = length / bays;
  for (let k = 0; k <= bays; k += 1) {
    obox(b, -hl + k * bay, -0.12, 1, 0, 0.035, hd - 0.3, LOT_TOP, LOT_TOP + 0.006, PAINT, PAINT, MATERIAL.stone);
  }
  for (let k = 0; k < bays; k += 1) {
    obox(b, -hl + (k + 0.5) * bay, hd - 0.55, 1, 0, Math.min(0.34, bay * 0.22), 0.06, LOT_TOP, LOT_TOP + 0.06, KERB, KERB_SIDE, MATERIAL.stone);
  }
  // the back kerb and short end kerbs, then the snow the plough left behind the row
  obox(b, 0, hd - 0.1, 1, 0, hl, 0.1, -0.05, LOT_TOP + 0.09, KERB, KERB_SIDE, MATERIAL.stone);
  for (const s of [-1, 1]) obox(b, s * (hl - 0.08), 0, 1, 0, 0.08, hd - 0.2, -0.05, LOT_TOP + 0.07, KERB, KERB_SIDE, MATERIAL.stone);
  obox(b, 0, hd + 0.22, 1, 0, hl + 0.1, 0.2, -0.1, 0.13, SNOW, SNOW_SHADE, MATERIAL.snow);
  for (let x = -hl + 0.6; x < hl - 0.3; x += 1.3 + hash(x * 7.1) * 1.1) {
    const r = 0.2 + hash(x * 3.3) * 0.16;
    obox(b, x, hd + 0.3, 1, 0, r, r * 0.8, 0.1, 0.17 + hash(x * 5.9) * 0.08, SNOW, SNOW_SHADE, MATERIAL.snow);
  }
  return b.build();
}

/**
 * A turning apron at a parking aisle's dead end (vehicles turn back there): asphalt from just under the road's end
 * out to a rounded tip `length` beyond it, `width` across, with a pale rim. Local z runs out along the road.
 */
export function buildTurningApron(width: number, length: number): MeshData {
  const b = new MeshBuilder();
  const hw = width / 2;
  const c = length - hw;
  const outline: [number, number][] = [[hw, -0.3], [hw, c]];
  for (let k = 1; k < 8; k += 1) {
    const a = (k / 8) * Math.PI;
    outline.push([Math.cos(a) * hw, c + Math.sin(a) * hw]);
  }
  outline.push([-hw, c], [-hw, -0.3]);
  const rim = outline.map(([x, z]): [number, number] => {
    const k = (hw + 0.12) / hw;
    return [x * k, z < 0 ? z : c + (z - c) * k];
  });
  const up = [0, 1, 0];
  for (let k = 1; k + 1 < outline.length; k += 1) {
    face(b, [rim[0]![0], LOT_TOP - 0.004, rim[0]![1]], [rim[k]![0], LOT_TOP - 0.004, rim[k]![1]], [rim[k + 1]![0], LOT_TOP - 0.004, rim[k + 1]![1]], KERB, MATERIAL.stone, up);
    face(b, [outline[0]![0], LOT_TOP, outline[0]![1]], [outline[k]![0], LOT_TOP, outline[k]![1]], [outline[k + 1]![0], LOT_TOP, outline[k + 1]![1]], LOT_ASPHALT, MATERIAL.stone, up);
  }
  for (let k = 0; k + 1 < rim.length; k += 1) {
    const [x0, z0] = rim[k]!;
    const [x1, z1] = rim[k + 1]!;
    quad(b, [x0, -0.3, z0], [x1, -0.3, z1], [x1, LOT_TOP - 0.004, z1], [x0, LOT_TOP - 0.004, z0], KERB_SIDE, MATERIAL.stone, [(x0 + x1) / 2, 0, (z0 + z1) / 2 - c / 2]);
  }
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
