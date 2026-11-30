/**
 * Builds procedural meshes in the shared 32-byte vertex layout used by the renderer and the GLB packer:
 * position f32x3 | normal f32x3 | color unorm8x4 (sRGB rgb + material class) | emissive unorm8x4.
 */
export const VERTEX_STRIDE = 32;

export const MATERIAL = {
  default: 0,
  snow: 1,
  pine: 2,
  glass: 3,
  metal: 4,
  wood: 5,
  stone: 6,
  fabric: 7,
  smoke: 8,
  ice: 9,
  flame: 10,
  /** class 11 = twinkling festive bulbs (GLB emissive sockets) */
  bulb: 11,
  /** lagoon water: reflections, caustics and bioluminescent glow (emissive alpha = glow strength) */
  water: 12,
  /** spins about the local z axis through the mesh origin (Ferris wheel); emissive still applies */
  spinZ: 13,
} as const;

export interface MeshData {
  vertexData: ArrayBuffer;
  indexData: Uint16Array | Uint32Array;
  vertexCount: number;
  indexCount: number;
  triangleCount: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

export type Rgb8 = readonly [number, number, number];

export function hexToRgb8(hex: string): Rgb8 {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export class MeshBuilder {
  private f32: number[] = [];
  private u8c: number[] = [];
  private u8e: number[] = [];
  private idx: number[] = [];
  private count = 0;

  get vertexCount(): number {
    return this.count;
  }

  vertex(p: readonly number[], n: readonly number[], color: Rgb8, cls: number, emissive: readonly number[] = [0, 0, 0, 0]): number {
    this.f32.push(p[0]!, p[1]!, p[2]!, n[0]!, n[1]!, n[2]!);
    this.u8c.push(color[0], color[1], color[2], cls);
    this.u8e.push(emissive[0]!, emissive[1]!, emissive[2]!, emissive[3]!);
    return this.count++;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** Flat-shaded triangle (CCW seen from the front). */
  flatTri(a: readonly number[], b: readonly number[], c: readonly number[], color: Rgb8, cls: number): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    // a zero-area triangle has no normal: it would light as NaN and bloom would smear it into a black square
    if (!(l > 1e-9)) return;
    nx /= l; ny /= l; nz /= l;
    const n = [nx, ny, nz];
    const i0 = this.vertex(a, n, color, cls);
    const i1 = this.vertex(b, n, color, cls);
    const i2 = this.vertex(c, n, color, cls);
    this.tri(i0, i1, i2);
  }

  build(): MeshData {
    const vc = this.count;
    const buf = new ArrayBuffer(vc * VERTEX_STRIDE);
    const f = new Float32Array(buf);
    const u = new Uint8Array(buf);
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vc; i++) {
      const fo = i * 8;
      for (let k = 0; k < 6; k++) f[fo + k] = this.f32[i * 6 + k]!;
      for (let k = 0; k < 3; k++) {
        const v = this.f32[i * 6 + k]!;
        if (v < min[k]!) min[k] = v;
        if (v > max[k]!) max[k] = v;
      }
      const bo = i * VERTEX_STRIDE;
      for (let k = 0; k < 4; k++) {
        u[bo + 24 + k] = this.u8c[i * 4 + k]!;
        u[bo + 28 + k] = this.u8e[i * 4 + k]!;
      }
    }
    const big = vc > 65535;
    const ic = this.idx.length;
    const padded = big ? ic : ic + (ic % 2);
    const indexData = big ? new Uint32Array(padded) : new Uint16Array(padded);
    indexData.set(this.idx);
    if (padded > ic) indexData[ic] = this.idx[ic - 1] ?? 0;
    return { vertexData: buf, indexData, vertexCount: vc, indexCount: ic, triangleCount: ic / 3, bounds: { min, max } };
  }
}
