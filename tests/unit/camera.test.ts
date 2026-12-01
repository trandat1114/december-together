import { describe, expect, it } from 'vitest';
import { CAMERA_YAW_STEP, ISO_ELEVATION, ISO_YAW, IsoCamera } from '../../src/engine/renderer/camera';
import { transformPoint } from '../../src/engine/math/mat4';

const settle = (c: IsoCamera): void => {
  for (let i = 0; i < 200; i++) c.update(1 / 60);
};

describe('IsoCamera', () => {
  it('uses true isometric angles: yaw 45°, elevation 35.264°, looking from +X+Z', () => {
    const c = new IsoCamera();
    expect((ISO_ELEVATION * 180) / Math.PI).toBeCloseTo(35.264, 3);
    const [fx, fy, fz] = c.forward;
    expect(fx).toBeCloseTo(fz, 6);
    expect(fx).toBeLessThan(0);
    expect(Math.asin(-fy)).toBeCloseTo(ISO_ELEVATION, 6);
    // right vector is horizontal and orthogonal to forward
    expect(c.right[1]).toBe(0);
    expect(c.right[0] * fx + c.right[2] * fz).toBeCloseTo(0, 6);
  });

  it('projects the focus point to the screen centre and +Z fronts toward the viewer (lower on screen)', () => {
    const c = new IsoCamera();
    c.setViewport(1600, 900);
    c.rebuild();
    const centre = transformPoint(c.viewProj, 0, c.focusY, 0);
    expect(centre[0]).toBeCloseTo(0, 5);
    expect(centre[1]).toBeCloseTo(0, 5);
    const nearer = transformPoint(c.viewProj, 0, 0, 2);
    expect(nearer[1]).toBeLessThan(0);
    expect(nearer[0]).toBeLessThan(0); // +Z goes to the screen left-down in this view
  });

  it('zoomAt keeps the ground point under the cursor fixed', () => {
    const c = new IsoCamera();
    c.setViewport(1280, 720);
    c.rebuild();
    const ndc: [number, number] = [0.55, -0.3];
    const before = c.groundPointAt(...ndc)!;
    c.zoomAt(1.6, ...ndc);
    settle(c);
    const after = c.groundPointAt(...ndc)!;
    expect(after[0]).toBeCloseTo(before[0], 3);
    expect(after[2]).toBeCloseTo(before[2], 3);
    expect(c.current.zoom).toBeCloseTo(1.6, 3);
  });

  it('clamps zoom and target to the configured bounds', () => {
    const c = new IsoCamera();
    c.zoomAt(100, 0, 0);
    expect(c.target.zoom).toBe(c.maxZoom);
    c.zoomAt(1e-4, 0, 0);
    expect(c.target.zoom).toBe(c.minZoom);
    c.panPixels(-1e6, 0, 720);
    expect(c.target.x).toBeLessThanOrEqual(c.bounds.maxX);
    expect(c.target.z).toBeGreaterThanOrEqual(c.bounds.minZ);
  });

  it('pans so that content follows the pointer', () => {
    const c = new IsoCamera();
    c.setViewport(1280, 720);
    c.rebuild();
    const p = c.groundPointAt(0, 0)!;
    // drag right by 100 px: the world point that was at the centre must now be right of centre
    c.panPixels(100, 0, 720);
    settle(c);
    const s = transformPoint(c.viewProj, p[0], p[1], p[2]);
    expect(s[0]).toBeGreaterThan(0);
    expect(s[1]).toBeCloseTo(0, 4);
  });

  it('rotates through authored 45 degree views and keeps the basis orthonormal', () => {
    const c = new IsoCamera();
    c.rotateSnap(1);
    c.update(1 / 60, true);
    expect(c.current.yaw).toBeCloseTo(ISO_YAW + CAMERA_YAW_STEP, 6);
    expect(c.yawStep).toBe(1);
    expect(c.forward[0] * c.forward[0] + c.forward[2] * c.forward[2]).toBeCloseTo(Math.cos(ISO_ELEVATION) ** 2, 6);
    expect(c.forward[0] * c.right[0] + c.forward[2] * c.right[2]).toBeCloseTo(0, 6);
    c.rotateSnap(-1);
    c.update(1 / 60, true);
    expect(c.current.yaw).toBeCloseTo(ISO_YAW, 6);
  });

  it('snaps a free drag to the nearest 45 degree view', () => {
    const c = new IsoCamera();
    c.rotateBy(CAMERA_YAW_STEP * 1.4);
    c.snapYaw();
    c.update(1 / 60, true);
    expect(c.yawStep).toBe(1);
  });

  it('enters first-person, moves freely and projects the center ray onto the ground', () => {
    const c = new IsoCamera();
    c.setViewport(1280, 720);
    c.enterFirstPerson(2, 3, 0);
    expect(c.isFirstPerson).toBe(true);
    expect(c.current.x).toBe(2);
    expect(c.current.z).toBe(3);
    const ground = c.groundPointAt(0, 0);
    expect(ground).not.toBeNull();
    expect(ground![2]).toBeGreaterThan(3);

    c.moveFirstPerson(1, 0, 1);
    expect(c.target.z).toBeGreaterThan(3);
    c.lookFirstPerson(0.3, 0.4);
    expect(c.targetPitch.value).toBeCloseTo(0.5, 6);
    c.update(1 / 60);
    expect(c.currentPitch.value).toBeGreaterThan(0.1);

    c.exitFirstPerson();
    expect(c.isFirstPerson).toBe(false);
    expect(c.target.zoom).toBeGreaterThanOrEqual(1.28);
  });

  it('enters third-person, keeps the selected character centred and orbits without losing focus', () => {
    const c = new IsoCamera();
    c.setViewport(1280, 720);
    c.enterThirdPerson(4, 6, 0);
    expect(c.isThirdPerson).toBe(true);
    expect(c.isCharacterView).toBe(true);
    expect(c.current.x).toBe(4);
    expect(c.current.z).toBe(6);
    expect(c.groundPointAt(0, 0)).not.toBeNull();

    const yaw = c.target.yaw;
    c.lookThirdPerson(0.35, -0.08);
    expect(c.target.yaw).not.toBeCloseTo(yaw, 5);
    expect(c.targetPitch.value).toBeCloseTo(0.26, 6);
    c.zoomAt(1.3, 0, 0);
    expect(c.thirdPersonDistance).toBeLessThan(7.5);
    c.exitCharacterView();
    expect(c.mode).toBe('isometric');
  });
});
