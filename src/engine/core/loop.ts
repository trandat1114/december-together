export interface FixedLoopOptions {
  step?: number;
  maxSteps?: number;
  maxDelta?: number;
  update(dt: number, simTime: number): void;
  render(alpha: number, frameDt: number, simTime: number): void;
}

export interface FixedLoopStats {
  steps: number;
  droppedTime: number;
}

export interface FixedLoop {
  tick(nowSeconds: number): void;
  reset(): void;
  readonly stats: FixedLoopStats;
}

export function createFixedLoop({
  step = 1 / 60,
  maxSteps = 4,
  maxDelta = 0.25,
  update,
  render,
}: FixedLoopOptions): FixedLoop {
  if (!Number.isFinite(step) || step <= 0) {
    throw new Error('Fixed-loop step must be a finite number greater than zero.');
  }
  if (!Number.isInteger(maxSteps) || maxSteps < 0) {
    throw new Error('Fixed-loop maxSteps must be a non-negative integer.');
  }
  if (!Number.isFinite(maxDelta) || maxDelta < 0) {
    throw new Error('Fixed-loop maxDelta must be a finite non-negative number.');
  }

  let initialized = false;
  let lastNow = 0;
  let accumulator = 0;
  let simTime = 0;
  const stats: FixedLoopStats = { steps: 0, droppedTime: 0 };
  const stepEpsilon = Math.max(step * 1e-9, Number.EPSILON * 8);

  return {
    tick(nowSeconds: number): void {
      if (!Number.isFinite(nowSeconds)) {
        throw new Error('Fixed-loop tick time must be finite.');
      }

      if (!initialized) {
        initialized = true;
        lastNow = nowSeconds;
        stats.steps = 0;
        render(0, 0, simTime);
        return;
      }

      const rawDelta = nowSeconds - lastNow;
      lastNow = nowSeconds;
      const frameDt = Math.min(Math.max(rawDelta, 0), maxDelta);
      if (rawDelta > frameDt) {
        stats.droppedTime += rawDelta - frameDt;
      }
      accumulator += frameDt;

      let steps = 0;
      while (accumulator + stepEpsilon >= step && steps < maxSteps) {
        accumulator -= step;
        if (accumulator < 0) {
          accumulator = 0;
        }
        simTime += step;
        update(step, simTime);
        steps += 1;
      }

      if (steps === maxSteps && accumulator + stepEpsilon >= step) {
        const droppedSteps = Math.floor((accumulator + stepEpsilon) / step);
        const dropped = droppedSteps * step;
        accumulator -= dropped;
        stats.droppedTime += dropped;
      }

      stats.steps = steps;
      let alpha = accumulator / step;
      if (alpha < 0) {
        alpha = 0;
      } else if (alpha >= 1) {
        alpha = 0.9999999999999999;
      }
      render(alpha, frameDt, simTime);
    },

    reset(): void {
      initialized = false;
      lastNow = 0;
      accumulator = 0;
      simTime = 0;
      stats.steps = 0;
      stats.droppedTime = 0;
    },

    stats,
  };
}
