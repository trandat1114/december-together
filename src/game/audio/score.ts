export type ScoreVoice = 'celesta' | 'softPluck' | 'pad' | 'bass' | 'bell';

export interface ScoreEvent {
  readonly t: number;
  readonly dur: number;
  readonly midi: number;
  readonly vel: number;
  readonly voice: ScoreVoice;
}

export interface ScorePiece {
  readonly id: string;
  readonly title: string;
  readonly composerCredit: string;
  readonly timeSignature: string;
  readonly bpm: number;
  readonly bpmUnit?: 'quarter' | 'dotted-quarter';
  readonly lengthBeats: number;
  readonly events: readonly ScoreEvent[];
  /** Voices that carry the complete melody and therefore participate in rhythm validation. */
  readonly melodyVoices?: readonly ScoreVoice[];
}

interface NoteSpec {
  readonly midi: number;
  readonly dur: number;
}

type Bars = readonly (readonly NoteSpec[])[];

const C4 = 60;
const D4 = 62;
const E4 = 64;
const F4 = 65;
const G4 = 67;
const A4 = 69;
const B4 = 71;
const C5 = 72;
const D5 = 74;
const E5 = 76;
const F5 = 77;
const G3 = 55;
const B3 = 59;
const C3 = 48;
const D3 = 50;
const E3 = 52;
const F3 = 53;
const G2 = 43;
const A2 = 45;
const B2 = 47;

// Silent Night (Gruber, 1818), standard 6/8 tune in C. Beats are quarter notes, so one 6/8 bar = 3 beats.
// ABC reference: G>AG E3 | G>AG E3 | d2d B3 | c2c G3 | A2A c>BA | G>AG E3 | A2A c>BA | G>AG E3 |
//                d2d f>dB | c3 e3 | c>GE G>FD | C6 |
const silentBars: Bars = [
  [{ midi: G4, dur: 0.75 }, { midi: A4, dur: 0.25 }, { midi: G4, dur: 0.5 }, { midi: E4, dur: 1.5 }],
  [{ midi: G4, dur: 0.75 }, { midi: A4, dur: 0.25 }, { midi: G4, dur: 0.5 }, { midi: E4, dur: 1.5 }],
  [{ midi: D5, dur: 1 }, { midi: D5, dur: 0.5 }, { midi: B4, dur: 1.5 }],
  [{ midi: C5, dur: 1 }, { midi: C5, dur: 0.5 }, { midi: G4, dur: 1.5 }],
  [{ midi: A4, dur: 1 }, { midi: A4, dur: 0.5 }, { midi: C5, dur: 0.75 }, { midi: B4, dur: 0.25 }, { midi: A4, dur: 0.5 }],
  [{ midi: G4, dur: 0.75 }, { midi: A4, dur: 0.25 }, { midi: G4, dur: 0.5 }, { midi: E4, dur: 1.5 }],
  [{ midi: A4, dur: 1 }, { midi: A4, dur: 0.5 }, { midi: C5, dur: 0.75 }, { midi: B4, dur: 0.25 }, { midi: A4, dur: 0.5 }],
  [{ midi: G4, dur: 0.75 }, { midi: A4, dur: 0.25 }, { midi: G4, dur: 0.5 }, { midi: E4, dur: 1.5 }],
  [{ midi: D5, dur: 1 }, { midi: D5, dur: 0.5 }, { midi: F5, dur: 0.75 }, { midi: D5, dur: 0.25 }, { midi: B4, dur: 0.5 }],
  [{ midi: C5, dur: 1.5 }, { midi: E5, dur: 1.5 }],
  [{ midi: C5, dur: 0.75 }, { midi: G4, dur: 0.25 }, { midi: E4, dur: 0.5 }, { midi: G4, dur: 0.75 }, { midi: F4, dur: 0.25 }, { midi: D4, dur: 0.5 }],
  [{ midi: C4, dur: 3 }],
];

