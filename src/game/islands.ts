import { fbm, mulberry32 } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import type { RoadSpec } from './roads';
import { edgeRadiusOf, type TerrainLayout } from './terrain';

/**
 * Archipelago of floating islands (owner feedback 2026-11-27: bigger main island, island undersides like a
 * floating low-poly diorama, curved roads so cars can drive between islands over the bridges).
 * Two road loops tie the islands together: R1 (east) main → market → hamlet → workshop → main and
 * R2 (west) main → forest → lake → farm → main; both cross the main island beside the town circle.
 */
export type IslandKind = 'main' | 'market' | 'lake' | 'forest' | 'workshop' | 'hamlet' | 'farm';

export interface IslandSpec {
  id: IslandKind;
  name: string;
  cx: number;
  cz: number;
  radius: number;
  seed: number;
  /** depth of the rock cone under the island */
  depth: number;
}

export const polar = (deg: number, r: number, cx = 0, cz = 0): [number, number] => [cx + Math.cos((deg * Math.PI) / 180) * r, cz + Math.sin((deg * Math.PI) / 180) * r];

const at = (deg: number, r: number): { cx: number; cz: number } => {
  const [cx, cz] = polar(deg, r);
  return { cx, cz };
};

export const ISLANDS: IslandSpec[] = [
  { id: 'main', name: 'Làng Tuyết Đầu Mùa', cx: 0, cz: 0, radius: 27, seed: 1225, depth: 21 },
  { id: 'market', name: 'Chợ Giáng Sinh', ...at(25, 53), radius: 15, seed: 31, depth: 15 },
  { id: 'hamlet', name: 'Làng Đồi', ...at(340, 63), radius: 14, seed: 71, depth: 14 },
  { id: 'workshop', name: 'Xưởng Ông Già Noel', ...at(295, 53), radius: 15, seed: 61, depth: 15 },
  { id: 'forest', name: 'Rừng Thông', ...at(205, 53), radius: 16, seed: 51, depth: 16 },
  { id: 'lake', name: 'Hồ Băng', ...at(152, 58), radius: 16, seed: 41, depth: 16 },
  { id: 'farm', name: 'Nông Trại', ...at(100, 53), radius: 16, seed: 81, depth: 15 },
];

export const BRIDGES: [IslandKind, IslandKind][] = [
  ['main', 'market'], ['market', 'hamlet'], ['hamlet', 'workshop'], ['workshop', 'main'],
  ['main', 'forest'], ['forest', 'lake'], ['lake', 'farm'], ['farm', 'main'],
];

export const DECK_Y = 0;
export const SHELF = 1.7;
export const ROAD_WIDTH = 2.6;
export const ROAD_WALK = 0.8;
export const BRIDGE_HALF = ROAD_WIDTH / 2 + ROAD_WALK + 0.2;

export const islandById = (id: IslandKind): IslandSpec => ISLANDS.find((i) => i.id === id)!;

/** Rim point of island `a` on the line towards island `b`. */
export function rimToward(a: IslandSpec, b: IslandSpec): [number, number] {
  const th = Math.atan2(b.cz - a.cz, b.cx - a.cx);
  const r = edgeRadiusOf(a.radius, a.seed, th);
  return [a.cx + Math.cos(th) * r, a.cz + Math.sin(th) * r];
}

export interface BridgeSpan {
  a: IslandKind;
  b: IslandKind;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  dx: number;
  dz: number;
  length: number;
}

/** Bridge span from rim to rim (land edge to land edge). */
export function bridgeSpan(a: IslandKind, b: IslandKind): BridgeSpan {
  const A = islandById(a);
  const B = islandById(b);
  const [ax, az] = rimToward(A, B);
  const [bx, bz] = rimToward(B, A);
  const length = Math.hypot(bx - ax, bz - az);
  return { a, b, ax, az, bx, bz, dx: (bx - ax) / length, dz: (bz - az) / length, length };
}
export const SPANS: BridgeSpan[] = BRIDGES.map(([a, b]) => bridgeSpan(a, b));

