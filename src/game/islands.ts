import { fbm, mulberry32 } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import type { RoadSpec } from './roads';
import { edgeRadiusOf, type TerrainLayout } from './terrain';

/**
 * Archipelago of floating islands (owner feedback 2026-11-27: bigger main island, island undersides like a
 * floating low-poly diorama). The three newer islands keep their straight bridge-and-roundabout plan. The six
 * legacy islands use compact local roundabouts and one straight concrete link back to the main island; the existing
 * railway handles longer resident travel without extra legacy-to-legacy roads.
 */
export type IslandKind = 'main' | 'market' | 'lake' | 'forest' | 'workshop' | 'hamlet' | 'farm' | 'mall' | 'eco' | 'tropical';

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

// main island ×2.5 (owner request 2026-11-27): satellites sit in two chains on either side so bridges stay short;
// positions, sizes and depths are deliberately uneven (owner: "too symmetric, needs natural asymmetry")
export const ISLANDS: IslandSpec[] = [
  { id: 'main', name: 'Làng Tuyết Đầu Mùa', cx: 0, cz: 0, radius: 68, seed: 1225, depth: 30 },
  // The legacy islands are intentionally roomier than their first-pass footprints. Their authored buildings, fields and
  // local roundabouts now have a clear pedestrian shoulder instead of stacking props against the edge or the road.
  { id: 'market', name: 'Chợ Giáng Sinh', ...at(339, 94), radius: 18, seed: 31, depth: 16 },
  { id: 'hamlet', name: 'Làng Đồi', ...at(316, 114), radius: 17, seed: 71, depth: 12 },
  { id: 'workshop', name: 'Xưởng Ông Già Noel', ...at(293, 97), radius: 21, seed: 61, depth: 18 },
  { id: 'forest', name: 'Rừng Thông', ...at(185, 101), radius: 25, seed: 51, depth: 21 },
  { id: 'lake', name: 'Hồ Băng', ...at(158, 108), radius: 19, seed: 41, depth: 14 },
  { id: 'farm', name: 'Nông Trại', ...at(133, 101), radius: 26, seed: 81, depth: 17 },
  // world v3: the new islands sit in the open gaps of the ring of islands (front-right, front, back), never overlapping
  { id: 'mall', name: 'Trung tâm mua sắm', ...at(22, 103), radius: 22, seed: 111, depth: 19 },
  { id: 'eco', name: 'Khu bảo tồn sinh thái', ...at(245, 101), radius: 23, seed: 131, depth: 23 },
  { id: 'tropical', name: 'Đảo Nhiệt đới', ...at(78, 104), radius: 21, seed: 151, depth: 18 },
];

export const LEGACY_ISLANDS = ['market', 'hamlet', 'workshop', 'forest', 'lake', 'farm'] as const;
export type LegacyIslandKind = (typeof LEGACY_ISLANDS)[number];
export const NEW_ISLANDS = ['mall', 'eco', 'tropical'] as const;

/** Every legacy island has one direct concrete link to the main island; there are no legacy-to-legacy roads. */
export const LEGACY_MAIN_LINKS: [IslandKind, IslandKind][] = [
  ['main', 'market'], ['main', 'hamlet'], ['main', 'workshop'],
  ['main', 'forest'], ['main', 'lake'], ['main', 'farm'],
];

/** The three newer islands keep the same direct-link treatment as the old islands. */
export const BRIDGES: [IslandKind, IslandKind][] = [
  ...LEGACY_MAIN_LINKS,
  ['main', 'mall'], ['main', 'eco'], ['main', 'tropical'],
];

export const DECK_Y = 0;
export const SHELF = 1.7;
export const ROAD_WIDTH = 3.2;
export const ROAD_WALK = 1.0;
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
/** The boulevard is an organic loop, not a circle: its radius wanders between ~36 and ~48. */
export const BOULEVARD_R = 42;
export function boulevardR(deg: number): number {
  const t = (deg * Math.PI) / 180;
  // + a bulge behind the (double-size) church at 225° so its apse clears the boulevard
  const dc = ((deg - 225 + 540) % 360) - 180;
  return BOULEVARD_R + 3.5 * Math.sin(t + 0.4) + 2.2 * Math.sin(2 * t + 2.6) + 1.0 * Math.sin(3 * t + 1.1) + 6 * Math.exp(-((dc / 32) ** 2));
}
const onBoulevard = (deg: number, extra = 0): [number, number] => [deg, boulevardR(deg) + extra];

