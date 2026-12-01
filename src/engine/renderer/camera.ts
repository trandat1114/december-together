import { clamp, damp, invert, lookAt, mat4, multiply, ortho, perspective, type Mat4, type Vec3 } from '../math/mat4';

/** True isometric orthographic camera (ART_BIBLE §2): 45° snap steps, elevation 35.264°, pan + zoom. */
export const ISO_YAW = (45 * Math.PI) / 180;
export const ISO_ELEVATION = Math.atan(1 / Math.SQRT2); // 35.264°
export const CAMERA_YAW_STEP = Math.PI / 4;

function wrapAngle(value: number): number {
  const full = Math.PI * 2;
  return ((value + Math.PI) % full + full) % full - Math.PI;
}

function shortestAngleDelta(from: number, to: number): number {
  return wrapAngle(to - from);
}

export interface CameraBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type CameraMode = 'isometric' | 'third-person' | 'first-person';

export class IsoCamera {
  /** World units visible vertically at zoom 1. */
  baseHeight = 15;
  minZoom = 0.65;
  maxZoom = 2.5;
  focusY = 0.8;
  /** Camera presentation mode. The village remains isometric until a main hero is selected. */
  mode: CameraMode = 'isometric';
  firstPersonEyeY = 1.45;
  firstPersonFov = (68 * Math.PI) / 180;
  thirdPersonTargetY = 1.1;
  thirdPersonDistance = 7.5;
  thirdPersonFov = (62 * Math.PI) / 180;
  private readonly near = 0.08;
  private readonly far = 420;
  readonly targetPitch = { value: 0.1 };
  readonly currentPitch = { value: 0.1 };
  bounds: CameraBounds = { minX: -14, maxX: 14, minZ: -14, maxZ: 14 };
  /** Smoothing rate (1/s); reduced motion snaps faster. */
  smoothing = 9;

  readonly target = { x: 0, z: 0, zoom: 1, yaw: ISO_YAW };
  readonly current = { x: 0, z: 0, zoom: 1, yaw: ISO_YAW };
  readonly view: Mat4 = mat4();
  readonly proj: Mat4 = mat4();
  readonly viewProj: Mat4 = mat4();
  readonly invViewProj: Mat4 = mat4();
  readonly forward: Vec3 = [0, 0, 0];
  readonly right: Vec3 = [0, 0, 0];
  readonly up: Vec3 = [0, 0, 0];
  aspect = 16 / 9;

  constructor() {
    this.updateBasis(ISO_YAW);
    this.update(0);
  }

  get halfHeight(): number {
    return this.baseHeight / 2 / this.current.zoom;
  }

  get isFirstPerson(): boolean {
    return this.mode === 'first-person';
  }

  get isThirdPerson(): boolean {
    return this.mode === 'third-person';
  }

  get isCharacterView(): boolean {
    return this.isFirstPerson || this.isThirdPerson;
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
    this.current.yaw = wrapAngle(this.current.yaw + shortestAngleDelta(this.current.yaw, this.target.yaw) * k);
    this.currentPitch.value += (this.targetPitch.value - this.currentPitch.value) * k;
    this.rebuild();
  }

  rebuild(): void {
    this.updateBasis(this.current.yaw);
    if (this.isFirstPerson) {
      const eye: Vec3 = [this.current.x, this.firstPersonEyeY, this.current.z];
      const target: Vec3 = [eye[0] + this.forward[0] * 10, eye[1] + this.forward[1] * 10, eye[2] + this.forward[2] * 10];
      lookAt(this.view, eye, target, [0, 1, 0]);
      perspective(this.proj, this.firstPersonFov, this.aspect, this.near, this.far);
    } else if (this.isThirdPerson) {
      const target: Vec3 = [this.current.x, this.thirdPersonTargetY, this.current.z];
      const eye: Vec3 = [target[0] - this.forward[0] * this.thirdPersonDistance, target[1] - this.forward[1] * this.thirdPersonDistance, target[2] - this.forward[2] * this.thirdPersonDistance];
      lookAt(this.view, eye, target, [0, 1, 0]);
      perspective(this.proj, this.thirdPersonFov, this.aspect, this.near, this.far);
    } else {
      const dist = 200;
      const t: Vec3 = [this.current.x, this.focusY, this.current.z];
      const eye: Vec3 = [t[0] - this.forward[0] * dist, t[1] - this.forward[1] * dist, t[2] - this.forward[2] * dist];
      lookAt(this.view, eye, t, [0, 1, 0]);
      const hh = this.halfHeight;
      const hw = hh * this.aspect;
      ortho(this.proj, -hw, hw, -hh, hh, 1, this.far);
    }
    multiply(this.viewProj, this.proj, this.view);
    invert(this.invViewProj, this.viewProj);
  }

