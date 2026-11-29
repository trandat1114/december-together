import { MATERIAL, MeshBuilder, type Rgb8 } from '../engine/renderer/meshBuilder';

/**
 * Small flat-shaded building blocks shared by the procedural landmarks (world v3 pieces, Ferris wheel, balloons,
 * tropical props). Everything is CCW-correct: a face's normal is turned towards a hint direction, because lighting
 * needs it even though the renderer draws both sides.
 */
export type V3 = readonly number[];

/** Emissive tuple: sRGB rgb and strength (1 = 16/255 in the alpha channel). */
export const glow = (hex: Rgb8, strength: number): number[] => [hex[0], hex[1], hex[2], Math.min(255, Math.round(strength * 16))];

/** A triangle whose normal points towards `hint`. */
export function face(b: MeshBuilder, p0: V3, p1: V3, p2: V3, color: Rgb8, cls: number, hint: V3, emissive?: readonly number[]): void {
  const ux = p1[0]! - p0[0]!, uy = p1[1]! - p0[1]!, uz = p1[2]! - p0[2]!;
  const vx = p2[0]! - p0[0]!, vy = p2[1]! - p0[1]!, vz = p2[2]! - p0[2]!;
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const flip = nx * hint[0]! + ny * hint[1]! + nz * hint[2]! < 0;
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-9) return;
  const s = (flip ? -1 : 1) / l;
  nx *= s;
  ny *= s;
  nz *= s;
  const n = [nx, ny, nz];
  const e = emissive ?? [0, 0, 0, 0];
  const a = b.vertex(p0, n, color, cls, e);
  const c = b.vertex(flip ? p2 : p1, n, color, cls, e);
  const d = b.vertex(flip ? p1 : p2, n, color, cls, e);
  b.tri(a, c, d);
}

export function quad(b: MeshBuilder, a: V3, c: V3, d: V3, e: V3, color: Rgb8, cls: number, hint: V3, emissive?: readonly number[]): void {
  face(b, a, c, d, color, cls, hint, emissive);
  face(b, a, d, e, color, cls, hint, emissive);
}

/** An oriented box: centre (x, z), long axis (tx, tz), half length hl, half width hw, from y0 to y1. */
export function obox(b: MeshBuilder, x: number, z: number, tx: number, tz: number, hl: number, hw: number, y0: number, y1: number, top: Rgb8, side: Rgb8, cls: number, emissive?: readonly number[]): void {
  const nx = -tz;
  const nz = tx;
  const P = (u: number, v: number, y: number): number[] => [x + tx * u + nx * v, y, z + tz * u + nz * v];
  const c = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]] as const;
  quad(b, P(c[0][0], c[0][1], y1), P(c[1][0], c[1][1], y1), P(c[2][0], c[2][1], y1), P(c[3][0], c[3][1], y1), top, cls, [0, 1, 0], emissive);
  for (let k = 0; k < 4; k += 1) {
    const [u0, v0] = c[k]!;
    const [u1, v1] = c[(k + 1) % 4]!;
    const mu = (u0 + u1) / 2;
    const mv = (v0 + v1) / 2;
    const hint = [tx * mu + nx * mv, 0, tz * mu + nz * mv];
    quad(b, P(u0, v0, y0), P(u1, v1, y0), P(u1, v1, y1), P(u0, v0, y1), side, cls, hint, emissive);
  }
}

/** Axis-aligned box from min to max corner. */
export function box(b: MeshBuilder, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: Rgb8, cls: number, emissive?: readonly number[], top?: Rgb8): void {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  obox(b, cx, cz, 1, 0, (x1 - x0) / 2, (z1 - z0) / 2, y0, y1, top ?? color, color, cls, emissive);
}

/**
 * A prism (a "beam" or "pole") of `sides` faces between two points, radius r. Caps included when `caps`.
 */
