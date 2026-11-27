import { createQuery, extractRenderables, InstanceBatches, registerCoreComponents, World, addComponent } from '../engine/ecs';
import { WeatherEffects } from '../engine/effects/particles';
import { GpuUnavailableError, initGpu } from '../engine/gpu/device';
import { IsoCamera } from '../engine/renderer/camera';
import { Renderer, type OverlayContributor } from '../engine/renderer/renderer';
import { GpuTimer, Profiler } from '../engine/profiler';
import { frameStatistics } from '../engine/profiler/statistics';
import { loadAssets } from '../game/assets';
import { FirstSnowScene, SCENE_ASSETS, applyBlueHour } from '../game/firstSnow';
import {
  deviationNote,
  earlyStopReason,
  ProtocolStepScheduler,
  shouldSkipLargerSteps,
  type EarlyStopReason,
  type ProtocolConfig,
} from './protocol';
import {
  createEmptyGpuTimes,
  exportCsv,
  exportJson,
  skippedRow,
  type BenchmarkDocument,
  type BenchmarkEnvironment,
  type BenchmarkRow,
  type BenchmarkWorkload,
} from './results';

const SEED = 2026;
const ALLOCATION_CAP = 512 * 1024 * 1024;
const TOTAL_CAP_MS = 4 * 60 * 1000;
const FULL_PROTOCOL: ProtocolConfig = { warmupMs: 3_000, sampleMs: 5_000, samples: 3, cooldownMs: 1_000 };
const SMOKE_PROTOCOL: ProtocolConfig = { warmupMs: 500, sampleMs: 1_000, samples: 1, cooldownMs: 250 };
const SNOW_STEPS = [2_000, 10_000, 50_000, 250_000, 1_000_000];
const MESH_STEPS = [1_000, 10_000, 100_000];
const ECS_STEPS = [1_000, 10_000, 100_000, 1_000_000];

interface StepDefinition {
  workload: BenchmarkWorkload;
  count: number;
}

interface EcsRuntime {
  world: World;
  stores: ReturnType<typeof registerCoreComponents>;
  query: ReturnType<typeof createQuery>;
  batches: InstanceBatches;
  extractionMs: number[];
}

interface BenchmarkBridge {
  ready: boolean;
  running: boolean;
  status: string;
  results?: BenchmarkDocument;
  error?: string;
  start?: () => void;
  stop?: () => void;
}

const bridge: BenchmarkBridge = { ready: false, running: false, status: 'loading' };
(window as unknown as { __dtBenchmark: BenchmarkBridge }).__dtBenchmark = bridge;

function el<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Benchmark element #${id} is missing.`);
  return element as T;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function meshInstanceCapacity(device: GPUDevice): number {
  return Math.max(1, Math.floor(Number(device.limits.maxBufferSize) / 32));
}

function snowCapacity(device: GPUDevice): number {
  return Math.max(1, Math.min(
    1_000_000,
    Math.floor(Number(device.limits.maxStorageBufferBindingSize) / 32),
    Math.floor(Number(device.limits.maxBufferSize) / 32),
  ));
}

function makeSteps(smoke: boolean, device: GPUDevice): StepDefinition[] {
  const snowMax = snowCapacity(device);
  const meshMax = meshInstanceCapacity(device);
  const cap = (values: readonly number[], maximum: number): number[] => values.filter((value) => value <= maximum);
  const snow = cap(smoke ? [Math.min(2_000, snowMax)] : SNOW_STEPS, snowMax);
  const meshes = cap(smoke ? [Math.min(1_000, meshMax)] : MESH_STEPS, meshMax);
  const ecs = smoke ? [1_000] : ECS_STEPS;
  return [
    ...snow.map((count) => ({ workload: 'gpu-snow' as const, count })),
    ...meshes.map((count) => ({ workload: 'mesh-instances' as const, count })),
    ...ecs.map((count) => ({ workload: 'ecs-cpu' as const, count })),
  ];
}

