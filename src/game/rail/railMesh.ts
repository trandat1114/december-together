import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../../engine/renderer/meshBuilder';
import { bulb, quad } from '../meshKit';
import { edgeRadiusOf } from '../terrain';
import { CROSSING_LAYOUT, LAMP_SPREAD, LAMP_Y } from './crossings';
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

const CABINET: Rgb8 = hexToRgb8('#D3CEC4');
const CABINET_DARK: Rgb8 = hexToRgb8('#8F8A84');
const LENS_OFF: Rgb8 = hexToRgb8('#4A1418');
const LINE: Rgb8 = hexToRgb8('#ECEFF4');

/**
 * A level crossing as built round each point where a road crosses the track. On each approach, on the right of the
 * traffic arriving there: a post with a white-and-red crossbuck and two red lamps (their lenses are dark here; the lit
 * lenses are separate entities that flash only while a train is coming, crossings.ts), the barrier drive cabinet just
 * before the post (the boom itself is a separate turning mesh, `buildBarrierArm`) and a painted stop line across the
 * approach lane. `crossings` are (x, z, road tangent x, z, road half + sidewalk, road half, road surface height).
 */
export function buildCrossingSigns(crossings: readonly (readonly [number, number, number, number, number, number?, number?])[]): MeshData {
  const b = new MeshBuilder();
  const L = CROSSING_LAYOUT;
  for (const [x, z, rx, rz, half, roadHalf, surfaceY] of crossings) {
    const nx = -rz;
    const nz = rx;
    const out = half + L.postOut;
    for (const s of [-1, 1]) {
      // on side s of the tracks, on the right of the traffic arriving there (towards -n·s)
      const at = (u: number, v: number): [number, number] => [x + rx * s * u - nx * s * v, z + rz * s * u - nz * s * v];
      const [px, pz] = at(L.postU, out);
      obox(b, px, pz, rx, rz, 0.05, 0.05, 0, 1.85, POST, POST, MATERIAL.metal);
      // crossbuck: two crossed boards facing the arriving traffic
      for (const tilt of [-1, 1]) {
        for (let k = -3; k <= 3; k += 1) {
          const u = k * 0.09;
          obox(b, px + nx * u, pz + nz * u, rx, rz, 0.02, 0.05, 1.55 + u * tilt, 1.6 + u * tilt, k % 2 === 0 ? WHITE : RED, k % 2 === 0 ? WHITE : RED, MATERIAL.metal);
        }
      }
      // the lamp board: a dark backing plate with two hooded lamps facing the arriving traffic
      const [bx, bz] = at(L.postU + 0.03, out);
      obox(b, bx, bz, rx, rz, 0.012, 0.3, LAMP_Y - 0.14, LAMP_Y + 0.14, POST, POST, MATERIAL.metal);
      for (const side of [-1, 1]) {
        const lx = px + nx * side * LAMP_SPREAD;
        const lz = pz + nz * side * LAMP_SPREAD;
        const fx = rx * s;
        const fz = rz * s;
        obox(b, lx + fx * 0.06, lz + fz * 0.06, rx, rz, 0.035, 0.075, LAMP_Y - 0.075, LAMP_Y + 0.075, POST, POST, MATERIAL.metal);
        obox(b, lx + fx * 0.1, lz + fz * 0.1, rx, rz, 0.006, 0.055, LAMP_Y - 0.055, LAMP_Y + 0.055, LENS_OFF, LENS_OFF, MATERIAL.glass);
        // the hood over the lens
        obox(b, lx + fx * 0.14, lz + fz * 0.14, rx, rz, 0.05, 0.075, LAMP_Y + 0.075, LAMP_Y + 0.09, POST, POST, MATERIAL.metal);
      }
      // the barrier drive: a cabinet on a dark plinth; the boom turns on its approach face
      const [cx, cz] = at(L.cabinetU, out);
      obox(b, cx, cz, rx, rz, 0.15, 0.17, 0, 0.08, CABINET_DARK, CABINET_DARK, MATERIAL.stone);
      obox(b, cx, cz, rx, rz, 0.13, 0.15, 0.08, L.pivotY + 0.1, CABINET, CABINET, MATERIAL.metal);
      obox(b, cx, cz, rx, rz, 0.14, 0.16, L.pivotY + 0.1, L.pivotY + 0.14, RED, RED, MATERIAL.metal);
      // the stop line across the approach lane, a hand's width inside the kerb and the centre line
      const lane = roadHalf ?? half - 1;
      const [sx, sz] = at(L.stopU, lane / 2);
      const y = (surfaceY ?? 0.03) + 0.005;
      obox(b, sx, sz, rx, rz, 0.07, lane / 2 - 0.1, y - 0.002, y, LINE, LINE, MATERIAL.snow);
    }
  }
  return b.build();
}

/**
 * A barrier boom in its local frame: the pivot at the origin, the boom along +x (down across the lane) to `length`,
 * a counterweight behind the pivot and a short axle along +z into the drive cabinet. Every vertex is material class 13,
 * so the vertex shader turns it about local z (crossings.ts sets the angle through the instance phase).
 */
export function buildBarrierArm(length: number = CROSSING_LAYOUT.armLength): MeshData {
  const b = new MeshBuilder();
  const S = MATERIAL.spinZ;
  // the boom: red and white bands, a little slimmer towards the tip
  const start = 0.09;
  const bands = Math.max(3, Math.round((length - start) / 0.36));
  const band = (length - start) / bands;
  for (let k = 0; k < bands; k += 1) {
    const x0 = start + k * band;
    const h = 0.045 * (1 - (0.25 * k) / bands);
    solid(b, x0, -h, -0.035, x0 + band, h, 0.035, k % 2 === 0 ? RED : WHITE, S);
  }
  // a dark tip cap, the hub and the axle into the drive cabinet
  solid(b, length, -0.035, -0.03, length + 0.03, 0.035, 0.03, POST, S);
  solid(b, -0.09, -0.09, -0.05, 0.09, 0.09, 0.05, POST, S);
  solid(b, -0.03, -0.03, 0.05, 0.03, 0.03, 0.12, STEEL, S);
  // the counterweight on a short stub behind the pivot
  solid(b, -0.48, -0.035, -0.03, -0.09, 0.035, 0.03, POST, S);
  solid(b, -0.53, -0.1, -0.045, -0.31, 0.1, 0.045, CABINET_DARK, S);
  return b.build();
}

/** A closed axis-aligned box (all six faces: a part that turns shows its underside). */
function solid(b: MeshBuilder, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Rgb8, cls: number): void {
  quad(b, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], color, cls, [0, 1, 0]);
  quad(b, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, cls, [0, -1, 0]);
  quad(b, [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], color, cls, [-1, 0, 0]);
  quad(b, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], color, cls, [1, 0, 0]);
  quad(b, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], color, cls, [0, 0, -1]);
  quad(b, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, cls, [0, 0, 1]);
}

/** A lit crossing lamp lens (a small red glowing gem at the origin, drawn only while it flashes). */
export function buildCrossingLamp(): MeshData {
  const b = new MeshBuilder();
  bulb(b, 0, 0, 0, 0.068, hexToRgb8('#FF3A2A'), 6, MATERIAL.default);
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
