import type { FrameStatistics } from '../engine/profiler/statistics';

export type BenchmarkPhase = 'idle' | 'warmup' | 'sample' | 'cooldown' | 'done';

export interface ProtocolConfig {
  warmupMs: number;
  sampleMs: number;
  samples: number;
  cooldownMs: number;
}

export interface ProtocolTick {
  phase: BenchmarkPhase;
  sampleIndex: number;
  completed: boolean;
  transitions: BenchmarkPhase[];
}

function duration(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a finite non-negative number.`);
  return value;
}

/** Deterministic warmup -> samples -> cooldown state machine. */
export class ProtocolStepScheduler {
  readonly config: ProtocolConfig;
  private phase: BenchmarkPhase = 'idle';
  private phaseStartedAt = 0;
  private sampleIndex = -1;

  constructor(config: ProtocolConfig) {
    this.config = {
      warmupMs: duration(config.warmupMs, 'warmupMs'),
      sampleMs: duration(config.sampleMs, 'sampleMs'),
      samples: Number.isInteger(config.samples) && config.samples > 0 ? config.samples : (() => { throw new Error('samples must be a positive integer.'); })(),
      cooldownMs: duration(config.cooldownMs, 'cooldownMs'),
    };
  }

  start(atMs: number): void {
    if (!Number.isFinite(atMs)) throw new Error('Protocol start time must be finite.');
    this.phase = 'warmup';
    this.phaseStartedAt = atMs;
    this.sampleIndex = -1;
    this.advance(atMs);
  }

  advance(nowMs: number): ProtocolTick {
    if (!Number.isFinite(nowMs)) throw new Error('Protocol clock must be finite.');
    const transitions: BenchmarkPhase[] = [];
    if (this.phase === 'idle') return { phase: 'idle', sampleIndex: -1, completed: false, transitions };
    if (this.phase === 'done') return { phase: 'done', sampleIndex: this.sampleIndex, completed: true, transitions };

    let guard = 0;
    while (guard++ < this.config.samples + 4) {
      const phaseDuration = this.phase === 'warmup' ? this.config.warmupMs : this.phase === 'sample' ? this.config.sampleMs : this.config.cooldownMs;
      if (nowMs < this.phaseStartedAt + phaseDuration && !(phaseDuration === 0 && nowMs >= this.phaseStartedAt)) break;
      const nextStarted = this.phaseStartedAt + phaseDuration;
      if (this.phase === 'warmup') {
        this.phase = 'sample';
        this.sampleIndex = 0;
      } else if (this.phase === 'sample' && this.sampleIndex + 1 < this.config.samples) {
        this.sampleIndex += 1;
      } else if (this.phase === 'sample') {
        this.phase = 'cooldown';
      } else {
        this.phase = 'done';
      }
      this.phaseStartedAt = nextStarted;
      transitions.push(this.phase);
      if (this.phase === 'done') break;
    }
    return { phase: this.phase, sampleIndex: this.sampleIndex, completed: this.phase === 'done', transitions };
  }

  get currentPhase(): BenchmarkPhase {
    return this.phase;
  }

  get currentSample(): number {
    return this.sampleIndex;
  }
}

export interface EarlyStopInput {
  stopped?: boolean;
  hidden?: boolean;
  deviceLost?: boolean;
  gpuError?: boolean;
  p95Ms?: number | null;
  allocatedBytesEstimate?: number;
  allocationCapBytes?: number;
}

export type EarlyStopReason = 'stopped' | 'hidden-tab' | 'device-lost' | 'gpu-error' | 'frame-budget' | 'allocation-cap';

export function earlyStopReason(input: EarlyStopInput): EarlyStopReason | null {
  if (input.stopped) return 'stopped';
  if (input.hidden) return 'hidden-tab';
  if (input.deviceLost) return 'device-lost';
  if (input.gpuError) return 'gpu-error';
  if (input.p95Ms !== null && input.p95Ms !== undefined && input.p95Ms > 100) return 'frame-budget';
  if ((input.allocatedBytesEstimate ?? 0) > (input.allocationCapBytes ?? 512 * 1024 * 1024)) return 'allocation-cap';
  return null;
}

export function shouldSkipLargerSteps(reason: EarlyStopReason | null): boolean {
  return reason === 'frame-budget' || reason === 'allocation-cap';
}

export function deviationNote(config: ProtocolConfig, smoke: boolean): string {
  const samples = `${config.samples} sample${config.samples === 1 ? '' : 's'} x ${(config.sampleMs / 1000).toFixed(config.sampleMs % 1000 === 0 ? 0 : 1)} s`;
  const baseline = smoke ? 'smoke deviation from the full protocol' : 'deviation from PERFORMANCE.md: 5 s samples instead of 10 s';
  return `${baseline}; ${samples}; display FPS is capped by the monitor refresh/compositor.`;
}

export function p95OverBudget(stats: FrameStatistics): boolean {
  return stats.p95 !== null && stats.p95 > 100;
}