class ProgressOverlay implements OverlayContributor {
  private readonly rect: GPUBuffer;
  private readonly fillColor: GPUBuffer;
  private readonly trackColor: GPUBuffer;
  private readonly trackGroup: GPUBindGroup;
  private readonly fillGroup: GPUBindGroup;
  private progress = 0;

  constructor(private readonly renderer: Renderer) {
    const d = renderer.device;
    const module = d.createShaderModule({
      label: 'benchmark-progress-quad',
      code: `
        struct Rect { value: vec4<f32> };
        struct Color { value: vec4<f32> };
        @group(0) @binding(0) var<uniform> rect: Rect;
        @group(0) @binding(1) var<uniform> color: Color;
        @vertex fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
          var p = array<vec2<f32>, 6>(
            vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
            vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0)
          );
          return vec4<f32>(p[index] * rect.value.zw + rect.value.xy, 0.0, 1.0);
        }
        @fragment fn fs() -> @location(0) vec4<f32> { return color.value; }
      `,
    });
    const uniform = (label: string, values: readonly number[]): GPUBuffer => {
      const buffer = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label });
      d.queue.writeBuffer(buffer, 0, new Float32Array(values));
      return buffer;
    };
    this.rect = uniform('benchmark-progress-rect', [-0.1, -0.9, 0.75, 0.025]);
    this.fillColor = uniform('benchmark-progress-fill', [0.96, 0.72, 0.32, 0.95]);
    this.trackColor = uniform('benchmark-progress-track', [0.08, 0.12, 0.18, 0.85]);
    const layout = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    const pipeline = d.createRenderPipeline({
      label: 'benchmark-progress',
      layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: renderer.swapFormat, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
      primitive: { topology: 'triangle-list' },
    });
    this.trackGroup = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: this.rect } }, { binding: 1, resource: { buffer: this.trackColor } }] });
    this.fillGroup = d.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: this.rect } }, { binding: 1, resource: { buffer: this.fillColor } }] });
    this.pipeline = pipeline;
  }

  private readonly pipeline: GPURenderPipeline;

  setProgress(value: number): void {
    this.progress = Math.max(0, Math.min(1, value));
  }

  draw(pass: GPURenderPassEncoder): void {
    const d = this.renderer.device;
    d.queue.writeBuffer(this.rect, 0, new Float32Array([-0.1, -0.9, 0.75, 0.025]));
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.trackGroup);
    pass.draw(6);
    d.queue.writeBuffer(this.rect, 0, new Float32Array([-0.85 + this.progress * 0.75, -0.9, this.progress * 0.75, 0.025]));
    pass.setBindGroup(0, this.fillGroup);
    pass.draw(6);
  }
}

class BenchmarkApp {
  private readonly canvas = el<HTMLCanvasElement>('gpu');
  private readonly output = el<HTMLElement>('output');
  private readonly progress = el<HTMLElement>('progress-label');
  private readonly startButton = el<HTMLButtonElement>('start');
  private readonly stopButton = el<HTMLButtonElement>('stop');
  private readonly exportJsonButton = el<HTMLButtonElement>('export-json');
  private readonly exportCsvButton = el<HTMLButtonElement>('export-csv');
  private readonly smoke: boolean;
  private readonly protocol: ProtocolConfig;
  private readonly gpu: Awaited<ReturnType<typeof initGpu>>;
  private readonly renderer: Renderer;
  private readonly camera = new IsoCamera();
  private readonly weather: WeatherEffects;
  private readonly scene: FirstSnowScene;
  private readonly profiler = new Profiler();
  private readonly gpuTimer: GpuTimer;
  private readonly overlay: ProgressOverlay;
  private readonly steps: StepDefinition[];
  private readonly environment: BenchmarkEnvironment;
  private readonly meshData: Float32Array;
  private readonly meshId: number;
  private readonly meshDraws = [{ mesh: 0, first: 0, count: 0 }];
  private ecs: EcsRuntime | null = null;
  private scheduler: ProtocolStepScheduler | null = null;
  private stepIndex = -1;
  private rows: BenchmarkRow[] = [];
  private sampleTimes: number[] = [];
  private sampleEncodes: number[] = [];
  private allSampleTimes: number[] = [];
  private allSampleEncodes: number[] = [];
  private sampleExtracts: number[] = [];
  private validSamples = 0;
  private previousTime = 0;
  private runStartedAt = 0;
  private lastStepStart = 0;
  private running = false;
  private stoppingReason: EarlyStopReason | null = null;
  private uncapturedGpuError = false;
  private currentTime = 0;
  private raf = 0;

