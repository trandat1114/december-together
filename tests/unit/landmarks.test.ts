import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BALLOON_ROUTES, balloonPose } from '../../src/game/balloons';
import { FERRIS, buildBalloon, buildFerrisCabin, buildFerrisFrame, buildFerrisWheel, buildLightTunnel, buildLookoutTower, buildSandcastle, buildTikiTorch, buildTurtle, ferrisCabinPivot } from '../../src/game/landmarks';
import { buildTunnelMountain, findPortals, mountainHeight, mountainSummit, type MountainSpec } from '../../src/game/worldV3';
import type { MeshData } from '../../src/engine/renderer/meshBuilder';

const shader = readFileSync(new URL('../../src/engine/renderer/shaders/mesh.wgsl', import.meta.url), 'utf8');

/** Every vertex position and normal is finite and every normal is unit length (no black bloom squares). */
function expectSound(mesh: MeshData): void {
  expect(mesh.triangleCount).toBeGreaterThan(0);
  const f = new Float32Array(mesh.vertexData);
  const stride = 8; // 32 bytes: pos3, nrm3, colour u8x4, emissive u8x4
  for (let v = 0; v < mesh.vertexCount; v += 1) {
    const o = v * stride;
    for (let k = 0; k < 6; k += 1) expect(Number.isFinite(f[o + k]!)).toBe(true);
    expect(Math.hypot(f[o + 3]!, f[o + 4]!, f[o + 5]!)).toBeCloseTo(1, 3);
  }
}

describe('Ferris wheel', () => {
  it('turns the cabins at the rate the vertex shader spins the wheel', () => {
    const rate = Number(/const SPIN_RATE = ([\d.]+);/.exec(shader)?.[1]);
    expect(rate).toBe(FERRIS.spinRate);
    // the shader turns local (x, y) by SPIN_RATE * t: a pivot at angle a moves to a + rate * t
    const [x0, y0] = ferrisCabinPivot(0, 0);
    const [x1, y1] = ferrisCabinPivot(0, 10);
    const a0 = Math.atan2(y0 - FERRIS.hubY, x0);
    const a1 = Math.atan2(y1 - FERRIS.hubY, x1);
    expect(a1 - a0).toBeCloseTo(rate * 10, 6);
  });

  it('keeps every cabin on the rim and clear of the boarding deck', () => {
    for (let t = 0; t < 60; t += 0.7) {
      for (let k = 0; k < FERRIS.cabins; k += 1) {
        const [x, y] = ferrisCabinPivot(k, t);
        expect(Math.hypot(x, y - FERRIS.hubY)).toBeCloseTo(FERRIS.radius, 6);
        // the cabin hangs 1.36 below its pivot; the deck top is at 0.36
        expect(y - 1.36).toBeGreaterThan(0.36);
      }
    }
  });

  it('builds sound meshes, with the turning wheel entirely in the spin material class', () => {
    for (const m of [buildFerrisFrame(), buildFerrisWheel(), buildFerrisCabin()]) expectSound(m);
    const wheel = buildFerrisWheel();
    const bytes = new Uint8Array(wheel.vertexData);
    for (let v = 0; v < wheel.vertexCount; v += 1) expect(bytes[v * 32 + 27]).toBe(13);
    expect(shader).toContain('u32(round(v.col.a * 255.0)) != 13u');
  });
});

describe('landmark props', () => {
  it('builds finite, lit meshes', () => {
    for (const m of [buildLightTunnel(8, 6), buildTikiTorch(), buildSandcastle(), buildTurtle(), buildLookoutTower(), buildBalloon(['#A54B46', '#F4E9D6', '#BA9459'])]) expectSound(m);
    // the torch flame is emissive
    const torch = new Uint8Array(buildTikiTorch().vertexData);
    let lit = 0;
    for (let v = 0; v < torch.length / 32; v += 1) if (torch[v * 32 + 31]! > 0) lit += 1;
    expect(lit).toBeGreaterThan(0);
  });
});

describe('balloons', () => {
  it('drift smoothly and deterministically, high above the islands', () => {
    for (const r of BALLOON_ROUTES) {
      let prev = balloonPose(r, 0);
      for (let t = 1 / 60; t < 120; t += 1 / 60) {
        const p = balloonPose(r, t);
        expect(p[1]).toBeGreaterThan(25);
        expect(Math.hypot(p[0] - prev[0], p[2] - prev[2])).toBeLessThan(0.05);
        prev = p;
      }
      expect(balloonPose(r, 42)).toEqual(balloonPose(r, 42));
    }
  });
});

describe('tunnel mountain', () => {
  const spec: MountainSpec = { radius: 8.2, wall: 3.4, peaks: [[2, 0, 7.6, 9.2], [0, 3.8, 5, 5.6], [1.4, -3.6, 4.8, 4.6]], portals: [], seed: 131 };
  const road = Array.from({ length: 48 }, (_, k) => [Math.cos((k / 48) * Math.PI * 2) * 6 - 6, Math.sin((k / 48) * Math.PI * 2) * 6] as [number, number]);
  spec.portals = findPortals(spec, road, true, 5.7, 2.7);

  it('finds a portal wherever the road crosses the base', () => {
    expect(spec.portals.length).toBe(2);
  });

  it('meshes a sound massif whose summit rises above the cliff', () => {
    expectSound(buildTunnelMountain(spec));
    const [, top] = mountainSummit(spec);
    expect(top).toBeGreaterThan(spec.wall + 6);
    expect(mountainHeight(spec, 30, 30)).toBeGreaterThan(spec.wall - 0.5);
  });
});