/** Compass angle (degrees) from island a towards island b. */
function toward(a: IslandSpec, b: IslandSpec): number {
  return ((Math.atan2(b.cz - a.cz, b.cx - a.cx) * 180) / Math.PI + 360) % 360;
}

/** Road-side bisector of each satellite in the authored (old) layout; layouts rotate by the change. */
const AUTHORED_BISECTOR: Partial<Record<IslandKind, number>> = { market: 244.4, hamlet: 160, workshop: 75.4, forest: 59.4, lake: 332.2, farm: 245.4 };
const LEGACY_LAYOUT_LOOPS: readonly (readonly IslandKind[])[] = [
  ['main', 'market', 'hamlet', 'workshop'],
  ['main', 'forest', 'lake', 'farm'],
];

/** Midpoint of the shorter arc between two angles, and the arc's signed sweep. */
function shortArc(a: number, b: number): { mid: number; sweep: number } {
  let sweep = ((b - a + 540) % 360) - 180;
  if (Math.abs(sweep) < 1e-6) sweep = 180;
  return { mid: (a + sweep / 2 + 360) % 360, sweep };
}

/** Rotation (degrees) applied to a satellite's authored local layout so it fits the current road directions. */
export const ISLAND_ROT = {} as Record<IslandKind, number>;
ISLAND_ROT.main = 0;
for (const sequence of LEGACY_LAYOUT_LOOPS) {
  sequence.forEach((id, k) => {
    if (id === 'main') return;
    const X = islandById(id);
    const a = toward(X, islandById(sequence[(k - 1 + sequence.length) % sequence.length]!));
    const b = toward(X, islandById(sequence[(k + 1) % sequence.length]!));
    const { mid } = shortArc(a, b);
    ISLAND_ROT[id] = mid - (AUTHORED_BISECTOR[id] ?? mid);
  });
}

/** Local polar point on an island with its layout rotation applied. */
export function islandPolar(id: IslandKind, deg: number, r: number): [number, number] {
  const I = islandById(id);
  return polar(deg + (ISLAND_ROT[id] ?? 0), r, I.cx, I.cz);
}

/** Local roundabout centre, pulled toward the main-island link like the newer islands' plan. */
export function legacyRoadRingCentre(target: LegacyIslandKind): [number, number] {
  const X = islandById(target);
  // The lake station stair lands on the inner-west side; keep the local roundabout on the opposite bank so the
  // platform landing remains open ground instead of turning into a road junction.
  if (target === 'lake') return [X.cx + 2.8, X.cz + 2.8];
  // The forest station stair is on the camera-facing inner rim; place its ring on the quiet back side.
  if (target === 'forest') return [X.cx - 2.8, X.cz + 2.8];
  // The workshop platform is close to the island's north-west landing; bias the ring toward the south-east yard.
  if (target === 'workshop') return [X.cx + 6.0, X.cz - 4.0];
  // The farm's fields occupy the lake-facing side; put the ring on the opposite shoulder so the farmstead keeps its
  // clear central sightline and retains the old southwest road bearing.
  if (target === 'farm') return [X.cx + 1.2, X.cz + 4.5];
  const a = (toward(X, islandById('main')) * Math.PI) / 180;
  const pull = Math.min(3.6, X.radius * 0.2);
  return [X.cx + Math.cos(a) * pull, X.cz + Math.sin(a) * pull];
}

/** Local roundabout radius, scaled to fit each legacy island without swallowing its activities. */
export function legacyRoadRingRadius(target: LegacyIslandKind): number {
  const X = islandById(target);
  // Keep the authored activity clearings at their established scale; the extra island area is for landscape and
  // circulation shoulders, not a larger carriageway swallowing the plazas.
  if (target === 'workshop') return 4.6;
  if (target === 'hamlet') return 4.6;
  return Math.min(6.8, Math.max(4.8, X.radius * 0.32));
}

