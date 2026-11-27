import type { GpuPassTimes } from './gpuTimer';
import { AllocationTracker } from './allocations';
import { FrameTimeRing, type FrameStatistics } from './statistics';

export { AllocationTracker } from './allocations';
export type { AllocationKind, AllocationRecord } from './allocations';
export { GpuTimer, GPU_PASS_NAMES, ReadbackRing } from './gpuTimer';
export type { GpuPassName, GpuPassTimes } from './gpuTimer';
export { FrameTimeRing, averageFps, frameStatistics, onePercentLowFps, percentile } from './statistics';
export type { FrameStatistics } from './statistics';

export interface ProfilerSnapshot extends FrameStatistics {
  gpu: GpuPassTimes;
  allocatedBytesEstimate: number;
}

/** Main-thread profiler facade used by the game dev bridge and benchmark. */
export class Profiler {
  readonly frames: FrameTimeRing;
  readonly allocations = new AllocationTracker();

  constructor(capacity = 600) {
    this.frames = new FrameTimeRing(capacity);
  }

  recordFrame(frameTimeMs: number, cpuEncodeMs: number): void {
    this.frames.record(frameTimeMs, cpuEncodeMs);
  }

  snapshot(gpu: GpuPassTimes | null = null): ProfilerSnapshot {
    return {
      ...this.frames.stats(),
      gpu: gpu ?? { shadow: null, main: null, bloom: null, composite: null, total: null },
      allocatedBytesEstimate: this.allocations.allocatedBytesEstimate,
    };
  }

  reset(): void {
    this.frames.reset();
  }
}

