/**
 * Small, deterministic activity models used by the village locations.
 *
 * The HUD owns the presentation; this file keeps the timing, score and hit-count
 * rules pure so they can be tested without WebGPU, DOM or Web Audio.
 */

export type MiniGameKind = 'baking' | 'church' | 'woodcut';
export type TimingTier = 'perfect' | 'great' | 'good' | 'miss';

export interface TimingResult {
  readonly accuracy: number;
  readonly tier: TimingTier;
  /** True when the whole activity has ended (recipe complete or 60 seconds elapsed). */
  readonly done: boolean;
  /** True when the current wood log was completed and the next log was reset. */
  readonly logComplete: boolean;
  readonly logs: number;
  readonly timeRemaining: number;
  readonly damage: number;
  readonly score: number;
  readonly step: number;
}

export interface BakingGameState {
  readonly kind: 'baking';
  marker: number;
  direction: 1 | -1;
  speed: number;
  step: number;
  readonly totalSteps: 4;
  score: number;
  lastTier: TimingTier | null;
  status: 'playing' | 'success';
}

export interface ChurchGameState {
  readonly kind: 'church';
  marker: number;
  direction: 1 | -1;
  speed: number;
  step: number;
  readonly totalSteps: 3;
  score: number;
  lastTier: TimingTier | null;
  status: 'playing' | 'success';
}

export interface WoodcutGameState {
  readonly kind: 'woodcut';
  marker: number;
  direction: 1 | -1;
  speed: number;
  started: boolean;
  timeRemaining: number;
  health: number;
  hits: number;
  lastLogHits: number;
  logs: number;
  score: number;
  lastTier: TimingTier | null;
  status: 'playing' | 'finished';
}

export type MiniGameState = BakingGameState | ChurchGameState | WoodcutGameState;

/** Render-facing hook used by the world actor without coupling ECS to the HUD. */
export interface ActivityVisualState {
  readonly kind: MiniGameKind;
  readonly key: string;
  readonly x: number;
  readonly z: number;
  readonly active: boolean;
  readonly pulse: number;
}

export const BAKING_STEPS = ['Trộn bột', 'Nhào bột', 'Canh lò', 'Trang trí'] as const;
export const CHURCH_STEPS = ['Chuông sớm', 'Chuông giữa', 'Chuông vọng'] as const;

const clamp = (value: number, min = 0, max = 1): number => Math.min(max, Math.max(min, value));

/** 0..1 accuracy where 1 is the exact centre of the timing lane. */
export function timingAccuracy(marker: number): number {
  return clamp(1 - Math.abs(clamp(marker) - 0.5) * 2);
}

export function timingTier(accuracy: number): TimingTier {
  if (accuracy >= 0.96) return 'perfect';
  if (accuracy >= 0.78) return 'great';
  if (accuracy >= 0.54) return 'good';
  return 'miss';
}

export function activityForPlace(id: string): MiniGameKind | null {
  if (id.startsWith('bakery')) return 'baking';
  if (id.startsWith('church')) return 'church';
  if (id.startsWith('woodpile') || id.startsWith('barn')) return 'woodcut';
  return null;
}

export function activityTitle(kind: MiniGameKind): string {
  switch (kind) {
    case 'baking': return 'Mẻ bánh mùa đông';
    case 'church': return 'Nhịp chuông yên bình';
    case 'woodcut': return 'Góc bổ củi';
  }
}

export function activityDescription(kind: MiniGameKind): string {
  switch (kind) {
    case 'baking': return 'Canh đúng nhịp để trộn, nướng và trang trí một chiếc bánh ấm thơm.';
    case 'church': return 'Gõ chuông theo nhịp chậm của ngôi làng, nhẹ tay và thật đều.';
    case 'woodcut': return 'Có 60 giây: đưa rìu qua trái phải và bổ được càng nhiều khúc càng tốt.';
  }
}

export function activityActionLabel(kind: MiniGameKind): string {
  switch (kind) {
    case 'baking': return 'Thực hiện bước';
    case 'church': return 'Gõ chuông';
    case 'woodcut': return 'Bổ củi';
  }
}