/** One smooth local roundabout. The only outward road is the direct main-island link below. */
export function legacyIslandRoads(target: LegacyIslandKind): RoadSpec[] {
  const [cx, cz] = legacyRoadRingCentre(target);
  const ringR = legacyRoadRingRadius(target);
  const ring: RoadSpec = {
    id: `ring_${target}`,
    pts: Array.from({ length: 16 }, (_, k) => polar(k * 22.5, ringR, cx, cz)),
    closed: true,
    width: ROAD_WIDTH,
    walk: ROAD_WALK,
  };
  return [ring];
}

/** Town square ×10 in area (owner request): radius 14, ringed by a wide two-lane roundabout. */
export const PLAZA_R = 14;
export const RING_WIDTH = 4.4;
export const RING_WALK = 1.0;
export const RING_R = PLAZA_R + RING_WIDTH / 2 + 0.9;

/** Points along the organic boulevard between two angles (degrees, increasing). */
const boulevardArc = (a0: number, a1: number, step = 6): [number, number][] => {
  const out: [number, number][] = [];
  const n = Math.max(2, Math.round((a1 - a0) / step));
  for (let k = 0; k <= n; k++) {
    const a = a0 + ((a1 - a0) * k) / n;
    out.push(polar(a, boulevardR(a)));
  }
  return out;
};
const M0 = islandById('main');
/**
 * An avenue from the roundabout to the boulevard: wide (room for a splitter island), leaving the ring and landing on the
 * boulevard straight and at right angles (6 m of straight road at each end), with its bend in the middle.
 */
const avenue = (id: string, a: number): RoadSpec => ({
  id,
  // owner: the S-bent avenue looked crooked; avenues run dead straight from the ring to the boulevard
  pts: [polar(a, RING_R), polar(a, RING_R + 3.5), polar(a, (RING_R + boulevardR(a)) / 2), polar(a, boulevardR(a) - 3.5), polar(a, boulevardR(a))],
  closed: false,
  width: 3.4,
  walk: 1.0,
});
/**
 * A new island's link (world v3): a straight radial road leaving the boulevard at a right angle, over the bridge, into a
 * small roundabout on the island (pulled towards the bridge so the rest of the island stays free for its content).
 */
function islandLink(target: IslandKind, ringR: number): RoadSpec[] {
  const M0i = islandById('main');
  const X = islandById(target);
  const a = toward(M0i, X);
  const ux = Math.cos((a * Math.PI) / 180);
  const uz = Math.sin((a * Math.PI) / 180);
  const [ox, oz] = rimToward(M0i, X);
  const [ix, iz] = rimToward(X, M0i);
  const pull = X.radius * 0.28;
  const rc: [number, number] = [X.cx - ux * pull, X.cz - uz * pull];
  const ring: RoadSpec = {
    id: `ring_${target}`,
    pts: Array.from({ length: 16 }, (_, k) => polar(k * 22.5, ringR, rc[0], rc[1])),
    closed: true,
    width: ROAD_WIDTH,
    walk: ROAD_WALK,
  };
  const link: RoadSpec = {
    id: `link_${target}`,
    pts: [
      polar(a, boulevardR(a)), polar(a, boulevardR(a) + 3), polar(a, boulevardR(a) + 6),
      [ox - ux * 3.5, oz - uz * 3.5], [ox, oz], [ix, iz], [ix + ux * 3.5, iz + uz * 3.5],
      [rc[0] - ux * (ringR + 3.5), rc[1] - uz * (ringR + 3.5)], [rc[0] - ux * ringR, rc[1] - uz * ringR],
    ],
    closed: false,
    width: ROAD_WIDTH,
    walk: ROAD_WALK,
    dashed: true,
  };
  return [link, ring];
}
/** centre of each new island's roundabout (layouts keep clear of it) */
export function islandRingCentre(target: IslandKind): [number, number] {
  const X = islandById(target);
  const a = toward(islandById('main'), X);
  const pull = X.radius * 0.28;
  return [X.cx - Math.cos((a * Math.PI) / 180) * pull, X.cz - Math.sin((a * Math.PI) / 180) * pull];
}
export const ISLAND_RING_R = 6;

