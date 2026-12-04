import { createFixedLoop } from './engine/core/loop';
import { WeatherEffects } from './engine/effects/particles';
import { GpuUnavailableError, initGpu } from './engine/gpu/device';
import { CameraControls } from './engine/input/cameraControls';
import { IsoCamera, ISO_ELEVATION, type CameraBounds, type CameraMode } from './engine/renderer/camera';
import { Renderer } from './engine/renderer/renderer';
import { GpuTimer, Profiler } from './engine/profiler';
import { AmbientDrift } from './game/ambientDrift';
import { loadAssets } from './game/assets';
import { createAudio } from './game/audio';
import { FirstSnowScene, NET, SCENE_ASSETS, applyBlueHour } from './game/firstSnow';
import { entityIndex, type Entity } from './engine/ecs';
import { SNOW_PRESETS } from './engine/effects/particles';
import { installLife } from './game/life';
import { EggHunt } from './game/eggHunt';
import { updateNameTags, type TagLabel } from './game/nameTags';
import { createHud, type HouseSelection, type UiTestBridge } from './game/ui/hud';
import { InteriorStore, interiorHouseKey } from './game/interior';
import { createLoadingScreen } from './engine/ui/loading';
import { registerServiceWorker } from './engine/ui/serviceWorker';

interface DevBridge {
  ready: boolean;
  error?: string;
  adapter?: unknown;
  frame?: number;
  boots?: number;
  stats?: Record<string, unknown>;
  assetErrors?: string[];
  /** Dev-only: place the camera for deterministic screenshots (numbers only, no eval). */
  setView?: (x: number, z: number, zoom: number) => void;
  cameraYaw?: () => number;
  /** dev: world position of Santa's sleigh */
  santa?: () => [number, number, number] | null;
  /** dev: world position of a bicycle */
  bike?: (i: number) => [number, number] | null;
  houses?: () => { id: string; island: string; x: number; z: number }[];
  locations?: () => { id: string; island: string; x: number; z: number }[];
  houseScreen?: (index: number) => [number, number] | null;
  locationScreen?: (index: number) => [number, number] | null;
  /** dev: [x, z, rotY, swayAmplitude] of every villager (jitter probe) */
  people?: () => number[];
  activities?: () => Record<string, number>;
  peopleDebug?: () => [string, number, number][];
  stuckEvents?: () => number;
  snowmen?: () => number[][];
  cars?: () => number[];
  /** dev: longest continuous wait any vehicle has had (the traffic deadlock breaker replans at 8 s) */
  trafficWait?: () => number;
  /** dev: villagers on a carriageway away from zebra crossings ([x, z, onBridge] each) */
  onRoad?: () => number[];
  onRoadWhy?: () => string[];
  /** dev: traffic probe numbers (longest standstill, passes, breaker uses, cars in junction boxes) */
  traffic?: () => Record<string, number> | null;
  trafficDiag?: () => unknown[];
  bikesXZ?: () => number[][];
  bikeSparkles?: () => number[];
  bikeExhaust?: () => number[];
  bikeFlames?: () => number[];
  /** dev: per bicycle [lateral weave, active wheelie, completed overtakes] */
  bikeStunts?: () => number[][];
  /** dev: per bicycle [rider mode, rider value, passenger mode or -1, passenger value or -1] */
  bikeStates?: () => number[][];
  /** dev: scripted Thanh Hưng / cô Năm / nhanle01 ride transfer state */
  motorbikeStory?: () => { state: string; stateSeconds: number; elapsed: number; passengerTransferred: boolean } | null;
  catDecor?: () => number[][];
  eggHunt?: () => { found: number; total: number; remaining: number };
  eggSpots?: () => number[][];
  eggScreen?: (index: number) => [number, number] | null;
  trafficWorst?: () => unknown;
  /** dev: level crossings [x, z, state (0 clear, 1 warning, 2 closed, 3 opening), boom down 0..1, eta s] each */
  crossings?: () => number[][];
  /** dev: traffic lights, per approach [pole x, z, aspect (0 red, 1 amber, 2 green), controller, phase, line x, z] */
  signals?: () => number[][];
  /** dev: vehicles and villagers waiting for a train right now (and x, z of each such villager) */
  trainWaits?: () => { vehicles: number; people: number; at: number[] };
  /** Dev-only: RMS level of the master bus (0..1) to verify audio is produced. */
  audioLevel?: () => number;
  /** Dev-only: exercise the device-loss recovery path. */
  simulateDeviceLoss?: () => void;
  ui?: UiTestBridge;
}
const bridge: DevBridge = { ready: false, boots: 0 };
(window as unknown as { __dt: DevBridge }).__dt = bridge;
const loading = createLoadingScreen();
registerServiceWorker();