  /** Enter a head-height view aligned with the selected character's forward direction. */
  enterFirstPerson(x: number, z: number, characterRotY?: number): void {
    this.mode = 'first-person';
    this.target.x = x;
    this.target.z = z;
    if (characterRotY !== undefined && Number.isFinite(characterRotY)) this.target.yaw = wrapAngle(characterRotY + Math.PI);
    this.targetPitch.value = 0.1;
    this.current.x = x;
    this.current.z = z;
    this.current.yaw = this.target.yaw;
    this.currentPitch.value = this.targetPitch.value;
    this.rebuild();
  }

  /** Enter a chase camera behind the selected character, keeping the character at the centre of the view. */
  enterThirdPerson(x: number, z: number, characterRotY?: number): void {
    this.mode = 'third-person';
    this.target.x = x;
    this.target.z = z;
    if (characterRotY !== undefined && Number.isFinite(characterRotY)) this.target.yaw = wrapAngle(characterRotY + Math.PI);
    this.target.zoom = clamp(Math.max(this.target.zoom, 1.05), 0.75, 1.8);
    this.targetPitch.value = 0.34;
    this.current.x = x;
    this.current.z = z;
    this.current.yaw = this.target.yaw;
    this.current.zoom = this.target.zoom;
    this.currentPitch.value = this.targetPitch.value;
    this.rebuild();
  }

  /** Return to the normal isometric village view at the current ground position. */
  exitFirstPerson(): void {
    this.exitCharacterView();
  }

  /** Return to the normal isometric village view from either character camera. */
  exitCharacterView(): void {
    if (!this.isCharacterView) return;
    this.mode = 'isometric';
    this.targetPitch.value = 0.1;
    this.currentPitch.value = 0.1;
    this.target.zoom = clamp(Math.max(this.target.zoom, 1.28), this.minZoom, this.maxZoom);
    this.rebuild();
  }

  /** Free movement in the first-person ground plane. `forward` and `strafe` are metres per second. */
  moveFirstPerson(forward: number, strafe: number, dt: number): void {
    if (!this.isFirstPerson || !Number.isFinite(dt)) return;
    const speed = Math.max(0, Math.hypot(forward, strafe));
    if (speed <= 1e-6) return;
    const fx = -Math.sin(this.target.yaw);
    const fz = -Math.cos(this.target.yaw);
    const rx = Math.cos(this.target.yaw);
    const rz = -Math.sin(this.target.yaw);
    this.target.x += (fx * forward + rx * strafe) * dt;
    this.target.z += (fz * forward + rz * strafe) * dt;
    this.clampTarget();
  }

  /** Look with the mouse while in first-person; vertical look is clamped so the horizon stays usable. */
  lookFirstPerson(deltaYaw: number, deltaPitch: number): void {
    if (!this.isFirstPerson) return;
    this.target.yaw = wrapAngle(this.target.yaw + deltaYaw);
    this.targetPitch.value = clamp(this.targetPitch.value + deltaPitch, -0.9, 1.05);
  }

  /** Orbit the third-person camera while keeping the selected character in focus. */
  lookThirdPerson(deltaYaw: number, deltaPitch: number): void {
    if (!this.isThirdPerson) return;
    this.target.yaw = wrapAngle(this.target.yaw + deltaYaw);
    this.targetPitch.value = clamp(this.targetPitch.value + deltaPitch, 0.05, 0.95);
  }

  /** Add a free camera rotation. The target is normalized so long drags never accumulate unbounded angles. */
  rotateBy(radians: number): void {
    if (!Number.isFinite(radians)) return;
    this.target.yaw = wrapAngle(this.target.yaw + radians);
  }

  /** Rotate by one or more 45° steps, preserving the shortest route for smoothing. */
  rotateSnap(steps: number): void {
    if (!Number.isFinite(steps)) return;
    const currentStep = Math.round(shortestAngleDelta(ISO_YAW, this.target.yaw) / CAMERA_YAW_STEP);
    this.target.yaw = wrapAngle(ISO_YAW + (currentStep + Math.round(steps)) * CAMERA_YAW_STEP);
  }

  /** Return to the authored default view. */
  resetYaw(): void {
    this.target.yaw = ISO_YAW;
  }