// ------------------------------------------------------------------------------------------ road plan
/** Via points (degrees, radius) of each loop as it crosses an island, in travel order. */
const VIA: Record<string, [number, number][]> = {
  'R1:main': [[302, 18.5], [320, 16.5], [342, 14.5], [5, 15.5]],
  'R1:market': [[228, 7], [258, 7]],
  'R1:hamlet': [[135, 5.5], [178, 5.5]],
  'R1:workshop': [[60, 6], [90, 6]],
  'R2:main': [[128, 16], [155, 14.5], [180, 16.5], [198, 18.5]],
  'R2:forest': [[45, 6.5], [68, 6.5]],
  'R2:lake': [[300, 7], [335, 7.5], [5, 7]],
  'R2:farm': [[235, 7], [258, 7]],
};

function loopRoad(id: 'R1' | 'R2', seq: IslandKind[]): RoadSpec {
  const pts: [number, number][] = [];
  for (let k = 0; k < seq.length; k++) {
    const X = islandById(seq[k]!);
    const prev = islandById(seq[(k - 1 + seq.length) % seq.length]!);
    const next = islandById(seq[(k + 1) % seq.length]!);
    const [ex, ez] = rimToward(X, prev);
    const inL = Math.hypot(X.cx - prev.cx, X.cz - prev.cz);
    const ix = (X.cx - prev.cx) / inL;
    const iz = (X.cz - prev.cz) / inL;
    pts.push([ex, ez], [ex + ix * 3.5, ez + iz * 3.5]);
    for (const [deg, r] of VIA[`${id}:${X.id}`]!) pts.push(polar(deg, r, X.cx, X.cz));
    const [ox, oz] = rimToward(X, next);
    const outL = Math.hypot(next.cx - X.cx, next.cz - X.cz);
    const nx = (next.cx - X.cx) / outL;
    const nz = (next.cz - X.cz) / outL;
    pts.push([ox - nx * 3.5, oz - nz * 3.5], [ox, oz]);
  }
  return { id, pts, closed: true, width: ROAD_WIDTH, walk: ROAD_WALK, dashed: true };
}

export const RING_R = 6.6;
export const PLAZA_R = RING_R - ROAD_WIDTH / 2 - 0.9;

export const ROADS: RoadSpec[] = [
  loopRoad('R1', ['main', 'market', 'hamlet', 'workshop']),
  loopRoad('R2', ['main', 'forest', 'lake', 'farm']),
  { id: 'ring', pts: Array.from({ length: 24 }, (_, k) => polar(k * 15, RING_R)), closed: true, width: ROAD_WIDTH, walk: 0.9 },
  { id: 'spokeE', pts: [polar(342, RING_R), polar(342, 10.5), polar(342, 14.5)], closed: false, width: 2.4, walk: 0.8 },
  { id: 'spokeW', pts: [polar(155, RING_R), polar(155, 10.5), polar(155, 14.5)], closed: false, width: 2.4, walk: 0.8 },
  { id: 'spokeN', pts: [polar(250, RING_R), polar(250, 12), polar(250, 18)], closed: false, width: 2.4, walk: 0.8 },
  { id: 'crescent', pts: [polar(198, 18.5), polar(222, 18), polar(250, 18), polar(278, 18), polar(302, 18.5)], closed: false, width: 2.4, walk: 0.8, dashed: true },
];

/** Terrain layouts (local coordinates): gentle snow, flattened road corridors, floating rock base. */
export function islandLayout(spec: IslandSpec, roadLines: [number, number][][], extra: Partial<TerrainLayout> = {}): TerrainLayout {
  const local = roadLines.map((l) => l.map(([x, z]): [number, number] => [x - spec.cx, z - spec.cz]));
  return {
    radius: spec.radius,
    seed: spec.seed,
    pathWidth: 0.5,
    flats: [{ x: 0, z: 0, r: spec.id === 'main' ? 14 : 5 }],
    paths: [],
    hill: 0,
    flatLines: local,
    flatLineR: ROAD_WIDTH / 2 + ROAD_WALK + 0.6,
    float: { shelf: SHELF, depth: spec.depth },
    ...extra,
  };
}

