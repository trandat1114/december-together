export type AudioBusName = 'master' | 'music' | 'ambience' | 'sfx';

export interface AudioSettings {
  version: 1;
  master: number;
  music: number;
  ambience: number;
  sfx: number;
  muted: boolean;
}

export const AUDIO_STORAGE_KEY = 'dt.audio.v1';

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = Object.freeze({
  version: 1,
  master: 0.8,
  music: 0.55,
  ambience: 0.45,
  sfx: 0.6,
  muted: false,
});

const BUS_NAMES: readonly AudioBusName[] = ['master', 'music', 'ambience', 'sfx'];

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function readFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : fallback;
}

/** Validates and clamps persisted settings without touching Web Audio or storage. */
export function validateAudioSettings(input: unknown): AudioSettings {
  if (typeof input !== 'object' || input === null) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  const value = input as Partial<Record<keyof AudioSettings, unknown>>;
  if (value.version !== undefined && value.version !== 1) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
  return {
    version: 1,
    master: readFiniteNumber(value.master, DEFAULT_AUDIO_SETTINGS.master),
    music: readFiniteNumber(value.music, DEFAULT_AUDIO_SETTINGS.music),
    ambience: readFiniteNumber(value.ambience, DEFAULT_AUDIO_SETTINGS.ambience),
    sfx: readFiniteNumber(value.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
    muted: typeof value.muted === 'boolean' ? value.muted : DEFAULT_AUDIO_SETTINGS.muted,
  };
}

/** Produces the stable JSON shape stored under dt.audio.v1. */
export function serializeAudioSettings(settings: AudioSettings): string {
  return JSON.stringify(validateAudioSettings(settings));
}

function getLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Reads settings defensively; inaccessible or corrupt storage falls back to defaults. */
export function loadAudioSettings(storage: Storage | null = getLocalStorage()): AudioSettings {
  if (!storage) {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  try {
    const raw = storage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_AUDIO_SETTINGS };
    }
    return validateAudioSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(settings: AudioSettings, storage: Storage | null = getLocalStorage()): void {
  if (!storage) {
    return;
  }

  try {
    storage.setItem(AUDIO_STORAGE_KEY, serializeAudioSettings(settings));
  } catch {
    // Private browsing and blocked storage are valid runtime configurations.
  }
}

// Short aliases keep the pure settings API convenient for small consumers/tests.
export const validateSettings = validateAudioSettings;
export const serializeSettings = serializeAudioSettings;
export const loadSettings = loadAudioSettings;

type AudioContextConstructor = new () => AudioContext;

function audioContextConstructor(): AudioContextConstructor {
  const constructor = (globalThis as typeof globalThis & { webkitAudioContext?: AudioContextConstructor }).AudioContext
    ?? (globalThis as typeof globalThis & { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!constructor) {
    throw new Error('Web Audio API is not available in this browser.');
  }
  return constructor;
}

function makeReverbImpulse(context: AudioContext, durationSeconds = 2.8): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * durationSeconds));
  const impulse = context.createBuffer(2, length, context.sampleRate);
  const decayLength = context.sampleRate * 0.72;

  for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
    const data = impulse.getChannelData(channel);
    let filtered = 0;
    for (let index = 0; index < length; index += 1) {
      const random = Math.random() * 2 - 1;
      filtered += (random - filtered) * (channel === 0 ? 0.085 : 0.105);
      const decay = Math.exp(-index / decayLength);
      const stereoVariation = channel === 0 ? 1 : 0.91;
      data[index] = filtered * decay * stereoVariation;
    }
  }

  return impulse;
}

export class AudioMixer {
  private readonly settings: AudioSettings;

  private audioContext: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private reverbSend: GainNode | null = null;
  private reverbReturn: GainNode | null = null;
  private readonly busNodes = new Map<AudioBusName, GainNode>();

  public constructor() {
    this.settings = loadAudioSettings();
  }

  public get isUnlocked(): boolean {
    return this.audioContext !== null;
  }

  public get muted(): boolean {
    return this.settings.muted;
  }

  public get context(): AudioContext | null {
    return this.audioContext;
  }

  public get analyser(): AnalyserNode | null {
    return this.masterAnalyser;
  }

