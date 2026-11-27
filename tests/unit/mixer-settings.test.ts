import { describe, expect, it } from 'vitest';
import {
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  loadAudioSettings,
  serializeAudioSettings,
  validateAudioSettings,
} from '../../src/engine/audio/mixer';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  public get length(): number {
    return this.values.size;
  }

  public clear(): void {
    this.values.clear();
  }

  public getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  public key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  public removeItem(key: string): void {
    this.values.delete(key);
  }

  public setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe('audio settings persistence', () => {
  it('uses the documented defaults when storage is empty or corrupt', () => {
    const storage = new MemoryStorage();
    expect(loadAudioSettings(storage)).toEqual(DEFAULT_AUDIO_SETTINGS);
    storage.setItem(AUDIO_STORAGE_KEY, '{not-json');
    expect(loadAudioSettings(storage)).toEqual(DEFAULT_AUDIO_SETTINGS);
    storage.setItem(AUDIO_STORAGE_KEY, JSON.stringify({ version: 2, master: 0.1 }));
    expect(loadAudioSettings(storage)).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('clamps numbers and preserves valid mute state', () => {
    expect(validateAudioSettings({ version: 1, master: 4, music: -1, ambience: Number.NaN, sfx: 0.25, muted: true })).toEqual({
      version: 1,
      master: 1,
      music: 0,
      ambience: DEFAULT_AUDIO_SETTINGS.ambience,
      sfx: 0.25,
      muted: true,
    });
  });

  it('serializes the versioned stable shape', () => {
    expect(JSON.parse(serializeAudioSettings({ ...DEFAULT_AUDIO_SETTINGS, master: 2 }))).toEqual({
      ...DEFAULT_AUDIO_SETTINGS,
      master: 1,
    });
  });
});
