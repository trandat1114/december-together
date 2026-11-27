import { WeatherEffects } from './engine/effects/particles';
import { GpuUnavailableError, initGpu } from './engine/gpu/device';
import { CameraControls } from './engine/input/cameraControls';
import { IsoCamera } from './engine/renderer/camera';
import { Renderer } from './engine/renderer/renderer';
import { FirstSnowScene, applyBlueHour, type SceneAssets } from './game/firstSnow';
import { loadAssets } from './game/assets';

interface DevBridge {
  ready: boolean;
  error?: string;
  adapter?: unknown;
  frame?: number;
  stats?: unknown;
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
  const camera = new IsoCamera();
  const weather = new WeatherEffects(renderer);
  renderer.addContributor(weather);
  applyBlueHour(renderer);

  const assets: SceneAssets = await loadAssets(import.meta.env.BASE_URL);
  const scene = new FirstSnowScene(renderer, weather, assets);
  scene.upload();
  camera.target.x = camera.current.x = -0.4;
  camera.target.z = camera.current.z = -0.6;
  camera.target.zoom = camera.current.zoom = 1.15;
  const controls = new CameraControls(canvas, camera);

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    renderer.resize(canvas.width, canvas.height);
  };
  resize();
  new ResizeObserver(resize).observe(canvas);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  weather.reducedMotion = reducedMotion;

  let running = true;
  let last = performance.now();
  let frames = 0;
  const t0 = last;
  const tick = (now: number): void => {
    if (!running) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const time = (now - t0) / 1000;
    controls.update(dt);
    camera.update(dt, reducedMotion);
    weather.update(dt, time, camera);
    scene.update(time, reducedMotion);
    renderer.setCompositeTime(time);
    renderer.render(camera, time);
    frames++;
    bridge.frame = frames;
    bridge.stats = { ...renderer.stats, snow: weather.activeSnowParticles, smoke: weather.activeSmokeParticles };
    requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      running = false;
    } else if (!running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(tick);
    }
  });
  gpu.lost.then((info) => {
    running = false;
    if (info.reason !== 'destroyed') showFallback(`The GPU device was lost (${info.message || info.reason}). Please reload the page.`);
  });
  requestAnimationFrame(tick);
  bridge.ready = true;
  bridge.adapter = gpu.adapter;
}

boot().catch((e: unknown) => {
  console.error(e);
  showFallback(e instanceof GpuUnavailableError ? e.message : `Something went wrong starting the renderer: ${String(e)}`);
  bridge.ready = false;
  bridge.error = String(e);
});
