import { bell } from '../../engine/audio';
import type { AudioMixer } from '../../engine/audio/mixer';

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
