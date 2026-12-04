import type { GameAudio } from '../audio';
import { type SnowPreset, type WeatherEffects } from '../../engine/effects/particles';
import { contains, hitTestWidgets, nextFocusId, type LayoutWidget, type UiRect } from '../../engine/ui/layout';
import { createGlyphAtlas, type GlyphAtlas } from '../../engine/ui/atlas';
import { WEATHER_PRESETS, loadUiSettings, saveUiSettings, type UiSettings, type WeatherPreset } from '../../engine/ui/settings';
import { UiRenderer, type RectCommand, type TextCommand, type UiColor } from '../../engine/ui/renderer';
import type { OverlayContributor, Renderer } from '../../engine/renderer/renderer';
import {
  furnitureDefinition,
  furnitureDefinitions,
  ROOM_SIZE,
  type FurnitureKind,
  type FurnitureItem,
  type InteriorRenderState,
  InteriorStore,
} from '../interior';
import {
  activityActionLabel,
  activityDescription,
  activityForPlace,
  activityTitle,
  advanceActivity,
  BAKING_STEPS,
  CHURCH_STEPS,
  createActivityState,
  strikeActivity,
  type ActivityVisualState,
  type MiniGameKind,
  type MiniGameState,
} from '../minigames';

export interface UiTestWidget {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  focused: boolean;
  value: string | number | boolean;
}

export interface UiTestBridge {
  widgets: UiTestWidget[];
  ambient: boolean;
}

export interface HouseSelection {
  id: string;
  island: string;
  x: number;
  z: number;
  key: string;
}

interface HudWidget extends LayoutWidget {
  label: string;
  kind: 'button' | 'slider';
  value: string | number | boolean;
}