// O Tannenbaum (traditional German folk melody, Leipzig 1824 setting), A phrase transposed to C, 3/4.
// ABC reference (in G): D2 | G>G G3 A | B>B B3 B | A B c2 F2 | A2 G2 D2 |
// The final beat of bar 4 is the pickup into the next phrase, so the phrase loops seamlessly.
const tannenbaumBars: Bars = [
  [{ midi: C5, dur: 0.75 }, { midi: C5, dur: 0.25 }, { midi: C5, dur: 1.5 }, { midi: D5, dur: 0.5 }],
  [{ midi: E5, dur: 0.75 }, { midi: E5, dur: 0.25 }, { midi: E5, dur: 1.5 }, { midi: E5, dur: 0.5 }],
  [{ midi: D5, dur: 0.5 }, { midi: E5, dur: 0.5 }, { midi: F5, dur: 1 }, { midi: B4, dur: 1 }],
  [{ midi: D5, dur: 1 }, { midi: C5, dur: 1 }, { midi: G4, dur: 1 }],
];

function expandMelody(bars: Bars, voice: ScoreVoice, startBeat: number, velocity: number): ScoreEvent[] {
  const events: ScoreEvent[] = [];
  let t = startBeat;
  for (const bar of bars) {
    for (const note of bar) {
      events.push({ t, dur: note.dur, midi: note.midi, vel: velocity, voice });
      t += note.dur;
    }
  }
  return events;
}

interface HarmonyBar {
  readonly chord: readonly number[];
  readonly root: number;
  /** Optional chord change inside the bar (beat offset from the bar start). */
  readonly then?: { readonly at: number; readonly chord: readonly number[]; readonly root: number };
}

function expandHarmony(pattern: readonly HarmonyBar[], repeats: number, barLength: number): ScoreEvent[] {
  const events: ScoreEvent[] = [];
  const verseLength = pattern.length * barLength;
  for (let repeat = 0; repeat < repeats; repeat += 1) {
    for (let bar = 0; bar < pattern.length; bar += 1) {
      const harmony = pattern[bar];
      if (!harmony) {
        continue;
      }
      const t = repeat * verseLength + bar * barLength;
      const firstLength = harmony.then ? harmony.then.at : barLength;
      for (const midi of harmony.chord) {
        events.push({ t, dur: firstLength - 0.4, midi, vel: 0.42, voice: 'pad' });
      }
      events.push({ t, dur: firstLength - 0.3, midi: harmony.root, vel: 0.58, voice: 'bass' });
      if (harmony.then) {
        const t2 = t + harmony.then.at;
        const len2 = barLength - harmony.then.at;
        for (const midi of harmony.then.chord) {
          events.push({ t: t2, dur: len2 - 0.4, midi, vel: 0.4, voice: 'pad' });
        }
        events.push({ t: t2, dur: len2 - 0.3, midi: harmony.then.root, vel: 0.55, voice: 'bass' });
      }
    }
  }
  return events;
}

const CMAJ = [C4, E4, G4];
const FMAJ = [F4, A4, C5];
const G7 = [G3, B3, D4, F4];
const DM7 = [D4, F4, A4, C5];

// I I V7 I | IV I IV I | V7 I I-V7 I  (standard harmonisation)
const silentHarmony: readonly HarmonyBar[] = [
  { chord: CMAJ, root: C3 },
  { chord: CMAJ, root: C3 },
  { chord: G7, root: G2 },
  { chord: CMAJ, root: C3 },
  { chord: FMAJ, root: F3 },
  { chord: CMAJ, root: C3 },
  { chord: FMAJ, root: F3 },
  { chord: CMAJ, root: C3 },
  { chord: G7, root: G2 },
  { chord: CMAJ, root: C3 },
  { chord: CMAJ, root: C3, then: { at: 1.5, chord: G7, root: G2 } },
  { chord: CMAJ, root: C3 },
];