  /** Creates the complete graph only from an explicit caller gesture. */
  public async unlock(): Promise<void> {
    if (!this.audioContext) {
      const context = new (audioContextConstructor())();
      const master = context.createGain();
      const analyser = context.createAnalyser();
      const compressor = context.createDynamicsCompressor();
      const music = context.createGain();
      const ambience = context.createGain();
      const sfx = context.createGain();
      const reverbSend = context.createGain();
      const reverb = context.createConvolver();
      const reverbReturn = context.createGain();

      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.76;
      compressor.threshold.setValueAtTime(-14, context.currentTime);
      compressor.knee.setValueAtTime(10, context.currentTime);
      compressor.ratio.setValueAtTime(4, context.currentTime);
      compressor.attack.setValueAtTime(0.012, context.currentTime);
      compressor.release.setValueAtTime(0.22, context.currentTime);
      reverb.buffer = makeReverbImpulse(context);
      reverbSend.gain.setValueAtTime(0.16, context.currentTime);
      reverbReturn.gain.setValueAtTime(0.24, context.currentTime);

      master.connect(analyser);
      analyser.connect(compressor);
      compressor.connect(context.destination);
      music.connect(master);
      ambience.connect(master);
      sfx.connect(master);
      music.connect(reverbSend);
      reverbSend.connect(reverb);
      reverb.connect(reverbReturn);
      reverbReturn.connect(master);

      this.audioContext = context;
      this.masterGain = master;
      this.masterAnalyser = analyser;
      this.compressor = compressor;
      this.reverbSend = reverbSend;
      this.reverbReturn = reverbReturn;
      this.busNodes.set('master', master);
      this.busNodes.set('music', music);
      this.busNodes.set('ambience', ambience);
      this.busNodes.set('sfx', sfx);

      this.applyAllVolumes(context.currentTime);
    }

    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  public bus(name: AudioBusName): GainNode {
    const bus = this.busNodes.get(name);
    if (!bus) {
      throw new Error('AudioMixer is locked. Call unlock() from a user gesture first.');
    }
    return bus;
  }

  /** The music-only convolution send, useful for inspecting the shared graph. */
  public reverb(): GainNode {
    if (!this.reverbSend) {
      throw new Error('AudioMixer is locked. Call unlock() from a user gesture first.');
    }
    return this.reverbSend;
  }

  public setVolume(bus: AudioBusName, value: number): void {
    const clamped = clamp(Number.isFinite(value) ? value : 0);
    this.settings[bus] = clamped;
    this.persist();

    const context = this.audioContext;
    const node = this.busNodes.get(bus);
    if (context && node) {
      this.rampGain(node, this.effectiveVolume(bus), context.currentTime, 0.035);
    }
  }

  public getVolume(bus: AudioBusName): number {
    return this.settings[bus];
  }

  public setMuted(muted: boolean): void {
    this.settings.muted = Boolean(muted);
    this.persist();

    const context = this.audioContext;
    const master = this.masterGain;
    if (context && master) {
      this.rampGain(master, this.effectiveVolume('master'), context.currentTime, 0.06);
    }
  }

  public fadeTo(bus: AudioBusName, value: number, seconds: number): void {
    const clamped = clamp(Number.isFinite(value) ? value : 0);
    this.settings[bus] = clamped;
    this.persist();

    const context = this.audioContext;
    const node = this.busNodes.get(bus);
    if (!context || !node) {
      return;
    }

    const duration = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const now = context.currentTime;
    const target = this.effectiveVolume(bus);
    const current = Math.max(0.0001, node.gain.value);
    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(current, now);
    if (duration === 0) {
      node.gain.setValueAtTime(target, now);
    } else {
      node.gain.linearRampToValueAtTime(target, now + duration);
    }
  }

  public async suspend(): Promise<void> {
    if (this.audioContext && this.audioContext.state !== 'suspended') {
      await this.audioContext.suspend();
    }
  }

  public async resume(): Promise<void> {
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  public async dispose(): Promise<void> {
    const context = this.audioContext;
    if (!context) {
      return;
    }

    const buses = [...this.busNodes.values()];
    this.busNodes.clear();
    this.masterAnalyser?.disconnect();
    this.compressor?.disconnect();
    this.masterGain?.disconnect();
    this.reverbSend?.disconnect();
    this.reverbReturn?.disconnect();
    for (const bus of buses) {
      try {
        bus.disconnect();
      } catch {
        // A partially torn-down graph is already disposed.
      }
    }
    this.audioContext = null;
    this.masterGain = null;
    this.masterAnalyser = null;
    this.compressor = null;
    this.reverbSend = null;
    this.reverbReturn = null;
    await context.close();
  }

  private effectiveVolume(bus: AudioBusName): number {
    if (bus === 'master') {
      return this.settings.muted ? 0 : this.settings.master;
    }
    return this.settings[bus];
  }

  private applyAllVolumes(now: number): void {
    for (const bus of BUS_NAMES) {
      const node = this.busNodes.get(bus);
      if (node) {
        node.gain.setValueAtTime(this.effectiveVolume(bus), now);
      }
    }
  }

  private rampGain(node: GainNode, target: number, now: number, seconds: number): void {
    node.gain.cancelScheduledValues(now);
    node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), now);
    node.gain.linearRampToValueAtTime(target, now + seconds);
  }

  private persist(): void {
    saveAudioSettings(this.settings);
  }
}
