/** CPU mirror of the WGSL `Frame` uniform block (shaders/common.wgsl). */
export const MAX_LIGHTS = 32;
export const FRAME_FLOATS = 88 + MAX_LIGHTS * 8; // 352 bytes of header + 32 bytes per light
export const FRAME_BYTES = FRAME_FLOATS * 4;

const O = {
  viewProj: 0,
  lightViewProj: 16,
  camRight: 32,
  camUp: 36,
  camFwd: 40,
  moonDir: 44,
  moonColor: 48,
  skyAmb: 52,
  groundAmb: 56,
  fogColor: 60,
  fogParams: 64,
  viewport: 68,
  focus: 72,
  wind: 76,
  climate: 80,
  aurora: 84,
  lights: 88,
} as const;

export interface PointLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  r: number;
  g: number;
  b: number;
}

export class FrameUniforms {
  readonly data = new Float32Array(FRAME_FLOATS);
  lightCount = 0;

  setMat(name: 'viewProj' | 'lightViewProj', m: Float32Array): void {
    this.data.set(m, O[name]);
  }

  setVec(name: Exclude<keyof typeof O, 'viewProj' | 'lightViewProj' | 'lights'>, x: number, y: number, z: number, w = 0): void {
    const o = O[name];
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = z;
    this.data[o + 3] = w;
  }

  get(name: Exclude<keyof typeof O, 'viewProj' | 'lightViewProj' | 'lights'>, i: number): number {
    return this.data[O[name] + i]!;
  }

  /** Copy pre-packed lights ([x, y, z, radius, r, g, b, 0] per light, from ECS extraction). */
  setLightData(packed: Float32Array, count: number): void {
    const n = Math.min(count, MAX_LIGHTS);
    this.data.set(packed.subarray(0, n * 8), O.lights);
    this.lightCount = n;
    this.data[O.fogParams + 3] = n;
  }

  setLights(lights: readonly PointLight[]): void {
    const n = Math.min(lights.length, MAX_LIGHTS);
    for (let i = 0; i < n; i++) {
      const l = lights[i]!;
      const o = O.lights + i * 8;
      this.data[o] = l.x;
      this.data[o + 1] = l.y;
      this.data[o + 2] = l.z;
      this.data[o + 3] = l.radius;
      this.data[o + 4] = l.r;
      this.data[o + 5] = l.g;
      this.data[o + 6] = l.b;
      this.data[o + 7] = 0;
    }
    this.lightCount = n;
    this.data[O.fogParams + 3] = n;
  }
}

/** sRGB hex (#rrggbb) to linear RGB triple, optionally scaled. */
export function hexLinear(hex: string, scale = 1): [number, number, number] {
  const h = hex.replace('#', '');
  const f = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * scale;
  };
  return [f(0), f(2), f(4)];
}
