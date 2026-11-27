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
});