// ------------------------------------------------------------------------------------------ meshes
const STONE: Rgb8[] = [hexToRgb8('#8C88A3'), hexToRgb8('#807C97'), hexToRgb8('#9792AB')];
const STONE_DARK = hexToRgb8('#6C6886');
const SNOW = hexToRgb8('#DCE7F1');
const PUFF = hexToRgb8('#7E88BC');
const PUFF_TOP = hexToRgb8('#B4BCE6');

type V3 = [number, number, number];

/** Box in bridge space: along the bridge (d), across (t = d rotated), y. */
function boxAlong(b: MeshBuilder, ox: number, oz: number, dx: number, dz: number, along0: number, along1: number, across0: number, across1: number, y0: number, y1: number, top: Rgb8, side: Rgb8, topCls: number = MATERIAL.stone): void {
  prism(b, ox, oz, dx, dz, along0, along1, across0, across1, y0, y0, y1, y1, top, side, topCls);
}

/** Box whose top/bottom may slope along the bridge (arch voussoirs). */
function prism(b: MeshBuilder, ox: number, oz: number, dx: number, dz: number, a0: number, a1: number, c0: number, c1: number, yb0: number, yb1: number, yt0: number, yt1: number, top: Rgb8, side: Rgb8, topCls: number = MATERIAL.stone): void {
  const tx = -dz;
  const tz = dx;
  const P = (a: number, c: number, y: number): V3 => [ox + dx * a + tx * c, y, oz + dz * a + tz * c];
  const q = (p0: V3, p1: V3, p2: V3, p3: V3, c: Rgb8, cls: number): void => {
    b.flatTri(p0, p1, p2, c, cls);
    b.flatTri(p0, p2, p3, c, cls);
  };
  q(P(a0, c0, yt0), P(a0, c1, yt0), P(a1, c1, yt1), P(a1, c0, yt1), top, topCls);
  q(P(a0, c0, yb0), P(a1, c0, yb1), P(a1, c1, yb1), P(a0, c1, yb0), side, MATERIAL.stone);
  q(P(a1, c0, yb1), P(a1, c0, yt1), P(a1, c1, yt1), P(a1, c1, yb1), side, MATERIAL.stone);
  q(P(a0, c1, yb0), P(a0, c1, yt0), P(a0, c0, yt0), P(a0, c0, yb0), side, MATERIAL.stone);
  q(P(a0, c0, yb0), P(a0, c0, yt0), P(a1, c0, yt1), P(a1, c0, yb1), side, MATERIAL.stone);
  q(P(a1, c1, yb1), P(a1, c1, yt1), P(a0, c1, yt0), P(a0, c1, yb0), side, MATERIAL.stone);
}

/**
 * Stone road bridge between two floating islands: deck slab, parapets with snow, a segmental arch springing
 * from the rock under each shelf, spandrel posts. Returns lantern positions (on the sidewalks).
 */