const tannenbaumHarmony: readonly HarmonyBar[] = [
  { chord: CMAJ, root: C3 },
  { chord: CMAJ, root: E3 },
  { chord: DM7, root: D3, then: { at: 1.5, chord: G7, root: G2 } },
  { chord: G7, root: G2, then: { at: 1, chord: CMAJ, root: C3 } },
];

function makeSilentNight(): ScorePiece {
  const barLength = 3;
  const verseLength = silentBars.length * barLength;
  const events: ScoreEvent[] = [
    ...expandMelody(silentBars, 'celesta', 0, 0.72),
    ...expandMelody(silentBars, 'softPluck', verseLength, 0.62),
    ...expandHarmony(silentHarmony, 2, barLength),
  ];

  return {
    id: 'silent-night',
    title: 'Silent Night',
    composerCredit: 'Franz Xaver Gruber, 1818',
    timeSignature: '6/8',
    bpm: 56,
    bpmUnit: 'dotted-quarter',
    lengthBeats: verseLength * 2,
    events,
    melodyVoices: ['celesta', 'softPluck'],
  };
}

function makeTannenbaum(): ScorePiece {
  const barLength = 3;
  const verseLength = tannenbaumBars.length * barLength;
  const events: ScoreEvent[] = [
    ...expandMelody(tannenbaumBars, 'softPluck', 0, 0.64),
    ...expandMelody(tannenbaumBars, 'softPluck', verseLength, 0.58),
    ...expandMelody(tannenbaumBars, 'celesta', verseLength * 2, 0.6),
    ...expandMelody(tannenbaumBars, 'softPluck', verseLength * 3, 0.55),
    ...expandHarmony(tannenbaumHarmony, 4, barLength),
  ];

  // Short, late echoes add a celesta glint without becoming a second melody.
  for (const repeat of [1, 3]) {
    const offset = repeat * verseLength;
    for (const barIndex of [1, 3]) {
      const bar = tannenbaumBars[barIndex];
      if (!bar) {
        continue;
      }
      const barStart = offset + barIndex * barLength;
      const note = bar[bar.length - 1];
      if (note) {
        events.push({ t: barStart + 1.75, dur: 0.35, midi: note.midi + 12, vel: 0.2, voice: 'bell' });
      }
    }
  }

  return {
    id: 'o-tannenbaum',
    title: 'O Tannenbaum',
    composerCredit: 'Traditional German folk melody',
    timeSignature: '3/4',
    bpm: 76,
    bpmUnit: 'quarter',
    lengthBeats: verseLength * 4,
    events,
    melodyVoices: ['softPluck', 'celesta'],
  };
}

// ---------------------------------------------------------------- more carols (owner request: more music + selection)
const FS4 = 66;
const GS4 = 68;
const D7 = [D4, FS4, A4, C5];
const E7 = [E4, GS4, B4, D5];

const n = (midi: number, dur: number): NoteSpec => ({ midi, dur });
const up = (bars: Bars, semis: number): Bars => bars.map((bar) => bar.map((note) => ({ midi: note.midi + semis, dur: note.dur })));
const harmonyOf = (chords: (readonly number[] | [readonly number[], number, readonly number[]])[], roots: (number | [number, number])[]): HarmonyBar[] =>
  chords.map((c, i) => {
    const r = roots[i]!;
    if (Array.isArray(c) && c.length === 3 && Array.isArray(c[0])) {
      const [first, at, second] = c as [readonly number[], number, readonly number[]];
      const [r1, r2] = r as [number, number];
      return { chord: first, root: r1, then: { at, chord: second, root: r2 } };
    }
    return { chord: c as readonly number[], root: r as number };
  });