  private constructor(gpu: Awaited<ReturnType<typeof initGpu>>, smoke: boolean, meshes: Record<string, import('../engine/assets/pack').PackedMesh>) {
    this.gpu = gpu;
    this.smoke = smoke;
    this.protocol = smoke ? SMOKE_PROTOCOL : FULL_PROTOCOL;
    this.renderer = new Renderer(gpu);
    this.gpuTimer = new GpuTimer(gpu.device, gpu.adapter.timestampQuery);
    this.renderer.timer = this.gpuTimer;
    this.overlay = new ProgressOverlay(this.renderer);
    this.renderer.addOverlay(this.overlay);
    this.weather = new WeatherEffects(this.renderer, SEED, snowCapacity(gpu.device));
    this.renderer.addContributor(this.weather);
    applyBlueHour(this.renderer);
    this.environment = {
      seed: SEED,
      timestamp: new Date().toISOString(),
      userAgent: navigator.userAgent,
      resolution: { width: 0, height: 0 },
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      quality: 'benchmark-default',
      adapter: gpu.adapter,
      timestampSupport: gpu.adapter.timestampQuery,
      timestampPrecision: this.gpuTimer.precisionNote,
    };
    this.steps = makeSteps(smoke, gpu.device);
    this.meshData = new Float32Array(Math.max(1, Math.min(meshInstanceCapacity(gpu.device), 100_000)) * 8);
    this.scene = new FirstSnowScene(this.renderer, this.weather, meshes);
    this.meshId = this.renderer.addMesh(meshes.pine_a ?? this.scene.terrain.buildMesh(30, 16), 'benchmark-mesh');
    this.prepareMeshData();
    this.trackAllocations();
    this.bindUi();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    gpu.device.addEventListener('uncapturederror', () => { this.uncapturedGpuError = true; });
  }

  static async create(smoke: boolean): Promise<BenchmarkApp> {
    const canvas = el<HTMLCanvasElement>('gpu');
    const gpu = await initGpu(canvas);
    const assets = await loadAssets(SCENE_ASSETS);
    return new BenchmarkApp(gpu, smoke, assets.meshes);
  }

  private prepareMeshData(): void {
    const count = this.meshData.length / 8;
    const side = Math.ceil(Math.sqrt(count));
    const tint = new Uint32Array(this.meshData.buffer);
    for (let i = 0; i < count; i += 1) {
      const x = (i % side) - side / 2;
      const z = Math.floor(i / side) - side / 2;
      const base = i * 8;
      this.meshData[base] = x * 0.55;
      this.meshData[base + 1] = 0;
      this.meshData[base + 2] = z * 0.55;
      this.meshData[base + 3] = 0;
      this.meshData[base + 4] = 0.45;
      tint[base + 5] = 0xffffffff;
      this.meshData[base + 6] = 0;
      this.meshData[base + 7] = 0;
    }
  }

  private trackAllocations(): void {
    const maxSnow = snowCapacity(this.gpu.device);
    this.profiler.allocations.trackBuffer(maxSnow * 32, 'WeatherEffects snow storage estimate');
    this.profiler.allocations.trackBuffer(56 * 4 * 32, 'WeatherEffects smoke storage estimate');
    this.profiler.allocations.trackBuffer(16 * 9, 'WeatherEffects simulation uniforms estimate');
    const w = Math.max(1, this.canvas.width);
    const h = Math.max(1, this.canvas.height);
    this.profiler.allocations.trackTexture(2048 * 2048 * 4, 'shadow depth estimate');
    this.profiler.allocations.trackTexture(w * h * (8 * 4 + 8 + 4), 'HDR/MSAA/depth target estimate');
    this.profiler.allocations.trackTexture(w * h * 8 * (1 / 4 + 1 / 16 + 1 / 64 + 1 / 256 + 1 / 1024), 'bloom target estimate');
  }

