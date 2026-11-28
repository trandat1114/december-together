import type { IsoCamera } from '../renderer/camera';
import type { PassContributor, Renderer } from '../renderer/renderer';
import commonWgsl from '../renderer/shaders/common.wgsl?raw';
import particlesWgsl from './particles.wgsl?raw';

/** Snow density presets (world-space flakes, ART_BIBLE §7). Final counts are decided by profiling. */
export const SNOW_PRESETS = { off: 0, low: 1400, cozy: 5200, high: 12000 } as const;
export type SnowPreset = keyof typeof SNOW_PRESETS;

const DEFAULT_CAPACITY = 12000;
const FOREGROUND_FRACTION = 0.04;
/** Vertical centre of the snow volume: from 12 above the islands to 12 below their tops. */
const SNOW_CENTER_Y = 2;
const SMOKE_PER_EMITTER = 56;
const MAX_EMITTERS = 8;
const PARTICLE_BYTES = 32;
const SIM_BYTES = 16 * 5 + 16 * MAX_EMITTERS + 16;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WeatherEffects implements PassContributor {
  /**
   * Half extents of the camera-relative snow volume (world units). The volume reaches below the island tops so
   * snow keeps falling past the rims of the floating islands. Horizontal extent may follow the zoom: the compute
   * pass rescales flake offsets by the change so the distribution stays uniform (no empty ring when zooming out).
   */
  extent: [number, number, number] = [15, 12, 15];
  /** Base horizontal extent at default zoom (flake size grows with extent / base). */
  readonly baseExtent = 15;
  private lastExtent = 15;
  wind: [number, number] = [0.22, 0.12];
  fallScale = 1;
  reducedMotion = false;
  private preset: SnowPreset = 'cozy';
  private snowCount: number = SNOW_PRESETS.cozy;
  private emitters: [number, number, number][] = [];
  private clearZone: [number, number, number, number] = [0, 0, 0, 0];
  private readonly sim = new Float32Array(SIM_BYTES / 4);
  private readonly device: GPUDevice;
  private readonly simBuffer: GPUBuffer;
  private readonly snowBuffer: GPUBuffer;
  private readonly smokeBuffer: GPUBuffer;
  private readonly csSnow: GPUComputePipeline;
  private readonly csSmoke: GPUComputePipeline;
  private readonly rSnow: GPURenderPipeline;
  private readonly rSmoke: GPURenderPipeline;
  private readonly computeGroup: GPUBindGroup;
  private readonly frameGroup: GPUBindGroup;
  private readonly readGroup: GPUBindGroup;
  private center: [number, number, number] = [0, 0, 0];
  private fgCenter: [number, number, number] = [0, 0, 0];
  private dt = 0;
  private time = 0;

  /** Maximum snow particles this instance can simulate (buffer size); the game uses 12k, the benchmark more. */
  readonly capacity: number;

  constructor(private readonly renderer: Renderer, seed = 2026, capacity = DEFAULT_CAPACITY) {
    this.capacity = capacity;
    const MAX_SNOW = capacity;
    const d = (this.device = renderer.device);
    this.simBuffer = d.createBuffer({ size: SIM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'weather-sim' });
    this.snowBuffer = d.createBuffer({ size: MAX_SNOW * PARTICLE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'snow' });
    this.smokeBuffer = d.createBuffer({ size: SMOKE_PER_EMITTER * MAX_EMITTERS * PARTICLE_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, label: 'smoke' });

    // deterministic seeded initial distribution inside a unit cube; positions are wrapped into the volume on the GPU
    const rnd = mulberry32(seed);
    const init = new Float32Array(MAX_SNOW * 8);
    for (let i = 0; i < MAX_SNOW; i++) {
      const o = i * 8;
      init[o] = (rnd() * 2 - 1) * this.extent[0];
      init[o + 1] = (rnd() * 2 - 1) * this.extent[1] + SNOW_CENTER_Y;
      init[o + 2] = (rnd() * 2 - 1) * this.extent[2];
      init[o + 3] = 0.022 + rnd() * rnd() * 0.04; // size
      init[o + 4] = 0;
      init[o + 5] = 0.55 + rnd() * 0.6; // fall speed
      init[o + 6] = 0;
      init[o + 7] = rnd(); // seed
    }
    d.queue.writeBuffer(this.snowBuffer, 0, init);
    d.queue.writeBuffer(this.smokeBuffer, 0, new Float32Array(SMOKE_PER_EMITTER * MAX_EMITTERS * 8));

    const module = d.createShaderModule({ code: commonWgsl + particlesWgsl, label: 'particles.wgsl' });
    const C = GPUShaderStage.COMPUTE;
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const computeBGL = d.createBindGroupLayout({
      label: 'weather-compute',
      entries: [
        { binding: 0, visibility: C, buffer: { type: 'uniform' } },
        { binding: 1, visibility: C, buffer: { type: 'uniform' } },
        { binding: 2, visibility: C, buffer: { type: 'storage' } },
        { binding: 3, visibility: C, buffer: { type: 'storage' } },
      ],
    });
    const frameBGL = d.createBindGroupLayout({
      label: 'weather-frame',
      entries: [
        { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
        { binding: 1, visibility: VF, buffer: { type: 'uniform' } },
      ],
    });
    const readBGL = d.createBindGroupLayout({
      label: 'weather-read',
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const computeLayout = d.createPipelineLayout({ bindGroupLayouts: [computeBGL] });
    this.csSnow = d.createComputePipeline({ label: 'cs-snow', layout: computeLayout, compute: { module, entryPoint: 'cs_snow' } });
    this.csSmoke = d.createComputePipeline({ label: 'cs-smoke', layout: computeLayout, compute: { module, entryPoint: 'cs_smoke' } });
    const renderLayout = d.createPipelineLayout({ bindGroupLayouts: [frameBGL, readBGL] });
    const blend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
    const mkRender = (vs: string, label: string): GPURenderPipeline =>
      d.createRenderPipeline({
        label,
        layout: renderLayout,
        vertex: { module, entryPoint: vs },
        fragment: { module, entryPoint: 'fs_billboard', targets: [{ format: renderer.hdrFormat, blend }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: { format: renderer.depthFormat, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: renderer.sampleCount },
      });
    this.rSnow = mkRender('vs_snow', 'r-snow');
    this.rSmoke = mkRender('vs_smoke', 'r-smoke');
    this.computeGroup = d.createBindGroup({
      layout: computeBGL,
      entries: [
        { binding: 0, resource: { buffer: renderer.frameBuffer } },
        { binding: 1, resource: { buffer: this.simBuffer } },
        { binding: 2, resource: { buffer: this.snowBuffer } },
        { binding: 3, resource: { buffer: this.smokeBuffer } },
      ],
    });
    this.frameGroup = d.createBindGroup({
      layout: frameBGL,
      entries: [
        { binding: 0, resource: { buffer: renderer.frameBuffer } },
        { binding: 1, resource: { buffer: this.simBuffer } },
      ],
    });
    this.readGroup = d.createBindGroup({
      layout: readBGL,
      entries: [
        { binding: 0, resource: { buffer: this.snowBuffer } },
        { binding: 1, resource: { buffer: this.smokeBuffer } },
      ],
    });
  }

  get snowPreset(): SnowPreset {
    return this.preset;
  }

  get activeSnowParticles(): number {
    return this.snowCount;
  }

  get activeSmokeParticles(): number {
    return this.emitters.length * SMOKE_PER_EMITTER;
  }

  setSnowPreset(p: SnowPreset): void {
    this.preset = p;
    this.snowCount = Math.min(SNOW_PRESETS[p], this.capacity);
  }

  /** Explicit particle count (benchmark sweeps); clamped to capacity. */
  setSnowCount(n: number): void {
    this.snowCount = Math.max(0, Math.min(Math.floor(n), this.capacity));
  }

  setSmokeEmitters(points: [number, number, number][]): void {
    this.emitters = points.slice(0, MAX_EMITTERS);
  }

  /** A snowless climate zone (the tropical island): flakes fade out inside radius, over a soft edge. */
  setClearZone(x: number, z: number, radius: number, soft: number): void {
    this.clearZone = [x, z, Math.max(0, radius), Math.max(0.01, soft)];
  }

  /** Advance simulation parameters (called once per rendered frame). */
  update(dt: number, time: number, camera: IsoCamera): void {
    this.dt = Math.min(dt, 0.1);
    this.time = time;
    this.center = [camera.current.x, SNOW_CENTER_Y, camera.current.z];
    const f = camera.forward;
    this.fgCenter = [camera.current.x - f[0] * 20, SNOW_CENTER_Y + 4 - f[1] * 20, camera.current.z - f[2] * 20];
  }

  compute(enc: GPUCommandEncoder): void {
    const s = this.sim;
    const fall = this.reducedMotion ? 0.35 : this.fallScale;
    const windScale = this.reducedMotion ? 0.3 : 1;
    s.set([this.center[0], this.center[1], this.center[2], this.dt], 0);
    s.set([this.extent[0], this.extent[1], this.extent[2], this.time], 4);
    // wind.z carries the horizontal rescale factor for this frame (extent change)
    const rescale = this.lastExtent > 0 ? this.extent[0] / this.lastExtent : 1;
    this.lastExtent = this.extent[0];
    s.set([this.wind[0] * windScale, this.wind[1] * windScale, rescale, fall], 8);
    const fgStart = Math.floor(this.snowCount * (1 - FOREGROUND_FRACTION));
    s.set([this.fgCenter[0], this.fgCenter[1], this.fgCenter[2], fgStart], 12);
    s.set([this.snowCount, SMOKE_PER_EMITTER, this.emitters.length, this.reducedMotion ? 1 : 0], 16);
    for (let i = 0; i < MAX_EMITTERS; i++) {
      const e = this.emitters[i] ?? [0, -100, 0];
      s.set([e[0], e[1], e[2], 0], 20 + i * 4);
    }
    s.set(this.clearZone, 20 + MAX_EMITTERS * 4);
    this.device.queue.writeBuffer(this.simBuffer, 0, s);
    const p = enc.beginComputePass({ label: 'weather' });
    p.setBindGroup(0, this.computeGroup);
    if (this.snowCount > 0) {
      p.setPipeline(this.csSnow);
      p.dispatchWorkgroups(Math.ceil(this.snowCount / 64));
    }
    const smoke = this.emitters.length * SMOKE_PER_EMITTER;
    if (smoke > 0) {
      p.setPipeline(this.csSmoke);
      p.dispatchWorkgroups(Math.ceil(smoke / 64));
    }
    p.end();
  }

  draw(pass: GPURenderPassEncoder): void {
    pass.setBindGroup(0, this.frameGroup);
    pass.setBindGroup(1, this.readGroup);
    const smoke = this.emitters.length * SMOKE_PER_EMITTER;
    if (smoke > 0) {
      pass.setPipeline(this.rSmoke);
      pass.draw(6, smoke);
    }
    if (this.snowCount > 0) {
      pass.setPipeline(this.rSnow);
      pass.draw(6, this.snowCount);
    }
  }
}