function arrange(id: string, title: string, credit: string, signature: string, bpm: number, bars: Bars, harmony: readonly HarmonyBar[], barLength: number, voices: [ScoreVoice, number][]): ScorePiece {
  const verse = bars.length * barLength;
  const events: ScoreEvent[] = [];
  voices.forEach(([voice, vel], k) => events.push(...expandMelody(bars, voice, verse * k, vel)));
  events.push(...expandHarmony(harmony, voices.length, barLength));
  return { id, title, composerCredit: credit, timeSignature: signature, bpm, bpmUnit: 'quarter', lengthBeats: verse * voices.length, events, melodyVoices: [...new Set(voices.map(([v]) => v))] };
}

// Jingle Bells (James Lord Pierpont, 1857), chorus in C, 4/4.
const jingleChorus: Bars = up([
  [n(E4, 1), n(E4, 1), n(E4, 2)], [n(E4, 1), n(E4, 1), n(E4, 2)], [n(E4, 1), n(G4, 1), n(C4, 1.5), n(D4, 0.5)], [n(E4, 4)],
  [n(F4, 1), n(F4, 1), n(F4, 1.5), n(F4, 0.5)], [n(F4, 1), n(E4, 1), n(E4, 1), n(E4, 0.5), n(E4, 0.5)], [n(E4, 1), n(D4, 1), n(D4, 1), n(E4, 1)], [n(D4, 2), n(G4, 2)],
  [n(E4, 1), n(E4, 1), n(E4, 2)], [n(E4, 1), n(E4, 1), n(E4, 2)], [n(E4, 1), n(G4, 1), n(C4, 1.5), n(D4, 0.5)], [n(E4, 4)],
  [n(F4, 1), n(F4, 1), n(F4, 1.5), n(F4, 0.5)], [n(F4, 1), n(E4, 1), n(E4, 1), n(E4, 0.5), n(E4, 0.5)], [n(G4, 1), n(G4, 1), n(F4, 1), n(D4, 1)], [n(C4, 4)],
], 12);
const jingleHarmony = harmonyOf(
  [CMAJ, CMAJ, CMAJ, CMAJ, FMAJ, CMAJ, D7, G7, CMAJ, CMAJ, CMAJ, CMAJ, FMAJ, CMAJ, G7, CMAJ],
  [C3, C3, C3, C3, F3, C3, D3, G2, C3, C3, C3, C3, F3, C3, G2, C3],
);

// Deck the Halls (traditional Welsh melody, 16th century), in C, 4/4.
const deckLine: Bars = [
  [n(G4, 1.5), n(F4, 0.5), n(E4, 1), n(D4, 1)], [n(C4, 1), n(D4, 1), n(E4, 1), n(C4, 1)],
  [n(D4, 0.5), n(E4, 0.5), n(F4, 0.5), n(D4, 0.5), n(E4, 1.5), n(D4, 0.5)], [n(C4, 1), n(B3, 1), n(C4, 2)],
];
const deckBars: Bars = up([
  ...deckLine, ...deckLine,
  [n(D4, 1.5), n(E4, 0.5), n(F4, 1), n(D4, 1)], [n(E4, 1.5), n(F4, 0.5), n(G4, 1), n(D4, 1)],
  [n(E4, 0.5), n(FS4, 0.5), n(G4, 1), n(A4, 0.5), n(B4, 0.5), n(C5, 1)], [n(B4, 1), n(A4, 1), n(G4, 2)],
  ...deckLine,
], 12);
const deckLineHarmony = harmonyOf([CMAJ, CMAJ, [G7, 2, CMAJ], [G7, 2, CMAJ]], [C3, C3, [G2, C3], [G2, C3]]);
const deckHarmony = [
  ...deckLineHarmony, ...deckLineHarmony,
  ...harmonyOf([G7, CMAJ, D7, G7], [G2, C3, D3, G2]),
  ...deckLineHarmony,
];