/**
 * A point in a new island's frame: `u` out from the town along its bridge link (from the roundabout centre), `t`
 * across it (t = u turned +90°, the left of the screen on the mall island).
 */
export function islandFramePoint(target: IslandKind, u: number, t: number): [number, number] {
  const a = (toward(islandById('main'), islandById(target)) * Math.PI) / 180;
  const [rx, rz] = islandRingCentre(target);
  return [rx + Math.cos(a) * u - Math.sin(a) * t, rz + Math.sin(a) * u + Math.cos(a) * t];
}

/**
 * The mall island's plan (owner 2026-11-29: re-plan the mall and its car parks, which floated unconnected in the
 * snow). In the island frame: an access road runs straight on from the roundabout, continuing the bridge link, and
 * ends on a parking street (a two-way aisle without sidewalks, bays nosing in on its far side, cars' headlights
 * towards the camera). The mall stands right of the access road, beside the roundabout rather than in front of it,
 * its doors facing the aisle over a forecourt; the left of the access road is left for the market and the rides.
 * The access road is long enough for both of its curb returns (4.5 m each) on either side.
 */
export const MALL_PLAN = {
  /** centre line of the parking aisle (u) and its two dead ends (t), each with a turning apron */
  aisleU: 19,
  aisleT: [-11, 11] as [number, number],
  /** the bay row on the far side of the aisle: its ends (t), bay width and depth */
  bayT: [-10.4, 9.4] as [number, number],
  bayWidth: 1.65,
  bayDepth: 2.6,
  /** depth of the forecourt between the mall's doors and the aisle; the mall's near side (t, right of the road) */
  forecourt: 2.0,
  mallT: 6.4,
};

function mallRoads(): RoadSpec[] {
  const P = (u: number, t: number): [number, number] => islandFramePoint('mall', u, t);
  const ua = MALL_PLAN.aisleU;
  const [t0, t1] = MALL_PLAN.aisleT;
  const drive: RoadSpec = {
    id: 'drive_mall',
    pts: [P(ISLAND_RING_R, 0), P(ISLAND_RING_R + 3.5, 0), P((ISLAND_RING_R + ua) / 2, 0), P(ua - 3.5, 0), P(ua, 0)],
    closed: false,
    width: ROAD_WIDTH,
    walk: ROAD_WALK,
    dashed: true,
  };
  const n = 5;
  const aisle: RoadSpec = {
    id: 'aisle_mall',
    pts: Array.from({ length: n }, (_, k) => P(ua, t1 + ((t0 - t1) * k) / (n - 1))),
    closed: false,
    width: ROAD_WIDTH,
    walk: 0,
  };
  return [drive, aisle];
}

/** A straight concrete link from the main boulevard, over the bridge span, and into a legacy roundabout. */
function legacyMainLink(target: LegacyIslandKind): RoadSpec {
  const X = islandById(target);
  const a = toward(M0, X);
  const targetA = toward(X, M0);
  const [bx, bz] = polar(a, boulevardR(a));
  const ux = Math.cos((a * Math.PI) / 180);
  const uz = Math.sin((a * Math.PI) / 180);
  const [ox, oz] = rimToward(M0, X);
  const [ix, iz] = rimToward(X, M0);
  const [rcx, rcz] = legacyRoadRingCentre(target);
  const ringR = legacyRoadRingRadius(target);
  const ringStart: [number, number] = polar(targetA, ringR, rcx, rcz);
  const lerp = (t: number): [number, number] => [ix + (ringStart[0] - ix) * t, iz + (ringStart[1] - iz) * t];
  return {
    id: `link_${target}`,
    pts: [
      [bx, bz],
      polar(a, boulevardR(a) + 3),
      polar(a, boulevardR(a) + 6),
      [ox, oz],
      [ix, iz],
      lerp(0.45),
      ringStart,
    ],
    closed: false,
    width: ROAD_WIDTH,
    walk: ROAD_WALK,
    dashed: true,
  };
}