/** Audio lives outside the GPU session so music keeps playing across a device recovery. */
const audio = createAudio();
const MAX_DEVICE_RECOVERIES = 1;
let recoveries = 0;

function fallbackSteps(): string[] {
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod/i.test(ua)) {
    return [
      'Cập nhật trình duyệt và hệ điều hành lên phiên bản mới nhất.',
      'Tắt chế độ tiết kiệm pin nếu trình duyệt đang hạn chế tăng tốc đồ họa.',
      'Mở lại trang bằng Chrome, Edge hoặc Safari có hỗ trợ WebGPU rồi bấm “Đã bật rồi — thử lại”.',
    ];
  }
  if (/Edg\//i.test(ua)) {
    return [
      'Mở menu ⋯ → Settings → System and performance.',
      'Bật “Use graphics acceleration when available”.',
      'Bấm Restart để khởi động lại Edge, sau đó mở lại game.',
    ];
  }
  if (/Chrome\//i.test(ua)) {
    return [
      'Mở menu ⋮ → Settings → System.',
      'Bật “Use graphics acceleration when available”.',
      'Bấm Relaunch để khởi động lại Chrome, sau đó mở lại game.',
    ];
  }
  if (/Firefox\//i.test(ua)) {
    return [
      'Mở Settings → General → Performance.',
      'Bật “Use hardware acceleration when available”.',
      'Khởi động lại Firefox, sau đó mở lại game.',
    ];
  }
  return [
    'Mở phần Settings/Preferences của trình duyệt.',
    'Bật Hardware acceleration hoặc Graphics acceleration.',
    'Khởi động lại trình duyệt rồi mở lại game.',
  ];
}

function installFallbackActions(): void {
  const enable = document.getElementById('fallback-enable');
  const retry = document.getElementById('fallback-retry');
  const help = document.getElementById('fallback-help');
  const steps = document.getElementById('fallback-steps');
  if (!(enable instanceof HTMLButtonElement) || !(retry instanceof HTMLButtonElement) || !(help instanceof HTMLElement) || !(steps instanceof HTMLOListElement)) return;

  steps.replaceChildren(...fallbackSteps().map((step) => {
    const item = document.createElement('li');
    item.textContent = step;
    return item;
  }));
  enable.addEventListener('click', () => {
    help.hidden = !help.hidden;
    enable.setAttribute('aria-expanded', String(!help.hidden));
    if (!help.hidden) steps.querySelector('li')?.scrollIntoView({ block: 'nearest' });
  });
  enable.setAttribute('aria-expanded', 'false');
  retry.addEventListener('click', () => {
    retry.disabled = true;
    retry.textContent = 'Đang thử lại…';
    window.location.reload();
  });
}

installFallbackActions();

function showFallback(message: string): void {
  loading.hide();
  const msg = document.getElementById('fallback-msg');
  if (msg) msg.textContent = message;
  document.getElementById('fallback')?.classList.add('show');
}

type LostHandler = (message: string, dispose: () => void) => void;

