import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../../engine/renderer/meshBuilder';
import { ISLANDS, ROADS, type IslandKind } from '../islands';
import { RoadNet } from '../roads';
import { RAIL_ROUTE, RAIL_ROUTE_INNER } from './railMesh';
import { beam, box, bulb, face, glow, obox, quad } from '../meshKit';
import { edgeRadiusOf } from '../terrain';

/**
 * The Island Line (owner: "stations on the satellite islands, a railway through them so people can travel fast"):
 * an elevated railway round the archipelago at LINE_Y. It runs over the inner rim of every satellite island (a
 * station beside the island's road link on each, except the little hamlet), crossing the road bridges on viaducts.
 * The main island keeps its own station on the town loop. Pure geometry here; the scene places it.
 */
export const LINE_Y = 4.2;
/** half width of the viaduct deck */
export const DECK_HALF = 1.15;
/** platform length (along the track) and the side the stairs go down */
export const PLATFORM_HALF = 6.0;
export const PLATFORM_W = 1.9;
/** platform top above the deck (train floor height) */
export const PLATFORM_TOP = 0.34;
const STAIR_RUN = 6.6;
const STAIR_W = 1.2;

export interface LineStation {
  id: string;
  island: IslandKind;
  name: string;
  /** distance along the line of the platform centre */
  s: number;
  x: number;
  z: number;
  /** unit axis along the platform (the station's local x; the platform side +n is its left normal) */
  tx: number;
  tz: number;
  /** unit normal from the track towards the platform (towards the island) */
  nx: number;
  nz: number;
  /** foot of the stairs (ground) and their top (platform level), world */
  foot: [number, number];
  top: [number, number];
}

const ARC = Math.PI / 180;
/** Gaussian smoothing of the radius function (degrees): no kinks where it bends from one island's rim to the next */
const SMOOTH_DEG = 3;

/** Polar control points (degrees, radius) of the line: one per station island, the main-island loop, passing points. */
function controls(): { deg: number; r: number; station?: IslandKind }[] {
  const out: { deg: number; r: number; station?: IslandKind }[] = [];
  for (const I of ISLANDS) {
    if (I.id === 'main') continue;
    const dist = Math.hypot(I.cx, I.cz);
    const deg = ((Math.atan2(I.cz, I.cx) / ARC) % 360 + 360) % 360;
    // the island's rim on the side facing the main island
    const inner = edgeRadiusOf(I.radius, I.seed, Math.atan2(-I.cz, -I.cx));
    const station = I.id !== 'hamlet';
    out.push({ deg, r: station ? dist - inner + 4.6 : dist - inner - 4.5, station: station ? I.id : undefined });
  }
  // the main-island interchange, on the camera side between the mall and the tropical island
  return out.sort((a, b) => a.deg - b.deg);
}

/** Periodic cubic Hermite through (deg, r) with finite-difference tangents. */
function radiusAt(cs: { deg: number; r: number }[], deg: number): number {
  const n = cs.length;
  const d = ((deg % 360) + 360) % 360;
  let i = n - 1;
  for (let k = 0; k < n; k += 1) if (cs[k]!.deg <= d) i = k;
  const p0 = cs[(i - 1 + n) % n]!;
  const p1 = cs[i]!;
  const p2 = cs[(i + 1) % n]!;
  const p3 = cs[(i + 2) % n]!;
  const span = (a: { deg: number }, b: { deg: number }): number => (((b.deg - a.deg) % 360) + 360) % 360 || 360;
  const h = span(p1, p2);
  const t = (((d - p1.deg) % 360) + 360) % 360 / h;
  const m1 = ((p2.r - p0.r) / (span(p0, p1) + h)) * h;
  const m2 = ((p3.r - p1.r) / (h + span(p2, p3))) * h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1.r + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2.r + (t3 - t2) * m2;
}