export function beam(b: MeshBuilder, p: V3, q: V3, r: number, color: Rgb8, cls: number, sides = 4, caps = true, emissive?: readonly number[]): void {
  const dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, dz = q[2]! - p[2]!;
  const L = Math.hypot(dx, dy, dz);
  if (L < 1e-6) return;
  const ax = [dx / L, dy / L, dz / L];
  // any vector not parallel to the axis
  const ref = Math.abs(ax[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ax[1]! * ref[2]! - ax[2]! * ref[1]!, uy = ax[2]! * ref[0]! - ax[0]! * ref[2]!, uz = ax[0]! * ref[1]! - ax[1]! * ref[0]!;
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = ax[1]! * uz - ax[2]! * uy, vy = ax[2]! * ux - ax[0]! * uz, vz = ax[0]! * uy - ax[1]! * ux;
  const ring = (o: V3): number[][] =>
    Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * Math.PI * 2 + Math.PI / sides;
      const c = Math.cos(a) * r;
      const s = Math.sin(a) * r;
      return [o[0]! + ux * c + vx * s, o[1]! + uy * c + vy * s, o[2]! + uz * c + vz * s];
    });
  const A = ring(p);
  const B = ring(q);
  for (let k = 0; k < sides; k += 1) {
    const k1 = (k + 1) % sides;
    const mid = [(A[k]![0]! + A[k1]![0]!) / 2 - p[0]!, (A[k]![1]! + A[k1]![1]!) / 2 - p[1]!, (A[k]![2]! + A[k1]![2]!) / 2 - p[2]!];
    quad(b, A[k]!, A[k1]!, B[k1]!, B[k]!, color, cls, mid, emissive);
  }
  if (!caps) return;
  for (let k = 1; k < sides - 1; k += 1) {
    face(b, A[0]!, A[k]!, A[k + 1]!, color, cls, [-ax[0]!, -ax[1]!, -ax[2]!], emissive);
    face(b, B[0]!, B[k]!, B[k + 1]!, color, cls, ax, emissive);
  }
}

/**
 * A surface of revolution about the y axis through (cx, cz): `profile` lists [radius, y] from bottom to top;
 * `colorAt(segment, band)` picks each facet's colour (gores, stripes).
 */
export function lathe(b: MeshBuilder, cx: number, cz: number, profile: readonly (readonly [number, number])[], segments: number, colorAt: (seg: number, band: number) => Rgb8, cls: number, emissiveAt?: (seg: number, band: number) => readonly number[] | undefined): void {
  const P = (r: number, y: number, k: number): number[] => {
    const a = (k / segments) * Math.PI * 2;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  };
  for (let j = 0; j < profile.length - 1; j += 1) {
    const [r0, y0] = profile[j]!;
    const [r1, y1] = profile[j + 1]!;
    for (let k = 0; k < segments; k += 1) {
      const a = ((k + 0.5) / segments) * Math.PI * 2;
      const hint = [Math.cos(a), (r0 - r1) / Math.max(1e-3, Math.abs(y1 - y0) + Math.abs(r0 - r1)), Math.sin(a)];
      const col = colorAt(k, j);
      const em = emissiveAt?.(k, j);
      if (r1 < 1e-4) face(b, P(r0, y0, k), P(r0, y0, k + 1), [cx, y1, cz], col, cls, hint, em);
      else if (r0 < 1e-4) face(b, [cx, y0, cz], P(r1, y1, k + 1), P(r1, y1, k), col, cls, hint, em);
      else quad(b, P(r0, y0, k), P(r0, y0, k + 1), P(r1, y1, k + 1), P(r1, y1, k), col, cls, hint, em);
    }
  }
}

/** A small glowing bulb (an octahedron), emissive at `strength`. */
export function bulb(b: MeshBuilder, x: number, y: number, z: number, r: number, color: Rgb8, strength: number, cls: number = MATERIAL.bulb): void {
  const e = glow(color, strength);
  const pts = [[x + r, y, z], [x, y + r, z], [x - r, y, z], [x, y - r, z]];
  for (let k = 0; k < 4; k += 1) {
    const a = pts[k]!;
    const c = pts[(k + 1) % 4]!;
    face(b, a, c, [x, y, z + r], color, cls, [(a[0]! + c[0]!) / 2 - x, (a[1]! + c[1]!) / 2 - y, r], e);
    face(b, a, c, [x, y, z - r], color, cls, [(a[0]! + c[0]!) / 2 - x, (a[1]! + c[1]!) / 2 - y, -r], e);
  }
}

/** Bulbs hung along a sagging catenary between two points (string lights). */
export function stringLights(b: MeshBuilder, p: V3, q: V3, sag: number, count: number, palette: readonly Rgb8[], wire: Rgb8, strength = 3, size = 0.055): void {
  const at = (t: number): number[] => [p[0]! + (q[0]! - p[0]!) * t, p[1]! + (q[1]! - p[1]!) * t - sag * 4 * t * (1 - t), p[2]! + (q[2]! - p[2]!) * t];
  const steps = Math.max(4, count);
  for (let k = 0; k < steps; k += 1) beam(b, at(k / steps), at((k + 1) / steps), 0.012, wire, MATERIAL.metal, 3, false);
  for (let k = 1; k < count; k += 1) {
    const [x, y, z] = at(k / count);
    bulb(b, x!, y! - 0.05, z!, size, palette[k % palette.length]!, strength);
  }
}

export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