interface ActivitySession {
  house: HouseSelection;
  kind: MiniGameKind;
  state: MiniGameState;
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

const PALETTE = {
  nightDeep: [0.094, 0.137, 0.212, 1] as UiColor,
  nightBlue: [0.188, 0.271, 0.376, 1] as UiColor,
  ink: [0.957, 0.914, 0.839, 1] as UiColor,
  brass: [0.729, 0.580, 0.349, 1] as UiColor,
  cranberry: [0.647, 0.294, 0.275, 1] as UiColor,
  candle: [1, 0.882, 0.635, 1] as UiColor,
  amber: [0.965, 0.722, 0.365, 1] as UiColor,
  snow: [0.847, 0.898, 0.937, 1] as UiColor,
  quiet: [0.957, 0.914, 0.839, 0.72] as UiColor,
  shadow: [0, 0, 0, 0.32] as UiColor,
  wall: [0.22, 0.29, 0.39, 1] as UiColor,
  floor: [0.38, 0.25, 0.19, 1] as UiColor,
  wood: [0.57, 0.38, 0.25, 1] as UiColor,
  pine: [0.18, 0.34, 0.29, 1] as UiColor,
  paper: [0.93, 0.85, 0.72, 1] as UiColor,
};

const SNOW_LABELS: Record<SnowPreset, string> = { off: 'Off', low: 'Low', cozy: 'Cozy', high: 'High' };
const SNOW_ORDER: readonly SnowPreset[] = ['off', 'low', 'cozy', 'high'];
const WEATHER_LABELS: Record<WeatherPreset, string> = { calm: 'Calm', breezy: 'Breezy', blizzard: 'Blizzard' };
const UI_FADE_SECONDS = 0.4;
const CONTROL_HEIGHT = 48;
const CONTROL_GAP = 8;
const PAGE_MARGIN = 24;

function alpha(color: UiColor, amount: number): UiColor {
  return [color[0], color[1], color[2], Math.max(0, Math.min(1, color[3] * amount))];
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function readableNumber(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function houseLabel(id: string): string {
  const labels: Record<string, string> = {
    cottage_golden: 'Căn nhà gỗ vàng',
    cottage_b: 'Nhà gỗ bên tuyết',
    bluecottage_a: 'Nhà xanh bên hồ',
    bakery_a: 'Tiệm bánh thơm',
    church_a: 'Nhà thờ mùa đông',
    church_b: 'Nhà thờ trên quảng trường',
    tudor_a: 'Nhà Tudor nhỏ',
    barn_a: 'Nhà kho gỗ nông trại',
    woodpile_a: 'Bãi chứa gỗ',
    beachhut_a: 'Nhà nghỉ bên biển',
    mall_a: 'Gian nhà kính',
  };
  return labels[id] ?? 'Ngôi nhà ấm áp';
}

function interiorColor(accent: 'amber' | 'cranberry' | 'pine' | 'wood' | 'snow' | 'brass'): UiColor {
  switch (accent) {
    case 'amber': return PALETTE.amber;
    case 'cranberry': return PALETTE.cranberry;
    case 'pine': return PALETTE.pine;
    case 'wood': return PALETTE.wood;
    case 'snow': return PALETTE.snow;
    case 'brass': return PALETTE.brass;
  }
}

function interiorPlayMessage(kind: FurnitureKind): string {
  switch (kind) {
    case 'fireplace': return 'Lò sưởi reo tí tách. Một chút nắng ấm giữa mùa đông.';
    case 'tree': return 'Những bóng đèn nhỏ trên cây thông vừa sáng lên.';
    case 'armchair': return 'Chiếc ghế bành mềm đến mức bạn muốn ngồi đọc truyện cả tối.';
    default: return 'Bạn ngắm món đồ một lúc rồi mỉm cười.';
  }
}

export async function createHud(
  renderer: Renderer,
  canvas: HTMLCanvasElement,
  weather: WeatherEffects,
  audio: GameAudio,
  prefersReducedMotion: boolean,
  devBridge?: UiTestBridge,
  interiorStore?: InteriorStore,
): Promise<Hud> {
  const settings = loadUiSettings(undefined, prefersReducedMotion);
  const atlas = await createGlyphAtlas();
  return new Hud(renderer, canvas, weather, audio, atlas, settings, devBridge, interiorStore);
}

/** Retained-mode journal HUD. Its only visible output is the WebGPU overlay. */
export class Hud implements OverlayContributor {
  /** Name tags above villagers (owner request), in CSS px; filled by the scene each frame, drawn under the HUD. */
  worldLabels: { x: number; y: number; text: string; alpha: number; accent?: boolean }[] = [];
  private atlas!: GlyphAtlas;
  readonly settings: UiSettings;
  private readonly overlay: UiRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly weather: WeatherEffects;
  private readonly audio: GameAudio;
  private readonly devBridge?: UiTestBridge;
  private readonly interiorStore: InteriorStore;
  private readonly bridgeHost: HTMLElement | null;
  private readonly bridgeElements = new Map<string, HTMLButtonElement | HTMLInputElement>();
  private widgets: HudWidget[] = [];
  private readonly knownWidgets = new Map<string, HudWidget>();
  private settingsOpen = false;
  private settingsPanel: UiRect = { x: 0, y: 0, w: 0, h: 0 };
  private hintRect: UiRect | null = null;
  private moonRect: UiRect = { x: 0, y: 0, w: 44, h: 44 };
  private hoveredId: string | null = null;
  private pressedId: string | null = null;
  private focusedId: string | null = null;
  private activePointerId: number | null = null;
  private hudOpacity: number;
  private soundStarted = false;
  private soundBusy = false;
  private soundStartPromise: Promise<boolean> | null = null;
  private disposed = false;
  private eggFound = 0;
  private eggTotal = 0;
  private eggMessage = '';
  private eggMessageRemaining = 0;
  private scenarioNotice = '';
  private scenarioNoticeRemaining = 0;
  private housePrompt: HouseSelection | null = null;
  private interior: { house: HouseSelection; mode: 'play' | 'decorate' } | null = null;
  private activity: ActivitySession | null = null;
  private activityNotice = '';
  private activityNoticeRemaining = 0;
  private activityBusy = false;
  private activityPulse = 0;
  private activityFinishedAnnounced = false;
  private interiorRoomRect: UiRect = { x: 0, y: 0, w: 0, h: 0 };
  private interiorSelection: FurnitureKind = 'rug';
  private interiorSelectedItem: string | null = null;
  private interiorNotice = '';
  private interiorNoticeRemaining = 0;
  /** Main wires this to open the selected house in the game flow. */
  onHouseAction: (action: 'play' | 'decorate', house: HouseSelection) => void = () => {};
  /** Main wires this to the 3D interior ECS layer. */
  onInteriorState: (state: InteriorRenderState | null) => void = () => {};
  /** Main wires this to the 3D activity actor layer. */
  onActivityState: (state: ActivityVisualState | null) => void = () => {};

  constructor(
    renderer: Renderer,
    canvas: HTMLCanvasElement,
    weather: WeatherEffects,
    audio: GameAudio,
    atlas: GlyphAtlas,
    settings: UiSettings,
    devBridge?: UiTestBridge,
    interiorStore?: InteriorStore,
  ) {
    this.canvas = canvas;
    this.weather = weather;
    this.audio = audio;
    this.settings = settings;
    this.devBridge = devBridge;
    this.interiorStore = interiorStore ?? new InteriorStore();
    this.overlay = new UiRenderer(renderer, canvas, atlas);
    this.atlas = atlas;
    this.hudOpacity = settings.ambient ? 0 : 1;
    this.bridgeHost = document.getElementById('a11y');
    this.weather.setSnowPreset(settings.snowPreset);
    this.weather.reducedMotion = settings.reducedMotion;
    this.audio.mixer.setVolume('music', settings.musicVolume);
    this.audio.music.select(settings.music);
    this.audio.mixer.setVolume('ambience', settings.ambienceVolume);
    this.installBridge();
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this.onFullscreenChange as EventListener);
    this.rebuild();
  }

  get reducedMotion(): boolean {
    return this.settings.reducedMotion;
  }

  get ambient(): boolean {
    return this.settings.ambient;
  }

  /** Updates the small persistent Easter-egg hunt panel without making it a world-click target. */
  setEggHunt(found: number, total: number, message = ''): void {
    this.eggFound = Math.max(0, Math.min(total, Math.floor(found)));
    this.eggTotal = Math.max(0, Math.floor(total));
    if (message) {
      this.eggMessage = message;
      this.eggMessageRemaining = 2.4;
    }
    this.rebuild();
  }

  /** Shows a short story caption without turning it into a blocking interaction. */
  setScenarioNotice(message: string, seconds = 3): void {
    this.scenarioNotice = message;
    this.scenarioNoticeRemaining = Math.max(0, seconds);
    this.rebuild();
  }

  /** Opens the small house action sheet after a world click. */
  setHousePrompt(house: HouseSelection | null): void {
    this.housePrompt = house;
    if (house) {
      this.settingsOpen = false;
      const hadActivity = this.activity !== null;
      this.activity = null;
      const hadInterior = this.interior !== null;
      this.interior = null;
      this.focusedId = 'house-enter';
      if (hadInterior) this.emitInteriorState();
      if (hadActivity) this.emitActivityState();
    }
    this.rebuild();
  }

  /** Opens the local room view. The village remains mounted behind the full-canvas room sheet. */
  openInterior(house: HouseSelection, mode: 'play' | 'decorate'): void {
    this.housePrompt = null;
    this.settingsOpen = false;
    const hadActivity = this.activity !== null;
    this.activity = null;
    this.interior = { house, mode };
    this.interiorSelectedItem = null;
    this.interiorNotice = mode === 'decorate' ? 'Chọn món đồ rồi bấm vào sàn để đặt.' : 'Một góc nhỏ để nghỉ chân trong ngày tuyết đầu mùa.';
    this.interiorNoticeRemaining = 4;
    this.focusedId = mode === 'decorate' ? 'interior-decorate' : 'interior-play';
    this.emitInteriorState();
    if (hadActivity) this.emitActivityState();
    this.rebuild();
  }

  /** Opens a location-specific activity while keeping the village mounted behind the overlay. */
  openActivity(house: HouseSelection, kind: MiniGameKind): void {
    this.housePrompt = null;
    this.settingsOpen = false;
    const hadInterior = this.interior !== null;
    this.interior = null;
    this.activity = { house, kind, state: createActivityState(kind) };
    this.activityPulse = 0;
    this.activityFinishedAnnounced = false;
    this.activityNotice = kind === 'woodcut'
      ? 'Bấm nút Bổ củi để bắt đầu 60 giây. Bổ càng nhiều khúc càng tốt.'
      : 'Canh thanh sáng chạm vùng PERFECT để nhận phản hồi đẹp nhất.';
    this.activityNoticeRemaining = 3.8;
    this.focusedId = 'minigame-action';
    if (hadInterior) this.emitInteriorState();
    this.emitActivityState();
    void this.ensureSoundStarted();
    this.rebuild();
  }

  get interiorOpen(): boolean {
    return this.interior !== null;
  }

  get activityOpen(): boolean {
    return this.activity !== null;
  }

  draw(pass: GPURenderPassEncoder): void {
    this.overlay.draw(pass);
  }

  update(dt: number): void {
    if (this.disposed) return;
    this.eggMessageRemaining = Math.max(0, this.eggMessageRemaining - Math.max(0, dt));
    this.scenarioNoticeRemaining = Math.max(0, this.scenarioNoticeRemaining - Math.max(0, dt));
    this.interiorNoticeRemaining = Math.max(0, this.interiorNoticeRemaining - Math.max(0, dt));
    this.activityNoticeRemaining = Math.max(0, this.activityNoticeRemaining - Math.max(0, dt));
    if (this.activity) {
      const session = this.activity;
      const before = session.state.status;
      advanceActivity(session.state, dt);
      if (session.kind === 'woodcut' && before === 'playing' && session.state.status === 'finished' && !this.activityFinishedAnnounced) {
        this.activityFinishedAnnounced = true;
        this.activityNotice = `Hết 60 giây! Bạn đã bổ ${session.state.logs} khúc gỗ · ${session.state.score} điểm.`;
        this.activityNoticeRemaining = 5;
        this.audio.sfx.activityComplete('woodcut');
        this.emitActivityState();
      }
    }
    const target = this.settings.ambient ? 0 : 1;
    if (this.settings.reducedMotion) {
      this.hudOpacity = target;
    } else {
      this.hudOpacity += (target - this.hudOpacity) * Math.min(1, Math.max(0, dt) / UI_FADE_SECONDS);
      if (Math.abs(this.hudOpacity - target) < 0.002) this.hudOpacity = target;
    }
    this.rebuild();
  }

  /** Called by CameraControls before forwarding pointer input to the world. */
  hitTest(x: number, y: number): boolean {
    const [localX, localY] = this.localPoint(x, y);
    if (this.settings.ambient) return contains(this.moonRect, localX, localY);
    if (this.housePrompt) return true;
    if (this.activity) return true;
    if (this.interior) return this.hitTestInteriorWidgets(localX, localY) !== null;
    if (this.settingsOpen && contains(this.settingsPanel, localX, localY)) return true;
    if (this.hintRect && contains(this.hintRect, localX, localY)) return true;
    return hitTestWidgets(this.widgets, localX, localY) !== null;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', this.onFullscreenChange as EventListener);
    await this.audio.dispose();
  }

  private installBridge(): void {
    if (!this.bridgeHost) return;
    while (this.bridgeHost.firstChild) this.bridgeHost.removeChild(this.bridgeHost.firstChild);
    const buttons = [
      ['sound', 'Sound'], ['snow', 'Snow intensity'], ['settings', 'Settings'], ['ambient', 'Ambient mode'],
      ['fullscreen', 'Fullscreen'], ['reduced-motion', 'Reduced motion'], ['snow-intensity', 'Snow intensity'], ['weather', 'Weather'], ['music-track', 'Music'],
      ['close-settings', 'Close settings'], ['ambient-recover', 'Restore HUD'], ['house-enter', 'Enter house'],
      ['house-decorate', 'Decorate house'], ['house-close', 'Stay in village'], ['interior-back', 'Return to village'],
      ['interior-play', 'Play in house'], ['interior-decorate', 'Decorate interior'], ['interior-rotate', 'Rotate selected item'],
      ['interior-delete', 'Remove selected item'], ['interior-reset', 'Reset interior'],
      ['minigame-action', 'Do activity action'], ['minigame-exit', 'Leave activity'],
    ] as const;
    for (const [id, label] of buttons) {
      const element = document.createElement('button');
      element.type = 'button';
      element.setAttribute('aria-label', label);
      element.addEventListener('click', () => this.activate(id));
      this.bridgeHost.appendChild(element);
      this.bridgeElements.set(id, element);
    }
    for (const definition of furnitureDefinitions()) {
      const element = document.createElement('button');
      element.type = 'button';
      element.setAttribute('aria-label', definition.label);
      element.addEventListener('click', () => this.activate(`furniture-${definition.kind}`));
      this.bridgeHost.appendChild(element);
      this.bridgeElements.set(`furniture-${definition.kind}`, element);
    }
    for (const [id, label] of [['music-volume', 'Music volume'], ['ambience-volume', 'Ambience volume']] as const) {
      const element = document.createElement('input');
      element.type = 'range';
      element.min = '0';
      element.max = '1';
      element.step = '0.01';
      element.setAttribute('aria-label', label);
      element.addEventListener('input', () => this.setSlider(id, Number(element.value)));
      this.bridgeHost.appendChild(element);
      this.bridgeElements.set(id, element);
    }
  }

  private onPointerMove = (event: PointerEvent): void => {
    const [x, y] = this.localPoint(event.clientX, event.clientY);
    if (this.activePointerId === event.pointerId) {
      const active = this.widgetById(this.pressedId);
      if (active?.kind === 'slider') this.setSliderFromPointer(active, x);
      return;
    }
    const next = this.settings.ambient
      ? (contains(this.moonRect, x, y) ? 'ambient-recover' : null)
      : (this.interior ? this.hitTestInteriorWidgets(x, y)?.id ?? null : hitTestWidgets(this.widgets, x, y)?.id ?? null);
    if (next !== this.hoveredId) {
      this.hoveredId = next;
      this.rebuild();
    }
  };

  private onPointerDown = (event: PointerEvent): void => {
    const [x, y] = this.localPoint(event.clientX, event.clientY);
    const widget = this.settings.ambient
      ? (contains(this.moonRect, x, y) ? this.widgetById('ambient-recover') : null)
      : (this.interior ? this.hitTestInteriorWidgets(x, y) : hitTestWidgets(this.widgets, x, y));
    if (!widget) return;
    event.preventDefault();
    this.focusWidget(widget.id);
    this.pressedId = widget.id;
    this.activePointerId = event.pointerId;
    this.canvas.setPointerCapture(event.pointerId);
    if (widget.kind === 'slider') this.setSliderFromPointer(widget, x);
    this.rebuild();
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (this.activePointerId !== event.pointerId) return;
    const [x, y] = this.localPoint(event.clientX, event.clientY);
    const pressed = this.widgetById(this.pressedId);
    const inside = this.settings.ambient
      ? contains(this.moonRect, x, y)
      : pressed ? contains(pressed.rect, x, y) : false;
    this.activePointerId = null;
    this.pressedId = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (pressed?.kind === 'button' && inside) this.activate(pressed.id, x, y);
    this.rebuild();
  };

  private onPointerCancel = (event: PointerEvent): void => {
    if (this.activePointerId !== event.pointerId) return;
    this.activePointerId = null;
    this.pressedId = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    this.rebuild();
  };

  private onFullscreenChange = (): void => {
    this.rebuild();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      if (this.activity) {
        this.activity = null;
        this.activityNotice = '';
        this.emitActivityState();
        this.rebuild();
      } else if (this.interior) {
        this.interior = null;
        this.interiorSelectedItem = null;
        this.emitInteriorState();
        this.rebuild();
      } else if (this.housePrompt) {
        this.housePrompt = null;
        this.rebuild();
      } else if (this.settings.ambient) this.setAmbient(false);
      else if (this.settingsOpen) this.closeSettings();
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === 'Tab') {
      const direction: 1 | -1 = event.shiftKey ? -1 : 1;
      const next = nextFocusId(this.widgets, this.focusedId, direction);
      if (next) this.focusWidget(next);
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const widget = this.widgetById(this.focusedId);
    if (!widget || this.settings.ambient) return;
    if (widget.kind === 'slider' && ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(event.key)) {
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.05 : 0.05;
      this.setSlider(widget.id, this.sliderValue(widget.id) + delta);
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (widget.kind === 'button' && (event.key === 'Enter' || event.key === ' ')) {
      this.activate(widget.id);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  private widgetById(id: string | null): HudWidget | null {
    return id ? this.widgets.find((widget) => widget.id === id) ?? null : null;
  }

  private focusWidget(id: string | null): void {
    if (!id) return;
    const widget = this.widgetById(id);
    if (!widget || !widget.visible || !widget.enabled || !widget.focusable) return;
    this.focusedId = id;
    const element = this.bridgeElements.get(id);
    element?.focus({ preventScroll: true });
    this.rebuild();
  }

  private hitTestInteriorWidgets(x: number, y: number): HudWidget | null {
    for (let index = this.widgets.length - 1; index >= 0; index -= 1) {
      const widget = this.widgets[index];
      // The room widget is an accessibility/dev-bridge target, not an opaque canvas layer. World clicks must reach
      // the 3D camera so the same placement path works with a mouse, touch or automated review probe.
      if (widget && widget.id !== 'interior-room' && widget.visible && widget.enabled && contains(widget.rect, x, y)) return widget;
    }
    return null;
  }

  private emitInteriorState(): void {
    const interior = this.interior;
    this.onInteriorState(interior ? {
      mode: interior.mode,
      design: this.interiorStore.get(interior.house.key),
      selectedItemId: this.interiorSelectedItem,
      selection: this.interiorSelection,
    } : null);
  }

  private emitActivityState(): void {
    const activity = this.activity;
    this.onActivityState(activity ? {
      kind: activity.kind,
      key: activity.house.key,
      x: activity.house.x,
      z: activity.house.z,
      active: activity.kind === 'woodcut' && activity.state.kind === 'woodcut' && activity.state.started && activity.state.status === 'playing',
      pulse: this.activityPulse,
    } : null);
  }

  private activate(id: string, x?: number, y?: number): void {
    switch (id) {
      case 'sound':
        void this.startSound();
        break;
      case 'snow':
      case 'snow-intensity':
        this.cycleSnow();
        break;
      case 'settings':
        if (this.settingsOpen) this.closeSettings();
        else this.openSettings();
        break;
      case 'close-settings':
        this.closeSettings();
        break;
      case 'ambient':
        this.setAmbient(true);
        break;
      case 'ambient-recover':
        this.setAmbient(false);
        break;
      case 'fullscreen':
        void this.toggleFullscreen();
        break;
      case 'reduced-motion':
        this.setReducedMotion(!this.settings.reducedMotion);
        break;
      case 'weather': {
        const i = WEATHER_PRESETS.indexOf(this.settings.weather);
        this.settings.weather = WEATHER_PRESETS[(i + 1) % WEATHER_PRESETS.length] ?? 'breezy';
        saveUiSettings(this.settings);
        this.rebuild();
        break;
      }
      case 'music-track': {
        const ids = ['all', ...this.audio.music.pieceList.map((p) => p.id)];
        const i = ids.indexOf(this.settings.music);
        this.settings.music = ids[(i + 1) % ids.length] ?? 'all';
        this.audio.music.select(this.settings.music);
        saveUiSettings(this.settings);
        this.rebuild();
        break;
      }
      case 'house-enter':
        if (this.housePrompt) {
          const kind = activityForPlace(this.housePrompt.id);
          if (kind) this.openActivity(this.housePrompt, kind);
          else this.onHouseAction('play', this.housePrompt);
        }
        break;
      case 'house-decorate':
        if (this.housePrompt) this.onHouseAction('decorate', this.housePrompt);
        break;
      case 'house-close':
        this.housePrompt = null;
        this.focusedId = 'settings';
        this.rebuild();
        break;
      case 'minigame-action':
        void this.performActivityAction();
        break;
      case 'minigame-exit':
        this.activity = null;
        this.activityNotice = '';
        this.emitActivityState();
        this.focusedId = 'settings';
        this.rebuild();
        break;
      case 'interior-back':
        this.interior = null;
        this.interiorSelectedItem = null;
        this.emitInteriorState();
        this.rebuild();
        break;
      case 'interior-play':
        if (this.interior) {
          this.interior.mode = 'play';
          this.interiorSelectedItem = null;
          this.interiorNotice = 'Bên trong đang ấm lên. Bạn có thể mở khay trang trí bất cứ lúc nào.';
          this.interiorNoticeRemaining = 3.2;
          this.emitInteriorState();
          this.rebuild();
        }
        break;
      case 'interior-decorate':
        if (this.interior) {
          this.interior.mode = 'decorate';
          this.interiorNotice = 'Chọn món đồ rồi bấm vào sàn để đặt.';
          this.interiorNoticeRemaining = 3.2;
          this.emitInteriorState();
          this.rebuild();
        }
        break;
      case 'interior-room':
        if (x !== undefined && y !== undefined) this.placeInteriorAt(x, y);
        break;
      case 'interior-rotate':
        if (this.interior && this.interiorSelectedItem) {
          const changed = this.interiorStore.rotate(this.interior.house.key, this.interiorSelectedItem);
          this.interiorNotice = changed ? 'Đã xoay món đồ 90°.' : 'Góc này đang hơi chật để xoay.';
          this.interiorNoticeRemaining = 2.2;
          this.emitInteriorState();
          this.rebuild();
        }
        break;
      case 'interior-delete':
        if (this.interior && this.interiorSelectedItem) {
          const changed = this.interiorStore.remove(this.interior.house.key, this.interiorSelectedItem);
          this.interiorSelectedItem = null;
          this.interiorNotice = changed ? 'Đã cất món đồ.' : 'Chưa chọn món đồ nào.';
          this.interiorNoticeRemaining = 2.2;
          this.emitInteriorState();
          this.rebuild();
        }
        break;
      case 'interior-reset':
        if (this.interior) {
          this.interiorStore.reset(this.interior.house.key);
          this.interiorSelectedItem = null;
          this.interiorNotice = 'Phòng đã trở về cách bày trí ban đầu.';
          this.interiorNoticeRemaining = 2.2;
          this.emitInteriorState();
          this.rebuild();
        }
        break;
      default:
        if (id.startsWith('furniture-')) {
          const kind = id.slice('furniture-'.length) as FurnitureKind;
          if (furnitureDefinitions().some((definition) => definition.kind === kind)) {
            this.interiorSelection = kind;
            this.interiorNotice = `Đang chọn: ${furnitureDefinition(kind).label}. Bấm vào sàn để đặt.`;
            this.interiorNoticeRemaining = 2.2;
            this.emitInteriorState();
            this.rebuild();
          }
        } else if (id.startsWith('interior-item-')) {
          const itemId = id.slice('interior-item-'.length);
          if (this.interior?.mode === 'play') {
            const item = this.interiorStore.get(this.interior.house.key).items.find((candidate) => candidate.id === itemId);
            this.interiorNotice = item ? interiorPlayMessage(item.kind) : 'Căn phòng vẫn đang chờ bạn khám phá.';
          } else {
            this.interiorSelectedItem = itemId;
            this.interiorNotice = 'Đã chọn món đồ. Bạn có thể xoay hoặc cất món này.';
          }
          this.interiorNoticeRemaining = 2.2;
          this.emitInteriorState();
          this.rebuild();
        }
        break;
    }
  }

  private async performActivityAction(): Promise<void> {
    const session = this.activity;
    if (!session || this.activityBusy) return;
    this.activityBusy = true;
    try {
      await this.ensureSoundStarted();
      if (this.activity !== session) return;
      if (session.state.status === 'success' || session.state.status === 'finished') {
        session.state = createActivityState(session.kind);
        this.activityPulse += 1;
        this.activityFinishedAnnounced = false;
        this.activityNotice = session.kind === 'woodcut'
          ? 'Lượt mới bắt đầu — bổ thật đều trong 60 giây.'
          : 'Một lượt mới bắt đầu. Canh nhịp ở giữa để nhận PERFECT.';
        this.activityNoticeRemaining = 2.4;
        return;
      }

      const result = strikeActivity(session.state);
      this.activityPulse += 1;
      this.audio.sfx.activityStrike(session.kind, result.tier);
      const tierText: Record<'perfect' | 'great' | 'good' | 'miss', string> = {
        perfect: 'PERFECT! Nhịp hoàn hảo.',
        great: 'Rất tốt! Gần chính giữa.',
        good: 'Ổn rồi, tiếp tục nào.',
        miss: 'Lệch nhịp — thử lại nhé.',
      };
      if (result.logComplete) {
        this.audio.sfx.activityLogComplete('woodcut');
        this.activityNotice = `${tierText[result.tier]} Đã bổ ${result.logs} khúc gỗ — khúc tiếp theo!`;
      } else if (result.done) {
        this.audio.sfx.activityComplete(session.kind);
        this.activityNotice = `${tierText[result.tier]} Hoạt động đã hoàn thành.`;
      } else if (session.state.kind === 'woodcut') {
        this.activityNotice = `${tierText[result.tier]} Còn ${Math.ceil(session.state.health)}% khúc gỗ · ${Math.ceil(session.state.timeRemaining)} giây.`;
      } else {
        const steps = session.kind === 'baking' ? BAKING_STEPS : CHURCH_STEPS;
        this.activityNotice = `${tierText[result.tier]} ${steps[Math.min(result.step, steps.length - 1)] ?? 'Bước tiếp theo'}.`;
      }
      this.activityNoticeRemaining = 2.4;
    } finally {
      this.activityBusy = false;
      this.emitActivityState();
      this.rebuild();
    }
  }

  /** Handles a ground click in the live 3D room. Returns true while the interior owns world input. */
  handleInteriorGroundClick(worldX: number, worldZ: number): boolean {
    const interior = this.interior;
    if (!interior) return false;
    const localX = worldX + ROOM_SIZE.width / 2;
    const localY = worldZ + ROOM_SIZE.height / 2;
    const hit = this.interiorStore.itemAt(interior.house.key, localX, localY);
    if (hit) {
      this.interiorSelectedItem = hit.id;
      this.interiorNotice = interior.mode === 'play' ? interiorPlayMessage(hit.kind) : `Đã chọn ${furnitureDefinition(hit.kind).label}.`;
      this.interiorNoticeRemaining = 2.2;
      this.emitInteriorState();
      this.rebuild();
      return true;
    }
    if (interior.mode !== 'decorate') return true;
    const definition = furnitureDefinition(this.interiorSelection);
    const x = clamp(Math.round(clamp(localX, definition.width / 2 + 0.2, ROOM_SIZE.width - definition.width / 2 - 0.2) * 4) / 4, 0.2, ROOM_SIZE.width - 0.2);
    const y = clamp(Math.round(clamp(localY, definition.height / 2 + 0.2, ROOM_SIZE.height - definition.height / 2 - 0.2) * 4) / 4, 0.2, ROOM_SIZE.height - 0.2);
    const candidateOffsets: readonly [number, number][] = [[0, 0], [0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [0.75, 0.75], [-0.75, -0.75]];
    let item: FurnitureItem | null = null;
    for (const [dx, dy] of candidateOffsets) {
      const candidateX = clamp(x + dx, definition.width / 2 + 0.2, ROOM_SIZE.width - definition.width / 2 - 0.2);
      const candidateY = clamp(y + dy, definition.height / 2 + 0.2, ROOM_SIZE.height - definition.height / 2 - 0.2);
      item = this.interiorStore.place(interior.house.key, this.interiorSelection, Math.round(candidateX * 4) / 4, Math.round(candidateY * 4) / 4);
      if (item) break;
    }
    if (item) {
      this.interiorSelectedItem = item.id;
      this.interiorNotice = `Đã đặt ${furnitureDefinition(item.kind).label}.`;
    } else {
      this.interiorNotice = 'Chỗ này hơi chật. Hãy thử vị trí khác.';
    }
    this.interiorNoticeRemaining = 2.2;
    this.emitInteriorState();
    this.rebuild();
    return true;
  }

  private placeInteriorAt(x: number, y: number): void {
    const room = this.interiorRoomRect;
    if (!this.interior || !contains(room, x, y)) return;
    const localX = ((x - room.x) / room.w) * ROOM_SIZE.width - ROOM_SIZE.width / 2;
    const localZ = ROOM_SIZE.height / 2 - ((y - room.y) / room.h) * ROOM_SIZE.height;
    this.handleInteriorGroundClick(localX, localZ);
  }

  private drawHousePrompt(
    width: number,
    height: number,
    widgets: HudWidget[],
    addRect: (rect: UiRect, fill: UiColor, border?: UiColor, radius?: number, borderWidth?: number, shadowBlur?: number, shadowAlpha?: number) => void,
    addText: (text: string, x: number, baseline: number, font: 'body' | 'title', size: number, color: UiColor, align?: TextCommand['align']) => void,
    addFocus: (rect: UiRect, radius?: number) => void,
  ): void {
    const house = this.housePrompt;
    if (!house) return;
    const activity = activityForPlace(house.id);
    addRect({ x: 0, y: 0, w: width, h: height }, alpha(PALETTE.nightDeep, 0.7), undefined, 0);
    const panelWidth = Math.min(540, width - 32);
    const panelHeight = activity ? 292 : 268;
    const panel = { x: (width - panelWidth) / 2, y: Math.max(22, (height - panelHeight) / 2), w: panelWidth, h: panelHeight };
    addRect(panel, alpha(PALETTE.nightDeep, 0.98), alpha(PALETTE.brass, 0.9), 22, 1, 18, 0.3);
    addText(activity ? 'Hoạt động tại địa điểm' : 'Một căn nhà trong làng', panel.x + 28, panel.y + 45, 'body', 15, PALETTE.candle);
    addText(houseLabel(house.id), panel.x + 28, panel.y + 83, 'title', 28, PALETTE.ink);
    const prompt = activity === 'baking'
      ? 'Trộn bột, canh lò rồi trang trí bánh.'
      : activity === 'church'
        ? 'Gõ chuông theo nhịp thật êm.'
        : activity === 'woodcut'
          ? 'Canh rìu vào giữa khúc gỗ để bổ ít nhát.'
          : 'Bạn muốn làm gì bên trong?';
    addText(prompt, panel.x + 28, panel.y + 111, 'body', 15, PALETTE.quiet);

    const button = (id: string, label: string, rect: UiRect, accent: boolean, order: number): void => {
      widgets.push({ id, label, kind: 'button', value: label, rect, visible: true, enabled: true, focusable: true, order });
      const active = this.hoveredId === id || this.pressedId === id;
      addRect(rect, accent || active ? PALETTE.cranberry : PALETTE.nightBlue, accent || active ? PALETTE.ink : alpha(PALETTE.brass, 0.75), 13, 1, 6, 0.16);
      addText(label, rect.x + rect.w / 2, rect.y + 29, 'body', 15, PALETTE.ink, 'center');
      if (this.focusedId === id) addFocus(rect, 13);
    };
    const gap = 10;
    const buttonY = panel.y + (activity ? 162 : 138);
    const buttonW = (panel.w - 56 - gap * 2) / 3;
    button('house-enter', activity ? activityActionLabel(activity) : 'Vào nhà chơi', { x: panel.x + 28, y: buttonY, w: buttonW, h: 48 }, true, 1);
    button('house-decorate', 'Trang trí', { x: panel.x + 28 + buttonW + gap, y: buttonY, w: buttonW, h: 48 }, false, 2);
    button('house-close', 'Ở lại làng', { x: panel.x + 28 + (buttonW + gap) * 2, y: buttonY, w: buttonW, h: 48 }, false, 3);
    addText('Esc để đóng', panel.x + panel.w - 28, panel.y + panel.h - 24, 'body', 12, PALETTE.quiet, 'right');
  }

  private drawActivity(
    width: number,
    height: number,
    widgets: HudWidget[],
    addRect: (rect: UiRect, fill: UiColor, border?: UiColor, radius?: number, borderWidth?: number, shadowBlur?: number, shadowAlpha?: number) => void,
    addText: (text: string, x: number, baseline: number, font: 'body' | 'title', size: number, color: UiColor, align?: TextCommand['align']) => void,
    addFocus: (rect: UiRect, radius?: number) => void,
  ): void {
    const activity = this.activity;
    if (!activity) return;
    const { state, kind } = activity;
    addRect({ x: 0, y: 0, w: width, h: height }, alpha(PALETTE.nightDeep, 0.78), undefined, 0);
    const woodcutLayout = kind === 'woodcut';
    const panelWidth = Math.min(woodcutLayout ? 560 : 760, width - 32);
    const panelHeight = Math.min(500, Math.max(300, height - 32));
    const panel = { x: woodcutLayout ? 24 : (width - panelWidth) / 2, y: Math.max(16, (height - panelHeight) / 2), w: panelWidth, h: panelHeight };
    addRect(panel, alpha(PALETTE.nightDeep, 0.98), alpha(PALETTE.brass, 0.92), 24, 1, 22, 0.34);

    const eyebrow = kind === 'baking' ? 'BAKERY STUDIO' : kind === 'church' ? 'CHURCH BELLS' : 'WOODCUTTING YARD';
    addText(eyebrow, panel.x + 30, panel.y + 37, 'body', 12, PALETTE.candle);
    addText(activityTitle(kind), panel.x + 30, panel.y + 78, 'title', 30, PALETTE.ink);
    addText(activity.house.id.startsWith('woodpile') ? 'Bãi chứa gỗ' : houseLabel(activity.house.id), panel.x + 30, panel.y + 101, 'body', 13, PALETTE.quiet);
    addText(activityDescription(kind), panel.x + 30, panel.y + 128, 'body', 14, PALETTE.ink);

    const stat = state.kind === 'woodcut'
      ? `${state.status === 'finished' ? 'HẾT GIỜ' : `${Math.ceil(state.timeRemaining)} giây`}  ·  ${state.logs} khúc gỗ  ·  ${state.score} điểm`
      : `${state.step}/${state.totalSteps} bước  ·  ${state.score} điểm`;
    addText(stat, panel.x + 30, panel.y + 157, 'body', 13, PALETTE.candle);

    const lane = { x: panel.x + 38, y: panel.y + Math.min(236, panel.h - 120), w: panel.w - 76, h: 34 };
    addText('CANH ĐÚNG GIỮA', lane.x, lane.y - 18, 'body', 12, PALETTE.quiet);
    addRect(lane, alpha(PALETTE.cranberry, 0.4), alpha(PALETTE.brass, 0.8), 17, 1);
    addRect({ x: lane.x + lane.w * 0.2, y: lane.y + 4, w: lane.w * 0.6, h: lane.h - 8 }, alpha(PALETTE.amber, 0.42), undefined, 12);
    addRect({ x: lane.x + lane.w * 0.36, y: lane.y + 4, w: lane.w * 0.28, h: lane.h - 8 }, alpha(PALETTE.brass, 0.58), undefined, 12);
    addRect({ x: lane.x + lane.w * 0.47, y: lane.y + 2, w: lane.w * 0.06, h: lane.h - 4 }, PALETTE.candle, alpha(PALETTE.ink, 0.8), 10, 1);
    const markerX = lane.x + state.marker * lane.w;
    addRect({ x: markerX - 5, y: lane.y - 10, w: 10, h: lane.h + 20 }, PALETTE.ink, PALETTE.brass, 5, 1, 7, 0.2);
    addText('MISS', lane.x + 8, lane.y + 57, 'body', 11, PALETTE.quiet);
    addText('PERFECT', lane.x + lane.w / 2, lane.y + 57, 'body', 11, PALETTE.candle, 'center');
    addText('MISS', lane.x + lane.w - 8, lane.y + 57, 'body', 11, PALETTE.quiet, 'right');

    if (kind === 'woodcut') {
      // A simple stacked-log motif gives the timing lane a physical target without adding a new texture asset.
      const logY = lane.y + 78;
      addRect({ x: panel.x + 112, y: logY, w: panel.w - 224, h: 18 }, alpha(PALETTE.wood, 0.78), alpha(PALETTE.brass, 0.5), 9, 1);
      addRect({ x: panel.x + 138, y: logY + 24, w: panel.w - 276, h: 14 }, alpha(PALETTE.wood, 0.46), undefined, 7);
    }

    if (this.activityNoticeRemaining > 0) {
      addText(this.activityNotice, panel.x + panel.w / 2, panel.y + panel.h - 104, 'body', 14, PALETTE.ink, 'center');
    } else {
      addText('Bấm nút hoặc nhấn Space khi thanh sáng chạm vùng PERFECT.', panel.x + panel.w / 2, panel.y + panel.h - 104, 'body', 13, PALETTE.quiet, 'center');
    }

    const actionRect = { x: panel.x + panel.w / 2 - 112, y: panel.y + panel.h - 76, w: 224, h: 50 };
    const actionLabel = state.status === 'success' || state.status === 'finished' ? 'Chơi lại' : activityActionLabel(kind);
    widgets.push({ id: 'minigame-action', label: actionLabel, kind: 'button', value: state.status, rect: actionRect, visible: true, enabled: true, focusable: true, order: 1 });
    const actionHot = this.hoveredId === 'minigame-action' || this.pressedId === 'minigame-action';
    addRect(actionRect, actionHot ? PALETTE.cranberry : PALETTE.cranberry, PALETTE.ink, 14, 1, 8, 0.2);
    addText(actionLabel, actionRect.x + actionRect.w / 2, actionRect.y + 31, 'body', 16, PALETTE.ink, 'center');
    if (this.focusedId === 'minigame-action') addFocus(actionRect, 14);

    const exitRect = { x: panel.x + panel.w - 104, y: panel.y + 18, w: 74, h: 34 };
    widgets.push({ id: 'minigame-exit', label: 'Rời đi', kind: 'button', value: 'exit', rect: exitRect, visible: true, enabled: true, focusable: true, order: 2 });
    addRect(exitRect, PALETTE.nightBlue, alpha(PALETTE.brass, 0.75), 10, 1);
    addText('Rời đi', exitRect.x + exitRect.w / 2, exitRect.y + 23, 'body', 12, PALETTE.ink, 'center');
    if (this.focusedId === 'minigame-exit') addFocus(exitRect, 10);
  }

  private drawInterior(
    width: number,
    height: number,
    widgets: HudWidget[],
    addRect: (rect: UiRect, fill: UiColor, border?: UiColor, radius?: number, borderWidth?: number, shadowBlur?: number, shadowAlpha?: number) => void,
    addText: (text: string, x: number, baseline: number, font: 'body' | 'title', size: number, color: UiColor, align?: TextCommand['align']) => void,
    addFocus: (rect: UiRect, radius?: number) => void,
  ): void {
    const interior = this.interior;
    if (!interior) return;
    const decorate = interior.mode === 'decorate';
    // The 3D room is the hero. Keep the HUD dark enough to frame it, but let the live WebGPU interior remain visible.
    addRect({ x: 0, y: 0, w: width, h: height }, alpha(PALETTE.nightDeep, 0.16), undefined, 0);
    const room = { x: 0, y: 0, w: width, h: height };
    this.interiorRoomRect = room;
    widgets.push({ id: 'interior-room', label: '3D room floor', kind: 'button', value: 'place', rect: room, visible: true, enabled: true, focusable: false, order: 0 });

    const sidebar = { x: 18, y: 18, w: Math.min(216, Math.max(184, width * 0.24)), h: Math.min(height - 36, 432) };
    addRect(sidebar, alpha(PALETTE.nightDeep, 0.92), alpha(PALETTE.brass, 0.72), 18, 1, 16, 0.24);
    addText('ROOM STUDIO', sidebar.x + 18, sidebar.y + 28, 'body', 12, PALETTE.candle);
    addText(houseLabel(interior.house.id), sidebar.x + 18, sidebar.y + 58, 'title', 20, PALETTE.ink);
    addText(decorate ? 'Chọn đồ để bày' : 'Khám phá căn phòng', sidebar.x + 18, sidebar.y + 80, 'body', 12, PALETTE.quiet);

    const actionButton = (id: string, label: string, rect: UiRect, active: boolean, enabled: boolean, order: number): void => {
      widgets.push({ id, label, kind: 'button', value: active, rect, visible: true, enabled, focusable: true, order });
      const hot = enabled && (active || this.hoveredId === id || this.pressedId === id);
      addRect(rect, hot ? PALETTE.cranberry : PALETTE.nightBlue, alpha(PALETTE.brass, enabled ? 0.8 : 0.35), 10, 1, 5, enabled ? 0.12 : 0);
      addText(label, rect.x + rect.w / 2, rect.y + rect.h * 0.65, 'body', 12, enabled ? PALETTE.ink : PALETTE.quiet, 'center');
      if (this.focusedId === id) addFocus(rect, 10);
    };
    const topY = 20;
    const topRight = width - 18;
    actionButton('interior-back', 'Làng', { x: topRight - 78, y: topY, w: 78, h: 36 }, false, true, 1);
    actionButton('interior-play', 'Chơi', { x: topRight - 168, y: topY, w: 82, h: 36 }, !decorate, true, 2);
    actionButton('interior-decorate', 'Trang trí', { x: topRight - 264, y: topY, w: 88, h: 36 }, decorate, true, 3);

    const categoryY = sidebar.y + 104;
    const categoryH = 34;
    for (const [index, definition] of furnitureDefinitions().entries()) {
      const rect = { x: sidebar.x + 14, y: categoryY + index * (categoryH + 7), w: sidebar.w - 28, h: categoryH };
      const active = decorate && this.interiorSelection === definition.kind;
      actionButton(`furniture-${definition.kind}`, definition.label, rect, active, decorate, 10 + index);
      addRect({ x: rect.x + 8, y: rect.y + 9, w: 12, h: 12 }, interiorColor(definition.accent), alpha(PALETTE.ink, 0.5), 6, 1);
    }

    const panel = { x: Math.max(sidebar.x + sidebar.w + 20, width - 266), y: 82, w: Math.min(248, width - Math.max(sidebar.x + sidebar.w + 38, 280) - 18), h: Math.min(height - 142, 410) };
    if (panel.w > 150) {
      addRect(panel, alpha(PALETTE.nightDeep, 0.88), alpha(PALETTE.brass, 0.62), 16, 1, 12, 0.2);
      addText('ĐỒ TRONG PHÒNG', panel.x + 16, panel.y + 27, 'body', 12, PALETTE.candle);
      const design = this.interiorStore.get(interior.house.key);
      const selected = design.items.find((item) => item.id === this.interiorSelectedItem) ?? null;
      if (!selected && this.interiorSelectedItem) this.interiorSelectedItem = null;
      addText(selected ? furnitureDefinition(selected.kind).label : 'Chọn một món đồ', panel.x + 16, panel.y + 54, 'title', 18, PALETTE.ink);
      addText(decorate ? 'Bấm món đồ trong phòng để chọn' : 'Bấm món đồ để tương tác', panel.x + 16, panel.y + 75, 'body', 11, PALETTE.quiet);
      const itemListY = panel.y + 94;
      for (const [index, item] of design.items.entries()) {
        const rect = { x: panel.x + 14, y: itemListY + index * 30, w: panel.w - 28, h: 25 };
        const selectedItem = item.id === this.interiorSelectedItem;
        actionButton(`interior-item-${item.id}`, furnitureDefinition(item.kind).label, rect, selectedItem, true, 30 + index);
      }
      if (decorate) {
        const toolY = Math.min(panel.y + panel.h - 42, height - 112);
        actionButton('interior-rotate', 'Xoay 90°', { x: panel.x + 14, y: toolY, w: Math.min(88, panel.w * 0.38), h: 32 }, false, Boolean(selected), 70);
        actionButton('interior-delete', 'Cất món', { x: panel.x + 108, y: toolY, w: Math.min(80, panel.w * 0.35), h: 32 }, false, Boolean(selected), 71);
        actionButton('interior-reset', 'Bày lại', { x: panel.x + panel.w - 82, y: toolY, w: 68, h: 32 }, false, true, 72);
      }
    }

    const hint = { x: Math.max(248, sidebar.x + sidebar.w + 24), y: height - 54, w: Math.max(250, width - Math.max(248, sidebar.x + sidebar.w + 24) - 24), h: 38 };
    addRect(hint, alpha(PALETTE.nightDeep, 0.84), alpha(PALETTE.brass, 0.5), 12, 1, 8, 0.18);
    addText(decorate ? 'Chọn danh mục → bấm lên sàn 3D để đặt · xoay bằng nút bên phải' : 'Bấm đồ vật để tương tác · kéo nền để xoay góc nhìn · Esc để rời nhà', hint.x + 14, hint.y + 24, 'body', 11, PALETTE.quiet);
    if (this.interiorNoticeRemaining > 0) addText(this.interiorNotice, width / 2, 70, 'body', 13, PALETTE.ink, 'center');
  }

  private fullscreenElement(): Element | null {
    const doc = document as FullscreenDocument;
    return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
  }

  private fullscreenSupported(): boolean {
    const doc = document as FullscreenDocument;
    const root = document.documentElement as FullscreenElement;
    return Boolean(document.fullscreenEnabled || doc.webkitFullscreenEnabled || root.requestFullscreen || root.webkitRequestFullscreen);
  }

  private async toggleFullscreen(): Promise<void> {
    if (!this.fullscreenSupported()) return;
    const doc = document as FullscreenDocument;
    try {
      if (this.fullscreenElement()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await doc.webkitExitFullscreen?.();
        return;
      }
      const root = document.documentElement as FullscreenElement;
      if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
      else await root.webkitRequestFullscreen?.();
    } catch {
      // Fullscreen can be rejected by browser policy or an interrupted gesture.
    } finally {
      this.rebuild();
    }
  }

  private async ensureSoundStarted(): Promise<boolean> {
    if (this.soundStarted) return true;
    this.soundStartPromise ??= (async (): Promise<boolean> => {
      try {
        await this.audio.start();
        this.soundStarted = true;
        return true;
      } catch {
        return false;
      } finally {
        this.soundStartPromise = null;
        this.rebuild();
      }
    })();
    return this.soundStartPromise;
  }

  private async startSound(): Promise<void> {
    if (this.soundBusy) return;
    this.soundBusy = true;
    try {
      if (!this.soundStarted) {
        await this.audio.start();
        this.soundStarted = true;
      } else {
        this.audio.toggleMute();
      }
    } catch {
      // Audio can be unavailable or blocked by a browser policy; the scene remains usable.
    } finally {
      this.soundBusy = false;
      this.rebuild();
    }
  }

  private cycleSnow(): void {
    const current = SNOW_ORDER.indexOf(this.settings.snowPreset);
    this.settings.snowPreset = SNOW_ORDER[(current + 1) % SNOW_ORDER.length] ?? 'cozy';
    this.weather.setSnowPreset(this.settings.snowPreset);
    saveUiSettings(this.settings);
    this.rebuild();
  }

  private setReducedMotion(value: boolean): void {
    this.settings.reducedMotion = Boolean(value);
    this.weather.reducedMotion = this.settings.reducedMotion;
    saveUiSettings(this.settings);
    this.rebuild();
  }

  private setAmbient(value: boolean): void {
    this.settings.ambient = Boolean(value);
    if (this.settings.ambient) {
      this.focusedId = null;
      this.settingsOpen = false;
      this.settingsPanel = { x: 0, y: 0, w: 0, h: 0 };
    }
    saveUiSettings(this.settings);
    this.rebuild();
  }

  private openSettings(): void {
    this.settingsOpen = true;
    this.rebuild();
    this.focusWidget('music-volume');
  }

  private closeSettings(): void {
    this.settingsOpen = false;
    this.settingsPanel = { x: 0, y: 0, w: 0, h: 0 };
    this.focusedId = 'settings';
    this.rebuild();
  }

  private sliderValue(id: string): number {
    return id === 'music-volume' ? this.settings.musicVolume : this.settings.ambienceVolume;
  }

  private setSlider(id: string, value: number): void {
    const next = clamp(value);
    if (id === 'music-volume') {
      this.settings.musicVolume = next;
      this.audio.mixer.setVolume('music', next);
    } else if (id === 'ambience-volume') {
      this.settings.ambienceVolume = next;
      this.audio.mixer.setVolume('ambience', next);
    } else {
      return;
    }
    saveUiSettings(this.settings);
    this.rebuild();
  }

  private setSliderFromPointer(widget: HudWidget, x: number): void {
    const trackStart = widget.rect.x + 150;
    const trackWidth = Math.max(1, widget.rect.w - 178);
    this.setSlider(widget.id, (x - trackStart) / trackWidth);
  }

  private localPoint(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [clientX - rect.left, clientY - rect.top];
  }

  private rebuild(): void {
    const width = Math.max(320, this.canvas.clientWidth || this.canvas.getBoundingClientRect().width || 320);
    const height = Math.max(240, this.canvas.clientHeight || this.canvas.getBoundingClientRect().height || 240);
    const opacity = this.hudOpacity;
    const rects: RectCommand[] = [];
    const texts: TextCommand[] = [];
    const widgets: HudWidget[] = [];
    this.settingsPanel = { x: 0, y: 0, w: 0, h: 0 };
    this.hintRect = null;

    const addText = (text: string, x: number, baseline: number, font: 'body' | 'title', size: number, color: UiColor, align?: TextCommand['align']): void => {
      texts.push({ text, x, baseline, font, size, color: alpha(color, opacity), align });
    };
    const addRect = (rect: UiRect, fill: UiColor, border?: UiColor, radius = 10, borderWidth = 0, shadowBlur = 0, shadowAlpha = 0): void => {
      rects.push({ rect, fill: alpha(fill, opacity), border: alpha(border ?? [0, 0, 0, 0], opacity), radius, borderWidth, shadowBlur, shadowAlpha: shadowAlpha * opacity });
    };
    const addFocus = (rect: UiRect, radius = 12): void => {
      rects.push({ rect: { x: rect.x - 3, y: rect.y - 3, w: rect.w + 6, h: rect.h + 6 }, fill: [0, 0, 0, 0], border: alpha(PALETTE.ink, opacity), radius: radius + 3, borderWidth: 2 });
    };

    // name tags first so the HUD always draws above them
    for (const l of this.worldLabels) {
      const size = 13;
      const w = this.atlas.measure(l.text, 'body', size) + 14;
      const h = 20;
      const a = Math.max(0, Math.min(1, l.alpha)) * opacity; // hidden with the HUD in Ambient Mode
      rects.push({ rect: { x: l.x - w / 2, y: l.y - h, w, h }, fill: alpha(PALETTE.nightDeep, 0.72 * a), border: alpha(l.accent ? PALETTE.cranberry : PALETTE.brass, 0.85 * a), radius: 10, borderWidth: 1 });
      texts.push({ text: l.text, x: l.x, baseline: l.y - 6, font: 'body', size, color: alpha(l.accent ? PALETTE.candle : PALETTE.ink, a), align: 'center' });
    }

    if (!this.settings.ambient && !this.housePrompt && !this.interior && !this.activity) {
      // Header: the village remains the protagonist, so the title is deliberately small.
      addText('December Together', PAGE_MARGIN, 48, 'title', 24, PALETTE.ink);
      addText('The First Snow', PAGE_MARGIN + 2, 70, 'body', 15, PALETTE.quiet);
      if (this.scenarioNoticeRemaining > 0) {
        const noticeWidth = Math.min(680, width - PAGE_MARGIN * 2);
        const notice = { x: (width - noticeWidth) / 2, y: 86, w: noticeWidth, h: 48 };
        addRect(notice, alpha(PALETTE.nightDeep, 0.9), alpha(PALETTE.brass, 0.78), 14, 1, 8, 0.18);
        addText(this.scenarioNotice, width / 2, notice.y + 30, 'body', 14, PALETTE.ink, 'center');
      }
      if (width >= 620) {
        const viewHint = { x: width - 244, y: 24, w: 220, h: 64 };
        addRect(viewHint, alpha(PALETTE.nightDeep, 0.78), alpha(PALETTE.brass, 0.55), 14, 1, 6, 0.1);
        addText('Góc nhìn', viewHint.x + 14, viewHint.y + 21, 'body', 13, PALETTE.candle);
        addText('Q / E · 8 hướng · R về đầu', viewHint.x + 14, viewHint.y + 41, 'body', 12, PALETTE.quiet);
        addText('V hoặc 1 / 2 / 3 · đổi camera', viewHint.x + 14, viewHint.y + 57, 'body', 11, PALETTE.quiet);
      }

      if (this.eggTotal > 0) {
        const eggPanel = { x: PAGE_MARGIN, y: 88, w: 218, h: 62 };
        addRect(eggPanel, alpha(PALETTE.nightDeep, 0.88), alpha(PALETTE.brass, 0.75), 14, 1, 8, 0.16);
        addText('Easter egg hunt', eggPanel.x + 14, eggPanel.y + 24, 'body', 15, PALETTE.candle);
        addText(`${this.eggFound}/${this.eggTotal} found`, eggPanel.x + 14, eggPanel.y + 47, 'body', 14, PALETTE.quiet);
        if (this.eggMessageRemaining > 0) addText(this.eggMessage, eggPanel.x + eggPanel.w - 14, eggPanel.y + 47, 'body', 13, PALETTE.ink, 'right');
      }

      const buttonSpecs = [
        { id: 'sound', label: this.soundStarted ? `♪ Sound: ${this.audio.mixer.muted ? 'Off' : 'On'}` : '♪ Sound', width: 112, value: this.audio.mixer.muted ? 'muted' : 'on' },
        { id: 'snow', label: `Snow: ${SNOW_LABELS[this.settings.snowPreset]}`, width: 132, value: this.settings.snowPreset },
        { id: 'settings', label: this.settingsOpen ? 'Settings open' : 'Settings', width: 112, value: this.settingsOpen ? 'open' : 'closed' },
        { id: 'ambient', label: 'Ambient', width: 100, value: 'off' },
        { id: 'fullscreen', label: this.fullscreenElement() ? 'Exit fullscreen' : 'Fullscreen', width: 132, value: this.fullscreenElement() ? 'on' : 'off' },
      ] as const;
      const compact = width < 620;
      const columns = compact ? 2 : buttonSpecs.length;
      const rows = Math.ceil(buttonSpecs.length / columns);
      const desktopWidth = buttonSpecs.reduce((sum, spec) => sum + spec.width, 0) + CONTROL_GAP * (buttonSpecs.length - 1);
      const clusterWidth = compact ? width - PAGE_MARGIN * 2 : desktopWidth;
      const clusterHeight = rows * CONTROL_HEIGHT + (rows - 1) * CONTROL_GAP + 16;
      const clusterX = compact ? PAGE_MARGIN : Math.max(PAGE_MARGIN, width - PAGE_MARGIN - desktopWidth);
      const clusterTop = height - PAGE_MARGIN - clusterHeight;
      const compactButtonWidth = (clusterWidth - 20 - CONTROL_GAP) / 2;
      addRect({ x: clusterX - (compact ? 0 : 10), y: clusterTop, w: clusterWidth + (compact ? 0 : 20), h: clusterHeight }, alpha(PALETTE.nightDeep, 0.94), alpha(PALETTE.brass, 0.7), 24, 1, 10, 0.22);
      let desktopX = clusterX;
      for (let index = 0; index < buttonSpecs.length; index += 1) {
        const spec = buttonSpecs[index]!;
        const column = index % columns;
        const row = Math.floor(index / columns);
        const rect = compact
          ? { x: clusterX + 10 + column * (compactButtonWidth + CONTROL_GAP), y: clusterTop + 8 + row * (CONTROL_HEIGHT + CONTROL_GAP), w: compactButtonWidth, h: CONTROL_HEIGHT }
          : { x: desktopX, y: clusterTop + 8, w: spec.width, h: CONTROL_HEIGHT };
        const active = (spec.id === 'settings' && this.settingsOpen) || this.hoveredId === spec.id || this.pressedId === spec.id;
         const widget: HudWidget = { id: spec.id, label: spec.label, kind: 'button', value: spec.value, rect, visible: true, enabled: spec.id !== 'fullscreen' || this.fullscreenSupported(), focusable: true, order: index };
        widgets.push(widget);
        addRect(rect, active ? PALETTE.cranberry : PALETTE.nightBlue, active ? PALETTE.ink : alpha(PALETTE.brass, 0.72), 14, 1, 5, 0.12);
        addText(spec.label, rect.x + rect.w / 2, rect.y + 30, 'body', 15, PALETTE.ink, 'center');
        if (this.focusedId === spec.id) addFocus(rect, 14);
        if (spec.id === 'sound' && !this.soundStarted) {
          this.hintRect = { x: rect.x - 4, y: rect.y - 46, w: 180, h: 34 };
          addRect(this.hintRect, PALETTE.nightDeep, alpha(PALETTE.brass, 0.7), 12, 1, 5, 0.12);
          addText('Tap ♪ to play music', this.hintRect.x + 14, this.hintRect.y + 22, 'body', 13, PALETTE.quiet);
        }
        desktopX += spec.width + CONTROL_GAP;
      }

      if (this.settingsOpen) this.drawSettings(width, height, clusterTop, widgets, addRect, addText, addFocus);
    }

    if (this.housePrompt) this.drawHousePrompt(width, height, widgets, addRect, addText, addFocus);
    if (this.activity) this.drawActivity(width, height, widgets, addRect, addText, addFocus);
    if (this.interior) this.drawInterior(width, height, widgets, addRect, addText, addFocus);

    if (this.settings.ambient) {
      this.moonRect = { x: width - PAGE_MARGIN - 44, y: height - PAGE_MARGIN - 44, w: 44, h: 44 };
      widgets.push({ id: 'ambient-recover', label: 'Restore HUD', kind: 'button', value: 'restore', rect: this.moonRect, visible: true, enabled: true, focusable: true, order: 0 });
      const bright = this.hoveredId === 'ambient-recover' || this.focusedId === 'ambient-recover';
      const moonAlpha = bright ? 0.78 : 0.35;
      rects.push({ rect: this.moonRect, fill: alpha(PALETTE.nightDeep, moonAlpha), border: alpha(PALETTE.brass, moonAlpha), radius: 22, borderWidth: 1, shadowBlur: 9, shadowAlpha: 0.18 });
      rects.push({ rect: { x: this.moonRect.x + 12, y: this.moonRect.y + 9, w: 23, h: 23 }, fill: alpha(PALETTE.candle, moonAlpha), border: [0, 0, 0, 0], radius: 12 });
      rects.push({ rect: { x: this.moonRect.x + 20, y: this.moonRect.y + 6, w: 23, h: 23 }, fill: alpha(PALETTE.nightDeep, moonAlpha), border: [0, 0, 0, 0], radius: 12 });
      if (this.focusedId === 'ambient-recover') addFocus(this.moonRect, 22);
    }

    for (const widget of widgets) this.knownWidgets.set(widget.id, widget);
    this.widgets = widgets;
    this.overlay.setFrame({ rects, texts });
    this.syncBridge();
  }

  private drawSettings(
    width: number,
    height: number,
    controlsTop: number,
    widgets: HudWidget[],
    addRect: (rect: UiRect, fill: UiColor, border?: UiColor, radius?: number, borderWidth?: number, shadowBlur?: number, shadowAlpha?: number) => void,
    addText: (text: string, x: number, baseline: number, font: 'body' | 'title', size: number, color: UiColor, align?: TextCommand['align']) => void,
    addFocus: (rect: UiRect, radius?: number) => void,
  ): void {
    const panelWidth = Math.min(360, width - PAGE_MARGIN * 2);
    const short = height < 560;
    const panelHeight = short ? Math.min(420, Math.max(360, height - 24)) : 516;
    const panelX = width - PAGE_MARGIN - panelWidth;
    const panelY = short ? Math.max(12, height - panelHeight - 12) : Math.max(80, controlsTop - panelHeight);
    this.settingsPanel = { x: panelX, y: panelY, w: panelWidth, h: panelHeight };
    addRect(this.settingsPanel, alpha(PALETTE.nightDeep, 0.97), alpha(PALETTE.brass, 0.85), 16, 1, 14, 0.28);
    addText('Settings', panelX + 26, panelY + 40, 'title', 25, PALETTE.ink);
    const playing = this.audio.music.nowPlaying;
    addText(playing ? playing.title : 'A quiet winter score', panelX + 26, panelY + 67, 'body', 13, PALETTE.ink);
    addText(playing ? playing.credit : 'December Together', panelX + 26, panelY + 86, 'body', 12, PALETTE.quiet);

    const slider = (id: 'music-volume' | 'ambience-volume', label: string, value: number, y: number, order: number): void => {
      const rect = { x: panelX + 24, y, w: panelWidth - 48, h: 48 };
      widgets.push({ id, label, kind: 'slider', value, rect, visible: true, enabled: true, focusable: true, order });
      addText(label, rect.x, rect.y + 20, 'body', 15, PALETTE.ink);
      addText(readableNumber(value), rect.x + rect.w, rect.y + 20, 'body', 13, PALETTE.quiet, 'right');
      const track = { x: rect.x + 150, y: rect.y + 22, w: rect.w - 178, h: 6 };
      addRect(track, PALETTE.nightBlue, alpha(PALETTE.brass, 0.55), 4, 1);
      addRect({ x: track.x, y: track.y, w: track.w * value, h: track.h }, PALETTE.cranberry, undefined, 4);
      addRect({ x: track.x + track.w * value - 7, y: track.y - 6, w: 18, h: 18 }, PALETTE.ink, PALETTE.brass, 9, 1);
      if (this.focusedId === id) addFocus(rect, 9);
    };
    const offsets = short
      ? { music: 86, ambience: 132, reduced: 184, snow: 228, weather: 272, track: 316, close: 360 }
      : { music: 104, ambience: 158, reduced: 216, snow: 270, weather: 324, track: 378, close: 452 };
    slider('music-volume', 'Music volume', this.settings.musicVolume, panelY + offsets.music, 10);
    slider('ambience-volume', 'Ambience volume', this.settings.ambienceVolume, panelY + offsets.ambience, 11);

    const toggleRect = { x: panelX + 24, y: panelY + offsets.reduced, w: panelWidth - 48, h: 44 };
    widgets.push({ id: 'reduced-motion', label: 'Reduced motion', kind: 'button', value: this.settings.reducedMotion, rect: toggleRect, visible: true, enabled: true, focusable: true, order: 12 });
    addText('Reduced motion', toggleRect.x, toggleRect.y + 28, 'body', 15, PALETTE.ink);
    addText(this.settings.reducedMotion ? 'On' : 'Off', toggleRect.x + toggleRect.w, toggleRect.y + 28, 'body', 15, PALETTE.quiet, 'right');
    addRect({ x: toggleRect.x + toggleRect.w - 54, y: toggleRect.y + 9, w: 34, h: 24 }, this.settings.reducedMotion ? PALETTE.cranberry : PALETTE.nightBlue, PALETTE.brass, 12, 1);
    addRect({ x: toggleRect.x + toggleRect.w - (this.settings.reducedMotion ? 29 : 50), y: toggleRect.y + 14, w: 14, h: 14 }, PALETTE.ink, undefined, 7);
    if (this.focusedId === 'reduced-motion') addFocus(toggleRect, 9);

    const snowRect = { x: panelX + 24, y: panelY + offsets.snow, w: panelWidth - 48, h: 44 };
    widgets.push({ id: 'snow-intensity', label: 'Snow intensity', kind: 'button', value: this.settings.snowPreset, rect: snowRect, visible: true, enabled: true, focusable: true, order: 13 });
    addText('Snow intensity', snowRect.x, snowRect.y + 28, 'body', 15, PALETTE.ink);
    addText(SNOW_LABELS[this.settings.snowPreset], snowRect.x + snowRect.w, snowRect.y + 28, 'body', 15, PALETTE.quiet, 'right');
    if (this.focusedId === 'snow-intensity') addFocus(snowRect, 9);

    const row = (id: 'weather' | 'music-track', label: string, value: string, y: number, order: number): void => {
      const rect = { x: panelX + 24, y, w: panelWidth - 48, h: 44 };
      widgets.push({ id, label, kind: 'button', value, rect, visible: true, enabled: true, focusable: true, order });
      addText(label, rect.x, rect.y + 28, 'body', 15, PALETTE.ink);
      addText(value, rect.x + rect.w, rect.y + 28, 'body', 15, PALETTE.quiet, 'right');
      if (this.focusedId === id) addFocus(rect, 9);
    };
    row('weather', 'Weather', WEATHER_LABELS[this.settings.weather], panelY + offsets.weather, 14);
    const track = this.settings.music === 'all' ? 'All carols' : (this.audio.music.pieceList.find((p) => p.id === this.settings.music)?.title ?? 'All carols');
    row('music-track', 'Music', track, panelY + offsets.track, 15);

    const closeRect = { x: panelX + panelWidth - 120, y: panelY + offsets.close, w: 96, h: 44 };
    widgets.push({ id: 'close-settings', label: 'Close settings', kind: 'button', value: 'close', rect: closeRect, visible: true, enabled: true, focusable: true, order: 16 });
    addRect(closeRect, PALETTE.cranberry, PALETTE.ink, 12, 1);
    addText('Close', closeRect.x + closeRect.w / 2, closeRect.y + 28, 'body', 15, PALETTE.ink, 'center');
    if (this.focusedId === 'close-settings') addFocus(closeRect, 12);
  }

  private syncBridge(): void {
    const visible = new Map(this.widgets.map((widget) => [widget.id, widget]));
    for (const [id, element] of this.bridgeElements) {
      const widget = visible.get(id);
      const isVisible = Boolean(widget?.visible && widget.enabled && (this.settings.ambient ? id === 'ambient-recover' : true));
      element.hidden = !isVisible;
      element.tabIndex = isVisible ? 0 : -1;
      if (widget) {
        element.setAttribute('aria-label', `${widget.label}${typeof widget.value === 'string' ? `, ${widget.value}` : ''}`);
        if (element instanceof HTMLInputElement) {
          element.value = String(widget.value);
          element.setAttribute('aria-valuenow', String(widget.value));
        } else {
          element.setAttribute('aria-pressed', String(widget.value === true || widget.value === 'on'));
        }
      }
    }
    if (this.devBridge) {
      this.devBridge.ambient = this.settings.ambient;
      const bridgeWidgets = this.settings.ambient
        ? [...this.knownWidgets.values(), ...this.widgets].filter((widget, index, all) => all.findIndex((candidate) => candidate.id === widget.id) === index)
        : this.widgets;
      this.devBridge.widgets = bridgeWidgets.map((widget) => ({
        id: widget.id,
        label: widget.label,
        x: widget.rect.x,
        y: widget.rect.y,
        w: widget.rect.w,
        h: widget.rect.h,
        visible: this.settings.ambient && widget.id !== 'ambient-recover' ? false : widget.visible,
        focused: widget.id === this.focusedId,
        value: widget.value,
      }));
    }
  }
}