export function buildBridge(b: MeshBuilder, e: BridgeSpan, seed: number): V3[] {
  const rnd = mulberry32(seed);
  const { ax, az, dx, dz, length: L } = e;
  const hw = BRIDGE_HALF;
  // deck slab (the road mesh lies on top)
  boxAlong(b, ax, az, dx, dz, -0.6, L + 0.6, -hw, hw, -0.5, DECK_Y, STONE[1]!, STONE[0]!);
  // parapets + snow caps + pilasters
  for (const side of [-1, 1]) {
    const c0 = side > 0 ? hw - 0.2 : -hw;
    boxAlong(b, ax, az, dx, dz, -0.6, L + 0.6, c0, c0 + 0.2, DECK_Y, DECK_Y + 0.5, STONE[2]!, STONE[0]!);
    for (let s = -0.6; s < L + 0.6; s += 0.9) boxAlong(b, ax, az, dx, dz, s, Math.min(L + 0.6, s + 0.86), c0 - 0.02, c0 + 0.22, DECK_Y + 0.5, DECK_Y + 0.55 + rnd() * 0.05, SNOW, SNOW, MATERIAL.snow);
    const piers = Math.max(1, Math.round(L / 2.4));
    for (let k = 0; k <= piers; k++) {
      const s = (k / piers) * L;
      boxAlong(b, ax, az, dx, dz, s - 0.16, s + 0.16, c0 - 0.05, c0 + 0.25, DECK_Y, DECK_Y + 0.62, STONE[0]!, STONE_DARK);
    }
  }
  // segmental arch from shelf rock to shelf rock
  const a0 = SHELF - 0.8;
  const a1 = L - (SHELF - 0.8);
  const span = a1 - a0;
  const ySpring = -1.7;
  const yApex = -0.55;
  const N = Math.max(10, Math.round(span / 0.7));
  const archY = (t: number): number => ySpring + (yApex - ySpring) * Math.sin(Math.PI * t);
  for (let k = 0; k < N; k++) {
    const t0 = k / N;
    const t1 = (k + 1) / N;
    const c = STONE[k % STONE.length]!;
    prism(b, ax, az, dx, dz, a0 + span * t0, a0 + span * t1, -hw + 0.15, hw - 0.15, archY(t0) - 0.5, archY(t1) - 0.5, archY(t0), archY(t1), c, STONE_DARK);
  }
  // spandrel posts between arch and deck
  for (let s = a0 + 0.9; s < a1 - 0.9; s += 1.3) {
    const y = archY((s - a0) / span);
    if (-0.5 - y < 0.15) continue;
    boxAlong(b, ax, az, dx, dz, s - 0.15, s + 0.15, -hw + 0.2, hw - 0.2, y - 0.05, -0.5, STONE[2]!, STONE_DARK);
  }
  // lanterns on the sidewalks, alternating sides
  const tx = -dz;
  const tz = dx;
  const lamps: V3[] = [];
  const count = Math.max(2, Math.round(L / 6));
  for (let k = 0; k < count; k++) {
    const s = ((k + 0.5) / count) * L;
    const o = (k % 2 === 0 ? 1 : -1) * (hw - 0.45);
    lamps.push([ax + dx * s + tx * o, 0.11, az + dz * s + tz * o]);
  }
  return lamps;
}

/**
 * Clouds drifting far below the floating islands at several depths (the starry sky shows between them): light
 * moonlit puffs that catch the islands' shadows and give the night depth.
 */
export function buildCloudFloor(): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(909);
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = 8 + Math.sqrt(rnd()) * 120;
    const cx = Math.cos(a) * rr;
    const cz = Math.sin(a) * rr;
    const y = -12 - rnd() * 16;
    const n = 3 + Math.floor(rnd() * 5);
    const big = 0.8 + rnd() * 0.9;
    for (let k = 0; k < n; k++) dome(b, cx + (rnd() - 0.5) * 8 * big, y + rnd() * 0.6, cz + (rnd() - 0.5) * 4.5 * big, (1.8 + rnd() * 2.6) * big, (1.0 + rnd() * 1.4) * big, rnd);
  }
  return b.build();
}

function dome(b: MeshBuilder, x: number, y: number, z: number, r: number, h: number, rnd: () => number): void {
  const segs = 7;
  const ringR = [1, 0.78, 0.4];
  const ringY = [0, 0.55, 0.92];
  const pts: V3[][] = ringR.map((k, ri) => Array.from({ length: segs }, (_, j) => {
    const a = (j / segs) * Math.PI * 2 + ri * 0.3;
    const w = 1 + (rnd() - 0.5) * 0.2;
    return [x + Math.cos(a) * r * k * w, y + ringY[ri]! * h, z + Math.sin(a) * r * k * w * 0.8] as V3;
  }));
  const top: V3 = [x, y + h, z];
  for (let ri = 0; ri < pts.length - 1; ri++) {
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      const c = ri === 0 ? PUFF : PUFF_TOP;
      b.flatTri(pts[ri]![j]!, pts[ri + 1]![j1]!, pts[ri + 1]![j]!, c, MATERIAL.snow);
      b.flatTri(pts[ri]![j]!, pts[ri]![j1]!, pts[ri + 1]![j1]!, c, MATERIAL.snow);
    }
  }
  const last = pts[pts.length - 1]!;
  for (let j = 0; j < segs; j++) b.flatTri(last[j]!, last[(j + 1) % segs]!, top, PUFF_TOP, MATERIAL.snow);
}

