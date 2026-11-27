import type { SnowPreset } from '../effects/particles';

export const UI_SETTINGS_KEY = 'dt.settings.v1';

/** Weather preset (owner request: blizzard setting with wind gusts that shake the trees). */
export type WeatherPreset = 'calm' | 'breezy' | 'blizzard';
export const WEATHER_PRESETS: readonly WeatherPreset[] = ['calm', 'breezy', 'blizzard'];

export interface UiSettings {
  version: 1;
  snowPreset: SnowPreset;
  weather: WeatherPreset;
  /** music selection: 'all' (play every carol in turn) or a piece id */
  music: string;
  reducedMotion: boolean;
  ambient: boolean;
  musicVolume: number;
  ambienceVolume: number;
}

export const DEFAULT_UI_SETTINGS: UiSettings = Object.freeze({
  version: 1,
  snowPreset: 'cozy',
  weather: 'breezy',
  music: 'all',
  reducedMotion: false,
  ambient: false,
  musicVolume: 0.55,
  ambienceVolume: 0.45,
});

const PRESETS: readonly SnowPreset[] = ['off', 'low', 'cozy', 'high'];

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function volume(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : fallback;
}

export function validateUiSettings(input: unknown, prefersReducedMotion = DEFAULT_UI_SETTINGS.reducedMotion): UiSettings {
  const defaults: UiSettings = { ...DEFAULT_UI_SETTINGS, reducedMotion: prefersReducedMotion };
  if (typeof input !== 'object' || input === null) return defaults;
  const value = input as Partial<Record<keyof UiSettings, unknown>>;
  if (value.version !== undefined && value.version !== 1) return defaults;
  const snowPreset = PRESETS.includes(value.snowPreset as SnowPreset) ? (value.snowPreset as SnowPreset) : defaults.snowPreset;
  return {
    version: 1,
    snowPreset,
    weather: WEATHER_PRESETS.includes(value.weather as WeatherPreset) ? (value.weather as WeatherPreset) : defaults.weather,
    music: typeof value.music === 'string' && /^[a-z0-9-]{1,40}$/.test(value.music) ? value.music : defaults.music,
    reducedMotion: typeof value.reducedMotion === 'boolean' ? value.reducedMotion : defaults.reducedMotion,
    ambient: typeof value.ambient === 'boolean' ? value.ambient : defaults.ambient,
    musicVolume: volume(value.musicVolume, defaults.musicVolume),
    ambienceVolume: volume(value.ambienceVolume, defaults.ambienceVolume),
  };
}

function storageOrNull(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadUiSettings(storage: Storage | null = storageOrNull(), prefersReducedMotion = false): UiSettings {
  if (!storage) return validateUiSettings(null, prefersReducedMotion);
  try {
    const raw = storage.getItem(UI_SETTINGS_KEY);
    return validateUiSettings(raw ? JSON.parse(raw) as unknown : null, prefersReducedMotion);
  } catch {
    return validateUiSettings(null, prefersReducedMotion);
  }
}

export function serializeUiSettings(settings: UiSettings): string {
  return JSON.stringify(validateUiSettings(settings));
}

export function saveUiSettings(settings: UiSettings, storage: Storage | null = storageOrNull()): void {
  if (!storage) return;
  try {
    storage.setItem(UI_SETTINGS_KEY, serializeUiSettings(settings));
  } catch {
    // Private browsing and blocked storage are valid runtime configurations.
  }
}

export const validateSettings = validateUiSettings;
export const loadSettings = loadUiSettings;