// We Wish You a Merry Christmas (traditional English), in C, 3/4; the last bar carries the pickup into the loop.
const wishBars: Bars = [
  [n(C5, 1), n(C5, 0.5), n(D5, 0.5), n(C5, 0.5), n(B4, 0.5)], [n(A4, 1), n(A4, 1), n(A4, 1)],
  [n(D5, 1), n(D5, 0.5), n(E5, 0.5), n(D5, 0.5), n(C5, 0.5)], [n(B4, 1), n(G4, 1), n(G4, 1)],
  [n(E5, 1), n(E5, 0.5), n(F5, 0.5), n(E5, 0.5), n(D5, 0.5)], [n(C5, 1), n(A4, 1), n(G4, 0.5), n(G4, 0.5)],
  [n(A4, 1), n(D5, 1), n(B4, 1)], [n(C5, 2), n(G4, 1)],
];
const wishHarmony = harmonyOf([CMAJ, FMAJ, D7, G7, E7, FMAJ, G7, CMAJ], [C3, F3, D3, G2, E3, F3, G2, C3]);

// The First Noel (traditional English), in C, 3/4: verse line twice, refrain, closing line.
const noelLine: Bars = [
  [n(C4, 1.5), n(D4, 0.5), n(E4, 0.5), n(F4, 0.5)], [n(G4, 2), n(A4, 0.5), n(B4, 0.5)], [n(C5, 1), n(B4, 1), n(A4, 1)],
  [n(G4, 2), n(A4, 0.5), n(B4, 0.5)], [n(C5, 1), n(B4, 1), n(A4, 1)], [n(G4, 1), n(A4, 1), n(B4, 1)],
  [n(C5, 1), n(G4, 1), n(F4, 1)], [n(E4, 2), n(E4, 0.5), n(D4, 0.5)],
];
const noelBars: Bars = up([
  ...noelLine, ...noelLine,
  [n(C4, 1.5), n(D4, 0.5), n(E4, 0.5), n(F4, 0.5)], [n(G4, 2), n(C5, 0.5), n(B4, 0.5)], [n(A4, 2), n(A4, 1)],
  [n(G4, 2), n(C5, 0.5), n(B4, 0.5)], [n(A4, 1), n(G4, 1), n(F4, 1)], [n(E4, 3)],
  [n(C5, 1), n(B4, 1), n(A4, 1)], [n(G4, 2), n(A4, 0.5), n(B4, 0.5)], [n(C5, 1), n(G4, 1), n(F4, 1)], [n(E4, 2), n(E4, 0.5), n(D4, 0.5)],
], 12);
const noelLineHarmony = harmonyOf([CMAJ, CMAJ, FMAJ, CMAJ, FMAJ, CMAJ, [FMAJ, 2, G7], CMAJ], [C3, E3, F3, C3, F3, E3, [F3, G2], C3]);
const noelHarmony = [
  ...noelLineHarmony, ...noelLineHarmony,
  ...harmonyOf([CMAJ, CMAJ, FMAJ, CMAJ, [DM7, 2, G7], CMAJ], [C3, E3, F3, C3, [D3, G2], C3]),
  ...harmonyOf([FMAJ, CMAJ, [FMAJ, 2, G7], CMAJ], [F3, C3, [F3, G2], C3]),
];

const MORE_PIECES: ScorePiece[] = [
  arrange('jingle-bells', 'Jingle Bells', 'James Lord Pierpont, 1857', '4/4', 112, jingleChorus, jingleHarmony, 4, [['celesta', 0.66], ['softPluck', 0.6]]),
  arrange('deck-the-halls', 'Deck the Halls', 'Traditional Welsh melody', '4/4', 108, deckBars, deckHarmony, 4, [['softPluck', 0.62], ['celesta', 0.6]]),
  arrange('we-wish-you', 'We Wish You a Merry Christmas', 'Traditional English carol', '3/4', 132, wishBars, wishHarmony, 3, [['celesta', 0.64], ['softPluck', 0.6], ['celesta', 0.58]]),
  arrange('first-noel', 'The First Noel', 'Traditional English carol', '3/4', 92, noelBars, noelHarmony, 3, [['softPluck', 0.62]]),
];

