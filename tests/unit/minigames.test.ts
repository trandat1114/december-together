import { describe, expect, it } from 'vitest';
import {
  activityForPlace,
  advanceActivity,
  createActivityState,
  strikeActivity,
  timingAccuracy,
  timingTier,
} from '../../src/game/minigames';

describe('location activities', () => {
  it('maps the authored locations to their activities', () => {
    expect(activityForPlace('bakery_a')).toBe('baking');
    expect(activityForPlace('church_b')).toBe('church');
    expect(activityForPlace('woodpile_a')).toBe('woodcut');
    expect(activityForPlace('cottage_golden')).toBeNull();
  });

  it('makes the centre a perfect timing hit', () => {
    expect(timingAccuracy(0.5)).toBe(1);
    expect(timingTier(timingAccuracy(0.5))).toBe('perfect');
    expect(timingAccuracy(0.5)).toBeGreaterThan(timingAccuracy(0.1));
  });

  it('finishes a log in one perfect hit and needs more off-centre hits', () => {
    const perfect = createActivityState('woodcut');
    expect(perfect.kind).toBe('woodcut');
    if (perfect.kind !== 'woodcut') throw new Error('expected woodcut state');
    perfect.marker = 0.5;
    const perfectResult = strikeActivity(perfect);
    expect(perfectResult.tier).toBe('perfect');
    expect(perfectResult.done).toBe(false);
    expect(perfectResult.logComplete).toBe(true);
    expect(perfectResult.logs).toBe(1);
    expect(perfect.lastLogHits).toBe(1);
    expect(perfect.hits).toBe(0);

    const offCentre = createActivityState('woodcut');
    if (offCentre.kind !== 'woodcut') throw new Error('expected woodcut state');
    offCentre.marker = 0.08;
    const first = strikeActivity(offCentre);
    expect(first.done).toBe(false);
    expect(offCentre.hits).toBe(1);
    expect(offCentre.health).toBeGreaterThan(0);
  });

  it('starts the sixty-second clock on the first cut and finishes cleanly', () => {
    const state = createActivityState('woodcut');
    if (state.kind !== 'woodcut') throw new Error('expected woodcut state');
    expect(state.started).toBe(false);
    expect(state.timeRemaining).toBe(60);
    state.marker = 0.5;
    strikeActivity(state);
    expect(state.started).toBe(true);
    advanceActivity(state, 1);
    expect(state.timeRemaining).toBeCloseTo(59, 5);
    state.timeRemaining = 0.01;
    advanceActivity(state, 0.02);
    expect(state.status).toBe('finished');
    expect(state.timeRemaining).toBe(0);
  });

  it('advances baking and church activities through their short sequences', () => {
    const baking = createActivityState('baking');
    const church = createActivityState('church');
    advanceActivity(baking, 0.25);
    expect(baking.marker).not.toBe(0.14);
    for (let i = 0; i < 4; i += 1) {
      baking.marker = 0.5;
      strikeActivity(baking);
    }
    for (let i = 0; i < 3; i += 1) {
      church.marker = 0.5;
      strikeActivity(church);
    }
    expect(baking.status).toBe('success');
    expect(church.status).toBe('success');
  });
});