const TILE: Rgb8[] = [hexToRgb8('#AEA8BC'), hexToRgb8('#A39DB2'), hexToRgb8('#B6B0C2')];
const TILE_RING = hexToRgb8('#B9A58E');
const DUST = hexToRgb8('#DDE6F0');
const dust = (c: Rgb8, k: number): Rgb8 => [0, 1, 2].map((i) => Math.round(c[i]! + (DUST[i]! - c[i]!) * k)) as unknown as Rgb8;

/** Square paving (local, centred) for satellite squares and markets. */
export function buildPlaza(half: number, seed: number): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(seed);
  const tile = 0.75;
  const up = [0, 1, 0];
  for (let x = -half; x < half - 1e-6; x += tile) {
    for (let z = -half; z < half - 1e-6; z += tile) {
      const base = TILE[Math.floor(rnd() * TILE.length)]!;
      const edge = Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - (half - 1.5)) / 1.5);
      const c = dust(base, rnd() < 0.3 + edge * 0.5 ? 0.45 + rnd() * 0.45 : rnd() * 0.12);
      const a = b.vertex([x, 0.06, z], up, c, MATERIAL.stone);
      const bb = b.vertex([x + tile, 0.06, z], up, c, MATERIAL.stone);
      const cc = b.vertex([x + tile, 0.06, z + tile], up, c, MATERIAL.stone);
      const d = b.vertex([x, 0.06, z + tile], up, c, MATERIAL.stone);
      b.tri(a, d, cc);
      b.tri(a, cc, bb);
    }
  }
  return b.build();
}

/** Round town square: concentric rings of tiles (a warm ring at r≈2.7), swept centre, snow at the rim. */
export function buildRoundPlaza(radius: number, seed: number): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(seed);
  const up = [0, 1, 0];
  const y = 0.11;
  const step = 0.7;
  for (let r0 = 0; r0 < radius - 1e-6; r0 += step) {
    const r1 = Math.min(radius, r0 + step);
    const n = Math.max(6, Math.round((Math.PI * (r0 + r1)) / 0.75));
    const warm = Math.abs((r0 + r1) / 2 - 2.75) < step / 2;
    for (let j = 0; j < n; j++) {
      const a0 = (j / n) * Math.PI * 2;
      const a1 = ((j + 1) / n) * Math.PI * 2;
      const base = warm ? TILE_RING : TILE[Math.floor(rnd() * TILE.length)]!;
      const edge = Math.max(0, (r1 - (radius - 1.2)) / 1.2);
      const c = dust(base, rnd() < 0.25 + edge * 0.5 ? 0.4 + rnd() * 0.45 : rnd() * 0.12);
      const p = (r: number, a: number): number => b.vertex([Math.cos(a) * r, y, Math.sin(a) * r], up, c, MATERIAL.stone);
      const i0 = p(r0, a0);
      const i1 = p(r0, a1);
      const i2 = p(r1, a1);
      const i3 = p(r1, a0);
      b.tri(i0, i1, i2);
      b.tri(i0, i2, i3);
    }
  }
  const n = 64;
  for (let j = 0; j < n; j++) {
    const a0 = (j / n) * Math.PI * 2;
    const a1 = ((j + 1) / n) * Math.PI * 2;
    const P = (a: number, yy: number): number[] => [Math.cos(a) * radius, yy, Math.sin(a) * radius];
    b.flatTri(P(a0, y), P(a1, -0.2), P(a0, -0.2), STONE[2]!, MATERIAL.stone);
    b.flatTri(P(a0, y), P(a1, y), P(a1, -0.2), STONE[2]!, MATERIAL.stone);
  }
  return b.build();
}

const SOIL: Rgb8[] = [hexToRgb8('#4A3B37'), hexToRgb8('#433532'), hexToRgb8('#52413B')];
const RIDGE = hexToRgb8('#E2EAF2');
const RIDGE_SIDE = hexToRgb8('#C8D5E3');