function build(): { points: [number, number][]; cum: number[]; length: number; stations: LineStation[] } {
  const cs = controls();
  // dense polar samples, then resampled to an even spacing along the line
  const N = 360 * 8;
  const raw = Array.from({ length: N }, (_, k) => radiusAt(cs, k / 8));
  const sigma = SMOOTH_DEG * 8;
  const reach = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: reach * 2 + 1 }, (_, k) => Math.exp(-(((k - reach) / sigma) ** 2) / 2));
  const ksum = kernel.reduce((a, b) => a + b, 0);
  const smooth = raw.map((_, k) => kernel.reduce((acc, w, j) => acc + w * raw[(k + j - reach + N) % N]!, 0) / ksum);
  const radiusSmooth = (deg: number): number => smooth[Math.round((((deg % 360) + 360) % 360) * 8) % N]!;
  const dense: [number, number][] = [];
  for (let k = 0; k < N; k += 1) {
    const deg = k / 8;
    const r = smooth[k]!;
    dense.push([Math.cos(deg * ARC) * r, Math.sin(deg * ARC) * r]);
  }
  const dcum = [0];
  for (let k = 1; k <= dense.length; k += 1) {
    const a = dense[k - 1]!;
    const b = dense[k % dense.length]!;
    dcum.push(dcum[k - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = dcum[dcum.length - 1]!;
  const step = 0.6;
  const count = Math.round(total / step);
  const points: [number, number][] = [];
  let j = 0;
  for (let k = 0; k < count; k += 1) {
    const s = (k / count) * total;
    while (dcum[j + 1]! < s) j += 1;
    const a = dense[j]!;
    const b = dense[(j + 1) % dense.length]!;
    const t = (s - dcum[j]!) / Math.max(1e-6, dcum[j + 1]! - dcum[j]!);
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  const cum = [0];
  for (let k = 1; k <= points.length; k += 1) {
    const a = points[k - 1]!;
    const b = points[k % points.length]!;
    cum.push(cum[k - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[cum.length - 1]!;
  // stations: beside the island's road link, slid along the line until the stairs and their landing stand on open
  // ground (no road, junction or ground track under them) inside the island
  const net = new RoadNet(ROADS);
  const nearTrack = (x: number, z: number): boolean =>
    [RAIL_ROUTE, RAIL_ROUTE_INNER].some((route) => route.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < 2.2 * 2.2));
  const stations: LineStation[] = [];
  for (const c of cs) {
    if (!c.station) continue;
    const I = ISLANDS.find((i) => i.id === c.station)!;
    const inside = (x: number, z: number): boolean => {
      const a = Math.atan2(z - I.cz, x - I.cx);
      return Math.hypot(x - I.cx, z - I.cz) < edgeRadiusOf(I.radius, I.seed, a) - 1.2;
    };
    let placed: LineStation | null = null;
    for (const along of [8, -8, 12, -12, 16, -16, 20, -20, 24, -24, 30, -30]) {
      const target = c.deg + (along / c.r) / ARC;
      const px = Math.cos(target * ARC) * radiusSmooth(target);
      const pz = Math.sin(target * ARC) * radiusSmooth(target);
      let best = 0;
      let bestD = Infinity;
      points.forEach(([x, z], k) => {
        const d = (x - px) ** 2 + (z - pz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      });
      const st = stationAt(points, cum, best, I, c.station);
      // the stairs and a 1.5 m landing beyond their foot
      let ok = true;
      for (let t = 0; ok && t <= 1.25; t += 0.08) {
        for (const w of [-0.8, 0, 0.8]) {
          const x = st.top[0] + (st.foot[0] - st.top[0]) * t + st.tx * w;
          const z = st.top[1] + (st.foot[1] - st.top[1]) * t + st.tz * w;
          if (net.paved(x, z, 0.5) || net.onJunctionAsphalt(x, z) || nearTrack(x, z) || (t > 0.5 && !inside(x, z))) ok = false;
        }
      }
      if (ok) {
        placed = st;
        break;
      }
      placed ??= st;
    }
    stations.push(placed!);
  }
  stations.sort((p, q) => p.s - q.s);
  return { points, cum, length, stations };
}

/** The station whose platform is centred on line sample `best`, facing the island `I`. */
function stationAt(points: [number, number][], cum: number[], best: number, I: (typeof ISLANDS)[number], island: IslandKind): LineStation {
  const a = points[(best - 2 + points.length) % points.length]!;
  const b = points[(best + 2) % points.length]!;
  const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const tx = (b[0] - a[0]) / tl;
  const tz = (b[1] - a[1]) / tl;
  const [x, z] = points[best]!;
  // the platform faces the island's centre (for the main island, its middle); the station's local x axis is then
  // chosen so that +z (the platform side) is its left normal, matching buildLineStation
  let nx = -tz;
  let nz = tx;
  if (nx * (I.cx - x) + nz * (I.cz - z) < 0) {
    nx = -nx;
    nz = -nz;
  }
  const ux = nz;
  const uz = -nx;
  const edge = DECK_HALF + PLATFORM_W;
  const top: [number, number] = [x + nx * (edge - 0.2) + ux * (PLATFORM_HALF - 0.8), z + nz * (edge - 0.2) + uz * (PLATFORM_HALF - 0.8)];
  const foot: [number, number] = [top[0] + nx * STAIR_RUN, top[1] + nz * STAIR_RUN];
  return { id: `line-${island}`, island, name: I.name, s: cum[best]!, x, z, tx: ux, tz: uz, nx, nz, foot, top };
}

export const ISLAND_LINE = build();

const CELL = 4;
const grid = new Map<number, number[]>();
ISLAND_LINE.points.forEach(([x, z], k) => {
  const key = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
  const list = grid.get(key);
  if (list) list.push(k);
  else grid.set(key, [k]);
});

/** The line passes within `r` (≤ 4 m) of the point (horizontal distance to its sampled centre line). */
export function nearIslandLine(x: number, z: number, r: number): boolean {
  const P = ISLAND_LINE.points;
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  for (let i = cx - 1; i <= cx + 1; i += 1) {
    for (let j = cz - 1; j <= cz + 1; j += 1) {
      for (const k of grid.get(i * 4096 + j) ?? []) if ((P[k]![0] - x) ** 2 + (P[k]![1] - z) ** 2 < r * r) return true;
    }
  }
  return false;
}

/** Inside a station's platform, stair or landing footprint (with a margin). */
export function inLineStation(x: number, z: number, margin = 0): boolean {
  for (const st of ISLAND_LINE.stations) {
    const dx = x - st.x;
    const dz = z - st.z;
    const u = dx * st.tx + dz * st.tz;
    const v = dx * st.nx + dz * st.nz;
    if (Math.abs(u) <= PLATFORM_HALF + margin && v >= -DECK_HALF - margin && v <= DECK_HALF + PLATFORM_W + margin) return true;
    // the stairs
    const sx = x - st.top[0];
    const sz = z - st.top[1];
    const su = sx * st.tx + sz * st.tz;
    const sv = sx * st.nx + sz * st.nz;
    if (Math.abs(su) <= STAIR_W / 2 + 0.3 + margin && sv >= -0.2 - margin && sv <= STAIR_RUN + margin) return true;
  }
  return false;
}

const STONE: Rgb8[] = [hexToRgb8('#A29CB0'), hexToRgb8('#948EA6'), hexToRgb8('#ABA5B8')];
const STONE_DARK = hexToRgb8('#6F6984');
const SNOW = hexToRgb8('#E4ECF4');
const STEEL = hexToRgb8('#4E5266');
const ROOF = hexToRgb8('#2F5E4E');
const ROOF_TRIM = hexToRgb8('#BA9459');
const PLATFORM = hexToRgb8('#C4C0CE');
const EDGE = hexToRgb8('#E2C25A');
const WOOD = hexToRgb8('#98765B');
const CANDLE = hexToRgb8('#FFE1A2');
const SIGN = hexToRgb8('#23453D');

/**
 * The viaduct: a deck slab with snowy kerbs along the whole line, slender piers down to the ground on the islands and
 * tall tapering piers that vanish into the clouds over the void (skipped on roads, bridges and the ground tracks).
 * `ground(x, z)` gives the ground height, or null over the void; `clear(x, z)` says a pier may stand there.
 */
export function buildViaduct(ground: (x: number, z: number) => number | null, clear: (x: number, z: number) => boolean): { mesh: MeshData; piers: [number, number][] } {
  const b = new MeshBuilder();
  const P = ISLAND_LINE.points;
  const n = P.length;
  for (let i = 0; i < n; i += 1) {
    const a = P[i]!;
    const c = P[(i + 1) % n]!;
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const mx = (a[0] + c[0]) / 2;
    const mz = (a[1] + c[1]) / 2;
    obox(b, mx, mz, tx, tz, len / 2 + 0.03, DECK_HALF, LINE_Y - 0.5, LINE_Y, STONE[i % 3]!, STONE[(i + 1) % 3]!, MATERIAL.stone);
    // kerbs with a line of snow
    for (const side of [-1, 1]) {
      const ox = -tz * side * (DECK_HALF - 0.09);
      const oz = tx * side * (DECK_HALF - 0.09);
      obox(b, mx + ox, mz + oz, tx, tz, len / 2 + 0.03, 0.09, LINE_Y, LINE_Y + 0.22, STONE_DARK, STONE_DARK, MATERIAL.stone);
      obox(b, mx + ox, mz + oz, tx, tz, len / 2 + 0.03, 0.1, LINE_Y + 0.22, LINE_Y + 0.27, SNOW, SNOW, MATERIAL.snow);
    }
  }
  // piers: every 5 m over an island, every 9 m over the void
  const piers: [number, number][] = [];
  let since = 0;
  for (let i = 0; i < n; i += 1) {
    const [x, z] = P[i]!;
    const g = ground(x, z);
    since += 0.6;
    if (since < (g === null ? 9 : 5)) continue;
    if (!clear(x, z)) continue;
    since = 0;
    const a = P[(i + 1) % n]!;
    const l = Math.hypot(a[0] - x, a[1] - z) || 1;
    const tx = (a[0] - x) / l;
    const tz = (a[1] - z) / l;
    if (g !== null) {
      piers.push([x, z]);
      obox(b, x, z, tx, tz, 0.32, 0.42, g - 0.1, LINE_Y - 0.5, STONE[1]!, STONE[0]!, MATERIAL.stone);
      obox(b, x, z, tx, tz, 0.4, 0.75, LINE_Y - 0.75, LINE_Y - 0.5, STONE[2]!, STONE_DARK, MATERIAL.stone);
    } else {
      // tall pier tapering down into the cloud sea, with a corbel under the deck
      const segs = 5;
      for (let k = 0; k < segs; k += 1) {
        const y0 = LINE_Y - 0.5 - (k + 1) * 7;
        const y1 = LINE_Y - 0.5 - k * 7;
        const w = 0.5 - k * 0.07;
        obox(b, x, z, tx, tz, w * 0.8, w, y0, y1, STONE[k % 3]!, STONE_DARK, MATERIAL.stone);
      }
      obox(b, x, z, tx, tz, 0.5, 0.95, LINE_Y - 1.0, LINE_Y - 0.5, STONE[2]!, STONE_DARK, MATERIAL.stone);
    }
  }
  return { mesh: b.build(), piers };
}

/**
 * One station, in local coordinates (x along the track, +z towards the platform, y up from the deck top): the
 * platform with its yellow edge, a canopy on posts with a snowy green roof and warm lamps, benches, a name board, and
 * the stairs down to the ground with railings (they leave the platform's far end at local x = PLATFORM_HALF - 0.8).
 */
export function buildLineStation(groundDrop: number): MeshData {
  const b = new MeshBuilder();
  const z0 = DECK_HALF;
  const z1 = DECK_HALF + PLATFORM_W;
  const top = PLATFORM_TOP;
  obox(b, 0, (z0 + z1) / 2, 1, 0, PLATFORM_HALF, PLATFORM_W / 2, -0.5, top, PLATFORM, STONE[0]!, MATERIAL.stone);
  obox(b, 0, z0 + 0.1, 1, 0, PLATFORM_HALF, 0.1, top, top + 0.012, EDGE, EDGE, MATERIAL.stone);
  // supporting corbels under the platform
  for (const x of [-PLATFORM_HALF + 0.6, 0, PLATFORM_HALF - 0.6]) obox(b, x, (z0 + z1) / 2, 1, 0, 0.25, PLATFORM_W / 2 - 0.1, -1.2, -0.5, STONE[1]!, STONE_DARK, MATERIAL.stone);
  // canopy
  const roofY = top + 2.25;
  for (const x of [-PLATFORM_HALF + 0.8, -1.6, 1.6, PLATFORM_HALF - 1.6]) beam(b, [x, top, z1 - 0.35], [x, roofY, z1 - 0.35], 0.06, STEEL, MATERIAL.metal, 4);
  const eaveF = z0 + 0.1;
  const eaveB = z1 + 0.25;
  quad(b, [-PLATFORM_HALF + 0.3, roofY, eaveB], [PLATFORM_HALF - 0.3, roofY, eaveB], [PLATFORM_HALF - 0.3, roofY + 0.45, (eaveF + eaveB) / 2], [-PLATFORM_HALF + 0.3, roofY + 0.45, (eaveF + eaveB) / 2], ROOF, MATERIAL.wood, [0, 1, 1]);
  quad(b, [-PLATFORM_HALF + 0.3, roofY, eaveF], [PLATFORM_HALF - 0.3, roofY, eaveF], [PLATFORM_HALF - 0.3, roofY + 0.45, (eaveF + eaveB) / 2], [-PLATFORM_HALF + 0.3, roofY + 0.45, (eaveF + eaveB) / 2], SNOW, MATERIAL.snow, [0, 1, -1]);
  obox(b, 0, eaveF, 1, 0, PLATFORM_HALF - 0.3, 0.05, roofY - 0.12, roofY, ROOF_TRIM, ROOF_TRIM, MATERIAL.wood);
  // warm lamps under the canopy and a garland of bulbs along its front
  for (let k = 0; k < 4; k += 1) bulb(b, -PLATFORM_HALF + 1.4 + k * ((2 * PLATFORM_HALF - 2.8) / 3), roofY - 0.25, (z0 + z1) / 2, 0.13, CANDLE, 6, MATERIAL.glass);
  for (let k = 0; k < 18; k += 1) bulb(b, -PLATFORM_HALF + 0.5 + k * ((2 * PLATFORM_HALF - 1) / 17), roofY - 0.18, eaveF - 0.02, 0.05, k % 3 === 0 ? hexToRgb8('#FF8070') : CANDLE, 4);
  // benches and the name board
  for (const x of [-2.6, 0.2]) {
    obox(b, x, z1 - 0.45, 1, 0, 0.7, 0.18, top + 0.38, top + 0.44, WOOD, WOOD, MATERIAL.wood);
    obox(b, x, z1 - 0.3, 1, 0, 0.7, 0.04, top + 0.44, top + 0.8, WOOD, WOOD, MATERIAL.wood);
    for (const sx of [-0.6, 0.6]) obox(b, x + sx, z1 - 0.45, 1, 0, 0.04, 0.15, top, top + 0.38, STEEL, STEEL, MATERIAL.metal);
  }
  beam(b, [-PLATFORM_HALF + 0.4, top, z1 - 0.2], [-PLATFORM_HALF + 0.4, top + 1.7, z1 - 0.2], 0.04, STEEL, MATERIAL.metal, 4);
  obox(b, -PLATFORM_HALF + 0.4, z1 - 0.2, 0, 1, 0.04, 0.55, top + 1.2, top + 1.65, SIGN, SIGN, MATERIAL.wood);
  quad(b, [-PLATFORM_HALF + 0.45, top + 1.3, z1 - 0.6], [-PLATFORM_HALF + 0.45, top + 1.3, z1 + 0.2], [-PLATFORM_HALF + 0.45, top + 1.55, z1 + 0.2], [-PLATFORM_HALF + 0.45, top + 1.55, z1 - 0.6], CANDLE, MATERIAL.glass, [1, 0, 0], glow(CANDLE, 1.6));
  // railing along the back of the platform
  beam(b, [-PLATFORM_HALF, top + 0.9, z1 - 0.05], [PLATFORM_HALF - 1.5, top + 0.9, z1 - 0.05], 0.03, STEEL, MATERIAL.metal, 4);
  for (let x = -PLATFORM_HALF; x < PLATFORM_HALF - 1.4; x += 1.1) beam(b, [x, top, z1 - 0.05], [x, top + 0.9, z1 - 0.05], 0.02, STEEL, MATERIAL.metal, 3);
  // stairs: from the platform back edge at the far end down and away from the track to the ground
  const sx = PLATFORM_HALF - 0.8;
  const steps = 14;
  const fall = top + LINE_Y - groundDrop;
  for (let k = 0; k < steps; k += 1) {
    const zA = z1 - 0.2 + (k / steps) * STAIR_RUN;
    const zB = z1 - 0.2 + ((k + 1) / steps) * STAIR_RUN;
    const y = top - ((k + 1) / steps) * fall;
    box(b, sx - STAIR_W / 2, y - 0.12, zA, sx + STAIR_W / 2, y + 0.05, zB, STONE[k % 3]!, MATERIAL.stone, undefined, k % 4 === 0 ? SNOW : STONE[(k + 1) % 3]!);
  }
  // stair stringers, railings and a lamp at the foot
  for (const side of [-1, 1]) {
    const x = sx + side * (STAIR_W / 2 + 0.05);
    face(b, [x, top, z1 - 0.2], [x, top - fall, z1 - 0.2 + STAIR_RUN], [x, top - fall - 0.25, z1 - 0.2 + STAIR_RUN], STONE_DARK, MATERIAL.stone, [side, 0, 0]);
    face(b, [x, top, z1 - 0.2], [x, top - fall - 0.25, z1 - 0.2 + STAIR_RUN], [x, top - 0.25, z1 - 0.2], STONE_DARK, MATERIAL.stone, [side, 0, 0]);
    beam(b, [x, top + 0.9, z1 - 0.2], [x, top - fall + 0.9, z1 - 0.2 + STAIR_RUN], 0.03, STEEL, MATERIAL.metal, 4);
    for (let k = 0; k <= 4; k += 1) {
      const t = k / 4;
      beam(b, [x, top - fall * t, z1 - 0.2 + STAIR_RUN * t], [x, top - fall * t + 0.9, z1 - 0.2 + STAIR_RUN * t], 0.02, STEEL, MATERIAL.metal, 3);
    }
  }
  const lx = sx + STAIR_W / 2 + 0.45;
  const lz = z1 - 0.2 + STAIR_RUN + 0.2;
  beam(b, [lx, top - fall, lz], [lx, top - fall + 2.2, lz], 0.05, STEEL, MATERIAL.metal, 4);
  bulb(b, lx, top - fall + 2.3, lz, 0.14, CANDLE, 6, MATERIAL.glass);
  return b.build();
}

