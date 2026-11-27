export interface FrameStatistics {
  frames: number;
  elapsedMs: number;
  avgFps: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  onePercentLowFps: number | null;
  cpuEncodeMs: number | null;
}

function finitePositive(values: readonly number[]): number[] {
  return values.filter((value) => Number.isFinite(value) && value > 0);
}

/** Linear-interpolated percentile. p is in the inclusive range [0, 1]. */
export function percentile(values: readonly number[], p: number): number | null {
  if (!Number.isFinite(p) || p < 0 || p > 1) {
    throw new Error('Percentile p must be a finite number between 0 and 1.');
  }
  const sorted = finitePositive(values).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0]!;
  const position = p * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const fraction = position - lower;
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * fraction;
}

export function averageFps(frameTimesMs: readonly number[]): number | null {
  const valid = finitePositive(frameTimesMs);
  const elapsedMs = valid.reduce((sum, value) => sum + value, 0);
  return valid.length > 0 && elapsedMs > 0 ? (valid.length * 1000) / elapsedMs : null;
}

/**
 * 1% low is the reciprocal of the mean duration of the slowest 1% frames.
 * The sample count is rounded up so short samples still have one slow frame.
 */
export function onePercentLowFps(frameTimesMs: readonly number[]): number | null {
  const valid = finitePositive(frameTimesMs).sort((a, b) => b - a);
  if (valid.length === 0) return null;
  const slowCount = Math.max(1, Math.ceil(valid.length * 0.01));
  const slowMean = valid.slice(0, slowCount).reduce((sum, value) => sum + value, 0) / slowCount;
  return slowMean > 0 ? 1000 / slowMean : null;
}

export function frameStatistics(frameTimesMs: readonly number[], cpuEncodeMs: readonly number[] = []): FrameStatistics {
  const valid = finitePositive(frameTimesMs);
  const elapsedMs = valid.reduce((sum, value) => sum + value, 0);
  const encodes = cpuEncodeMs.filter((value) => Number.isFinite(value) && value >= 0);
  return {
    frames: valid.length,
    elapsedMs,
    avgFps: valid.length > 0 && elapsedMs > 0 ? (valid.length * 1000) / elapsedMs : null,
    p50: percentile(valid, 0.5),
    p95: percentile(valid, 0.95),
    p99: percentile(valid, 0.99),
    onePercentLowFps: onePercentLowFps(valid),
    cpuEncodeMs: encodes.length > 0 ? encodes.reduce((sum, value) => sum + value, 0) / encodes.length : null,
  };
}

/** Fixed-size, allocation-free-on-recording frame timing history. */
export class FrameTimeRing {
  readonly capacity: number;
  private readonly times: Float64Array;
  private readonly encodes: Float64Array;
  private next = 0;
  private count = 0;
  private totalFrames = 0;

  constructor(capacity = 600) {
    if (!Number.isInteger(capacity) || capacity <= 0) throw new Error('Frame ring capacity must be a positive integer.');
    this.capacity = capacity;
    this.times = new Float64Array(capacity);
    this.encodes = new Float64Array(capacity);
  }

  record(frameTimeMs: number, cpuEncodeMs = 0): void {
    if (!Number.isFinite(frameTimeMs) || frameTimeMs <= 0) return;
    this.times[this.next] = frameTimeMs;
    this.encodes[this.next] = Number.isFinite(cpuEncodeMs) && cpuEncodeMs >= 0 ? cpuEncodeMs : 0;
    this.next = (this.next + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
    this.totalFrames += 1;
  }

  get frames(): number {
    return this.totalFrames;
  }

  get size(): number {
    return this.count;
  }

  values(): number[] {
    const result: number[] = [];
    const start = this.count === this.capacity ? this.next : 0;
    for (let i = 0; i < this.count; i += 1) result.push(this.times[(start + i) % this.capacity]!);
    return result;
  }

  encodeValues(): number[] {
    const result: number[] = [];
    const start = this.count === this.capacity ? this.next : 0;
    for (let i = 0; i < this.count; i += 1) result.push(this.encodes[(start + i) % this.capacity]!);
    return result;
  }

  stats(): FrameStatistics {
    return frameStatistics(this.values(), this.encodeValues());
  }

  reset(): void {
    this.next = 0;
    this.count = 0;
    this.totalFrames = 0;
  }
}