/**
 * Winter field (local, centred, rows along x): snow-capped furrow ridges over dark soil showing in the troughs.
 * Cheap, but reads as farmland from the isometric view.
 */
export function buildField(w: number, d: number, seed: number, rowGap = 0.55): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(seed);
  const up = [0, 1, 0];
  const y0 = 0.02;
  const soil = SOIL[Math.floor(rnd() * SOIL.length)]!;
  const v = (x: number, z: number): number => b.vertex([x, y0, z], up, soil, MATERIAL.stone);
  const s0 = v(-w / 2, -d / 2);
  const s1 = v(w / 2, -d / 2);
  const s2 = v(w / 2, d / 2);
  const s3 = v(-w / 2, d / 2);
  b.tri(s0, s3, s2);
  b.tri(s0, s2, s1);
  for (let z = -d / 2 + rowGap / 2; z < d / 2 - rowGap / 4; z += rowGap) {
    const hw = rowGap * 0.42;
    const h = 0.05 + rnd() * 0.02;
    let x = -w / 2 + 0.15;
    while (x < w / 2 - 0.15) {
      const len = Math.min(w / 2 - 0.15 - x, 0.8 + rnd() * 1.4);
      const x1 = x + len;
      const hh = h * (0.85 + rnd() * 0.3);
      const A: V3 = [x, y0, z - hw];
      const B: V3 = [x1, y0, z - hw];
      const C: V3 = [x1, y0 + hh, z];
      const D: V3 = [x, y0 + hh, z];
      const E: V3 = [x, y0, z + hw];
      const F: V3 = [x1, y0, z + hw];
      b.flatTri(A, D, C, RIDGE_SIDE, MATERIAL.snow);
      b.flatTri(A, C, B, RIDGE_SIDE, MATERIAL.snow);
      b.flatTri(D, E, F, RIDGE, MATERIAL.snow);
      b.flatTri(D, F, C, RIDGE, MATERIAL.snow);
      x = x1 + (rnd() < 0.25 ? 0.25 : 0.04);
    }
  }
  return b.build();
}

const ANGEL = hexToRgb8('#C4D2E4');
const ANGEL_RIM = hexToRgb8('#E8EFF6');

/**
 * Snow-angel imprint (local, lying figure along −Z with the head at −0.45, feet at +0.4): pressed body, fanned
 * wings and legs, a soft raised rim. Flat, a hair above the snow.
 */
export function buildSnowAngel(): MeshData {
  const b = new MeshBuilder();
  const up = [0, 1, 0];
  const fan = (cx: number, cz: number, r0: number, r1: number, a0: number, a1: number, n: number, c: Rgb8, y = 0): void => {
    const centre = b.vertex([cx, y, cz], up, c, MATERIAL.snow);
    const ring: number[] = [];
    for (let k = 0; k <= n; k++) {
      const a = a0 + ((a1 - a0) * k) / n;
      const r = k === 0 || k === n ? r0 : r1;
      ring.push(b.vertex([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r], up, c, MATERIAL.snow));
    }
    for (let k = 0; k < n; k++) b.tri(centre, ring[k + 1]!, ring[k]!);
  };
  // rim first (slightly larger, lighter), imprint on top
  fan(0, -0.12, 0.2, 0.62, Math.PI * 0.05, Math.PI * 0.95, 9, ANGEL_RIM, -0.002);
  fan(0, -0.12, 0.2, 0.62, Math.PI * 1.05, Math.PI * 1.95, 9, ANGEL_RIM, -0.002);
  fan(0, -0.12, 0.18, 0.56, Math.PI * 0.08, Math.PI * 0.92, 9, ANGEL);
  fan(0, -0.12, 0.18, 0.56, Math.PI * 1.08, Math.PI * 1.92, 9, ANGEL);
  fan(0, 0.05, 0.1, 0.42, Math.PI * 0.3, Math.PI * 0.7, 6, ANGEL);
  fan(0, -0.48, 0.0, 0.13, 0, Math.PI * 2, 10, ANGEL, 0.001);
  return b.build();
}
