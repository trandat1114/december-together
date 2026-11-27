import { describe, expect, it } from 'vitest';
import { PIECES, validatePiece } from '../../src/game/audio/score';

describe('procedural Christmas score data', () => {
  it('validates every published piece', () => {
    for (const piece of PIECES) {
      expect(validatePiece(piece), piece.id).toEqual([]);
    }
  });

  it('starts Silent Night with the well-known C-major melody', () => {
    const silentNight = PIECES.find((piece) => piece.id === 'silent-night');
    expect(silentNight).toBeDefined();
    const lead = silentNight?.events
      .filter((event) => event.voice === 'celesta' || event.voice === 'softPluck')
      .sort((left, right) => left.t - right.t)
      .slice(0, 14)
      .map((event) => event.midi);
    expect(lead).toEqual([67, 69, 67, 64, 67, 69, 67, 64, 74, 74, 71, 72, 72, 67]);
  });

  it('keeps the dotted Silent Night rhythm (G>AG E3) and the O Tannenbaum dotted opening (C>C C3 D)', () => {
    const lead = (id: string) =>
      PIECES.find((piece) => piece.id === id)!
        .events.filter((event) => event.voice === 'celesta' || event.voice === 'softPluck')
        .sort((left, right) => left.t - right.t);
    expect(lead('silent-night').slice(0, 4).map((e) => e.dur)).toEqual([0.75, 0.25, 0.5, 1.5]);
    expect(lead('silent-night').slice(8, 11).map((e) => [e.midi, e.dur])).toEqual([[74, 1], [74, 0.5], [71, 1.5]]);
    expect(lead('o-tannenbaum').slice(0, 4).map((e) => [e.midi, e.dur])).toEqual([[72, 0.75], [72, 0.25], [72, 1.5], [74, 0.5]]);
    expect(lead('o-tannenbaum').slice(8, 15).map((e) => e.midi)).toEqual([74, 76, 77, 71, 74, 72, 67]);
  });
});
