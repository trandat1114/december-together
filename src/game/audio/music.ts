import {
  AudioMixer,
  AudioScheduler,
  bass,
  celesta,
  pad,
  softPluck,
  type ScheduledScoreEvent,
} from '../../engine/audio';
import { PIECES, secondsPerBeat, type ScorePiece } from './score';

export interface NowPlaying {
  readonly id: string;
  readonly title: string;
  readonly credit: string;
}

export class MusicPlayer {
  private readonly mixer: AudioMixer;
  private readonly pieces: readonly ScorePiece[];
  private readonly crossfadeSeconds = 4;
  private readonly schedulers = new Set<AudioScheduler>();
  private readonly retiredSchedulers = new Set<AudioScheduler>();
  private cleanupTimers = new Set<ReturnType<typeof setTimeout>>();
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduler: AudioScheduler | null = null;
  private pieceIndex = 0;
  private running = false;
  /** 'all' cycles every piece; otherwise the chosen piece loops. */
  private selection = 'all';

  public constructor(mixer: AudioMixer, pieces: readonly ScorePiece[] = PIECES) {
    this.mixer = mixer;
    this.pieces = pieces;
  }

  public get nowPlaying(): NowPlaying | null {
    const piece = this.pieces[this.pieceIndex];
    return piece
      ? { id: piece.id, title: piece.title, credit: piece.composerCredit }
      : null;
  }

  public get isPlaying(): boolean {
    return this.running;
  }

  /** Pieces available for the music selector. */
  public get pieceList(): readonly { id: string; title: string }[] {
    return this.pieces.map((p) => ({ id: p.id, title: p.title }));
  }

  public get selected(): string {
    return this.selection;
  }

  /** Choose 'all' (play every carol in turn) or one piece to loop; crossfades when already playing. */
  public select(id: string): void {
    const index = this.pieces.findIndex((p) => p.id === id);
    this.selection = index >= 0 ? id : 'all';
    if (index < 0) {
      const piece = this.pieces[this.pieceIndex];
      const context = this.mixer.context;
      if (this.running && piece && context) this.scheduleTransition(piece, context.currentTime);
      return;
    }
    if (!this.running) {
      this.pieceIndex = index;
      return;
    }
    this.clearTransitionTimer();
    if (index !== this.pieceIndex) this.transitionTo(index);
  }

  public start(): void {
    if (this.running || this.pieces.length === 0) {
      return;
    }
    const context = this.mixer.context;
    if (!context || !this.mixer.isUnlocked) {
      throw new Error('MusicPlayer.start() requires AudioMixer.unlock() from a user gesture.');
    }

    this.running = true;
    this.pieceIndex %= this.pieces.length;
    this.startPiece(this.pieceIndex, context.currentTime + 0.05, 1);
  }

  public stop(fadeSeconds = 0.35): void {
    this.running = false;
    this.clearTransitionTimer();
    this.clearCleanupTimers();
    const fade = Math.max(0.05, Number.isFinite(fadeSeconds) ? fadeSeconds : 0.35);
    const schedulersToStop = [...this.schedulers];
    for (const scheduler of schedulersToStop) {
      scheduler.stop(fade);
    }
    this.schedulers.clear();
    this.scheduler = null;
    for (const scheduler of schedulersToStop) {
      this.retiredSchedulers.add(scheduler);
      const cleanup = setTimeout(() => {
        this.cleanupTimers.delete(cleanup);
        this.retiredSchedulers.delete(scheduler);
        scheduler.dispose();
      }, fade * 1000 + 80);
      this.cleanupTimers.add(cleanup);
    }
  }

  public next(): void {
    if (this.pieces.length === 0) {
      return;
    }
    if (!this.running) {
      this.pieceIndex = (this.pieceIndex + 1) % this.pieces.length;
      this.start();
      return;
    }
    this.transitionTo((this.pieceIndex + 1) % this.pieces.length);
  }

