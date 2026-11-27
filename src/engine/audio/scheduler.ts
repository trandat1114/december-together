import type { ScheduledVoice } from './instruments';
import { secondsPerBeat, type ScoreEvent, type ScorePiece } from '../../game/audio/score';

export interface ScheduledScoreEvent extends ScoreEvent {
  readonly event: ScoreEvent;
  readonly time: number;
  readonly duration: number;
  readonly loopIndex: number;
}

/**
 * Pure lookahead core. Windows are half-open: an event at windowEnd belongs to
 * the next window, which prevents duplicate scheduling at loop boundaries.
 */
export function computeEventsInWindow(
  score: ScorePiece,
  loopStartTime: number,
  windowStart: number,
  windowEnd: number,
): ScheduledScoreEvent[] {
  if (!Number.isFinite(loopStartTime) || !Number.isFinite(windowStart) || !Number.isFinite(windowEnd)) {
    return [];
  }
  if (windowEnd <= windowStart || score.lengthBeats <= 0 || score.events.length === 0) {
    return [];
  }

  const beatSeconds = secondsPerBeat(score);
  const loopDuration = score.lengthBeats * beatSeconds;
  if (!Number.isFinite(loopDuration) || loopDuration <= 0) {
    return [];
  }

  const firstCandidate = Math.max(0, Math.floor((windowStart - loopStartTime) / loopDuration) - 1);
  const lastCandidate = Math.max(firstCandidate, Math.ceil((windowEnd - loopStartTime) / loopDuration) + 1);
  const events: ScheduledScoreEvent[] = [];
  const tolerance = 1e-9;

  for (let loopIndex = firstCandidate; loopIndex <= lastCandidate; loopIndex += 1) {
    const loopTime = loopStartTime + loopIndex * loopDuration;
    for (const event of score.events) {
      const time = loopTime + event.t * beatSeconds;
      if (time + tolerance < windowStart || time >= windowEnd - tolerance) {
        continue;
      }
      events.push({
        ...event,
        event,
        time,
        duration: event.dur * beatSeconds,
        loopIndex,
      });
    }
  }

  return events.sort((left, right) => left.time - right.time || left.loopIndex - right.loopIndex);
}

export interface AudioSchedulerOptions {
  readonly lookAheadSeconds?: number;
  readonly intervalMilliseconds?: number;
  readonly onEvent?: (event: ScheduledScoreEvent, context: AudioContext, destination: AudioNode) => ScheduledVoice | void;
}

/** A classic 25 ms / 150 ms lookahead scheduler for a looping score. */
export class AudioScheduler {
  private readonly context: AudioContext;
  private readonly destination: AudioNode;
  private readonly lookAheadSeconds: number;
  private readonly intervalMilliseconds: number;
  private readonly onEvent?: AudioSchedulerOptions['onEvent'];
  private readonly voiceGroup: GainNode;
  private readonly activeVoices = new Set<ScheduledVoice>();

  private timer: ReturnType<typeof setInterval> | null = null;
  private nextWindowStart = 0;
  private loopStartTime = 0;
  private running = false;

  public constructor(context: AudioContext, destination: AudioNode, score: ScorePiece, options: AudioSchedulerOptions = {}) {
    this.context = context;
    this.destination = destination;
    this.score = score;
    this.lookAheadSeconds = Math.max(0.05, options.lookAheadSeconds ?? 0.15);
    this.intervalMilliseconds = Math.max(10, options.intervalMilliseconds ?? 25);
    this.onEvent = options.onEvent;
    this.voiceGroup = context.createGain();
    this.voiceGroup.gain.setValueAtTime(1, context.currentTime);
    this.voiceGroup.connect(destination);
  }

  private readonly score: ScorePiece;

  public get isRunning(): boolean {
    return this.running;
  }

  public get group(): GainNode {
    return this.voiceGroup;
  }

  public start(loopStartTime = this.context.currentTime + 0.05, initialGain = 1): void {
    if (this.running) {
      return;
    }

    const now = this.context.currentTime;
    this.running = true;
    this.loopStartTime = Math.max(loopStartTime, now);
    this.nextWindowStart = this.loopStartTime;
    this.voiceGroup.gain.cancelScheduledValues(now);
    this.voiceGroup.gain.setValueAtTime(Math.max(0, Math.min(1, initialGain)), now);
    this.scheduleAhead();
    this.timer = setInterval(() => this.scheduleAhead(), this.intervalMilliseconds);
  }

  public stop(fadeSeconds = 0.2): void {
    if (!this.running && this.timer === null) {
      return;
    }

    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    const now = this.context.currentTime;
    const fade = Math.max(0.02, Number.isFinite(fadeSeconds) ? fadeSeconds : 0.2);
    this.fadeGroupTo(0, fade, now);
    for (const voice of this.activeVoices) {
      voice.stop(now + fade);
    }
    this.activeVoices.clear();
  }

  public pause(fadeSeconds = 0.12): void {
    this.stop(fadeSeconds);
  }

  public resume(): void {
    this.start(this.context.currentTime + 0.05, 1);
  }

  public fadeGroupTo(value: number, seconds: number, atTime = this.context.currentTime): void {
    const target = Math.max(0, Math.min(1, value));
    const duration = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const now = Math.max(atTime, this.context.currentTime);
    this.voiceGroup.gain.cancelScheduledValues(now);
    this.voiceGroup.gain.setValueAtTime(Math.max(0.0001, this.voiceGroup.gain.value), now);
    if (duration === 0) {
      this.voiceGroup.gain.setValueAtTime(target, now);
    } else {
      this.voiceGroup.gain.linearRampToValueAtTime(target, now + duration);
    }
  }

  public dispose(): void {
    this.stop(0.05);
    try {
      this.voiceGroup.disconnect(this.destination);
    } catch {
      this.voiceGroup.disconnect();
    }
  }

  private scheduleAhead(): void {
    if (!this.running) {
      return;
    }

    const now = this.context.currentTime;
    this.pruneVoices(now);
    const windowEnd = now + this.lookAheadSeconds;
    if (this.nextWindowStart >= windowEnd) {
      return;
    }

    const windowStart = Math.max(this.nextWindowStart, now - 0.005);
    for (const event of computeEventsInWindow(this.score, this.loopStartTime, windowStart, windowEnd)) {
      const voice = this.onEvent?.(event, this.context, this.voiceGroup);
      if (voice) {
        this.activeVoices.add(voice);
      }
    }
    this.nextWindowStart = windowEnd;
  }

  private pruneVoices(now: number): void {
    for (const voice of this.activeVoices) {
      if (voice.endTime <= now - 0.1) {
        this.activeVoices.delete(voice);
      }
    }
  }
}

export const LookaheadScheduler = AudioScheduler;