export const ROADS: RoadSpec[] = [
  // legacy islands: each has one smooth local roundabout and one direct concrete link to the main island
  ...LEGACY_ISLANDS.flatMap((id) => legacyIslandRoads(id)),
  ...LEGACY_ISLANDS.map((id) => legacyMainLink(id)),
  { id: 'ring', pts: Array.from({ length: 36 }, (_, k) => polar(k * 10, RING_R)), closed: true, width: RING_WIDTH, walk: RING_WALK, dashed: true },
  // the organic boulevard: one closed loop with direct links branching at right angles
  { id: 'boulevard', pts: boulevardArc(0, 354), closed: true, width: 3.0, walk: 1.0, dashed: true },
  // three avenues at uneven angles, each with its own bend (the church closes the view at 225°)
  avenue('avenueWest', 141),
  avenue('avenueEast', 316),
  // world v3 links to the mall, the tropical island and the eco reserve
  ...islandLink('mall', ISLAND_RING_R),
  ...islandLink('tropical', ISLAND_RING_R),
  ...islandLink('eco', ISLAND_RING_R),
  // the mall's access road and parking street (appended last so every earlier road keeps its index)
  ...mallRoads(),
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
const PUFF = hexToRgb8('#6A74AC');
const PUFF_TOP = hexToRgb8('#97A0D4');
/** Moonlit glow so far-below clouds read as soft vapour, not dark rocks (emissive rgb + strength/16). */
const PUFF_GLOW = [110, 120, 190, 1];
const PUFF_GLOW_TOP = [150, 160, 220, 2];

function cloudTri(b: MeshBuilder, a: V3, c1: V3, c2: V3, color: Rgb8, glow: readonly number[]): void {
  const ux = c1[0] - a[0], uy = c1[1] - a[1], uz = c1[2] - a[2];
  const vx = c2[0] - a[0], vy = c2[1] - a[1], vz = c2[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  const n = [nx, ny, nz];
  b.tri(b.vertex(a, n, color, MATERIAL.snow, glow), b.vertex(c1, n, color, MATERIAL.snow, glow), b.vertex(c2, n, color, MATERIAL.snow, glow));
}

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
  for (let i = 0; i < 240; i++) {
    const a = rnd() * Math.PI * 2;
    const rr = 10 + Math.sqrt(rnd()) * 260;
    const cx = Math.cos(a) * rr;
    const cz = Math.sin(a) * rr;
    const y = -36 - rnd() * 16;
    const n = 3 + Math.floor(rnd() * 5);
    const big = 1.2 + rnd() * 1.4;
    for (let k = 0; k < n; k++) dome(b, cx + (rnd() - 0.5) * 9 * big, y + rnd() * 0.6, cz + (rnd() - 0.5) * 5 * big, (2.2 + rnd() * 2.8) * big, (0.8 + rnd() * 1.0) * big, rnd);
  }
  return b.build();
}

function dome(b: MeshBuilder, x: number, y: number, z: number, r: number, h: number, rnd: () => number): void {
  const segs = 10;
  const ringR = [1, 0.86, 0.55, 0.22];
  const ringY = [0, 0.42, 0.8, 0.97];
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
      const g = ri === 0 ? PUFF_GLOW : PUFF_GLOW_TOP;
      cloudTri(b, pts[ri]![j]!, pts[ri + 1]![j1]!, pts[ri + 1]![j]!, c, g);
      cloudTri(b, pts[ri]![j]!, pts[ri]![j1]!, pts[ri + 1]![j1]!, c, g);
    }
  }
  const last = pts[pts.length - 1]!;
  for (let j = 0; j < segs; j++) cloudTri(b, last[j]!, last[(j + 1) % segs]!, top, PUFF_TOP, PUFF_GLOW_TOP);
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
/** Flat stepping stones (world positions x, y, z, radius), for gravel paths laid after the terrain. */
export function buildStones(stones: [number, number, number, number][], seed: number): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(seed);
  const cols = [hexToRgb8('#8C88A3'), hexToRgb8('#9792AB'), hexToRgb8('#7E7A92'), hexToRgb8('#A39DB0')];
  for (const [x, y, z, r] of stones) {
    const c = cols[Math.floor(rnd() * cols.length)]!;
    const n = 6;
    const a0 = rnd() * Math.PI;
    const ring = Array.from({ length: n }, (_, k) => {
      const a = a0 + (k / n) * Math.PI * 2;
      const rr = r * (0.85 + rnd() * 0.3);
      return [x + Math.cos(a) * rr, y + 0.02, z + Math.sin(a) * rr * 0.85];
    });
    const top = [x, y + 0.03, z];
    for (let k = 0; k < n; k++) b.flatTri(top, ring[(k + 1) % n]!, ring[k]!, c, MATERIAL.stone);
  }
  return b.build();
}

