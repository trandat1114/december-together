import { describe, expect, it } from 'vitest';
import { createFixedLoop } from '../../src/engine/core/loop';

describe('fixed timestep loop', () => {
  it('runs two fixed updates for a 1/30 second frame and interpolates', () => {
    const updates: Array<[number, number]> = [];
    const renders: Array<[number, number, number]> = [];
    const loop = createFixedLoop({
      step: 1 / 60,
      update: (dt, simTime) => updates.push([dt, simTime]),
      render: (alpha, frameDt, simTime) => renders.push([alpha, frameDt, simTime]),
    });

    loop.tick(10);
    loop.tick(10 + 1 / 30);

    expect(updates).toHaveLength(2);
    expect(updates[0]![0]).toBeCloseTo(1 / 60);
    expect(updates[1]![1]).toBeCloseTo(2 / 60);
    expect(loop.stats.steps).toBe(2);
    expect(renders[0]).toEqual([0, 0, 0]);
    expect(renders[1]![0]).toBeGreaterThanOrEqual(0);
    expect(renders[1]![0]).toBeLessThan(1);
    expect(renders[1]![1]).toBeCloseTo(1 / 30);
  });

  it('clamps long deltas and records discarded time', () => {
    const updates: number[] = [];
    let frameDt = 0;
    const loop = createFixedLoop({
      step: 1 / 60,
      maxSteps: 4,
      maxDelta: 0.25,
      update: (dt) => updates.push(dt),
      render: (_alpha, currentFrameDt) => {
        frameDt = currentFrameDt;
      },
    });

    loop.tick(0);
    loop.tick(1);

    expect(updates).toHaveLength(4);
    expect(frameDt).toBeCloseTo(0.25);
    expect(loop.stats.droppedTime).toBeGreaterThan(0.9);
    expect(loop.stats.droppedTime).toBeLessThan(0.95);
    expect(loop.stats.steps).toBe(4);
  });

  it('caps catch-up steps and preserves an alpha in the valid range', () => {
    const updates: number[] = [];
    const alphas: number[] = [];
    const loop = createFixedLoop({
      step: 0.1,
      maxSteps: 2,
      maxDelta: 2,
      update: (dt) => updates.push(dt),
      render: (alpha) => alphas.push(alpha),
    });

    loop.tick(0);
    loop.tick(1);

    expect(updates).toHaveLength(2);
    expect(loop.stats.droppedTime).toBeCloseTo(0.8);
    expect(alphas[1]).toBeGreaterThanOrEqual(0);
    expect(alphas[1]).toBeLessThan(1);
  });

  it('resets clock, accumulator, simulation time and statistics', () => {
    const renders: Array<[number, number, number]> = [];
    const loop = createFixedLoop({
      update: () => undefined,
      render: (alpha, frameDt, simTime) => renders.push([alpha, frameDt, simTime]),
    });
    loop.tick(5);
    loop.tick(5.1);
    expect(loop.stats.steps).toBeGreaterThanOrEqual(0);
    loop.reset();
    expect(loop.stats).toEqual({ steps: 0, droppedTime: 0 });
    loop.tick(100);
    expect(renders.at(-1)).toEqual([0, 0, 0]);
  });
});
