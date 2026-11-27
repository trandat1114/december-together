import { clamp, damp, invert, lookAt, mat4, multiply, ortho, type Mat4, type Vec3 } from '../math/mat4';

/** True isometric orthographic camera (ART_BIBLE §2): yaw 45°, elevation 35.264°, pan + zoom, no rotation. */
export const ISO_YAW = (45 * Math.PI) / 180;
export const ISO_ELEVATION = Math.atan(1 / Math.SQRT2); // 35.264°

export interface CameraBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export class IsoCamera {
  /** World units visible vertically at zoom 1. */
  baseHeight = 15;
  minZoom = 0.65;
  maxZoom = 2.5;
  focusY = 0.8;
  bounds: CameraBounds = { minX: -14, maxX: 14, minZ: -14, maxZ: 14 };
  /** Smoothing rate (1/s); reduced motion snaps faster. */
  smoothing = 9;

  readonly target = { x: 0, z: 0, zoom: 1 };
  readonly current = { x: 0, z: 0, zoom: 1 };
  readonly view: Mat4 = mat4();
  readonly proj: Mat4 = mat4();
  readonly viewProj: Mat4 = mat4();
  readonly invViewProj: Mat4 = mat4();
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  aspect = 16 / 9;

  constructor() {
    const ce = Math.cos(ISO_ELEVATION);
    // eye direction (from target towards eye)
    const ex = ce * Math.sin(ISO_YAW);
    const ey = Math.sin(ISO_ELEVATION);
    const ez = ce * Math.cos(ISO_YAW);
    this.forward = [-ex, -ey, -ez];
    this.right = [Math.cos(ISO_YAW), 0, -Math.sin(ISO_YAW)];
    // up = right x forward
    const f = this.forward;
    const r = this.right;
    this.up = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    this.update(0);
  }

  get halfHeight(): number {
    return this.baseHeight / 2 / this.current.zoom;
  }

  setViewport(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
  }

  /** Advance smoothing and rebuild matrices. */
  update(dt: number, reducedMotion = false): void {
    const k = reducedMotion ? 1 : damp(this.smoothing, dt);
    this.current.x += (this.target.x - this.current.x) * k;
    this.current.z += (this.target.z - this.current.z) * k;
    // zoom eases in log space so in/out feel symmetric
    const lz = Math.log(this.current.zoom);
    this.current.zoom = Math.exp(lz + (Math.log(this.target.zoom) - lz) * k);
    this.rebuild();
  }

  rebuild(): void {
    const dist = 200;
    const t: Vec3 = [this.current.x, this.focusY, this.current.z];
    const eye: Vec3 = [t[0] - this.forward[0] * dist, t[1] - this.forward[1] * dist, t[2] - this.forward[2] * dist];
    lookAt(this.view, eye, t, [0, 1, 0]);
    const hh = this.halfHeight;
    const hw = hh * this.aspect;
    ortho(this.proj, -hw, hw, -hh, hh, 1, 420);
    multiply(this.viewProj, this.proj, this.view);
    invert(this.invViewProj, this.viewProj);
  }

  /** Pan by a screen-space delta in CSS pixels. */
  panPixels(dx: number, dy: number, viewportHeightPx: number): void {
    const u = (this.halfHeight * 2) / Math.max(1, viewportHeightPx);
    // Content follows the pointer: dragging right moves the camera left; dragging down moves it away
    // along the ground-projected forward axis (a ground step g appears as g·sin(elevation) on screen).
    const along = (dy * u) / Math.sin(ISO_ELEVATION);
    const fl = Math.hypot(this.forward[0], this.forward[2]);
    const fwdX = this.forward[0] / fl;
    const fwdZ = this.forward[2] / fl;
    this.target.x += -this.right[0] * dx * u + fwdX * along;
    this.target.z += -this.right[2] * dx * u + fwdZ * along;
    this.clampTarget();
  }

  /** Multiply zoom, keeping the ground point under (ndcX, ndcY) fixed. */
  zoomAt(factor: number, ndcX: number, ndcY: number): void {
    const before = this.groundPointAt(ndcX, ndcY, true);
    const centre = this.groundPointAt(0, 0, true);
    const z0 = this.target.zoom;
    this.target.zoom = clamp(z0 * factor, this.minZoom, this.maxZoom);
    if (!before || !centre) return;
    // Orthographic: ground offsets from the centre ray scale with 1/zoom. Measure from the ground point under
    // the centre ray (not the focus, which sits focusY above the ground) so the cursor point stays fixed.
    const s = 1 - z0 / this.target.zoom;
    this.target.x += (before[0] - centre[0]) * s;
    this.target.z += (before[2] - centre[2]) * s;
    this.clampTarget();
  }

  clampTarget(): void {
    const b = this.bounds;
    this.target.x = clamp(this.target.x, b.minX, b.maxX);
    this.target.z = clamp(this.target.z, b.minZ, b.maxZ);
  }

  /** Intersect the view ray through NDC (x, y) with the plane y = planeY (default ground). */
  groundPointAt(ndcX: number, ndcY: number, useTarget = false, planeY = 0): Vec3 | null {
    if (useTarget) {
      // ray computed from the target (not smoothed) state so zoom anchoring is stable
      const saved = { ...this.current };
      this.current.x = this.target.x;
      this.current.z = this.target.z;
      this.current.zoom = this.target.zoom;
      this.rebuild();
      const p = this.rayPlane(ndcX, ndcY, planeY);
      Object.assign(this.current, saved);
      this.rebuild();
      return p;
    }
    return this.rayPlane(ndcX, ndcY, planeY);
  }

  private rayPlane(ndcX: number, ndcY: number, planeY: number): Vec3 | null {
    const m = this.invViewProj;
    const ox = m[0]! * ndcX + m[4]! * ndcY + m[12]!;
    const oy = m[1]! * ndcX + m[5]! * ndcY + m[13]!;
    const oz = m[2]! * ndcX + m[6]! * ndcY + m[14]!;
    const ow = m[3]! * ndcX + m[7]! * ndcY + m[15]!;
    const o: Vec3 = [ox / ow, oy / ow, oz / ow];
    const d = this.forward;
    if (Math.abs(d[1]) < 1e-6) return null;
    const t = (planeY - o[1]) / d[1];
    return [o[0] + d[0] * t, planeY, o[2] + d[2] * t];
  }
}
