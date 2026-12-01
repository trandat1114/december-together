import { bell, celesta, softPluck } from '../../engine/audio';
import type { AudioMixer } from '../../engine/audio/mixer';
import type { MiniGameKind, TimingTier } from '../minigames';

/**
 * Village sound effects (owner request: church bells and bicycle bells). Bells are synthesised with the shared
 * inharmonic bell voice; callers pass a 0..1 gain from the distance to the camera so far-away sounds stay quiet.
 */
export class VillageSfx {
  constructor(private readonly mixer: AudioMixer) {}

  private ready(): AudioContext | null {
    const ctx = this.mixer.context;
    return ctx && this.mixer.isUnlocked ? ctx : null;
  }

  /** A short, soft wood texture kept under the shared compressor ceiling. */
  private woodNoise(ctx: AudioContext, out: AudioNode, time: number, gain: number, duration = 0.095): void {
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      const fade = 1 - i / length;
      data[i] = (Math.random() * 2 - 1) * fade * fade;
    }
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(760, time);
    filter.Q.setValueAtTime(0.75, time);
    const envelope = ctx.createGain();
    const peak = Math.min(0.18, Math.max(0, gain));
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), time + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(out);
    source.start(time);
    source.stop(time + duration + 0.02);
  }

  /** One tactile timing response for bakery, church and woodcut activities. */
  activityStrike(kind: MiniGameKind, tier: TimingTier): void {
    const ctx = this.ready();
    if (!ctx) return;
    const out = this.mixer.bus('sfx');
    const time = ctx.currentTime + 0.012;
    const strength = tier === 'perfect' ? 1 : tier === 'great' ? 0.78 : tier === 'good' ? 0.58 : 0.32;

    if (kind === 'woodcut') {
      this.woodNoise(ctx, out, time, 0.12 * strength, tier === 'miss' ? 0.07 : 0.095);
      softPluck(ctx, out, time, tier === 'perfect' ? 43 : 39, 0.48 * strength, 0.08);
      if (tier === 'perfect') celesta(ctx, out, time + 0.045, 76, 0.72, 0.32);
      return;
    }

    if (kind === 'church') {
      const midi = tier === 'perfect' ? 67 : tier === 'great' ? 64 : tier === 'good' ? 60 : 55;
      bell(ctx, out, time, midi, 0.42 * strength, tier === 'miss' ? 0.62 : 1.1);
      if (tier === 'perfect') bell(ctx, out, time + 0.06, midi + 12, 0.16, 0.8);
      return;
    }

    const midi = tier === 'perfect' ? 79 : tier === 'great' ? 76 : tier === 'good' ? 72 : 67;
    softPluck(ctx, out, time, midi, 0.7 * strength, tier === 'miss' ? 0.08 : 0.16);
    if (tier === 'perfect') celesta(ctx, out, time + 0.055, midi + 7, 0.62, 0.28);
  }

  /** A small, location-coloured completion flourish. */
  activityComplete(kind: MiniGameKind): void {
    const ctx = this.ready();
    if (!ctx) return;
    const out = this.mixer.bus('sfx');
    const time = ctx.currentTime + 0.02;
    if (kind === 'woodcut') {
      softPluck(ctx, out, time, 48, 0.78, 0.16);
      celesta(ctx, out, time + 0.08, 72, 0.62, 0.38);
      celesta(ctx, out, time + 0.18, 79, 0.55, 0.42);
    } else if (kind === 'church') {
      bell(ctx, out, time, 60, 0.55, 1.7);
      bell(ctx, out, time + 0.22, 67, 0.34, 1.35);
    } else {
      celesta(ctx, out, time, 72, 0.58, 0.38);
      celesta(ctx, out, time + 0.11, 76, 0.56, 0.4);
      celesta(ctx, out, time + 0.22, 79, 0.66, 0.46);
    }
  }

  /** A compact wood crack that rewards each completed log without masking the main chop transient. */
  activityLogComplete(kind: MiniGameKind): void {
    if (kind !== 'woodcut') return;
    const ctx = this.ready();
    if (!ctx) return;
    const out = this.mixer.bus('sfx');
    const time = ctx.currentTime + 0.018;
    softPluck(ctx, out, time, 52, 0.46, 0.12);
    celesta(ctx, out, time + 0.07, 67, 0.32, 0.22);
  }

  /** A slow peal from the church tower: alternating low bells with an octave shimmer. */
  churchBell(gain = 1, count = 5): void {
    const ctx = this.ready();
    if (!ctx || gain <= 0.02) return;
    const out = this.mixer.bus('sfx');
    const t0 = ctx.currentTime + 0.05;
    for (let i = 0; i < count; i++) {
      const midi = i % 2 === 0 ? 55 : 50;
      const t = t0 + i * 1.45;
      bell(ctx, out, t, midi, 0.95 * gain, 5.5);
      bell(ctx, out, t, midi + 12, 0.32 * gain, 3.2);
      bell(ctx, out, t + 0.004, midi + 19, 0.12 * gain, 2.2);
    }
  }

  /** "Ring ring" of a bicycle bell. */
  bikeBell(gain = 1): void {
    const ctx = this.ready();
    if (!ctx || gain <= 0.02) return;
    const out = this.mixer.bus('sfx');
    const t = ctx.currentTime + 0.02;
    for (const dt of [0, 0.17]) {
      bell(ctx, out, t + dt, 96, 0.75 * gain, 0.45);
      bell(ctx, out, t + dt, 91, 0.3 * gain, 0.35);
    }
  }
}
