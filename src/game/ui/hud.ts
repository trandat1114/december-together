import type { GameAudio } from '../audio';
import { type SnowPreset, type WeatherEffects } from '../../engine/effects/particles';
import { contains, hitTestWidgets, nextFocusId, type LayoutWidget, type UiRect } from '../../engine/ui/layout';
import { createGlyphAtlas, type GlyphAtlas } from '../../engine/ui/atlas';
import { WEATHER_PRESETS, loadUiSettings, saveUiSettings, type UiSettings, type WeatherPreset } from '../../engine/ui/settings';
import { UiRenderer, type RectCommand, type TextCommand, type UiColor } from '../../engine/ui/renderer';
import type { OverlayContributor, Renderer } from '../../engine/renderer/renderer';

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

interface HudWidget extends LayoutWidget {
  label: string;
  kind: 'button' | 'slider';
  value: string | number | boolean;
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
  snow: [0.847, 0.898, 0.937, 1] as UiColor,
  quiet: [0.957, 0.914, 0.839, 0.72] as UiColor,
  shadow: [0, 0, 0, 0.32] as UiColor,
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

export async function createHud(
  renderer: Renderer,
  canvas: HTMLCanvasElement,
  weather: WeatherEffects,
  audio: GameAudio,
  prefersReducedMotion: boolean,
  devBridge?: UiTestBridge,
): Promise<Hud> {
  const settings = loadUiSettings(undefined, prefersReducedMotion);
  const atlas = await createGlyphAtlas();
  return new Hud(renderer, canvas, weather, audio, atlas, settings, devBridge);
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
  private disposed = false;

  constructor(
    renderer: Renderer,
    canvas: HTMLCanvasElement,
    weather: WeatherEffects,
    audio: GameAudio,
    atlas: GlyphAtlas,
    settings: UiSettings,
    devBridge?: UiTestBridge,
  ) {
    this.canvas = canvas;
    this.weather = weather;
    this.audio = audio;
    this.settings = settings;
    this.devBridge = devBridge;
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

  draw(pass: GPURenderPassEncoder): void {
    this.overlay.draw(pass);
  }

  update(dt: number): void {
    if (this.disposed) return;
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
      ['close-settings', 'Close settings'], ['ambient-recover', 'Restore HUD'],
    ] as const;
    for (const [id, label] of buttons) {
      const element = document.createElement('button');
      element.type = 'button';
      element.setAttribute('aria-label', label);
      element.addEventListener('click', () => this.activate(id));
      this.bridgeHost.appendChild(element);
      this.bridgeElements.set(id, element);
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
      : hitTestWidgets(this.widgets, x, y)?.id ?? null;
    if (next !== this.hoveredId) {
      this.hoveredId = next;
      this.rebuild();
    }
  };

  private onPointerDown = (event: PointerEvent): void => {
    const [x, y] = this.localPoint(event.clientX, event.clientY);
    const widget = this.settings.ambient
      ? (contains(this.moonRect, x, y) ? this.widgetById('ambient-recover') : null)
      : hitTestWidgets(this.widgets, x, y);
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
    if (pressed?.kind === 'button' && inside) this.activate(pressed.id);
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
      if (this.settings.ambient) this.setAmbient(false);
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

  private activate(id: string): void {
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
    }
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

    if (!this.settings.ambient) {
      // Header: the village remains the protagonist, so the title is deliberately small.
      addText('December Together', PAGE_MARGIN, 48, 'title', 24, PALETTE.ink);
      addText('The First Snow', PAGE_MARGIN + 2, 70, 'body', 15, PALETTE.quiet);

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