/** Picnic lawn: a cleared patch of winter grass with snow left in drifts towards a ragged edge (centred, y = 0). */
export function buildLawn(radius: number, seed: number): MeshData {
  const b = new MeshBuilder();
  const rnd = mulberry32(seed);
  const grass = [hexToRgb8('#6E8A5A'), hexToRgb8('#7A9663'), hexToRgb8('#647F52')];
  const snow = hexToRgb8('#DCE7F1');
  const rings = 9;
  const segs = 48;
  const pt = (ri: number, j: number): number[] => {
    const a = (j / segs) * Math.PI * 2;
    const edge = radius * (0.9 + 0.1 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 7));
    const r = (edge * ri) / rings;
    return [Math.cos(a) * r, 0, Math.sin(a) * r];
  };
  for (let ri = 0; ri < rings; ri++) {
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      // snow creeps in towards the rim
      const [mx, , mz] = pt(ri + 0.5, j + 0.5);
      const snowy = fbm(mx! * 0.55 + seed, mz! * 0.55, seed, 2) * 0.9 + (ri / rings) ** 2 * 0.75 + rnd() * 0.08 > 0.78;
      const c = snowy ? mix8(snow, grass[0]!, 0.15 + rnd() * 0.2) : grass[Math.floor(rnd() * 3)]!;
      if (ri === 0) b.flatTri([0, 0, 0], pt(1, j1), pt(1, j), c, MATERIAL.default);
      else {
        b.flatTri(pt(ri, j), pt(ri, j1), pt(ri + 1, j1), c, MATERIAL.default);
        b.flatTri(pt(ri, j), pt(ri + 1, j1), pt(ri + 1, j), c, MATERIAL.default);
      }
    }
  }
  return b.build();
}

/** A red-and-cream checked picnic blanket with a wicker basket (1.3 × 1.0). */
export function buildBlanket(): MeshData {
  const b = new MeshBuilder();
  const red = hexToRgb8('#B8323A');
  const cream = hexToRgb8('#F1E6CF');
  const n = 6;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x0 = -0.65 + (1.3 * i) / n;
      const x1 = -0.65 + (1.3 * (i + 1)) / n;
      const z0 = -0.5 + (1.0 * j) / n;
      const z1 = -0.5 + (1.0 * (j + 1)) / n;
      const c = (i + j) % 2 === 0 ? red : cream;
      b.flatTri([x0, 0, z0], [x1, 0, z1], [x1, 0, z0], c, MATERIAL.fabric);
      b.flatTri([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], c, MATERIAL.fabric);
    }
  }
  const wick = hexToRgb8('#A87A4A');
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    const q = (p: number[][]): void => {
      b.flatTri(p[0]!, p[1]!, p[2]!, wick, MATERIAL.wood);
      b.flatTri(p[0]!, p[2]!, p[3]!, wick, MATERIAL.wood);
    };
    q([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]);
    q([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]);
    q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    q([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    q([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]);
  };
  box(0.25, 0.0, 0.05, 0.55, 0.2, 0.3);
  return b.build();
}

function mix8(a: Rgb8, b: Rgb8, k: number): Rgb8 {
  return [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * k)) as unknown as Rgb8;
}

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
