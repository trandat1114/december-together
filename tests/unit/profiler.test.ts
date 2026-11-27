import { describe, expect, it } from 'vitest';
import { AllocationTracker, FrameTimeRing, averageFps, frameStatistics, onePercentLowFps, percentile, ReadbackRing } from '../../src/engine/profiler';

describe('profiler statistics', () => {
  it('uses linear interpolation for fixed-array percentiles', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([1, 2, 3, 4], 0.95)).toBeCloseTo(3.85, 10);
    expect(percentile([1, 2, 3, 4], 0.99)).toBeCloseTo(3.97, 10);
  });

  it('defines 1% low as the reciprocal of the slowest-frame mean', () => {
    expect(onePercentLowFps([10, 20, 30, 100])).toBe(10);
    expect(onePercentLowFps([10, 20, 30])).toBeCloseTo(33.3333333333, 10);
  });

  it('computes average FPS from frames divided by elapsed time', () => {
    expect(averageFps([10, 20])).toBeCloseTo(66.6666666667, 10);
    expect(frameStatistics([10, 20], [1, 3]).cpuEncodeMs).toBe(2);
  });

  it('retains only the newest frames in the fixed-size ring', () => {
    const ring = new FrameTimeRing(3);
    ring.record(10, 1);
    ring.record(20, 2);
    ring.record(30, 3);
    ring.record(40, 4);
    expect(ring.values()).toEqual([20, 30, 40]);
    expect(ring.frames).toBe(4);
    expect(ring.stats().p50).toBe(30);
    expect(ring.stats().cpuEncodeMs).toBe(3);
  });

  it('reuses a GPU readback slot only after release', () => {
    const ring = new ReadbackRing(3);
    const first = ring.tryAcquire();
    const second = ring.tryAcquire();
    const third = ring.tryAcquire();
    expect([first, second, third]).toEqual([0, 1, 2]);
    expect(ring.tryAcquire()).toBeNull();
    ring.release(second!);
    expect(ring.tryAcquire()).toBe(second);
  });

  it('reports explicitly tracked resources as an estimate', () => {
    const tracker = new AllocationTracker();
    const buffer = tracker.trackBuffer(100.2, 'buffer');
    tracker.trackTexture(50, 'texture');
    expect(tracker.allocatedBytesEstimate).toBe(151);
    tracker.release(buffer);
    expect(tracker.allocatedBytesEstimate).toBe(50);
  });
});

