/** Minimal column-major 4x4 matrix and vec3 helpers (WebGPU clip space: z in [0, 1]). */

export type Mat4 = Float32Array;
export type Vec3 = [number, number, number];

export function mat4(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function multiply(out: Mat4, a: Mat4, b: Mat4): Mat4 {
  const r = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + row]! * b[c * 4 + k]!;
      r[c * 4 + row] = s;
    }
  }
  out.set(r);
  return out;
}

/** Orthographic projection mapping z from [near, far] (view-space distance) to [0, 1]. */
export function ortho(out: Mat4, left: number, right: number, bottom: number, top: number, near: number, far: number): Mat4 {
  out.fill(0);
  out[0] = 2 / (right - left);
  out[5] = 2 / (top - bottom);
  out[10] = -1 / (far - near);
  out[12] = -(right + left) / (right - left);
  out[13] = -(top + bottom) / (top - bottom);
  out[14] = -near / (far - near);
  out[15] = 1;
  return out;
}

/** Perspective projection with WebGPU depth in [0, 1] and a right-handed view space. */
export function perspective(out: Mat4, fovY: number, aspect: number, near: number, far: number): Mat4 {
  out.fill(0);
  const f = 1 / Math.tan(fovY / 2);
  out[0] = f / Math.max(1e-6, aspect);
  out[5] = f;
  out[10] = far / (near - far);
  out[11] = -1;
  out[14] = (far * near) / (near - far);
  return out;
}

export function lookAt(out: Mat4, eye: Vec3, target: Vec3, up: Vec3): Mat4 {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

export function invert(out: Mat4, m: Mat4): Mat4 | null {
  const a = m;
  const b00 = a[0]! * a[5]! - a[1]! * a[4]!;
  const b01 = a[0]! * a[6]! - a[2]! * a[4]!;
  const b02 = a[0]! * a[7]! - a[3]! * a[4]!;
  const b03 = a[1]! * a[6]! - a[2]! * a[5]!;
  const b04 = a[1]! * a[7]! - a[3]! * a[5]!;
  const b05 = a[2]! * a[7]! - a[3]! * a[6]!;
  const b06 = a[8]! * a[13]! - a[9]! * a[12]!;
  const b07 = a[8]! * a[14]! - a[10]! * a[12]!;
  const b08 = a[8]! * a[15]! - a[11]! * a[12]!;
  const b09 = a[9]! * a[14]! - a[10]! * a[13]!;
  const b10 = a[9]! * a[15]! - a[11]! * a[13]!;
  const b11 = a[10]! * a[15]! - a[11]! * a[14]!;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1 / det;
  const r = new Float32Array(16);
  r[0] = (a[5]! * b11 - a[6]! * b10 + a[7]! * b09) * det;
  r[1] = (a[2]! * b10 - a[1]! * b11 - a[3]! * b09) * det;
  r[2] = (a[13]! * b05 - a[14]! * b04 + a[15]! * b03) * det;
  r[3] = (a[10]! * b04 - a[9]! * b05 - a[11]! * b03) * det;
  r[4] = (a[6]! * b08 - a[4]! * b11 - a[7]! * b07) * det;
  r[5] = (a[0]! * b11 - a[2]! * b08 + a[3]! * b07) * det;
  r[6] = (a[14]! * b02 - a[12]! * b05 - a[15]! * b01) * det;
  r[7] = (a[8]! * b05 - a[10]! * b02 + a[11]! * b01) * det;
  r[8] = (a[4]! * b10 - a[5]! * b08 + a[7]! * b06) * det;
  r[9] = (a[1]! * b08 - a[0]! * b10 - a[3]! * b06) * det;
  r[10] = (a[12]! * b04 - a[13]! * b02 + a[15]! * b00) * det;
  r[11] = (a[9]! * b02 - a[8]! * b04 - a[11]! * b00) * det;
  r[12] = (a[5]! * b07 - a[4]! * b09 - a[6]! * b06) * det;
  r[13] = (a[0]! * b09 - a[1]! * b07 + a[2]! * b06) * det;
  r[14] = (a[13]! * b01 - a[12]! * b03 - a[14]! * b00) * det;
  r[15] = (a[8]! * b03 - a[9]! * b01 + a[10]! * b00) * det;
  out.set(r);
  return out;
}

export function transformPoint(m: Mat4, x: number, y: number, z: number): Vec3 {
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
  return [
    (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w,
    (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w,
    (m[2]! * x + m[6]! * y + m[10]! * z + m[14]!) / w,
  ];
}

export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Frame-rate independent exponential smoothing factor. */
export const damp = (lambda: number, dt: number): number => 1 - Math.exp(-lambda * dt);