  private bindUi(): void {
    this.startButton.addEventListener('click', () => this.start());
    this.stopButton.addEventListener('click', () => this.stop('stopped'));
    this.exportJsonButton.addEventListener('click', () => this.download('benchmark.json', exportJson(this.document())));
    this.exportCsvButton.addEventListener('click', () => this.download('benchmark.csv', exportCsv(this.rows)));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.stop('stopped');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.stop('hidden-tab');
    });
  }

  private download(filename: string, content: string): void {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    this.renderer.resize(this.canvas.width, this.canvas.height);
    this.environment.resolution = { width: this.canvas.width, height: this.canvas.height };
  }

  start(): void {
    if (this.running || this.steps.length === 0) return;
    this.rows = [];
    this.stepIndex = -1;
    this.running = true;
    this.stoppingReason = null;
    this.runStartedAt = performance.now();
    // The first RAF after WebGPU setup can be delayed by browser startup; do not
    // treat that bootstrap gap as a workload frame.
    this.previousTime = 0;
    this.advanceStep(this.runStartedAt);
    bridge.running = true;
    bridge.status = 'running';
    this.startButton.disabled = true;
    this.stopButton.disabled = false;
    this.renderStatus('running');
  }

  stop(reason: EarlyStopReason = 'stopped'): void {
    if (!this.running) return;
    this.stoppingReason = reason;
    this.running = false;
    this.finishCurrent(reason === 'stopped' || reason === 'hidden-tab' ? 'stopped' : 'error', `stopped: ${reason}`);
    for (let i = this.stepIndex + 1; i < this.steps.length; i += 1) {
      const step = this.steps[i]!;
      this.rows.push(skippedRow(step.workload, step.count, `skipped after ${reason}`));
    }
    this.complete(reason === 'stopped' || reason === 'hidden-tab' ? 'stopped' : 'error');
  }

  private advanceStep(now: number): void {
    this.stepIndex += 1;
    if (this.stepIndex >= this.steps.length) {
      this.complete('complete');
      return;
    }
    const step = this.steps[this.stepIndex]!;
    this.scheduler = new ProtocolStepScheduler(this.protocol);
    this.scheduler.start(now);
    this.lastStepStart = now;
    this.sampleTimes = [];
    this.sampleEncodes = [];
    this.allSampleTimes = [];
    this.allSampleEncodes = [];
    this.sampleExtracts = [];
    this.validSamples = 0;
    this.profiler.reset();
    this.ecs = null;
    if (step.workload === 'gpu-snow') {
      this.weather.setSnowCount(step.count);
    } else if (step.workload === 'mesh-instances') {
      this.meshDraws[0]!.mesh = this.meshId;
      this.meshDraws[0]!.count = step.count;
      this.renderer.setInstances(this.meshData, step.count, this.meshDraws);
    } else {
      this.ecs = this.createEcs(step.count);
    }
    this.renderStatus(`step ${this.stepIndex + 1}/${this.steps.length}: ${step.workload} ${step.count.toLocaleString()}`);
  }

  private createEcs(count: number): EcsRuntime {
    const world = new World(count);
    const stores = registerCoreComponents(world);
    for (let i = 0; i < count; i += 1) {
      const entity = world.create();
      addComponent(stores.Transform, entity, { x: i % 256, z: Math.floor(i / 256), scale: 1 });
      addComponent(stores.Renderable, entity, { mesh: 0, flags: 1 });
    }
    return { world, stores, query: createQuery(world, [stores.Transform, stores.Renderable] as const), batches: new InstanceBatches(count, 1), extractionMs: [] };
  }

  private tick(now: number): void {
    const hasPreviousFrame = this.previousTime > 0;
    const dt = hasPreviousFrame ? Math.max(0, Math.min(0.25, (now - this.previousTime) / 1000)) : 0;
    this.previousTime = now;
    this.currentTime += dt;
    if (this.running && this.scheduler) {
      const elapsed = now - this.runStartedAt;
      if (elapsed > TOTAL_CAP_MS) {
        this.stop('stopped');
      } else if (this.uncapturedGpuError) {
        this.stop('gpu-error');
      } else {
        const oldPhase = this.scheduler.currentPhase;
        const oldSample = this.scheduler.currentSample;
        const tick = this.scheduler.advance(now);
        if (oldPhase === 'sample' && (tick.phase !== 'sample' || tick.sampleIndex !== oldSample)) this.finalizeSample();
        const budgetReason = earlyStopReason({
          p95Ms: this.profiler.frames.stats().p95,
          allocatedBytesEstimate: this.profiler.allocations.allocatedBytesEstimate,
          allocationCapBytes: ALLOCATION_CAP,
        });
        if (budgetReason && shouldSkipLargerSteps(budgetReason)) this.stop(budgetReason);
        if (tick.phase === 'sample' && (oldPhase !== 'sample' || tick.sampleIndex !== oldSample)) {
          this.sampleExtracts = [];
          this.profiler.reset();
          if (oldPhase !== 'sample') this.gpuTimer.beginWindow();
        }
        if (tick.phase === 'sample' && dt > 0) this.recordSampleFrame(dt * 1000);
        if (tick.completed) {
          this.finishCurrent('ok', deviationNote(this.protocol, this.smoke));
          this.advanceStep(now);
        }
      }
    }

    const step = this.steps[this.stepIndex];
    if (step?.workload === 'mesh-instances') {
      this.renderer.setInstances(this.meshData, step.count, this.meshDraws);
    } else {
      this.scene.extract();
    }
    this.weather.update(dt, this.currentTime, this.camera);
    this.renderer.setCompositeTime(this.currentTime);
    this.renderer.render(this.camera, this.currentTime);
    if (this.running && this.scheduler) {
      const phase = this.scheduler.currentPhase;
      const stepElapsed = Math.max(0, now - this.lastStepStart);
      const total = this.protocol.warmupMs + this.protocol.sampleMs * this.protocol.samples + this.protocol.cooldownMs;
      const progress = (this.stepIndex + Math.min(1, stepElapsed / Math.max(1, total))) / Math.max(1, this.steps.length);
      this.overlay.setProgress(progress);
      this.progress.textContent = `${phase} · ${Math.round(progress * 100)}%`;
    }
    this.raf = requestAnimationFrame((time) => this.tick(time));
  }

  private recordSampleFrame(frameMs: number): void {
    // A browser can deliver the first RAF after a phase boundary late while
    // the tab is being brought to the foreground. Exclude that one bootstrap
    // gap; subsequent >100 ms frames remain a real over-budget stop signal.
    if (this.profiler.frames.size === 0 && frameMs > 100) return;
    this.profiler.recordFrame(frameMs, this.renderer.lastEncodeMs);
    this.sampleTimes.push(frameMs);
    this.sampleEncodes.push(this.renderer.lastEncodeMs);
    this.allSampleTimes.push(frameMs);
    this.allSampleEncodes.push(this.renderer.lastEncodeMs);
    if (this.ecs) {
      const start = performance.now();
      extractRenderables(this.ecs.world, this.ecs.stores, this.ecs.query, this.ecs.batches);
      const elapsed = performance.now() - start;
      this.sampleExtracts.push(elapsed);
      this.ecs.extractionMs.push(elapsed);
    }
  }

  private finalizeSample(): void {
    if (this.sampleTimes.length === 0) return;
    this.validSamples += 1;
    const stats = frameStatistics(this.allSampleTimes, this.allSampleEncodes);
    if (stats.p95 !== null && stats.p95 > 100) this.stoppingReason = 'frame-budget';
    this.sampleTimes = [];
    this.sampleEncodes = [];
  }

  private finishCurrent(status: BenchmarkRow['status'], note: string): void {
    const step = this.steps[this.stepIndex];
    if (!step || this.rows.some((row) => row.workload === step.workload && row.count === step.count && row.status !== 'skipped')) return;
    if (this.scheduler?.currentPhase === 'sample') this.finalizeSample();
    const stats = frameStatistics(this.allSampleTimes, this.allSampleEncodes);
    const aggregate = stats.frames > 0 ? stats : this.profiler.frames.stats();
    const ecsNote = this.ecs ? `; ecsExtractMedianMs=${median(this.ecs.extractionMs) ?? 'null'}` : '';
    const gpuWindow = this.gpuTimer.endWindow();
    const gpuNote = this.gpuTimer.supported ? `; gpuSamples=${gpuWindow.samples} (median per pass)` : '; gpu=unavailable (no timestamp-query)';
    const row: BenchmarkRow = {
      workload: step.workload,
      count: step.count,
      validSamples: this.validSamples,
      frames: aggregate.frames,
      avgFps: aggregate.avgFps,
      p50: aggregate.p50,
      p95: aggregate.p95,
      p99: aggregate.p99,
      onePercentLowFps: aggregate.onePercentLowFps,
      cpuEncodeMs: aggregate.cpuEncodeMs,
      gpu: step.workload === 'ecs-cpu' ? null : (this.gpuTimer.supported ? gpuWindow.times : createEmptyGpuTimes()),
      drawCalls: this.renderer.stats.drawCalls,
      instances: this.renderer.stats.instances,
      triangles: this.renderer.stats.triangles,
      allocatedBytesEstimate: this.profiler.allocations.allocatedBytesEstimate,
      status,
      note: `${note}${ecsNote}${step.workload === 'ecs-cpu' ? '' : gpuNote}`,
    };
    this.rows.push(row);
    this.sampleTimes = [];
    this.sampleEncodes = [];
    this.allSampleTimes = [];
    this.allSampleEncodes = [];
  }

  private complete(status: string): void {
    cancelAnimationFrame(this.raf);
    this.running = false;
    bridge.running = false;
    bridge.status = status;
    bridge.results = this.document();
    this.startButton.disabled = false;
    this.stopButton.disabled = true;
    this.renderStatus(status);
  }

  private document(): BenchmarkDocument {
    return {
      schemaVersion: 'dt-12.v1',
      protocol: { ...this.protocol, totalCapMs: TOTAL_CAP_MS },
      environment: this.environment,
      rows: this.rows,
    };
  }

  private renderStatus(status: string): void {
    bridge.status = status;
    const doc = this.document();
    this.output.textContent = `${status}\n${JSON.stringify(doc, null, 2)}`;
  }

  run(): void {
    this.bridgeStart();
    this.raf = requestAnimationFrame((time) => this.tick(time));
  }

  private bridgeStart(): void {
    bridge.ready = true;
    bridge.start = () => this.start();
    bridge.stop = () => this.stop('stopped');
    this.startButton.disabled = false;
    this.stopButton.disabled = true;
    this.renderStatus('ready');
    if (this.smoke) this.start();
    this.gpu.lost.then((info) => {
      if (info.reason !== 'destroyed' && this.running) this.stop('device-lost');
    });
  }
}

async function boot(): Promise<void> {
  const smoke = new URLSearchParams(location.search).get('smoke') === '1';
  try {
    const app = await BenchmarkApp.create(smoke);
    app.run();
  } catch (error) {
    bridge.status = 'error';
    bridge.error = String(error);
    const message = error instanceof GpuUnavailableError ? error.message : `Benchmark could not start: ${String(error)}`;
    el<HTMLElement>('fallback-msg').textContent = message;
    el<HTMLElement>('fallback').classList.add('show');
    console.error(error);
  }
}

void boot();

