import { describe, expect, it } from 'vitest';
import { IsoCamera } from '../../src/engine/renderer/camera';
import { AmbientDrift } from '../../src/game/ambientDrift';

const run = (d: AmbientDrift, seconds: number, active: boolean, reduced = false): void => {
  for (let i = 0; i < seconds * 10; i++) d.update(0.1, active, reduced);
};

describe('AmbientDrift', () => {
  it('stays still until the idle delay passes, then drifts slowly within bounds', () => {
    const cam = new IsoCamera();
    const d = new AmbientDrift(cam);
    run(d, 10, true);
    expect(cam.target.x).toBe(0);
    run(d, 30, true);
    expect(Math.abs(cam.target.x)).toBeGreaterThan(0.05);
    expect(Math.abs(cam.target.x)).toBeLessThanOrEqual(d.amplitude + 1e-9);
    expect(Math.abs(cam.target.zoom - 1)).toBeLessThanOrEqual(d.zoomBreath + 1e-9);
  });

  it('never moves with reduced motion or outside Ambient Mode', () => {
    const cam = new IsoCamera();
    const d = new AmbientDrift(cam);
    run(d, 60, true, true);
    run(d, 60, false);
    expect(cam.target.x).toBe(0);
    expect(cam.target.z).toBe(0);
    expect(cam.target.zoom).toBe(1);
  });

  it('pauses after an interaction', () => {
    const cam = new IsoCamera();
    const d = new AmbientDrift(cam);
    run(d, 40, true);
    d.interact();
    const x = cam.target.x;
    run(d, 5, true);
    expect(cam.target.x).toBe(x);
  });
});