  /** Snap a free drag to the nearest authored 45° view. */
  snapYaw(): void {
    const currentStep = Math.round(shortestAngleDelta(ISO_YAW, this.target.yaw) / CAMERA_YAW_STEP);
    this.target.yaw = wrapAngle(ISO_YAW + currentStep * CAMERA_YAW_STEP);
  }

  /** Current view direction in authored 45° steps, useful for a compass or accessibility bridge. */
  get yawStep(): number {
    const step = Math.round(shortestAngleDelta(ISO_YAW, this.current.yaw) / CAMERA_YAW_STEP);
    return ((step % 8) + 8) % 8;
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
    if (this.isThirdPerson) {
      if (!Number.isFinite(factor) || factor <= 0) return;
      const oldZoom = this.target.zoom;
      this.target.zoom = clamp(oldZoom * factor, 0.75, 1.8);
      this.thirdPersonDistance = clamp(this.thirdPersonDistance * oldZoom / this.target.zoom, 3.8, 12);
      return;
    }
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
      this.current.yaw = this.target.yaw;
      const savedPitch = this.currentPitch.value;
      this.currentPitch.value = this.targetPitch.value;
      this.rebuild();
      const p = this.rayPlane(ndcX, ndcY, planeY);
      Object.assign(this.current, saved);
      this.currentPitch.value = savedPitch;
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
    if (this.isFirstPerson || this.isThirdPerson) {
      const nx = m[0]! * ndcX + m[4]! * ndcY + m[12]!;
      const ny = m[1]! * ndcX + m[5]! * ndcY + m[13]!;
      const nz = m[2]! * ndcX + m[6]! * ndcY + m[14]!;
      const nw = m[3]! * ndcX + m[7]! * ndcY + m[15]!;
      const nearPoint: Vec3 = [nx / nw, ny / nw, nz / nw];
      const fx = m[0]! * ndcX + m[4]! * ndcY + m[12]! + m[8]!;
      const fy = m[1]! * ndcX + m[5]! * ndcY + m[13]! + m[9]!;
      const fz = m[2]! * ndcX + m[6]! * ndcY + m[14]! + m[10]!;
      const fw = m[3]! * ndcX + m[7]! * ndcY + m[11]! + m[15]!;
      const farPoint: Vec3 = [fx / fw, fy / fw, fz / fw];
      const dx = farPoint[0] - nearPoint[0];
      const dy = farPoint[1] - nearPoint[1];
      const dz = farPoint[2] - nearPoint[2];
      if (Math.abs(dy) < 1e-6) return null;
      const t = (planeY - nearPoint[1]) / dy;
      return [nearPoint[0] + dx * t, planeY, nearPoint[2] + dz * t];
    }
    const d = this.forward;
    if (Math.abs(d[1]) < 1e-6) return null;
    const t = (planeY - o[1]) / d[1];
    return [o[0] + d[0] * t, planeY, o[2] + d[2] * t];
  }

  private updateBasis(yaw: number): void {
    if (this.isFirstPerson || this.isThirdPerson) {
      const pitch = this.currentPitch.value;
      const cp = Math.cos(pitch);
      this.forward[0] = -cp * Math.sin(yaw);
      this.forward[1] = -Math.sin(pitch);
      this.forward[2] = -cp * Math.cos(yaw);
      this.right[0] = Math.cos(yaw);
      this.right[1] = 0;
      this.right[2] = -Math.sin(yaw);
      const f = this.forward;
      const r = this.right;
      this.up[0] = r[1]! * f[2]! - r[2]! * f[1]!;
      this.up[1] = r[2]! * f[0]! - r[0]! * f[2]!;
      this.up[2] = r[0]! * f[1]! - r[1]! * f[0]!;
      return;
    }
    const ce = Math.cos(ISO_ELEVATION);
    // eye direction (from target towards eye)
    const ex = ce * Math.sin(yaw);
    const ey = Math.sin(ISO_ELEVATION);
    const ez = ce * Math.cos(yaw);
    this.forward[0] = -ex;
    this.forward[1] = -ey;
    this.forward[2] = -ez;
    this.right[0] = Math.cos(yaw);
    this.right[1] = 0;
    this.right[2] = -Math.sin(yaw);
    // up = right x forward
    const f = this.forward;
    const r = this.right;
    this.up[0] = r[1]! * f[2]! - r[2]! * f[1]!;
    this.up[1] = r[2]! * f[0]! - r[0]! * f[2]!;
    this.up[2] = r[0]! * f[1]! - r[1]! * f[0]!;
  }
}
