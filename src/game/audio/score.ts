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

const silentBars: Bars = [
  [{ midi: G4, dur: 1.5 }, { midi: A4, dur: 0.5 }, { midi: G4, dur: 1 }],
  [{ midi: E4, dur: 1.5 }, { midi: G4, dur: 1.5 }],
  [{ midi: A4, dur: 0.5 }, { midi: G4, dur: 1 }, { midi: E4, dur: 1.5 }],
  [{ midi: D5, dur: 1 }, { midi: D5, dur: 1 }, { midi: B4, dur: 1 }],
  [{ midi: C5, dur: 1.5 }, { midi: C5, dur: 0.5 }, { midi: G4, dur: 1 }],
  [{ midi: A4, dur: 0.75 }, { midi: A4, dur: 0.5 }, { midi: C5, dur: 0.5 }, { midi: B4, dur: 0.5 }, { midi: A4, dur: 0.75 }],
  [{ midi: G4, dur: 1.5 }, { midi: A4, dur: 0.5 }, { midi: G4, dur: 1 }],
  [{ midi: E4, dur: 1.5 }, { midi: A4, dur: 1.5 }],
  [{ midi: A4, dur: 0.75 }, { midi: A4, dur: 0.5 }, { midi: C5, dur: 0.5 }, { midi: B4, dur: 0.5 }, { midi: A4, dur: 0.75 }],
  [{ midi: G4, dur: 1.5 }, { midi: A4, dur: 0.5 }, { midi: G4, dur: 1 }],
  [{ midi: E4, dur: 1.5 }, { midi: D5, dur: 0.75 }, { midi: D5, dur: 0.75 }],
  [{ midi: F5, dur: 0.75 }, { midi: D5, dur: 0.75 }, { midi: B4, dur: 0.75 }, { midi: C5, dur: 0.75 }],
  [{ midi: E5, dur: 1.5 }, { midi: C5, dur: 1.5 }],
  [{ midi: G4, dur: 0.75 }, { midi: E4, dur: 0.75 }, { midi: G4, dur: 0.75 }, { midi: F4, dur: 0.75 }],
  [{ midi: D4, dur: 1.5 }, { midi: C4, dur: 1.5 }],
  [{ midi: C4, dur: 3 }],
];

const tannenbaumBars: Bars = [
  [{ midi: G4, dur: 1 }, { midi: C5, dur: 1 }, { midi: C5, dur: 1 }],
  [{ midi: D5, dur: 1 }, { midi: E5, dur: 2 }],
  [{ midi: E5, dur: 1 }, { midi: D5, dur: 1 }, { midi: C5, dur: 1 }],
  [{ midi: D5, dur: 1 }, { midi: C5, dur: 1 }, { midi: B4, dur: 1 }],
  [{ midi: A4, dur: 1 }, { midi: A4, dur: 1 }, { midi: G4, dur: 1 }],
  [{ midi: G4, dur: 1 }, { midi: A4, dur: 1 }, { midi: B4, dur: 1 }],
  [{ midi: C5, dur: 1 }, { midi: D5, dur: 1 }, { midi: E5, dur: 1 }],
  [{ midi: G4, dur: 1 }, { midi: C5, dur: 1 }, { midi: C5, dur: 1 }],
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
      for (const midi of harmony.chord) {
        events.push({ t, dur: barLength - 0.4, midi, vel: 0.42, voice: 'pad' });
      }
      events.push({ t, dur: barLength - 0.3, midi: harmony.root, vel: 0.58, voice: 'bass' });
    }
  }
  return events;
}

const silentHarmony: readonly HarmonyBar[] = [
  { chord: [C4, E4, G4], root: C3 },
  { chord: [G3, B3, D4, F4], root: G2 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [F4, A4, C5], root: F3 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [G3, B3, D4, F4], root: G2 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [F4, A4, C5], root: F3 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [G3, B3, D4, F4], root: G2 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [F4, A4, C5], root: F3 },
  { chord: [G3, B3, D4, F4], root: G2 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [C4, E4, G4], root: C3 },
];

const tannenbaumHarmony: readonly HarmonyBar[] = [
  { chord: [C4, E4, G4], root: C3 },
  { chord: [G3, B3, D4], root: G2 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [F4, A4, C5], root: F3 },
  { chord: [C4, E4, G4], root: C3 },
  { chord: [G3, B3, D4, F4], root: G2 },
  { chord: [F4, A4, C5], root: F3 },
  { chord: [C4, E4, G4], root: C3 },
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
    ...expandHarmony(tannenbaumHarmony, 2, barLength),
  ];

  // Short, late echoes add a celesta glint without becoming a second melody.
  for (let repeat = 0; repeat < 2; repeat += 1) {
    const offset = repeat * verseLength;
    for (const barIndex of [1, 3, 5, 7]) {
      const bar = tannenbaumBars[barIndex];
      if (!bar) {
        continue;
      }
      const barStart = offset + barIndex * barLength;
      const note = bar[bar.length - 1];
      if (note) {
        events.push({ t: barStart + 1.75, dur: 0.35, midi: note.midi + 12, vel: 0.2, voice: 'celesta' });
      }
    }
  }

  return {
    id: 'o-tannenbaum',
    title: 'O Tannenbaum',
    composerCredit: 'Traditional German folk melody',
    timeSignature: '3/4',
    bpm: 84,
    bpmUnit: 'quarter',
    lengthBeats: verseLength * 2,
    events,
    melodyVoices: ['softPluck'],
  };
}

export const PIECES: readonly ScorePiece[] = [makeSilentNight(), makeTannenbaum()];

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