export const PIECES: readonly ScorePiece[] = [makeSilentNight(), makeTannenbaum(), ...MORE_PIECES];

function parseTimeSignature(timeSignature: string): { numerator: number; denominator: number } | null {
  const match = /^(\d+)\/(\d+)$/.exec(timeSignature);
  if (!match) {
    return null;
  }
  const numerator = Number(match[1]);
  const denominator = Number(match[2]);
  return numerator > 0 && denominator > 0 ? { numerator, denominator } : null;
}

/** Returns seconds per score beat, where score beats are quarter-note units. */
export function secondsPerBeat(piece: Pick<ScorePiece, 'bpm' | 'bpmUnit'>): number {
  return piece.bpmUnit === 'dotted-quarter' ? 60 / (piece.bpm * 1.5) : 60 / piece.bpm;
}

/** Returns validation messages; an empty array means that the arrangement is valid. */
export function validatePiece(piece: ScorePiece): string[] {
  const errors: string[] = [];
  const signature = parseTimeSignature(piece.timeSignature);
  if (!signature) {
    errors.push('timeSignature must use numerator/denominator notation');
  }
  if (!Number.isFinite(piece.bpm) || piece.bpm <= 0) {
    errors.push('bpm must be positive');
  }
  if (!Number.isFinite(piece.lengthBeats) || piece.lengthBeats <= 0) {
    errors.push('lengthBeats must be positive');
  }
  if (!Number.isFinite(secondsPerBeat(piece)) || secondsPerBeat(piece) <= 0) {
    errors.push('bpm must produce a positive beat duration');
  }

  for (const [index, event] of piece.events.entries()) {
    if (!Number.isFinite(event.t) || event.t < 0 || event.t >= piece.lengthBeats) {
      errors.push(`event ${index} starts outside [0, lengthBeats)`);
    }
    if (!Number.isFinite(event.dur) || event.dur <= 0 || event.t + event.dur > piece.lengthBeats + 1e-7) {
      errors.push(`event ${index} has an invalid duration or crosses the loop boundary`);
    }
    if (!Number.isFinite(event.midi) || event.midi < 36 || event.midi > 96) {
      errors.push(`event ${index} MIDI must be within [36, 96]`);
    }
    if (!Number.isFinite(event.vel) || event.vel <= 0 || event.vel > 1) {
      errors.push(`event ${index} velocity must be within (0, 1]`);
    }
  }

  if (!signature || !Number.isFinite(piece.lengthBeats)) {
    return errors;
  }

  const barLength = signature.numerator * (4 / signature.denominator);
  const barCount = piece.lengthBeats / barLength;
  if (!Number.isInteger(barCount)) {
    errors.push('lengthBeats must contain complete bars');
    return errors;
  }

  const leadVoices = piece.melodyVoices ?? ['celesta', 'softPluck'];
  const leadEvents = piece.events
    .filter((event) => leadVoices.includes(event.voice))
    .slice()
    .sort((left, right) => left.t - right.t);
  let previousEnd = -Infinity;
  for (const event of leadEvents) {
    if (event.t < previousEnd - 1e-7) {
      errors.push('melody lead events overlap');
      break;
    }
    previousEnd = event.t + event.dur;
  }

  for (let bar = 0; bar < barCount; bar += 1) {
    const start = bar * barLength;
    const end = start + barLength;
    const barEvents = leadEvents.filter((event) => event.t >= start - 1e-7 && event.t < end - 1e-7);
    const covered = barEvents.reduce((sum, event) => sum + event.dur, 0);
    if (Math.abs(covered - barLength) > 1e-7) {
      errors.push(`melody rhythm in bar ${bar + 1} does not sum to ${barLength}`);
    }
    if (barEvents.some((event) => event.t + event.dur > end + 1e-7)) {
      errors.push(`melody event crosses bar ${bar + 1}`);
    }
  }

  return errors;
}
