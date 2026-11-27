import { describe, expect, it } from 'vitest';
import { computeEventsInWindow } from '../../src/engine/audio/scheduler';
import type { ScorePiece } from '../../src/game/audio/score';

const testScore: ScorePiece = {
  id: 'scheduler-test',
  title: 'Scheduler test',
  composerCredit: 'Test',
  timeSignature: '4/4',
  bpm: 60,
  lengthBeats: 4,
  events: [
    { t: 0, dur: 0.5, midi: 60, vel: 0.5, voice: 'celesta' },
    { t: 3.5, dur: 0.5, midi: 64, vel: 0.5, voice: 'celesta' },
  ],
};

describe('lookahead scheduler core', () => {
  it('handles a loop boundary exactly once across adjacent windows', () => {
    const first = computeEventsInWindow(testScore, 10, 13.25, 14);
    const second = computeEventsInWindow(testScore, 10, 14, 17);
    const events = [...first, ...second];

    expect(first.map((event) => event.midi)).toEqual([64]);
    expect(second.map((event) => event.midi)).toEqual([60]);
    expect(events.map((event) => event.time)).toEqual([13.5, 14]);
    expect(new Set(events.map((event) => `${event.loopIndex}:${event.t}`)).size).toBe(events.length);
  });
});
