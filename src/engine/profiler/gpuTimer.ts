import type { PassTimer } from '../renderer/renderer';

export const GPU_PASS_NAMES = ['shadow', 'main', 'bloom', 'composite'] as const;
export type GpuPassName = (typeof GPU_PASS_NAMES)[number];

export interface GpuPassTimes {
  shadow: number | null;
  main: number | null;
  bloom: number | null;
  composite: number | null;
  total: number | null;
}

/** Small state-only ring used by the WebGPU timer and unit-tested without WebGPU. */
export class ReadbackRing {
  private readonly states: ('free' | 'in-flight')[];

  constructor(size = 3) {
    if (!Number.isInteger(size) || size < 3) throw new Error('GPU readback ring must have at least three slots.');
    this.states = Array.from({ length: size }, () => 'free');
  }

  tryAcquire(): number | null {
    const index = this.states.findIndex((state) => state === 'free');
    if (index < 0) return null;
    this.states[index] = 'in-flight';
    return index;
  }

  release(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.states.length) throw new Error('Invalid GPU readback ring slot.');
    this.states[index] = 'free';
  }

  get available(): number {
    return this.states.filter((state) => state === 'free').length;
  }

  get size(): number {
    return this.states.length;
  }
}

interface TimerSlot {
  readonly resolve: GPUBuffer;
  readonly readback: GPUBuffer;
}

const QUERY_COUNT = GPU_PASS_NAMES.length * 2;
const QUERY_BYTES = QUERY_COUNT * 8;

function emptyTimes(): GpuPassTimes {
  return { shadow: null, main: null, bloom: null, composite: null, total: null };
}

/**
 * Optional timestamp-query timer. It never waits in the render loop: readback
 * is mapped only after submit and a buffer is returned to the ring after the
 * asynchronous map operation resolves.
 */
export class GpuTimer implements PassTimer {
  readonly supported: boolean;
  readonly precisionNote = 'GPU timestamp values may be quantized by the browser or adapter.';
  private readonly device: GPUDevice;
  private readonly querySet: GPUQuerySet | null;
  private readonly slots: TimerSlot[] = [];
  private readonly ring: ReadbackRing | null;
  private activeSlot: number | null = null;
  private active = false;
  private frameAttempted = false;
  private latestTimes: GpuPassTimes = emptyTimes();
  /** Frames not timed because every readback slot was still in flight (diagnostic). */
  skippedFrames = 0;
  /** Completed GPU samples (diagnostic; proves the timer keeps sampling). */
  samples = 0;
  private window: GpuPassTimes[] = [];
  private windowOpen = false;

  constructor(device: GPUDevice, timestampQuery: boolean, ringSize = 6) {
    this.device = device;
    this.supported = timestampQuery && device.features.has('timestamp-query');
    if (!this.supported) {
      this.querySet = null;
      this.ring = null;
      return;
    }

    this.querySet = device.createQuerySet({ type: 'timestamp', count: QUERY_COUNT, label: 'dt-profiler-timestamps' });
    this.ring = new ReadbackRing(ringSize);
    for (let i = 0; i < ringSize; i += 1) {
      this.slots.push({
        resolve: device.createBuffer({ size: QUERY_BYTES, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC, label: `dt-timestamp-resolve-${i}` }),
        readback: device.createBuffer({ size: QUERY_BYTES, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, label: `dt-timestamp-readback-${i}` }),
      });
    }
  }

  timestampWrites(pass: string, edge: 'begin' | 'end' | 'both'): GPURenderPassTimestampWrites | undefined {
    if (!this.supported || this.querySet === null || this.ring === null) return undefined;
    const passIndex = GPU_PASS_NAMES.indexOf(pass as GpuPassName);
    if (passIndex < 0) return undefined;
    if (this.frameAttempted && this.activeSlot === null) return undefined;
    if (this.activeSlot === null) {
      this.frameAttempted = true;
      this.activeSlot = this.ring.tryAcquire();
      this.active = this.activeSlot !== null;
    }
    if (!this.active || this.activeSlot === null) return undefined;
    const base = passIndex * 2;
    return {
      querySet: this.querySet,
      beginningOfPassWriteIndex: edge === 'end' ? undefined : base,
      endOfPassWriteIndex: edge === 'begin' ? undefined : base + 1,
    };
  }

  resolve(encoder: GPUCommandEncoder): void {
    if (!this.supported || this.querySet === null || this.activeSlot === null || !this.active) return;
    const slot = this.slots[this.activeSlot];
    if (!slot) return;
    encoder.resolveQuerySet(this.querySet, 0, QUERY_COUNT, slot.resolve, 0);
    encoder.copyBufferToBuffer(slot.resolve, 0, slot.readback, 0, QUERY_BYTES);
  }

  submitted(): void {
    // Always end the frame: a frame skipped because the ring was full must not block timing of later frames.
    const attempted = this.frameAttempted;
    this.frameAttempted = false;
    if (!this.supported || this.activeSlot === null || this.ring === null) {
      if (attempted) this.skippedFrames += 1;
      return;
    }
    const slotIndex = this.activeSlot;
    const slot = this.slots[slotIndex];
    this.activeSlot = null;
    this.active = false;
    this.frameAttempted = false;
    if (!slot) return;

    void slot.readback.mapAsync(GPUMapMode.READ).then(() => {
      const values = new BigUint64Array(slot.readback.getMappedRange());
      const next = emptyTimes();
      const starts: bigint[] = [];
      const ends: bigint[] = [];
      for (let i = 0; i < GPU_PASS_NAMES.length; i += 1) {
        starts[i] = values[i * 2] ?? 0n;
        ends[i] = values[i * 2 + 1] ?? 0n;
      }
      for (let i = 0; i < GPU_PASS_NAMES.length; i += 1) {
        const delta = (ends[i] ?? 0n) - (starts[i] ?? 0n);
        const name = GPU_PASS_NAMES[i]!;
        next[name] = delta >= 0n ? Number(delta) / 1_000_000 : null;
      }
      const first = starts[0] ?? 0n;
      const last = ends[GPU_PASS_NAMES.length - 1] ?? 0n;
      next.total = last >= first ? Number(last - first) / 1_000_000 : null;
      this.latestTimes = next;
      this.samples += 1;
      if (this.windowOpen && this.window.length < 8192) this.window.push(next);
      slot.readback.unmap();
    }).catch(() => {
      // Device loss or an invalidated readback makes this sample unavailable.
    }).finally(() => {
      this.ring?.release(slotIndex);
    });
  }

  /** Start collecting every completed sample (benchmark sampling phase). */
  beginWindow(): void {
    this.window = [];
    this.windowOpen = true;
  }

  /** Stop collecting; returns the per-pass median over the window (null when no samples arrived). */
  endWindow(): { times: GpuPassTimes; samples: number } {
    this.windowOpen = false;
    const out = emptyTimes();
    const keys = [...GPU_PASS_NAMES, 'total'] as const;
    for (const k of keys) {
      const v = this.window.map((t) => t[k]).filter((x): x is number => x !== null).sort((a, b) => a - b);
      out[k] = v.length ? v[Math.floor((v.length - 1) / 2)]! : null;
    }
    return { times: out, samples: this.window.length };
  }

  snapshot(): GpuPassTimes {
    return { ...this.latestTimes };
  }

  unavailable(): GpuPassTimes {
    return emptyTimes();
  }

  dispose(): void {
    for (const slot of this.slots) {
      slot.resolve.destroy();
      slot.readback.destroy();
    }
    this.querySet?.destroy();
  }
}