export function createActivityState(kind: MiniGameKind): MiniGameState {
  if (kind === 'woodcut') {
    return {
      kind,
      marker: 0.16,
      direction: 1,
      speed: 1.12,
      started: false,
      timeRemaining: 60,
      health: 100,
      hits: 0,
      lastLogHits: 0,
      logs: 0,
      score: 0,
      lastTier: null,
      status: 'playing',
    };
  }
  return {
    kind,
    marker: 0.14,
    direction: 1,
    speed: kind === 'baking' ? 0.92 : 0.68,
    step: 0,
    totalSteps: kind === 'baking' ? 4 : 3,
    score: 0,
    lastTier: null,
    status: 'playing',
  } as BakingGameState | ChurchGameState;
}

/** Advances the timing marker. The caller owns the state, so the hot path stays allocation-free. */
export function advanceActivity(state: MiniGameState, dt: number): void {
  if (state.status === 'success' || !Number.isFinite(dt) || dt <= 0) return;
  if (state.kind === 'woodcut' && state.started) {
    state.timeRemaining = Math.max(0, state.timeRemaining - dt);
    if (state.timeRemaining <= 0) {
      state.status = 'finished';
      return;
    }
  }
  const travel = Math.min(0.12, dt) * state.speed;
  let marker = state.marker + travel * state.direction;
  let direction = state.direction;
  if (marker >= 1) {
    marker = 1 - (marker - 1);
    direction = -1;
  } else if (marker <= 0) {
    marker = -marker;
    direction = 1;
  }
  state.marker = clamp(marker);
  state.direction = direction;
}

function scoreFor(tier: TimingTier): number {
  switch (tier) {
    case 'perfect': return 180;
    case 'great': return 120;
    case 'good': return 70;
    case 'miss': return 18;
  }
}

/** Applies one user timing input and returns a compact result for UI/audio feedback. */
export function strikeActivity(state: MiniGameState): TimingResult {
  if (state.status === 'success' || state.status === 'finished') {
    return {
      accuracy: 1,
      tier: 'perfect',
      done: true,
      logComplete: false,
      logs: state.kind === 'woodcut' ? state.logs : 0,
      timeRemaining: state.kind === 'woodcut' ? state.timeRemaining : 0,
      damage: 0,
      score: state.score,
      step: state.kind === 'woodcut' ? state.logs : state.step,
    };
  }
  const accuracy = timingAccuracy(state.marker);
  const tier = timingTier(accuracy);
  const score = scoreFor(tier);

  if (state.kind === 'woodcut') {
    state.started = true;
    // Perfectly centred cuts finish the log in one hit. Less accurate cuts remove
    // less health, so the player naturally needs more swings without a timer penalty.
    const damage = tier === 'perfect' ? 100 : tier === 'great' ? 70 + accuracy * 18 : tier === 'good' ? 46 + accuracy * 18 : 22 + accuracy * 16;
    state.health = Math.max(0, state.health - damage);
    state.hits += 1;
    state.score += score + (tier === 'perfect' ? 80 : 0);
    state.lastTier = tier;
    state.speed = Math.min(1.65, state.speed + 0.055);
    const logComplete = state.health <= 0.001;
    if (logComplete) {
      state.logs += 1;
      state.lastLogHits = state.hits;
      state.health = 100;
      state.hits = 0;
    }
    return { accuracy, tier, done: false, logComplete, logs: state.logs, timeRemaining: state.timeRemaining, damage, score: state.score, step: state.logs };
  }

  state.step += 1;
  state.score += score + (tier === 'perfect' ? 30 : 0);
  state.lastTier = tier;
  state.speed = Math.min(state.kind === 'baking' ? 1.3 : 1.05, state.speed + 0.045);
  if (state.step >= state.totalSteps) state.status = 'success';
  return { accuracy, tier, done: state.status === 'success', logComplete: false, logs: 0, timeRemaining: 0, damage: 0, score: state.score, step: state.step };
}

