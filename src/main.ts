import { createFixedLoop } from './engine/core/loop';
import { WeatherEffects } from './engine/effects/particles';
import { GpuUnavailableError, initGpu } from './engine/gpu/device';
import { CameraControls } from './engine/input/cameraControls';
import { IsoCamera } from './engine/renderer/camera';
import { Renderer } from './engine/renderer/renderer';
import { GpuTimer, Profiler } from './engine/profiler';
import { loadAssets } from './game/assets';
import { createAudio } from './game/audio';
import { FirstSnowScene, SCENE_ASSETS, applyBlueHour } from './game/firstSnow';
import { createHud, type UiTestBridge } from './game/ui/hud';

interface DevBridge {
  ready: boolean;
  error?: string;
  adapter?: unknown;
  frame?: number;
  stats?: Record<string, unknown>;
  assetErrors?: string[];
  /** Dev-only: place the camera for deterministic screenshots (numbers only, no eval). */
  setView?: (x: number, z: number, zoom: number) => void;
  ui?: UiTestBridge;
}
const bridge: DevBridge = { ready: false };
(window as unknown as { __dt: DevBridge }).__dt = bridge;

function showFallback(message: string): void {
  const msg = document.getElementById('fallback-msg');
  if (msg) msg.textContent = message;
  document.getElementById('fallback')?.classList.add('show');
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('gpu') as HTMLCanvasElement;
  const gpu = await initGpu(canvas);
  const renderer = new Renderer(gpu);
  const profiler = new Profiler();
  const gpuTimer = new GpuTimer(gpu.device, gpu.adapter.timestampQuery);
  renderer.timer = gpuTimer;
  const camera = new IsoCamera();
  const weather = new WeatherEffects(renderer);
  renderer.addContributor(weather);
  applyBlueHour(renderer);
  const audio = createAudio();
  const reducedMotionPreference = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const devUiBridge = import.meta.env.DEV ? (bridge.ui = { widgets: [], ambient: false }) : undefined;
  const hud = await createHud(renderer, canvas, weather, audio, reducedMotionPreference, devUiBridge);
  renderer.addOverlay(hud);
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) void hud.dispose(); // keep the HUD alive for back/forward-cache restores
  });

  const assets = await loadAssets(SCENE_ASSETS);
  const scene = new FirstSnowScene(renderer, weather, assets.meshes);
  camera.target.x = camera.current.x = -0.2;
  camera.target.z = camera.current.z = -0.4;
  camera.target.zoom = camera.current.zoom = 1.2;
  const controls = new CameraControls(canvas, camera);
  controls.shouldIgnore = (x, y) => hud.hitTest(x, y);

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    renderer.resize(canvas.width, canvas.height);
  };
  resize();
  new ResizeObserver(resize).observe(canvas);

  weather.reducedMotion = hud.reducedMotion;

  let frames = 0;
  let time = 0;
  let timeBase = 0; // keeps animation time continuous across loop resets (tab hidden -> visible)
  // Fixed 60 Hz simulation (ECS state), presentation every animation frame (ENGINE.md: ECS contract).
  const loop = createFixedLoop({
    update(dt, simTime) {
      time = timeBase + simTime;
      scene.update(time, hud.reducedMotion);
      void dt;
    },
    render(_alpha, frameDt) {
      controls.update(frameDt);
      hud.update(frameDt);
      weather.reducedMotion = hud.reducedMotion;
      camera.update(frameDt, hud.reducedMotion);
      weather.update(frameDt, time, camera);
      scene.extract();
      renderer.setCompositeTime(time);
      renderer.render(camera, time);
      if (frameDt > 0) profiler.recordFrame(frameDt * 1000, renderer.lastEncodeMs);
      frames++;
      bridge.frame = frames;
      const profile = profiler.snapshot(gpuTimer.snapshot());
      bridge.stats = {
        ...renderer.stats,
        snow: weather.activeSnowParticles,
        smoke: weather.activeSmokeParticles,
        lights: renderer.frame.lightCount,
        fps: profile.avgFps,
        p50: profile.p50,
        p95: profile.p95,
        p99: profile.p99,
        onePercentLowFps: profile.onePercentLowFps,
        cpuEncodeMs: profile.cpuEncodeMs,
        gpu: profile.gpu,
        allocatedBytesEstimate: profile.allocatedBytesEstimate,
      };
    },
  });

  let running = true;
  const tick = (now: number): void => {
    if (!running) return;
    loop.tick(now / 1000);
    requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
    } else if (!running) {
      running = true;
      timeBase = time;
      loop.reset();
      requestAnimationFrame(tick);
    }
  });
  gpu.lost.then((info) => {
    running = false;
    if (info.reason !== 'destroyed') showFallback(`The GPU device was lost (${info.message || info.reason}). Please reload the page.`);
  });
  requestAnimationFrame(tick);
  if (import.meta.env.DEV) {
    bridge.setView = (x: number, z: number, zoom: number): void => {
      if (![x, z, zoom].every(Number.isFinite)) return;
      camera.target.x = camera.current.x = x;
      camera.target.z = camera.current.z = z;
      camera.target.zoom = camera.current.zoom = Math.min(camera.maxZoom, Math.max(camera.minZoom, zoom));
      camera.clampTarget();
    };
  }
  bridge.ready = true;
  bridge.adapter = gpu.adapter;
  bridge.assetErrors = assets.errors;
}

boot().catch((e: unknown) => {
  console.error(e);
  showFallback(e instanceof GpuUnavailableError ? e.message : `Something went wrong starting the renderer: ${String(e)}`);
  bridge.ready = false;
  bridge.error = String(e);
});
