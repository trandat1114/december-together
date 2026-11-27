import { AudioMixer } from '../../engine/audio/mixer';
import { WinterAmbience } from './ambience';
import { MusicPlayer } from './music';
import { VillageSfx } from './sfx';

export interface GameAudio {
  readonly mixer: AudioMixer;
  readonly music: MusicPlayer;
  readonly ambience: WinterAmbience;
  readonly sfx: VillageSfx;
  start(): Promise<void>;
  toggleMute(): boolean;
  getLevel(): number;
  dispose(): Promise<void>;
}

export function createAudio(): GameAudio {
  const mixer = new AudioMixer();
  const music = new MusicPlayer(mixer);
  const ambience = new WinterAmbience(mixer);
  const sfx = new VillageSfx(mixer);

  return {
    mixer,
    music,
    ambience,
    sfx,
    async start(): Promise<void> {
      await mixer.unlock();
      music.start();
      ambience.start();
    },
    toggleMute(): boolean {
      mixer.setMuted(!mixer.muted);
      return mixer.muted;
    },
    getLevel(): number {
      const analyser = mixer.analyser;
      if (!analyser) {
        return 0;
      }
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) {
        sum += sample * sample;
      }
      return Math.min(1, Math.max(0, Math.sqrt(sum / samples.length)));
    },
    async dispose(): Promise<void> {
      music.dispose();
      ambience.dispose();
      await mixer.dispose();
    },
  };
}

export { WinterAmbience, createAmbience } from './ambience';
export { MusicPlayer, createMusic } from './music';
export * from './score';
