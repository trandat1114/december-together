import { AudioMixer, bell, type ScheduledVoice } from '../../engine/audio';

interface WindGraph {
  readonly source: AudioBufferSourceNode;
  readonly filter: BiquadFilterNode;
  readonly gain: GainNode;
  readonly lfo: OscillatorNode;
  readonly cutoffDepth: GainNode;
  readonly gainDepth: GainNode;
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}

function disconnect(node: AudioNode | null | undefined): void {
  try {
    node?.disconnect();
  } catch {
    // A source can already have been released by the browser.
  }
}

function makeWindBuffer(context: AudioContext, durationSeconds = 8): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * durationSeconds));
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    let brown = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      brown = (brown + white * 0.045) * 0.998;
      data[index] = Math.max(-1, Math.min(1, brown * 2.3));
    }
  }
  return buffer;
}

function makeCrackleBuffer(context: AudioContext, durationSeconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * durationSeconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let previous = 0;
  for (let index = 0; index < length; index += 1) {
    previous += (Math.random() * 2 - 1 - previous) * 0.22;
    const envelope = Math.exp(-index / Math.max(1, length * 0.16));
    data[index] = previous * envelope;
  }
  return buffer;
}

export class WinterAmbience {
  private readonly mixer: AudioMixer;
  private readonly windBuffer: AudioBuffer | null = null;
  private readonly activeCrackleSources = new Set<AudioBufferSourceNode>();
  private readonly activeChimes = new Set<ScheduledVoice>();
  private wind: WindGraph | null = null;
  private crackleTimer: ReturnType<typeof setTimeout> | null = null;
  private chimeTimer: ReturnType<typeof setTimeout> | null = null;
  private windIntensity = 0.55;
  private running = false;

  public constructor(mixer: AudioMixer) {
    this.mixer = mixer;
  }

  public get isPlaying(): boolean {
    return this.running;
  }

  public start(): void {
    if (this.running) {
      return;
    }
    const context = this.mixer.context;
    if (!context || !this.mixer.isUnlocked) {
      throw new Error('WinterAmbience.start() requires AudioMixer.unlock() from a user gesture.');
    }

    this.running = true;
    const source = context.createBufferSource();
    source.buffer = this.windBuffer ?? makeWindBuffer(context);
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(0.35, context.currentTime);
    filter.frequency.setValueAtTime(480, context.currentTime);
    const gain = context.createGain();
    const cutoffDepth = context.createGain();
    const gainDepth = context.createGain();
    const lfo = context.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.018, context.currentTime);
    cutoffDepth.gain.setValueAtTime(300, context.currentTime);
    gainDepth.gain.setValueAtTime(0.016 * this.windIntensity, context.currentTime);
    gain.gain.setValueAtTime(0.018 * this.windIntensity, context.currentTime);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.mixer.bus('ambience'));
    lfo.connect(cutoffDepth);
    cutoffDepth.connect(filter.frequency);
    lfo.connect(gainDepth);
    gainDepth.connect(gain.gain);
    lfo.start();
    source.start();

    const wind: WindGraph = { source, filter, gain, lfo, cutoffDepth, gainDepth };
    source.onended = (): void => {
      disconnect(source);
      disconnect(filter);
      disconnect(gain);
      disconnect(lfo);
      disconnect(cutoffDepth);
      disconnect(gainDepth);
      if (this.wind === wind) {
        this.wind = null;
      }
    };
    this.wind = wind;
    this.scheduleCrackle();
    this.scheduleChime();
  }

  public stop(fadeSeconds = 0.3): void {
    if (!this.running && !this.wind) {
      return;
    }
    this.running = false;
    this.clearTimer('crackle');
    this.clearTimer('chime');
    const context = this.mixer.context;
    const wind = this.wind;
    if (context && wind) {
      const fade = Math.max(0.02, Number.isFinite(fadeSeconds) ? fadeSeconds : 0.3);
      const now = context.currentTime;
      wind.gain.gain.cancelScheduledValues(now);
      wind.gain.gain.setValueAtTime(Math.max(0.0001, wind.gain.gain.value), now);
      wind.gain.gain.linearRampToValueAtTime(0, now + fade);
      try {
        wind.source.stop(now + fade + 0.04);
      } catch {
        // The source may already be stopping.
      }
    }
    for (const source of this.activeCrackleSources) {
      try {
        source.stop();
      } catch {
        // Already ended.
      }
    }
    this.activeCrackleSources.clear();
    for (const chime of this.activeChimes) {
      chime.stop(context?.currentTime ?? 0);
    }
    this.activeChimes.clear();
  }

  public setWindIntensity(value: number): void {
    this.windIntensity = clamp(value);
    const context = this.mixer.context;
    const wind = this.wind;
    if (!context || !wind) {
      return;
    }
    const now = context.currentTime;
    wind.gain.gain.cancelScheduledValues(now);
    wind.gain.gain.setValueAtTime(Math.max(0.0001, wind.gain.gain.value), now);
    wind.gain.gain.linearRampToValueAtTime(0.018 * this.windIntensity, now + 0.18);
    wind.gainDepth.gain.setValueAtTime(0.016 * this.windIntensity, now);
  }

  public dispose(): void {
    this.stop(0.05);
    this.wind = null;
  }

  private scheduleCrackle(): void {
    if (!this.running) {
      return;
    }
    const delay = 700 + Math.random() * 2200;
    this.crackleTimer = setTimeout(() => {
      this.crackleTimer = null;
      this.createCrackle();
      this.scheduleCrackle();
    }, delay);
  }

  private createCrackle(): void {
    const context = this.mixer.context;
    if (!context || !this.running) {
      return;
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const duration = 0.035 + Math.random() * 0.08;
    source.buffer = makeCrackleBuffer(context, duration);
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900 + Math.random() * 1400, context.currentTime);
    filter.Q.setValueAtTime(1.2, context.currentTime);
    envelope.gain.setValueAtTime(0.0001, context.currentTime);
    envelope.gain.exponentialRampToValueAtTime(0.006 + Math.random() * 0.006, context.currentTime + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.mixer.bus('ambience'));
    this.activeCrackleSources.add(source);
    source.onended = (): void => {
      this.activeCrackleSources.delete(source);
      disconnect(source);
      disconnect(filter);
      disconnect(envelope);
    };
    source.start();
    source.stop(context.currentTime + duration + 0.01);
  }

  private scheduleChime(): void {
    if (!this.running) {
      return;
    }
    const delay = 35000 + Math.random() * 35000;
    this.chimeTimer = setTimeout(() => {
      this.chimeTimer = null;
      this.createChime();
      this.scheduleChime();
    }, delay);
  }

  private createChime(): void {
    const context = this.mixer.context;
    if (!context || !this.running) {
      return;
    }
    const midi = Math.random() > 0.5 ? 79 : 84;
    const voice = bell(context, this.mixer.bus('ambience'), context.currentTime + 0.03, midi, 0.2, 2.8);
    this.activeChimes.add(voice);
    setTimeout(() => this.activeChimes.delete(voice), 7000);
  }

  private clearTimer(kind: 'crackle' | 'chime'): void {
    const timer = kind === 'crackle' ? this.crackleTimer : this.chimeTimer;
    if (timer !== null) {
      clearTimeout(timer);
    }
    if (kind === 'crackle') {
      this.crackleTimer = null;
    } else {
      this.chimeTimer = null;
    }
  }
}

export const Ambience = WinterAmbience;

export function createAmbience(mixer: AudioMixer): WinterAmbience {
  return new WinterAmbience(mixer);
}
