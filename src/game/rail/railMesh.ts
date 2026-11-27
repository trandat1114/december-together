import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../../engine/renderer/meshBuilder';

export const RAIL_ROUTE: readonly [number, number][] = Array.from({ length: 48 }, (_, i) => {
  const a = (i / 48) * Math.PI * 2;
  const r = 27 + 1.6 * Math.sin(a * 3 + 0.4);
  return [Math.cos(a) * r, Math.sin(a) * r];
});

function offsetRoute(route: readonly (readonly [number, number])[], offset: number): readonly [number, number][] {
  return route.map((point, i) => {
    const prev = route[(i + route.length - 1) % route.length]!;
    const next = route[(i + 1) % route.length]!;
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const length = Math.hypot(dx, dz) || 1;
    return [point[0] - (dz / length) * offset, point[1] + (dx / length) * offset];
  });
}

/** Parallel return track; trains stay on separate blocks but share the station. */
export const RAIL_ROUTE_INNER = offsetRoute(RAIL_ROUTE, 1.8);

export const RAIL_STATION = { x: 0, z: -27, rot: 0 } as const;
export const RAIL_STATION_DISTANCE = (() => {
  let best = Number.POSITIVE_INFINITY;
  let bestIndex = 0;
  for (let i = 0; i < RAIL_ROUTE.length; i += 1) {
    const a = RAIL_ROUTE[i]!;
    const d = Math.hypot(a[0] - RAIL_STATION.x, a[1] - RAIL_STATION.z);
    if (d < best) {
      best = d;
      bestIndex = i;
    }
  }
  let distance = 0;
  for (let i = 0; i < bestIndex; i += 1) distance += Math.hypot(RAIL_ROUTE[i + 1]![0] - RAIL_ROUTE[i]![0], RAIL_ROUTE[i + 1]![1] - RAIL_ROUTE[i]![1]);
  return distance;
})();

const RAIL = hexToRgb8('#5D5969');
const STEEL = hexToRgb8('#A7A9B5');
const SLEEPER = hexToRgb8('#6D5147');
const PLATFORM = hexToRgb8('#B8B6C4');
const ROOF = hexToRgb8('#7B5360');

function quad(b: MeshBuilder, a: readonly number[], c: readonly number[], d: readonly number[], e: readonly number[], color: readonly [number, number, number], cls: number): void {
  b.flatTri(a, c, d, color, cls);
  b.flatTri(a, d, e, color, cls);
}

function box(b: MeshBuilder, x: number, z: number, sx: number, sz: number, y0: number, y1: number, top: readonly [number, number, number], side: readonly [number, number, number], cls: number = MATERIAL.stone): void {
  const a = [x - sx, y0, z - sz];
  const c = [x + sx, y0, z - sz];
  const d = [x + sx, y0, z + sz];
  const e = [x - sx, y0, z + sz];
  const A = [x - sx, y1, z - sz];
  const C = [x + sx, y1, z - sz];
  const D = [x + sx, y1, z + sz];
  const E = [x - sx, y1, z + sz];
  quad(b, A, C, D, E, top, cls);
  quad(b, a, e, d, c, side, cls);
  quad(b, a, c, C, A, side, cls);
  quad(b, c, d, D, C, side, cls);
  quad(b, d, e, E, D, side, cls);
  quad(b, e, a, A, E, side, cls);
}

/** Low-poly double rail, sleepers and a snow-dusted platform for the station. */
export function buildRailTrack(points: readonly [number, number][], y = 0.16): MeshData {
  const b = new MeshBuilder();
  const n = points.length;
  const step = 1.2;
  for (let i = 0; i < n; i += 1) {
    const a = points[i]!;
    const c = points[(i + 1) % n]!;
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const length = Math.hypot(dx, dz) || 1;
    const tx = dx / length;
    const tz = dz / length;
    const nx = -tz;
    const nz = tx;
    quad(b, [a[0] + nx * 0.9, y - 0.03, a[1] + nz * 0.9], [c[0] + nx * 0.9, y - 0.03, c[1] + nz * 0.9], [c[0] - nx * 0.9, y - 0.03, c[1] - nz * 0.9], [a[0] - nx * 0.9, y - 0.03, a[1] - nz * 0.9], RAIL, MATERIAL.stone);
    const intervals = Math.max(1, Math.floor(length / step));
    for (let k = 0; k < intervals; k += 1) {
      const t = (k + 0.5) / intervals;
      const x = a[0] + dx * t;
      const z = a[1] + dz * t;
      box(b, x, z, nx * 1.02 + 0.07, nz * 1.02 + 0.07, y - 0.04, y + 0.02, SLEEPER, SLEEPER, MATERIAL.wood);
    }
    for (const side of [-0.52, 0.52]) {
      const x0 = a[0] + nx * side;
      const z0 = a[1] + nz * side;
      const x1 = c[0] + nx * side;
      const z1 = c[1] + nz * side;
      const w = 0.06;
      quad(b, [x0 + nx * w, y + 0.04, z0 + nz * w], [x1 + nx * w, y + 0.04, z1 + nz * w], [x1 - nx * w, y + 0.04, z1 - nz * w], [x0 - nx * w, y + 0.04, z0 - nz * w], STEEL, MATERIAL.metal);
    }
  }
  return b.build();
}

export function buildRailStation(): MeshData {
  const b = new MeshBuilder();
  box(b, 0, 0, 4.2, 2.2, 0.12, 0.22, PLATFORM, PLATFORM, MATERIAL.stone);
  box(b, 0, 0.3, 2.4, 0.8, 0.22, 1.25, hexToRgb8('#D6B17E'), hexToRgb8('#9E725B'), MATERIAL.wood);
  box(b, 0, 0.3, 2.8, 1.05, 1.25, 1.38, ROOF, ROOF, MATERIAL.wood);
  for (const x of [-2.3, 2.3]) box(b, x, 0.3, 0.12, 0.12, 0.22, 1.2, ROOF, ROOF, MATERIAL.wood);
  return b.build();
}

/** Procedural red train body used by both trains; no external asset or licence is required. */
export function buildTrainMesh(): MeshData {
  const b = new MeshBuilder();
  const red = hexToRgb8('#B84349');
  const dark = hexToRgb8('#633D4D');
  const glass = hexToRgb8('#A8D8E7');
  box(b, 0, 0, 0.72, 1.45, 0.28, 1.0, red, dark, MATERIAL.metal);
  box(b, 0, -0.72, 0.58, 0.18, 0.4, 0.92, dark, dark, MATERIAL.metal);
  box(b, 0, -0.05, 0.58, 0.08, 0.65, 0.88, glass, glass, MATERIAL.glass);
  box(b, 0, 0.58, 0.58, 0.08, 0.65, 0.88, glass, glass, MATERIAL.glass);
  return b.build();
}
