import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../../engine/renderer/meshBuilder';
import { edgeRadiusOf } from '../terrain';
import { RAIL_TOP } from './rail';

/**
 * The town railway (DT-21). A double-track loop that runs close to the main island's rim, well outside the houses round
 * the square (the first pass ran through them). The track follows the island's lobed outline, smoothed, about 8.5 m in
 * from the edge, so the roads that leave the town radially cross it at right angles (level crossings).
 */
const SAMPLES = 144;
const INSET = 8.5;

function smoothRadii(r: number[], passes: number): number[] {
  let cur = r;
  for (let p = 0; p < passes; p += 1) {
    cur = cur.map((v, i) => (cur[(i - 1 + cur.length) % cur.length]! + 2 * v + cur[(i + 1) % cur.length]!) / 4);
  }
  return cur;
}

const radii = smoothRadii(
  Array.from({ length: SAMPLES }, (_, i) => edgeRadiusOf(68, 1225, (i / SAMPLES) * Math.PI * 2) - INSET),
  6,
);

/** Outer track (trains run anticlockwise on it). */
export const RAIL_ROUTE: readonly [number, number][] = radii.map((r, i) => {
  const a = (i / SAMPLES) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

/** Parallel inner track, 2.2 m in (trains run on it in the other sense); each train keeps its own track. */
export const RAIL_ROUTE_INNER: readonly [number, number][] = radii.map((r, i) => {
  const a = (i / SAMPLES) * Math.PI * 2;
  return [Math.cos(a) * (r - 2.2), Math.sin(a) * (r - 2.2)];
});

/** The main station: on the inner side of the tracks at the back-left of the town (205°), facing the platforms. */
const STATION_DEG = 205;
export const RAIL_STATION = (() => {
  const i = Math.round((STATION_DEG / 360) * SAMPLES) % SAMPLES;
  // the platform runs along the inner track's real tangent (the rim is lobed, so it is not the circle's tangent)
  const p = RAIL_ROUTE_INNER[i]!;
  const a0 = RAIL_ROUTE_INNER[(i - 2 + SAMPLES) % SAMPLES]!;
  const a1 = RAIL_ROUTE_INNER[(i + 2) % SAMPLES]!;
  const tl = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1;
  const tx = (a1[0] - a0[0]) / tl;
  const tz = (a1[1] - a0[1]) / tl;
  // inward normal (towards the town centre)
  let nx = -tz;
  let nz = tx;
  if (nx * -p[0] + nz * -p[1] < 0) {
    nx = -nx;
    nz = -nz;
  }
  const off = 3.4;
  // local +z points into the town (the building), local -z faces the tracks; local x runs along them
  return { x: p[0] + nx * off, z: p[1] + nz * off, rot: Math.atan2(nx, nz), index: i };
})();

function distanceTo(route: readonly [number, number][], index: number): number {
  let d = 0;
  for (let i = 0; i < index; i += 1) d += Math.hypot(route[i + 1]![0] - route[i]![0], route[i + 1]![1] - route[i]![1]);
  return d;
}
export const RAIL_STATION_DISTANCE = distanceTo(RAIL_ROUTE, RAIL_STATION.index);
export const RAIL_STATION_DISTANCE_INNER = distanceTo(RAIL_ROUTE_INNER, RAIL_STATION.index);

const BALLAST: Rgb8 = hexToRgb8('#6E6A78');
const BALLAST_EDGE: Rgb8 = hexToRgb8('#8C8896');
const STEEL: Rgb8 = hexToRgb8('#A7A9B5');
const SLEEPER: Rgb8 = hexToRgb8('#6D5147');
const PLATFORM: Rgb8 = hexToRgb8('#B8B6C4');
const PLATFORM_EDGE: Rgb8 = hexToRgb8('#E2C25A');
const ROOF: Rgb8 = hexToRgb8('#8E2430');
const WOOD: Rgb8 = hexToRgb8('#D6B17E');
const WALL: Rgb8 = hexToRgb8('#C7A27A');
const SNOW: Rgb8 = hexToRgb8('#E4ECF4');
const WHITE: Rgb8 = hexToRgb8('#F4F0EA');
const RED: Rgb8 = hexToRgb8('#C8323C');
const POST: Rgb8 = hexToRgb8('#3A3446');

function upTri(b: MeshBuilder, p0: number[], p1: number[], p2: number[], color: Rgb8, cls: number): void {
  const ny = (p1[2]! - p0[2]!) * (p2[0]! - p0[0]!) - (p1[0]! - p0[0]!) * (p2[2]! - p0[2]!);
  if (ny >= 0) b.flatTri(p0, p1, p2, color, cls);
  else b.flatTri(p0, p2, p1, color, cls);
}

/** An oriented box: centre (x, z), along (tx, tz) with half length hl and half width hw, from y0 to y1. */
function obox(b: MeshBuilder, x: number, z: number, tx: number, tz: number, hl: number, hw: number, y0: number, y1: number, top: Rgb8, side: Rgb8, cls: number): void {
  const nx = -tz;
  const nz = tx;
  const c = (u: number, v: number, y: number): number[] => [x + tx * u + nx * v, y, z + tz * u + nz * v];
  const corners: [number, number][] = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
  upTri(b, c(-hl, -hw, y1), c(hl, -hw, y1), c(hl, hw, y1), top, cls);
  upTri(b, c(-hl, -hw, y1), c(hl, hw, y1), c(-hl, hw, y1), top, cls);
  for (let k = 0; k < 4; k += 1) {
    const [u0, v0] = corners[k]!;
    const [u1, v1] = corners[(k + 1) % 4]!;
    const p0 = c(u0, v0, y0);
    const p1 = c(u1, v1, y0);
    const p2 = c(u1, v1, y1);
    const p3 = c(u0, v0, y1);
    // outward normal: from the box centre towards the edge midpoint
    const mx = (p0[0]! + p1[0]!) / 2 - x;
    const mz = (p0[2]! + p1[2]!) / 2 - z;
    const ex = p1[0]! - p0[0]!;
    const ez = p1[2]! - p0[2]!;
    const out = ez * mx - ex * mz < 0;
    if (out) {
      b.flatTri(p0, p1, p2, side, cls);
      b.flatTri(p0, p2, p3, side, cls);
    } else {
      b.flatTri(p0, p2, p1, side, cls);
      b.flatTri(p0, p3, p2, side, cls);
    }
  }
}

/**
 * A track along a closed or open polyline: a ballast bed, sleepers across it every 0.6 m and two steel rails on top.
 * Where the track crosses a road (`onRoad`) the bed and sleepers are left out and the rails sit flush in the asphalt.
 */
export function buildRailTrack(points: readonly [number, number][], closed = true, onRoad: (x: number, z: number) => boolean = () => false): MeshData {
  const b = new MeshBuilder();
  const n = points.length;
  const segs = closed ? n : n - 1;
  const gauge = 0.52;
  for (let i = 0; i < segs; i += 1) {
    const a = points[i]!;
    const c = points[(i + 1) % n]!;
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    const mx = (a[0] + c[0]) / 2;
    const mz = (a[1] + c[1]) / 2;
    const road = onRoad(mx, mz) || onRoad(a[0], a[1]) || onRoad(c[0], c[1]);
    if (!road) {
      // ballast bed with sloped shoulders
      obox(b, mx, mz, tx, tz, len / 2 + 0.02, 0.95, -0.05, RAIL_TOP - 0.1, BALLAST, BALLAST_EDGE, MATERIAL.stone);
      const count = Math.max(1, Math.round(len / 0.6));
      for (let k = 0; k < count; k += 1) {
        const t = (k + 0.5) / count;
        obox(b, a[0] + dx * t, a[1] + dz * t, -tz, tx, 0.78, 0.09, RAIL_TOP - 0.1, RAIL_TOP - 0.04, SLEEPER, SLEEPER, MATERIAL.wood);
      }
    }
    const y0 = road ? 0.035 : RAIL_TOP - 0.04;
    const y1 = road ? 0.07 : RAIL_TOP;
    for (const side of [-gauge, gauge]) {
      obox(b, mx - tz * side, mz + tx * side, tx, tz, len / 2 + 0.01, 0.035, y0, y1, STEEL, STEEL, MATERIAL.metal);
    }
  }
  return b.build();
}

/**
 * The main station: a long platform on the town side of the tracks with a yellow safety edge, a canopy on posts with
 * a garland of bulbs, a timber station house with a red roof and lit windows, and a clock. Local -z faces the tracks.
 */
export function buildRailStation(): MeshData {
  const b = new MeshBuilder();
  const z0 = -2.2;
  obox(b, 0, 0, 1, 0, 7.5, 2.2, 0, 0.32, PLATFORM, PLATFORM, MATERIAL.stone);
  obox(b, 0, z0 + 0.12, 1, 0, 7.5, 0.12, 0.32, 0.335, PLATFORM_EDGE, PLATFORM_EDGE, MATERIAL.stone);
  // canopy on posts
  for (const x of [-6, -3, 0, 3, 6]) obox(b, x, -0.9, 1, 0, 0.07, 0.07, 0.32, 2.3, POST, POST, MATERIAL.metal);
  obox(b, 0, -0.6, 1, 0, 6.8, 1.1, 2.3, 2.42, ROOF, ROOF, MATERIAL.wood);
  obox(b, 0, -0.6, 1, 0, 6.6, 0.95, 2.42, 2.5, SNOW, SNOW, MATERIAL.snow);
  const glow = hexToRgb8('#FFD27A');
  for (let k = 0; k < 24; k += 1) {
    const x = -6.6 + k * 0.575;
    const p = [x, 2.2, -1.72];
    b.vertex(p, [0, 1, 0], glow, 11, [255, 210, 122, 64]);
    b.vertex([x + 0.05, 2.16, -1.72], [0, 1, 0], glow, 11, [255, 210, 122, 64]);
    b.vertex([x, 2.12, -1.68], [0, 1, 0], glow, 11, [255, 210, 122, 64]);
    const v = b.vertexCount;
    b.tri(v - 3, v - 2, v - 1);
  }
  // the station house behind the platform
  obox(b, 0, 1.4, 1, 0, 3.2, 1.0, 0.32, 1.9, WALL, WALL, MATERIAL.wood);
  obox(b, 0, 1.4, 1, 0, 3.5, 1.25, 1.9, 2.05, ROOF, ROOF, MATERIAL.wood);
  obox(b, 0, 1.4, 1, 0, 3.3, 1.1, 2.05, 2.14, SNOW, SNOW, MATERIAL.snow);
  const win = hexToRgb8('#FFD9A0');
  for (const x of [-2.2, -0.9, 0.9, 2.2]) {
    const y0 = 0.95;
    const y1 = 1.55;
    const zf = 0.38;
    const p = (u: number, y: number): number[] => [x + u, y, zf];
    const e = [255, 200, 130, 40];
    const i0 = b.vertex(p(-0.32, y0), [0, 0, -1], win, MATERIAL.glass, e);
    const i1 = b.vertex(p(0.32, y0), [0, 0, -1], win, MATERIAL.glass, e);
    const i2 = b.vertex(p(0.32, y1), [0, 0, -1], win, MATERIAL.glass, e);
    const i3 = b.vertex(p(-0.32, y1), [0, 0, -1], win, MATERIAL.glass, e);
    b.tri(i0, i2, i1);
    b.tri(i0, i3, i2);
  }
  obox(b, 0, 0.39, 1, 0, 0.45, 0.02, 0.32, 1.25, hexToRgb8('#8E2430'), hexToRgb8('#8E2430'), MATERIAL.wood);
  // clock on a post at the platform middle
  obox(b, 0, -1.4, 1, 0, 0.05, 0.05, 0.32, 2.0, POST, POST, MATERIAL.metal);
  obox(b, 0, -1.4, 1, 0, 0.25, 0.06, 2.0, 2.5, WHITE, POST, MATERIAL.metal);
  // benches on the platform
  for (const x of [-4.5, 4.5]) obox(b, x, 0.2, 1, 0, 0.7, 0.2, 0.32, 0.72, WOOD, WOOD, MATERIAL.wood);
  return b.build();
}

/**
 * Level-crossing signs at each point where a road crosses the track: on each approach, a post on the driver's right
 * with a white-and-red crossbuck and two red lamps. `crossings` are (x, z, road tangent x, road tangent z, road half-width).
 */
export function buildCrossingSigns(crossings: readonly [number, number, number, number, number][]): MeshData {
  const b = new MeshBuilder();
  for (const [x, z, rx, rz, half] of crossings) {
    const nx = -rz;
    const nz = rx;
    for (const s of [-1, 1]) {
      // before the tracks on each approach, on the right of the traffic arriving there
      const px = x + rx * s * 3.0 - nx * s * (half + 0.55);
      const pz = z + rz * s * 3.0 - nz * s * (half + 0.55);
      obox(b, px, pz, rx, rz, 0.05, 0.05, 0, 1.85, POST, POST, MATERIAL.metal);
      // crossbuck: two crossed boards facing the arriving traffic
      for (const tilt of [-1, 1]) {
        for (let k = -3; k <= 3; k += 1) {
          const u = k * 0.09;
          obox(b, px + nx * u, pz + nz * u, rx, rz, 0.02, 0.05, 1.55 + u * tilt, 1.6 + u * tilt, k % 2 === 0 ? WHITE : RED, k % 2 === 0 ? WHITE : RED, MATERIAL.metal);
        }
      }
      // two red lamps that blink (bulb class twinkles)
      for (const u of [-0.16, 0.16]) {
        const lx = px + nx * u - rx * s * 0.06;
        const lz = pz + nz * u - rz * s * 0.06;
        obox(b, lx, lz, rx, rz, 0.05, 0.07, 1.22, 1.36, POST, POST, MATERIAL.metal);
        const i0 = b.vertex([lx - nx * 0.05, 1.24, lz - nz * 0.05], [-rx * s, 0, -rz * s], RED, 11, [255, 40, 30, 90]);
        const i1 = b.vertex([lx + nx * 0.05, 1.24, lz + nz * 0.05], [-rx * s, 0, -rz * s], RED, 11, [255, 40, 30, 90]);
        const i2 = b.vertex([lx, 1.34, lz], [-rx * s, 0, -rz * s], RED, 11, [255, 40, 30, 90]);
        b.tri(i0, i1, i2);
        b.tri(i0, i2, i1);
      }
    }
  }
  return b.build();
}

/** Fallback single-car body (used only when the Blender trains are missing). */
export function buildTrainMesh(): MeshData {
  const b = new MeshBuilder();
  const red = hexToRgb8('#B84349');
  const dark = hexToRgb8('#633D4D');
  obox(b, 0, 0, 0, 1, 1.45, 0.68, 0.28, 1.0, red, dark, MATERIAL.metal);
  return b.build();
}