  public dispose(): void {
    this.stop(0.05);
    this.clearCleanupTimers();
    for (const scheduler of this.schedulers) {
      scheduler.dispose();
    }
    this.schedulers.clear();
    for (const scheduler of this.retiredSchedulers) {
      scheduler.dispose();
    }
    this.retiredSchedulers.clear();
  }

  private startPiece(index: number, startAt: number, initialGain: number): AudioScheduler | null {
    const context = this.mixer.context;
    const piece = this.pieces[index];
    if (!context || !piece) {
      return null;
    }

    const scheduler = new AudioScheduler(context, this.mixer.bus('music'), piece, {
      onEvent: (event, eventContext, destination) => this.scheduleInstrument(event, eventContext, destination),
    });
    this.schedulers.add(scheduler);
    scheduler.start(startAt, initialGain);
    scheduler.fadeGroupTo(initialGain, 0, startAt);
    this.scheduler = scheduler;
    this.scheduleTransition(piece, startAt);
    return scheduler;
  }

  private scheduleInstrument(event: ScheduledScoreEvent, context: AudioContext, destination: AudioNode) {
    switch (event.voice) {
      case 'celesta':
        return celesta(context, destination, event.time, event.midi, event.vel, event.duration);
      case 'softPluck':
        return softPluck(context, destination, event.time, event.midi, event.vel, event.duration);
      case 'pad':
        return pad(context, destination, event.time, event.midi, event.vel, event.duration);
      case 'bass':
        return bass(context, destination, event.time, event.midi, event.vel, event.duration);
      case 'bell':
        return undefined;
    }
  }

  private scheduleTransition(piece: ScorePiece, startAt: number): void {
    this.clearTransitionTimer();
    const context = this.mixer.context;
    if (!context || this.pieces.length < 2 || this.selection !== 'all') {
      return;
    }

    const loopDuration = piece.lengthBeats * secondsPerBeat(piece);
    const transitionAt = startAt + loopDuration * 2 - this.crossfadeSeconds;
    const delay = Math.max(0, (transitionAt - context.currentTime) * 1000);
    this.transitionTimer = setTimeout(() => {
      this.transitionTimer = null;
      this.transitionTo((this.pieceIndex + 1) % this.pieces.length);
    }, delay);
  }

  private transitionTo(target: number): void {
    if (!this.running || this.pieces.length === 0) {
      return;
    }
    const context = this.mixer.context;
    const previous = this.scheduler;
    if (!context || !previous) {
      return;
    }

    this.pieceIndex = ((target % this.pieces.length) + this.pieces.length) % this.pieces.length;
    const nextPiece = this.pieces[this.pieceIndex];
    if (!nextPiece) {
      return;
    }
    const transitionAt = context.currentTime;
    const nextScheduler = this.startPiece(this.pieceIndex, transitionAt, 0);
    if (!nextScheduler) {
      return;
    }

    previous.fadeGroupTo(0, this.crossfadeSeconds, transitionAt);
    nextScheduler.fadeGroupTo(1, this.crossfadeSeconds, transitionAt);
    const cleanup = setTimeout(() => {
      this.cleanupTimers.delete(cleanup);
      this.retiredSchedulers.delete(previous);
      previous.stop(0.05);
      previous.dispose();
      this.schedulers.delete(previous);
    }, this.crossfadeSeconds * 1000 + 80);
    this.retiredSchedulers.add(previous);
    this.cleanupTimers.add(cleanup);
  }

  private clearTransitionTimer(): void {
    if (this.transitionTimer !== null) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
  }

  private clearCleanupTimers(): void {
    for (const timer of this.cleanupTimers) {
      clearTimeout(timer);
    }
    this.cleanupTimers.clear();
    for (const scheduler of this.retiredSchedulers) {
      scheduler.dispose();
    }
    this.retiredSchedulers.clear();
  }
}

export const Music = MusicPlayer;

export function createMusic(mixer: AudioMixer, pieces: readonly ScorePiece[] = PIECES): MusicPlayer {
  return new MusicPlayer(mixer, pieces);
}
