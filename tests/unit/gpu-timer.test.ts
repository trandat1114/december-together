import { describe, expect, it } from 'vitest';
import { GpuTimer } from '../../src/engine/profiler/gpuTimer';

// Minimal WebGPU globals for node.
const g = globalThis as unknown as Record<string, unknown>;
g.GPUBufferUsage ??= { QUERY_RESOLVE: 0x200, COPY_SRC: 0x4, COPY_DST: 0x8, MAP_READ: 0x1 };
g.GPUMapMode ??= { READ: 1 };

interface PendingMap {
  resolve: () => void;
  buffer: { data: BigUint64Array };
}

function mockDevice(): { device: GPUDevice; pending: PendingMap[] } {
  const pending: PendingMap[] = [];
  const device = {
    features: new Set(['timestamp-query']),
    createQuerySet: () => ({ destroy() {} }),
    createBuffer: (d: { size: number }) => {
      const buffer = {
        data: new BigUint64Array(d.size / 8),
        mapAsync() {
          return new Promise<void>((resolve) => pending.push({ resolve, buffer }));
        },
        getMappedRange() {
          return buffer.data.buffer;
        },
        unmap() {},
        destroy() {},
      };
      return buffer;
    },
  };
  return { device: device as unknown as GPUDevice, pending };
}

const encoder = { resolveQuerySet() {}, copyBufferToBuffer() {} } as unknown as GPUCommandEncoder;

function frame(t: GpuTimer): boolean {
  const w = t.timestampWrites('shadow', 'both');
  t.timestampWrites('main', 'both');
  t.resolve(encoder);
  t.submitted();
  return w !== undefined;
}

describe('GpuTimer', () => {
  it('keeps sampling after the readback ring was exhausted (regression: frozen timings)', async () => {
    const { device, pending } = mockDevice();
    const timer = new GpuTimer(device, true, 3);
    expect([frame(timer), frame(timer), frame(timer)]).toEqual([true, true, true]);
    expect(frame(timer)).toBe(false); // ring full: this frame is skipped
    expect(timer.skippedFrames).toBe(1);
    // complete the first readback with 2 ms of shadow and 5 ms of main pass work
    const first = pending.shift()!;
    first.buffer.data.set([0n, 2_000_000n, 2_000_000n, 7_000_000n, 7_000_000n, 7_000_000n, 7_000_000n, 7_000_000n]);
    first.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(timer.snapshot().shadow).toBeCloseTo(2);
    expect(timer.snapshot().main).toBeCloseTo(5);
    // a slot is free again, so the next frame must be timed
    expect(frame(timer)).toBe(true);
    const next = pending.pop()!;
    next.buffer.data.set([0n, 1_000_000n, 1_000_000n, 10_000_000n, 10_000_000n, 10_000_000n, 10_000_000n, 10_000_000n]);
    next.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(timer.snapshot().main).toBeCloseTo(9);
    expect(timer.samples).toBe(2);
  });

  it('reports every GPU field as unavailable (null) without timestamp-query', () => {
    const { device } = mockDevice();
    const timer = new GpuTimer(device, false);
    expect(timer.timestampWrites('main', 'both')).toBeUndefined();
    expect(Object.values(timer.snapshot()).every((v) => v === null)).toBe(true);
  });
});