async function boot(onLost: LostHandler): Promise<void> {
  loading.update(0.04, 'Preparing the winter sky');
  const params = new URLSearchParams(location.search);
  const noUi = import.meta.env.DEV && params.has('noui'); // evidence renders without UI (ART_BIBLE §8)
  const canvas = document.getElementById('gpu') as HTMLCanvasElement;
  const gpu = await initGpu(canvas);
  loading.update(0.14, 'Preparing the winter sky');
  const renderer = new Renderer(gpu);
  const profiler = new Profiler();
  const gpuTimer = new GpuTimer(gpu.device, gpu.adapter.timestampQuery);
  renderer.timer = gpuTimer;
  const camera = new IsoCamera();
  const weather = new WeatherEffects(renderer);
  renderer.addContributor(weather);
  applyBlueHour(renderer);
  const reducedMotionPreference = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const devUiBridge = import.meta.env.DEV ? (bridge.ui = { widgets: [], ambient: false }) : undefined;
  const interiorStore = new InteriorStore();
  const hud = await createHud(renderer, canvas, weather, audio, reducedMotionPreference, devUiBridge, interiorStore);
  loading.update(0.29, 'Setting the village controls');
  if (!noUi) renderer.addOverlay(hud);
  const onPageHide = (e: PageTransitionEvent): void => {
    if (!e.persisted) void hud.dispose(); // keep the HUD alive for back/forward-cache restores
  };
  window.addEventListener('pagehide', onPageHide);

  const assets = await loadAssets(SCENE_ASSETS, (loaded, total) => {
    const ratio = total === 0 ? 1 : loaded / total;
    loading.update(0.29 + ratio * 0.53, total === 0 ? 'Loading village assets' : `Loading village assets · ${loaded}/${total}`);
  });
  loading.update(0.86, 'Building the village paths');
  const scene = new FirstSnowScene(renderer, weather, assets.meshes);
  const eggHunt = new EggHunt(scene);
  hud.setEggHunt(eggHunt.progress.found, eggHunt.progress.total);
  let followedCharacter: Entity | null = null;
  let life: ReturnType<typeof installLife> | null = null;
  const clearCharacterFocus = (): void => {
    followedCharacter = null;
    life?.villagers.setPlayerControl(null);
    scene.setCharacterFocus(null);
    camera.exitCharacterView();
  };
  const focusCharacter = (mode: Exclude<CameraMode, 'isometric'>, character: Entity): void => {
    const i = entityIndex(character);
    const x = scene.c.Transform.x[i]!;
    const z = scene.c.Transform.z[i]!;
    const rot = scene.c.Transform.rotY[i]!;
    if (mode === 'third-person') camera.enterThirdPerson(x, z, rot);
    else camera.enterFirstPerson(x, z, rot);
    camera.clampTarget();
  };
  let savedVillageCamera: { x: number; z: number; zoom: number; yaw: number; bounds: CameraBounds; minZoom: number; maxZoom: number } | null = null;
  let savedActivityCamera: { x: number; z: number; zoom: number; yaw: number; bounds: CameraBounds; minZoom: number; maxZoom: number } | null = null;
  hud.onInteriorState = (state): void => {
    clearCharacterFocus();
    scene.setInteriorState(state);
    if (state && !savedVillageCamera) {
      savedVillageCamera = {
        x: camera.target.x,
        z: camera.target.z,
        zoom: camera.target.zoom,
        yaw: camera.target.yaw,
        bounds: { ...camera.bounds },
        minZoom: camera.minZoom,
        maxZoom: camera.maxZoom,
      };
      camera.bounds = { minX: -5.4, maxX: 5.4, minZ: -3.9, maxZ: 3.9 };
      camera.minZoom = 0.95;
      camera.maxZoom = 2.5;
      camera.target.x = camera.current.x = 0;
      camera.target.z = camera.current.z = 0;
      camera.target.zoom = camera.current.zoom = 1.62;
      camera.target.yaw = camera.current.yaw = Math.PI / 4;
      camera.rebuild();
    } else if (!state && savedVillageCamera) {
      const saved = savedVillageCamera;
      camera.bounds = saved.bounds;
      camera.minZoom = saved.minZoom;
      camera.maxZoom = saved.maxZoom;
      camera.target.x = camera.current.x = saved.x;
      camera.target.z = camera.current.z = saved.z;
      camera.target.zoom = camera.current.zoom = saved.zoom;
      camera.target.yaw = camera.current.yaw = saved.yaw;
      camera.rebuild();
      savedVillageCamera = null;
    }
  };
  hud.onActivityState = (state): void => {
    clearCharacterFocus();
    scene.setActivityState(state);
    if (!state || state.kind !== 'woodcut') {
      if (!state && savedActivityCamera) {
        const saved = savedActivityCamera;
        camera.bounds = saved.bounds;
        camera.minZoom = saved.minZoom;
        camera.maxZoom = saved.maxZoom;
        camera.target.x = camera.current.x = saved.x;
        camera.target.z = camera.current.z = saved.z;
        camera.target.zoom = camera.current.zoom = saved.zoom;
        camera.target.yaw = camera.current.yaw = saved.yaw;
        camera.rebuild();
        savedActivityCamera = null;
      }
      return;
    }
    if (!savedActivityCamera) {
      savedActivityCamera = {
        x: camera.target.x,
        z: camera.target.z,
        zoom: camera.target.zoom,
        yaw: camera.target.yaw,
        bounds: { ...camera.bounds },
        minZoom: camera.minZoom,
        maxZoom: camera.maxZoom,
      };
      camera.bounds = { minX: state.x - 7, maxX: state.x + 7, minZ: state.z - 7, maxZ: state.z + 7 };
      camera.minZoom = 0.75;
      camera.maxZoom = 2.5;
    }
    camera.target.x = camera.current.x = state.x;
    camera.target.z = camera.current.z = state.z;
    camera.target.zoom = camera.current.zoom = 1.52;
    camera.rebuild();
  };
  hud.onHouseAction = (action: 'play' | 'decorate', house: HouseSelection): void => {
    hud.openInterior(house, action);
  };
  life = installLife(scene, (message, seconds) => hud.setScenarioNotice(message, seconds));
  loading.update(0.92, 'Waking the village');
  // archipelago: pan across all islands, zoom far out to see the whole world
  camera.bounds = { minX: -135, maxX: 135, minZ: -135, maxZ: 135 };
  camera.minZoom = 0.07;
  camera.target.x = camera.current.x = 3;
  camera.target.z = camera.current.z = 3;
  camera.target.zoom = camera.current.zoom = 0.6;
  const controls = new CameraControls(canvas, camera);
  controls.shouldIgnore = (x, y) => !noUi && hud.hitTest(x, y);
  controls.onClick = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / Math.max(1, rect.height)) * 2;
    const point = camera.groundPointAt(ndcX, ndcY);
    if (!point) return;
    if (hud.interiorOpen) {
      hud.handleInteriorGroundClick(point[0], point[2]);
      return;
    }
    const character = life ? scene.characterAt(point[0], point[2], life.mainCharacters) : null;
    if (character && life) {
      followedCharacter = character;
      life.villagers.setPlayerControl(character);
      scene.setCharacterFocus(character);
      // Preserve the established click-to-first-person entry; V or 2 switches to the chase camera.
      focusCharacter('first-person', character);
      return;
    }
    const house = scene.houseAt(point[0], point[2]);
    const activityPlace = scene.activityAt(point[0], point[2]);
    const location = house ?? activityPlace;
    if (location) {
      clearCharacterFocus();
      hud.setHousePrompt({ id: location.id, island: location.island, x: location.x, z: location.z, key: interiorHouseKey(location) });
      return;
    }
    if (!eggHunt.collectAt(point[0], point[2])) return;
    const progress = eggHunt.progress;
    hud.setEggHunt(progress.found, progress.total, progress.remaining === 0 ? 'All found!' : 'Found!');
  };
  const drift = new AmbientDrift(camera);
  controls.onInteract = () => {
    drift.interact();
    // In a character camera, pointer/keyboard input changes the view without dropping the selected hero.
    if (!camera.isCharacterView) clearCharacterFocus();
  };
  controls.onExitFirstPerson = () => clearCharacterFocus();
  controls.onCycleCamera = () => {
    if (!followedCharacter || !life || !scene.world.isAlive(followedCharacter)) return;
    focusCharacter(camera.isFirstPerson ? 'third-person' : 'first-person', followedCharacter);
  };
  controls.onSetCameraMode = (mode) => {
    if (mode === 'isometric') {
      clearCharacterFocus();
      return;
    }
    if (!followedCharacter || !life || !scene.world.isAlive(followedCharacter)) return;
    focusCharacter(mode, followedCharacter);
  };

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    renderer.resize(canvas.width, canvas.height);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);

  weather.reducedMotion = hud.reducedMotion;

  const labelPool: TagLabel[] = [];
  let bellTimer = 25;
  let lastWind = -1;
  if (life) life.onBikeBell = (x, z) => audio.sfx.bikeBell(Math.max(0, 1 - Math.hypot(camera.current.x - x, camera.current.z - z) / (22 / Math.max(0.35, camera.current.zoom))));
  const WEATHER = {
    calm: { wx: 0.06, wz: 0.04, storm: 0, fall: 0.8, snow: 0.8, fog: 1.05 },
    breezy: { wx: 0.22, wz: 0.12, storm: 0.22, fall: 1, snow: 1, fog: 1 },
    blizzard: { wx: 1.9, wz: 1.05, storm: 1, fall: 1.8, snow: 2.3, fog: 0.62 },
  } as const;
  const weatherNow: Record<"wx" | "wz" | "storm" | "fall" | "snow" | "fog", number> = { ...WEATHER[hud.settings.weather] };
  let frames = 0;
  let statsLive = false;
  let time = 0;
  // Simulation stays deterministic at 60 Hz; shader-only motion needs the real render clock so heads do not
  // hold for several display frames on 120/144 Hz screens and then jump.
  let renderTime = 0;
  let timeBase = 0; // keeps animation time continuous across loop resets (tab hidden -> visible)
  // Fixed 60 Hz simulation (ECS state), presentation every animation frame (ENGINE.md: ECS contract).
  const loop = createFixedLoop({
    update(_dt, simTime) {
      time = timeBase + simTime;
      if (camera.isThirdPerson && followedCharacter && life && scene.world.isAlive(followedCharacter)) {
        const movement = controls.readMovement();
        life.villagers.movePlayer(movement.forward, movement.strafe, camera.target.yaw, _dt);
      }
      scene.update(time, hud.reducedMotion);
      if (followedCharacter && life && scene.world.isAlive(followedCharacter)) {
        if (!camera.isFirstPerson) {
          const i = entityIndex(followedCharacter);
          camera.target.x = scene.c.Transform.x[i]!;
          camera.target.z = scene.c.Transform.z[i]!;
          camera.clampTarget();
        }
      } else if (followedCharacter) {
        clearCharacterFocus();
      }
    },
    render(alpha, frameDt) {
      renderTime += Math.max(0, frameDt);
      controls.update(frameDt);
      weather.reducedMotion = hud.reducedMotion;
      drift.update(frameDt, hud.ambient, hud.reducedMotion);
      camera.update(frameDt, hud.reducedMotion);
      weather.update(frameDt, renderTime, camera);
      // church bells every two minutes, louder near the church; wind in the ambience follows the weather
      bellTimer -= frameDt;
      if (bellTimer <= 0) {
        bellTimer = 120;
        const [cx, cz] = scene.spots.carol ?? [0, -12];
        audio.sfx.churchBell(Math.max(0.25, 1 - Math.hypot(camera.current.x - cx, camera.current.z - cz) / 70));
      }
      if (Math.abs(weatherNow.storm - lastWind) > 0.03) {
        lastWind = weatherNow.storm;
        audio.ambience.setWindIntensity(0.4 + 0.6 * weatherNow.storm);
      }
      // weather preset (calm / breezy / blizzard) eases in: wind on the snow and smoke, gusts in the trees, fog
      const W = WEATHER[hud.settings.weather];
      const ease = Math.min(1, frameDt * 0.7);
      for (const k of ['wx', 'wz', 'storm', 'fall', 'snow', 'fog'] as const) weatherNow[k] += (W[k] - weatherNow[k]) * ease;
      const gust = 1 + weatherNow.storm * 0.45 * Math.sin(renderTime * 0.7) * Math.sin(renderTime * 0.23 + 1.3);
      weather.wind[0] = weatherNow.wx * gust;
      weather.wind[1] = weatherNow.wz * gust;
      weather.fallScale = weatherNow.fall;
      weather.setSnowCount(hud.interiorOpen ? 0 : Math.round(SNOW_PRESETS[hud.settings.snowPreset] * weatherNow.snow));
      renderer.frame.setVec('wind', weather.wind[0], weather.wind[1], weatherNow.storm, 1);
      // northern lights fade behind the clouds of a storm; their hue drifts slowly between green and violet
      renderer.frame.setVec('aurora', Math.max(0, 1 - 0.9 * weatherNow.storm), renderTime * 0.021, 0, 0);
      // fog, snow volume and shadow fit scale with the zoom so the far islands stay readable when zoomed out
      const wide = 0.95 / Math.min(0.95, camera.current.zoom);
      renderer.frame.setVec('fogParams', 14 * wide * weatherNow.fog, 23 * wide * weatherNow.fog, 1 / 2048, 0);
      weather.extent[0] = weather.extent[2] = 15 * wide;
      // Keep simulation global, but only submit nearby instances to WebGPU. The margin covers house/prop extents and
      // prevents a hard pop at the orthographic edge; world-scale meshes opt out through the always-visible flag.
      const viewRadius = camera.isCharacterView ? 58 : Math.hypot(camera.halfHeight * camera.aspect, camera.halfHeight / Math.sin(ISO_ELEVATION)) + 14;
      scene.extract(camera.current.x, camera.current.z, alpha, hud.interiorOpen ? Number.POSITIVE_INFINITY : viewRadius, hud.interiorOpen);
      // name tags above every villager and Santa, projected after the camera moved this frame
      if (life && !hud.interiorOpen) updateNameTags(life.tags, scene.c, camera, canvas.clientWidth, canvas.clientHeight, hud.worldLabels, labelPool);
      hud.update(frameDt);
      // shadow map follows the view: tighter fit (sharper shadows) when zoomed in, texel-snapped in the renderer
      renderer.shadowCenter = [camera.current.x, 0, camera.current.z];
      renderer.shadowRadius = hud.interiorOpen ? 9 : camera.isCharacterView ? 24 : Math.min(46, Math.max(8, 10.5 / camera.current.zoom + 3));
      renderer.setCompositeTime(renderTime);
      renderer.render(camera, renderTime);
      if (frameDt > 0) profiler.recordFrame(frameDt * 1000, renderer.lastEncodeMs);
      frames++;
      bridge.frame = frames;
      // the probes' stats are worked out when read: sorting the 600-frame ring four times every frame took about
      // 1.3 ms of the main thread (2026-11-30 profile), the biggest single cost in the frame
      if (statsLive) return;
      statsLive = true;
      Object.defineProperty(bridge, 'stats', { configurable: true, enumerable: true, get: () => {
      const profile = profiler.snapshot(gpuTimer.snapshot());
      return {
        ...renderer.stats,
        villagers: (life?.villagers.entities.length ?? 0) + (life?.islanders.reduce((n, v) => n + v.entities.length, 0) ?? 0),
        santa: life?.santa?.state ?? 'none',
        vehicles: life?.vehicles?.entities.length ?? 0,
        trains: (life?.rail?.trainCount ?? 0) + (life?.islandRail?.trainCount ?? 0),
        riding: life?.commuters?.riding ?? 0,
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
      } });
    },
  });

  let running = true;
  let disposed = false;
  let simulatedLoss = false;
  const tick = (now: number): void => {
    if (!running) return;
    loop.tick(now / 1000);
    requestAnimationFrame(tick);
  };
  const onVisibility = (): void => {
    if (document.hidden) {
      running = false;
    } else if (!running && !disposed) {
      running = true;
      timeBase = time;
      loop.reset();
      requestAnimationFrame(tick);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    running = false;
    resizeObserver.disconnect();
    controls.dispose();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    void hud.dispose();
    gpuTimer.dispose();
  };
  gpu.lost.then((info) => {
    running = false;
    // 'destroyed' is our own teardown; anything else is a real loss (driver reset, TDR, ...)
    if (info.reason !== 'destroyed' || simulatedLoss) onLost(info.message || String(info.reason), dispose);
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
    bridge.cameraYaw = () => camera.yawStep;
    bridge.santa = () => {
      const e = life?.santa?.entities[0];
      if (e === undefined) return null;
      const i = entityIndex(e);
      return [scene.c.Transform.x[i]!, scene.c.Transform.y[i]!, scene.c.Transform.z[i]!];
    };
    bridge.bike = (i: number) => {
      const e = life?.bikes?.entities[i * 3];
      if (e === undefined) return null;
      const k = entityIndex(e);
      return [scene.c.Transform.x[k]!, scene.c.Transform.z[k]!];
    };
    bridge.eggHunt = () => eggHunt.progress;
    bridge.eggSpots = () => eggHunt.debugSpots();
    bridge.eggScreen = (index: number) => {
      const spot = eggHunt.debugSpots()[index];
      if (!spot) return null;
      const x = spot[0]!;
      const z = spot[1]!;
      const y = scene.walkHeight(x, z) + 0.35 * spot[3]!;
      const m = camera.viewProj;
      const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
      if (Math.abs(w) < 1e-6) return null;
      const nx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w;
      const ny = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
      return [(nx * 0.5 + 0.5) * canvas.clientWidth, (0.5 - ny * 0.5) * canvas.clientHeight];
    };
    bridge.houses = () => scene.houses.map((house) => ({ id: house.id, island: house.island, x: house.x, z: house.z }));
    bridge.locations = () => [
      ...scene.houses.map((house) => ({ id: house.id, island: house.island, x: house.x, z: house.z })),
      ...scene.activityPlaces.map((place) => ({ id: place.id, island: place.island, x: place.x, z: place.z })),
    ];
    bridge.houseScreen = (index: number) => {
      const house = scene.houses[index];
      if (!house) return null;
      const x = house.x;
      const z = house.z;
      const y = scene.walkHeight(x, z) + 0.2;
      const m = camera.viewProj;
      const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
      if (Math.abs(w) < 1e-6) return null;
      const nx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w;
      const ny = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
      return [(nx * 0.5 + 0.5) * canvas.clientWidth, (0.5 - ny * 0.5) * canvas.clientHeight];
    };
    bridge.locationScreen = (index: number) => {
      const locations = [
        ...scene.houses.map((house) => ({ x: house.x, z: house.z })),
        ...scene.activityPlaces.map((place) => ({ x: place.x, z: place.z })),
      ];
      const location = locations[index];
      if (!location) return null;
      const y = scene.walkHeight(location.x, location.z) + 0.2;
      const m = camera.viewProj;
      const w = m[3]! * location.x + m[7]! * y + m[11]! * location.z + m[15]!;
      if (Math.abs(w) < 1e-6) return null;
      const nx = (m[0]! * location.x + m[4]! * y + m[8]! * location.z + m[12]!) / w;
      const ny = (m[1]! * location.x + m[5]! * y + m[9]! * location.z + m[13]!) / w;
      return [(nx * 0.5 + 0.5) * canvas.clientWidth, (0.5 - ny * 0.5) * canvas.clientHeight];
    };
    bridge.people = () => {
      const out: number[] = [];
      for (const v of life ? [life.villagers, ...life.islanders] : []) {
        for (const e of v.entities) {
          const i = entityIndex(e);
          out.push(scene.c.Transform.x[i]!, scene.c.Transform.z[i]!, scene.c.Transform.rotY[i]!, scene.c.Sway.amplitude[i] ?? 0);
        }
      }
      return out;
    };
    bridge.activities = () => {
      const counts: Record<string, number> = {};
      for (const v of life ? [life.villagers, ...life.islanders] : []) {
        for (let i = 0; i < v.entities.length; i++) {
          const a = v.debug(i).activity;
          counts[a] = (counts[a] ?? 0) + 1;
        }
      }
      return counts;
    };
    // per person, in the order of people(): activity, rig pose mode and value (probes of stuck or twitching walkers)
    // how often a walker was held up over a second and slipped through (people stuck on each other), all towns
    bridge.stuckEvents = () => (life ? [life.villagers, ...life.islanders].reduce((sum, v) => sum + v.stuckEvents, 0) : 0);
    bridge.peopleDebug = () => {
      const out: [string, number, number][] = [];
      for (const v of life ? [life.villagers, ...life.islanders] : []) {
        for (let i = 0; i < v.entities.length; i++) {
          const d = v.debug(i);
          out.push([d.activity, d.mode, d.value]);
        }
      }
      return out;
    };
    bridge.snowmen = () => scene.snowmanSites.map((s) => [s.x, s.z, scene.c.Renderable.flags[entityIndex(s.entity)] ?? 0, scene.c.Transform.scale[entityIndex(s.entity)] ?? 0]);
    bridge.cars = () => {
      // every vehicle (the probe needs all 40, not the first 16)
      const total = life?.vehicles?.entities.length ?? 0;
      const xz = new Float32Array(total * 2);
      const h = new Float32Array(total);
      const n = life?.vehicles?.positions(xz, h) ?? 0;
      return Array.from(xz.subarray(0, n * 2));
    };
    bridge.trafficWait = () => life?.vehicles?.maxWaitingSeconds ?? 0;
    // villagers standing on a carriageway away from any zebra crossing: [x, z, onBridge, activity code] each
    const zebras = NET.crossings.map((cr) => {
      const road = NET.roads.find((r) => r.spec.id === cr.road);
      const p = road?.samples.reduce((best, q) => (Math.abs(q.s - cr.s) < Math.abs(best.s - cr.s) ? q : best), road.samples[0]!);
      return p ? [p.x, p.z] : [1e9, 1e9];
    });
    const onRoadWhy: string[] = [];
    bridge.onRoadWhy = () => onRoadWhy;
    bridge.onRoad = () => {
      const out: number[] = [];
      onRoadWhy.length = 0;
      for (const v of life ? [life.villagers, ...life.islanders] : []) {
        v.entities.forEach((e, k) => {
          const i = entityIndex(e);
          const x = scene.c.Transform.x[i]!;
          const z = scene.c.Transform.z[i]!;
          if (!(NET.onRoad(x, z) || NET.onJunctionAsphalt(x, z))) return;
          if (zebras.some(([cx, cz]) => Math.hypot(x - cx!, z - cz!) < 2.4)) return;
          out.push(x, z, scene.onSpan(x, z) ? 1 : 0);
          onRoadWhy.push(v.debug(k).activity);
        });
      }
      return out;
    };
    bridge.traffic = () => (life?.vehicles?.stats ?? null) as Record<string, number> | null;
    bridge.trafficDiag = () => life?.vehicles?.diagnose() ?? [];
    bridge.bikesXZ = () => life?.bikes?.debug() ?? [];
    bridge.bikeSparkles = () => life?.bikes?.sparkleDebug() ?? [];
    bridge.bikeExhaust = () => life?.bikes?.exhaustDebug() ?? [];
    bridge.bikeFlames = () => life?.bikes?.flameDebug() ?? [];
    bridge.bikeStunts = () => life?.bikes?.stuntDebug() ?? [];
    bridge.bikeStates = () => life?.bikes?.poseDebug() ?? [];
    bridge.motorbikeStory = () => life?.motorbikeStory?.debug() ?? null;
    bridge.catDecor = () => life?.catDecor?.debugSpots() ?? [];
    bridge.trafficWorst = () => (life?.vehicles && life.vehicles.worst >= 0 ? life.vehicles.diagnose()[life.vehicles.worst] : null);
    bridge.crossings = () => {
      const cr = life?.crossings;
      if (!cr) return [];
      return cr.crossings.map((c, i) => [c.x, c.z, cr.state(i), cr.lowered(i), cr.eta(i)]);
    };
    bridge.signals = () => {
      const sg = life?.signals;
      if (!sg) return [];
      return sg.plan.approaches.map((a, k) => [a.poleX, a.poleZ, sg.aspectOf(k), a.controller, a.phase, a.x, a.z]);
    };
    bridge.trainWaits = () => {
      const at: number[] = [];
      for (const v of life ? [life.villagers, ...life.islanders] : []) v.trainWaiters(at);
      return { vehicles: life?.vehicles?.stats.trainWaiting ?? 0, people: at.length / 2, at };
    };
    bridge.audioLevel = () => audio.getLevel();
    bridge.simulateDeviceLoss = () => {
      simulatedLoss = true;
      gpu.device.destroy();
    };
  }
  bridge.boots = (bridge.boots ?? 0) + 1;
  bridge.ready = true;
  bridge.adapter = gpu.adapter;
  bridge.assetErrors = assets.errors;
  loading.complete();
}

/** Start (or restart after a device loss, at most MAX_DEVICE_RECOVERIES times). */
function start(): void {
  bridge.ready = false;
  loading.show(recoveries > 0 ? 'Rebuilding the winter village' : 'Preparing the winter village');
  boot((message, dispose) => {
    dispose();
    bridge.ready = false;
    if (recoveries < MAX_DEVICE_RECOVERIES) {
      recoveries++;
      console.warn(`[gpu] device lost (${message}); recreating the renderer (attempt ${recoveries}/${MAX_DEVICE_RECOVERIES})`);
      setTimeout(start, 500);
    } else {
      showFallback(`The GPU device was lost (${message}). Your settings are saved — please reload the page.`);
    }
  }).catch((e: unknown) => {
    console.error(e);
    showFallback(e instanceof GpuUnavailableError ? e.message : `Something went wrong starting the renderer: ${String(e)}`);
    bridge.ready = false;
    bridge.error = String(e);
  });
}

start();
