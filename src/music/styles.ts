/**
 * The moods and genres: what each one means musically (scales, chord
 * progressions, tempo, instruments, drum style), and the honest one-line
 * descriptions shown to creators.
 */
import type { GenreId, InstrumentId, MoodId, PartRole, ScaleId } from './types';

export interface MoodDef {
  id: MoodId;
  name: string;
  description: string;
  /** 0 calm … 1 energetic: pushes tempo and busyness. */
  energy: number;
  scales: ScaleId[];
  /** Four-chord progressions (Roman numerals), for major-type and minor-type scales. */
  prog: { major: string[][]; minor: string[][] };
  /** The chord that leads back to the top of the loop. */
  turn: { major: string; minor: string };
  /** Extra chord colours (semitones above the root) and how often to add one. */
  color: number[];
  colorProb: number;
  /** 0 … 1: clusters, a dissonant drone voice, creepy detuning. */
  dissonance: number;
  /** Melody busyness multiplier. */
  density: number;
  /** Melody register shift in semitones. */
  register: number;
}

export const MOOD_DEFS: Record<MoodId, MoodDef> = {
  dread: {
    id: 'dread',
    name: 'Dread',
    description: 'Slow and heavy. Low drones, Phrygian and Locrian minor, a flat second that never resolves.',
    energy: 0.1,
    scales: ['phrygian', 'locrian', 'minor', 'harmonic-minor'],
    prog: {
      minor: [
        ['i', 'bII', 'i', 'bII'],
        ['i', 'bVI', 'bII', 'i'],
        ['i', 'iv', 'bII', 'i'],
        ['i', 'i', 'bvi', 'bII'],
        ['i', '#iv°', 'i', 'bII'],
      ],
      major: [['I', 'bII', 'I', 'bII']],
    },
    turn: { minor: 'bII', major: 'bII' },
    color: [13, 1],
    colorProb: 0.45,
    dissonance: 0.85,
    density: 0.6,
    register: -3,
  },
  tense: {
    id: 'tense',
    name: 'Tense',
    description: 'Something is about to happen. Minor keys, a steady pulse underneath, unresolved chords.',
    energy: 0.5,
    scales: ['minor', 'harmonic-minor', 'phrygian'],
    prog: {
      minor: [
        ['i', 'bVI', 'i', 'V'],
        ['i', 'i', 'bVI', 'bVII'],
        ['i', 'iv', 'bVI', 'V'],
        ['i', 'bII', 'bVI', 'V'],
        ['i', 'bVII', 'bVI', 'V'],
      ],
      major: [['I', 'bVI', 'I', 'bVII']],
    },
    turn: { minor: 'V', major: 'bVII' },
    color: [14],
    colorProb: 0.2,
    dissonance: 0.4,
    density: 0.9,
    register: 0,
  },
  eerie: {
    id: 'eerie',
    name: 'Eerie',
    description: 'Unsettling rather than scary: chords that slide to strange neighbours, thin bells, slightly out-of-tune music box.',
    energy: 0.2,
    scales: ['harmonic-minor', 'locrian', 'minor', 'whole-tone'],
    prog: {
      minor: [
        ['i', 'iii', 'bvi', 'i'],
        ['i', 'bII', '#iv°', 'i'],
        ['i', 'bvi', 'iii', 'bII'],
        ['i', 'VI', 'i', 'bVI'],
      ],
      major: [
        ['I+', 'II+', 'I+', 'bVII+'],
        ['I', 'II', 'I', 'bVI+'],
      ],
    },
    turn: { minor: '#iv°', major: 'bVI+' },
    color: [13, 6],
    colorProb: 0.35,
    dissonance: 0.7,
    density: 0.6,
    register: 4,
  },
  sad: {
    id: 'sad',
    name: 'Sad',
    description: 'Slow minor chords that sigh downward, a simple lonely tune.',
    energy: 0.2,
    scales: ['minor', 'dorian'],
    prog: {
      minor: [
        ['i', 'bVI', 'bIII', 'bVII'],
        ['i', 'iv', 'bVII', 'bIII'],
        ['i', 'bVI', 'iv', 'V'],
        ['i', 'v', 'bVI', 'iv'],
        ['i', 'bIII', 'iv', 'bVI'],
      ],
      major: [
        ['I', 'vi', 'IV', 'iv'],
        ['I', 'iii', 'vi', 'IV'],
      ],
    },
    turn: { minor: 'bVII', major: 'iv' },
    color: [14, 10],
    colorProb: 0.4,
    dissonance: 0.1,
    density: 0.7,
    register: -2,
  },
  calm: {
    id: 'calm',
    name: 'Calm',
    description: 'Gentle and open: major sevenths, soft pads, nothing urgent.',
    energy: 0.15,
    scales: ['major', 'lydian', 'pentatonic-major', 'dorian'],
    prog: {
      major: [
        ['Imaj7', 'IVmaj7', 'Imaj7', 'IVmaj7'],
        ['I', 'vi', 'IV', 'V'],
        ['I', 'iii', 'IV', 'I'],
        ['Iadd9', 'V', 'vi', 'IV'],
        ['I', 'II', 'I', 'II'],
      ],
      minor: [
        ['i7', 'IV', 'i7', 'IV'],
        ['i7', 'iv7', 'bVIImaj7', 'bIIImaj7'],
      ],
    },
    turn: { major: 'Vsus4', minor: 'bVII' },
    color: [14, 11],
    colorProb: 0.5,
    dissonance: 0,
    density: 0.6,
    register: 0,
  },
  heroic: {
    id: 'heroic',
    name: 'Heroic',
    description: 'Bold and forward: Mixolydian and Dorian chord moves, horn-like melodies, a strong beat.',
    energy: 0.65,
    scales: ['mixolydian', 'major', 'dorian', 'minor'],
    prog: {
      major: [
        ['I', 'bVII', 'IV', 'I'],
        ['I', 'V', 'vi', 'IV'],
        ['I', 'bVI', 'bVII', 'I'],
        ['I', 'IV', 'bVII', 'IV'],
      ],
      minor: [
        ['i', 'bVI', 'bIII', 'bVII'],
        ['i', 'bVII', 'bVI', 'bVII'],
        ['i', 'IV', 'bVI', 'bVII'],
      ],
    },
    turn: { major: 'bVII', minor: 'bVII' },
    color: [14],
    colorProb: 0.15,
    dissonance: 0,
    density: 1,
    register: 2,
  },
  driving: {
    id: 'driving',
    name: 'Driving',
    description: 'Keeps you moving: straight eighth-note bass, a solid backbeat, minor rock chord loops.',
    energy: 0.75,
    scales: ['minor', 'dorian', 'phrygian', 'pentatonic-minor'],
    prog: {
      minor: [
        ['i', 'bVII', 'bVI', 'bVII'],
        ['i', 'i', 'bVI', 'bVII'],
        ['i', 'bIII', 'bVII', 'iv'],
        ['i', 'bVI', 'bIII', 'bVII'],
        ['i', 'iv', 'i', 'bVII'],
      ],
      major: [
        ['I', 'bVII', 'IV', 'I'],
        ['I', 'V', 'IV', 'V'],
      ],
    },
    turn: { minor: 'bVII', major: 'V' },
    color: [],
    colorProb: 0,
    dissonance: 0.2,
    density: 1,
    register: 0,
  },
  frantic: {
    id: 'frantic',
    name: 'Frantic',
    description: 'Fast and on edge: Phrygian half-steps, quick chord changes, busy drums.',
    energy: 1,
    scales: ['phrygian', 'harmonic-minor', 'minor', 'phrygian-dominant'],
    prog: {
      minor: [
        ['i', 'bII', 'i', 'bII'],
        ['i', 'bVI', 'bII', 'V'],
        ['i', 'bvii', 'bVI', 'V'],
        ['i', 'iv', 'bII', 'V'],
      ],
      major: [['I', 'bII', 'I', 'bII']],
    },
    turn: { minor: 'V', major: 'bII' },
    color: [13],
    colorProb: 0.2,
    dissonance: 0.5,
    density: 1.15,
    register: 0,
  },
  mysterious: {
    id: 'mysterious',
    name: 'Mysterious',
    description: 'Curious, not threatening: Dorian and Lydian colours, a question in every phrase.',
    energy: 0.35,
    scales: ['dorian', 'harmonic-minor', 'lydian', 'minor'],
    prog: {
      minor: [
        ['i', 'IV', 'i', 'IV'],
        ['i', 'bVII', 'IV', 'i'],
        ['i', 'bIII', 'IV', 'i'],
        ['i', 'bVI', 'bII', 'i'],
      ],
      major: [
        ['I', 'II', 'I', 'II'],
        ['Imaj7', 'II', 'vii', 'II'],
        ['I', 'II', 'iii', 'II'],
      ],
    },
    turn: { minor: 'bVII', major: 'II' },
    color: [14],
    colorProb: 0.45,
    dissonance: 0.2,
    density: 0.8,
    register: 2,
  },
  triumphant: {
    id: 'triumphant',
    name: 'Triumphant',
    description: 'Victory: bright major chords, the flat-six to flat-seven to one lift, big drums.',
    energy: 0.6,
    scales: ['major', 'mixolydian', 'lydian'],
    prog: {
      major: [
        ['I', 'IV', 'V', 'I'],
        ['I', 'bVI', 'bVII', 'I'],
        ['I', 'V', 'vi', 'IV'],
        ['IV', 'V', 'I', 'I'],
        ['I', 'iii', 'IV', 'V'],
      ],
      minor: [
        ['i', 'bVI', 'bVII', 'I'],
        ['i', 'bIII', 'bVII', 'I'],
      ],
    },
    turn: { major: 'V', minor: 'bVII' },
    color: [14],
    colorProb: 0.2,
    dissonance: 0,
    density: 1,
    register: 3,
  },
};

/** Which generator writes a part. */
export type GenKind = 'pad' | 'drone' | 'bass' | 'melody' | 'arp' | 'pulse' | 'guitar' | 'drums' | 'timpani' | 'fx' | 'stab';

export interface PartPlan {
  id: string;
  role: PartRole;
  gen: GenKind;
  inst: InstrumentId;
  /** Which layers: letters b(ase), t(ension), c(ombat). */
  layers: string;
  pan: number;
  /** How loud the part is while it plays, relative to the others (1 = the drums in a full mix). */
  gain: number;
  rev: number;
  dly: number;
  opt?: Record<string, number | string | boolean>;
}

export type DrumStyleId =
  | 'rock'
  | 'metal'
  | 'electro'
  | 'tracker'
  | 'industrial'
  | 'march'
  | 'horror'
  | 'survival'
  | 'folk'
  | 'epic'
  | 'soft'
  // MX: the new genres' drum styles.
  | 'four'
  | 'trance'
  | 'dnb'
  | 'skank'
  | 'doublekick'
  | 'boombap'
  | 'trap'
  | 'synthwave'
  | 'chip'
  | 'sixteen'
  | 'boomer'
  | 'cinematic'
  | 'orchestra'
  | 'ambient';

export interface GenreDef {
  id: GenreId;
  name: string;
  description: string;
  tempo: [number, number];
  /** Chance of 3/4 time. */
  waltz: number;
  bars: number;
  /** Bars per chord. */
  hr: number;
  keys: string[];
  scales: ScaleId[];
  swing: number;
  /** Timing looseness, seconds. */
  human: number;
  reverb: { size: number; rt60: number; damp: number; mix: number };
  delay: { beats: number; fb: number; mix: number } | null;
  parts: PartPlan[];
  /** MX: the swing grid in beats (0.25: sixteenths). Left out: as before (sixteenths for retro and industrial, else eighths). */
  swingGrid?: number;
  /** MX: the parts that carry this genre's sound into a blend (with its drums, percussion and bass). */
  signature?: string[];
  /** MX: 'drop': a breakdown without the kick and bass in the phrase before the loop comes round (dance music). */
  arrangement?: 'drop';
  /** MX: a style added after the first nine (in ALL_MUSIC_GENRES, not MUSIC_GENRES). */
  added?: boolean;
}

const P = (
  id: string,
  role: PartRole,
  gen: GenKind,
  inst: InstrumentId,
  layers: string,
  gain: number,
  pan = 0,
  rev = 0.3,
  dly = 0,
  opt?: PartPlan['opt'],
): PartPlan => ({ id, role, gen, inst, layers, gain, pan, rev, dly, opt });

export const GENRE_DEFS: Record<GenreId, GenreDef> = {
  horror: {
    id: 'horror',
    name: 'Horror ambient',
    description:
      'Drones, dark pads, a synth choir and a detuned music box; heartbeat and taiko-style hits when things get bad. Synthesis does this style very well.',
    tempo: [60, 84],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'C#', 'D', 'Eb', 'E', 'F'],
    scales: ['phrygian', 'locrian', 'harmonic-minor', 'minor'],
    swing: 0,
    human: 0.02,
    reverb: { size: 0.95, rt60: 5, damp: 0.7, mix: 0.55 },
    delay: { beats: 0.75, fb: 0.35, mix: 0.15 },
    signature: ['musicbox', 'choir', 'resonator'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.55, 0, 0.4, 0, { dissonant: true }),
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.5, 0, 0.6, 0, { lo: 48, hi: 67, voices: 3 }),
      P('musicbox', 'melody', 'melody', 'music-box', 'bt', 0.45, 0.25, 0.7, 0.35, { lo: 72, hi: 89, sparse: true, density: 0.35, detune: 0.14 }),
      P('wind', 'fx', 'fx', 'wind', 'btc', 0.2, 0, 0.3, 0, { kind: 'wind' }),
      P('choir', 'pad', 'pad', 'choir', 'tc', 0.4, 0, 0.6, 0, { lo: 55, hi: 74, voices: 3 }),
      P('resonator', 'fx', 'fx', 'resonator', 'tc', 0.25, -0.3, 0.6, 0, { kind: 'resonator' }),
      P('heart', 'perc', 'drums', 'kit-horror', 't', 0.6, 0, 0.3, 0, { style: 'horror', kind: 'perc' }),
      P('ostinato', 'pulse', 'pulse', 'strings', 'tc', 0.45, -0.15, 0.35, 0, { lo: 43, hi: 55, grid: 0.5, pattern: 'straight', notes: 'root5' }),
      P('drums', 'drums', 'drums', 'kit-horror', 'c', 0.9, 0, 0.35, 0, { style: 'horror', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-sub', 'c', 0.5, 0, 0, 0, { style: 'roots' }),
      P('lead', 'lead', 'melody', 'strings', 'c', 0.55, 0.1, 0.5, 0, { lo: 62, hi: 81, density: 0.45, legato: 1 }),
      P('swells', 'fx', 'fx', 'swell', 'c', 0.35, 0, 0.5, 0, { kind: 'swells' }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.6, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  industrial: {
    id: 'industrial',
    name: 'Dark industrial',
    description:
      'Machine rhythms: distorted bass, clanking metal percussion, hiss and grinding pads. Synthesis does this well; it will not sound like a real band.',
    tempo: [100, 132],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'F#', 'G'],
    scales: ['phrygian', 'minor', 'locrian', 'harmonic-minor'],
    swing: 0.1,
    human: 0.004,
    reverb: { size: 0.7, rt60: 2.4, damp: 0.6, mix: 0.32 },
    delay: { beats: 0.75, fb: 0.4, mix: 0.18 },
    signature: ['clank', 'pulse'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.4, 0, 0.3, 0),
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.4, 0, 0.5, 0, { lo: 50, hi: 69, voices: 3 }),
      P('hiss', 'fx', 'fx', 'wind', 'btc', 0.15, 0, 0.2, 0, { kind: 'wind', pitch: 84 }),
      P('clank', 'perc', 'drums', 'kit-industrial', 'b', 0.4, 0, 0.7, 0.3, { style: 'industrial', kind: 'sparse' }),
      P('pulse', 'pulse', 'pulse', 'bass-synth', 'tc', 0.5, 0, 0.1, 0, { lo: 36, hi: 48, grid: 0.25, pattern: '332', notes: 'root' }),
      P('perc', 'perc', 'drums', 'kit-industrial', 't', 0.6, 0, 0.3, 0, { style: 'industrial', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-industrial', 'c', 1, 0, 0.28, 0, { style: 'industrial', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-dist', 'c', 0.65, 0, 0.05, 0, { style: 'synco' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.55, 0.15, 0.3, 0.3, { lo: 60, hi: 79, density: 0.45 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.35, 0, 0.4, 0, { kind: 'risers' }),
    ],
  },
  action: {
    id: 'action',
    name: 'Action rock / metal',
    description:
      'Power-chord chugs, a driving rock kit and a screaming lead, all synthesised. It reads as "metal" in a game, but the guitars are clearly synth guitars, not a real band.',
    tempo: [124, 172],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['E', 'D', 'C#', 'C', 'F#', 'A'],
    scales: ['minor', 'phrygian', 'dorian', 'harmonic-minor', 'mixolydian', 'pentatonic-minor'],
    swing: 0,
    human: 0.006,
    reverb: { size: 0.45, rt60: 1.5, damp: 0.5, mix: 0.2 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.1 },
    signature: ['gtrL', 'gtrR', 'chugL', 'chugR'],
    parts: [
      P('pad', 'pad', 'pad', 'strings', 'btc', 0.25, 0, 0.4, 0, { lo: 52, hi: 72, voices: 3 }),
      P('clean', 'arp', 'arp', 'harp', 'bt', 0.5, 0.2, 0.35, 0.25, { lo: 52, hi: 76, rate: 0.5, pattern: 'updown' }),
      P('chugL', 'pulse', 'guitar', 'guitar', 't', 0.45, -0.7, 0.12, 0, { mode: 'chug' }),
      P('chugR', 'pulse', 'guitar', 'guitar', 't', 0.45, 0.7, 0.12, 0, { mode: 'chug' }),
      P('perc', 'perc', 'drums', 'kit-rock', 't', 0.55, 0, 0.2, 0, { style: 'rock', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-rock', 'c', 1, 0, 0.18, 0, { style: 'rock', kind: 'main' }),
      P('gtrL', 'pulse', 'guitar', 'guitar', 'c', 0.5, -0.75, 0.12, 0, { mode: 'full' }),
      P('gtrR', 'pulse', 'guitar', 'guitar', 'c', 0.5, 0.75, 0.12, 0, { mode: 'full' }),
      P('bass', 'bass', 'bass', 'bass-pluck', 'c', 0.6, 0, 0, 0, { style: 'pulse8' }),
      P('lead', 'lead', 'melody', 'guitar-lead', 'c', 0.7, 0.05, 0.3, 0.22, { lo: 59, hi: 81, density: 0.55, bends: true }),
    ],
  },
  military: {
    id: 'military',
    name: 'Military march',
    description: "Snare-drum marches, timpani, synth strings and FM brass. Sounds like a 90s game soundtrack's idea of an orchestra, not a real one.",
    tempo: [96, 124],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'Eb', 'F', 'G', 'Bb'],
    scales: ['minor', 'dorian', 'major', 'mixolydian', 'harmonic-minor'],
    swing: 0,
    human: 0.01,
    reverb: { size: 0.85, rt60: 2.6, damp: 0.55, mix: 0.36 },
    delay: null,
    signature: ['timpani', 'horns', 'fife'],
    parts: [
      P('strings', 'pad', 'pad', 'strings', 'btc', 0.45, 0, 0.5, 0, { lo: 50, hi: 74, voices: 4 }),
      P('fife', 'melody', 'melody', 'flute', 'bt', 0.5, 0.3, 0.45, 0, { lo: 67, hi: 88, density: 0.4 }),
      P('horns', 'pad', 'pad', 'brass', 'tc', 0.35, -0.2, 0.5, 0, { lo: 46, hi: 64, voices: 3 }),
      P('snare', 'perc', 'drums', 'kit-orchestral', 't', 0.55, 0, 0.35, 0, { style: 'march', kind: 'perc' }),
      P('timpani', 'perc', 'timpani', 'timpani', 'tc', 0.6, -0.1, 0.4, 0),
      P('ostinato', 'pulse', 'pulse', 'strings', 'tc', 0.4, 0.2, 0.3, 0, { lo: 50, hi: 62, grid: 0.5, pattern: 'march', notes: 'root5' }),
      P('drums', 'drums', 'drums', 'kit-orchestral', 'c', 0.9, 0, 0.35, 0, { style: 'march', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-synth', 'c', 0.5, 0, 0.1, 0, { style: 'march' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.7, 0, 0.45, 0, { lo: 58, hi: 79, density: 0.5 }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.5, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  scifi: {
    id: 'scifi',
    name: 'Sci-fi synth',
    description: 'Glassy pads, bubbling arpeggios, deep sub bass and electronic drums. Synthesis is at home here.',
    tempo: [92, 128],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
    scales: ['minor', 'dorian', 'lydian', 'phrygian', 'mixolydian', 'major'],
    swing: 0,
    human: 0.003,
    reverb: { size: 0.8, rt60: 3.2, damp: 0.4, mix: 0.4 },
    delay: { beats: 0.75, fb: 0.45, mix: 0.24 },
    signature: ['arp', 'bells'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-glass', 'btc', 0.45, 0, 0.6, 0, { lo: 52, hi: 74, voices: 4 }),
      P('arp', 'arp', 'arp', 'arp-pluck', 'btc', 0.4, -0.25, 0.3, 0.45, { lo: 57, hi: 81, rate: 0.5, pattern: 'up' }),
      P('bells', 'melody', 'melody', 'bell', 'bt', 0.4, 0.35, 0.6, 0.3, { lo: 72, hi: 91, sparse: true, density: 0.35 }),
      P('pulse', 'pulse', 'pulse', 'bass-synth', 't', 0.5, 0, 0.1, 0.1, { lo: 36, hi: 48, grid: 0.5, pattern: 'straight', notes: 'root' }),
      P('perc', 'perc', 'drums', 'kit-electro', 't', 0.5, 0, 0.25, 0, { style: 'electro', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-electro', 'c', 1, 0, 0.22, 0, { style: 'electro', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-synth', 'c', 0.65, 0, 0.05, 0, { style: 'synco' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.65, 0.1, 0.35, 0.35, { lo: 62, hi: 82, density: 0.5 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  retro: {
    id: 'retro',
    name: 'Retro 90s FPS (tracker)',
    description:
      "Like a 90s shooter's tracker module: square and pulse waves, chip arpeggios, crunchy 8-bit drums, a chuggy synth guitar. Synthesis nails this style.",
    tempo: [118, 160],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['E', 'D', 'C', 'A', 'G', 'F#'],
    scales: ['minor', 'phrygian', 'dorian', 'pentatonic-minor', 'harmonic-minor', 'mixolydian'],
    swing: 0,
    human: 0.002,
    reverb: { size: 0.35, rt60: 1, damp: 0.5, mix: 0.16 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.12 },
    signature: ['chip', 'guitar'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-warm', 'btc', 0.3, 0, 0.35, 0, { lo: 52, hi: 72, voices: 3 }),
      P('chip', 'arp', 'arp', 'arp-square', 'btc', 0.4, 0.3, 0.2, 0.2, { lo: 60, hi: 84, rate: 0.25, pattern: 'up', chip: true }),
      P('softbass', 'bass', 'bass', 'bass-pulse', 'bt', 0.5, 0, 0, 0, { style: 'roots' }),
      P('perc', 'perc', 'drums', 'kit-tracker', 't', 0.55, 0, 0.12, 0, { style: 'tracker', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-tracker', 'c', 1, 0, 0.12, 0, { style: 'tracker', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-pulse', 'c', 0.7, 0, 0, 0, { style: 'octave' }),
      P('guitar', 'pulse', 'guitar', 'guitar', 'c', 0.45, -0.4, 0.1, 0, { mode: 'full' }),
      P('lead', 'lead', 'melody', 'lead-square', 'c', 0.75, 0.15, 0.2, 0.25, { lo: 62, hi: 84, density: 0.6 }),
    ],
  },
  fantasy: {
    id: 'fantasy',
    name: 'Fantasy / medieval',
    description:
      'Modal tunes over a drone, plucked harp and lute (Karplus-Strong strings), a breathy flute, frame drums and horns. Plucked strings sound convincing; the flute and horns are clearly synths.',
    tempo: [72, 116],
    waltz: 0.4,
    bars: 16,
    hr: 1,
    keys: ['D', 'E', 'G', 'A', 'C', 'F'],
    scales: ['dorian', 'mixolydian', 'minor', 'phrygian', 'major', 'pentatonic-minor'],
    swing: 0,
    human: 0.012,
    reverb: { size: 0.8, rt60: 2.5, damp: 0.55, mix: 0.36 },
    delay: null,
    signature: ['harp', 'flute'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.3, 0, 0.4, 0, { fifth: true }),
      P('strings', 'pad', 'pad', 'strings', 'btc', 0.4, 0, 0.5, 0, { lo: 50, hi: 72, voices: 3 }),
      P('harp', 'arp', 'arp', 'harp', 'btc', 0.5, -0.25, 0.4, 0, { lo: 50, hi: 79, rate: 0.5, pattern: 'updown' }),
      P('flute', 'melody', 'melody', 'flute', 'bt', 0.55, 0.2, 0.45, 0, { lo: 67, hi: 88, density: 0.45 }),
      P('choir', 'pad', 'pad', 'choir', 'tc', 0.35, 0, 0.6, 0, { lo: 55, hi: 74, voices: 3 }),
      P('perc', 'perc', 'drums', 'kit-folk', 'tc', 0.5, 0, 0.3, 0, { style: 'folk', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-folk', 'c', 0.85, 0, 0.3, 0, { style: 'folk', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-pluck', 'c', 0.55, 0, 0.1, 0, { style: 'march' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.65, -0.1, 0.45, 0, { lo: 58, hi: 79, density: 0.45 }),
    ],
  },
  survival: {
    id: 'survival',
    name: 'Survival tension',
    description: 'Sparse and cold: a low drone, wind, a lonely electric piano, ticking and a heartbeat. Synthesis suits this well.',
    tempo: [62, 96],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'G', 'A'],
    scales: ['minor', 'phrygian', 'dorian', 'locrian', 'harmonic-minor'],
    swing: 0,
    human: 0.015,
    reverb: { size: 0.9, rt60: 4.2, damp: 0.65, mix: 0.46 },
    delay: { beats: 1.5, fb: 0.4, mix: 0.18 },
    signature: ['keys', 'wind'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.5, 0, 0.4, 0),
      P('wind', 'fx', 'fx', 'wind', 'btc', 0.25, 0, 0.2, 0, { kind: 'wind' }),
      P('keys', 'melody', 'melody', 'keys', 'bt', 0.5, 0.2, 0.6, 0.35, { lo: 60, hi: 84, sparse: true, density: 0.3 }),
      P('pad', 'pad', 'pad', 'pad-dark', 'tc', 0.4, 0, 0.6, 0, { lo: 48, hi: 67, voices: 3 }),
      P('ticks', 'perc', 'drums', 'kit-horror', 'tc', 0.5, 0, 0.3, 0, { style: 'survival', kind: 'perc' }),
      P('pulse', 'pulse', 'pulse', 'bass-synth', 'tc', 0.45, 0, 0.15, 0, { lo: 33, hi: 45, grid: 0.5, pattern: 'straight', notes: 'root' }),
      P('drums', 'drums', 'drums', 'kit-horror', 'c', 0.9, 0, 0.3, 0, { style: 'horror', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-sub', 'c', 0.55, 0, 0, 0, { style: 'roots' }),
      P('lead', 'lead', 'melody', 'strings', 'c', 0.55, 0.1, 0.5, 0, { lo: 62, hi: 81, density: 0.4, legato: 1 }),
      P('risers', 'fx', 'fx', 'riser', 'c', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  menu: {
    id: 'menu',
    name: 'Menu / title',
    description: 'A theme for the title screen: warm pad, an electric-piano tune, a bell arpeggio, and a big drum-and-brass build for the top layer.',
    tempo: [70, 110],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'Eb', 'F', 'G', 'A', 'Bb'],
    scales: ['minor', 'dorian', 'major', 'lydian', 'mixolydian'],
    swing: 0,
    human: 0.01,
    reverb: { size: 0.85, rt60: 3.2, damp: 0.5, mix: 0.42 },
    delay: { beats: 0.75, fb: 0.35, mix: 0.18 },
    signature: ['bells', 'theme'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-warm', 'btc', 0.45, 0, 0.6, 0, { lo: 50, hi: 72, voices: 4 }),
      P('theme', 'melody', 'melody', 'keys', 'bt', 0.6, 0.1, 0.5, 0.25, { lo: 60, hi: 84, density: 0.4 }),
      P('bells', 'arp', 'arp', 'bell', 'btc', 0.3, 0.35, 0.6, 0.3, { lo: 67, hi: 91, rate: 1, pattern: 'updown' }),
      P('bassline', 'bass', 'bass', 'bass-sub', 'btc', 0.45, 0, 0, 0, { style: 'roots' }),
      P('strings', 'pad', 'pad', 'strings', 'tc', 0.35, 0, 0.5, 0, { lo: 55, hi: 76, voices: 3 }),
      P('perc', 'perc', 'drums', 'kit-electro', 't', 0.45, 0, 0.3, 0, { style: 'soft', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-orchestral', 'c', 0.85, 0, 0.4, 0, { style: 'epic', kind: 'main' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.7, 0, 0.45, 0, { lo: 58, hi: 79, density: 0.45 }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.45, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  // ---------------------------------------------------------------------------------------------------------------
  // MX (owner, 2026-12-12): new genres. Each has its own speed range, drum style, kit, bass behaviour, scales and
  // instruments; `signature` names the parts that carry it into a blend (MusicRecipe.blend).
  chiptune: {
    id: 'chiptune',
    added: true,
    name: '8-bit chiptune',
    description:
      'Like an 8-bit console: two pulse waves whose tone (duty cycle) changes as they play, a stepped triangle bass and noise-channel drums, with fast chip arpeggios. Synthesis is exactly how this music was made.',
    tempo: [120, 168],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'E', 'G', 'A', 'F'],
    scales: ['major', 'minor', 'dorian', 'mixolydian', 'pentatonic-major', 'pentatonic-minor', 'harmonic-minor'],
    swing: 0,
    human: 0.001,
    reverb: { size: 0.2, rt60: 0.5, damp: 0.5, mix: 0.06 },
    delay: { beats: 0.75, fb: 0.2, mix: 0.1 },
    signature: ['arp', 'melody'],
    parts: [
      P('arp', 'arp', 'arp', 'chip-pulse', 'btc', 0.35, -0.3, 0.08, 0.2, { lo: 60, hi: 84, rate: 0.125, pattern: 'up' }),
      P('softbass', 'bass', 'bass', 'bass-tri', 'bt', 0.5, 0, 0, 0, { style: 'roots' }),
      P('melody', 'melody', 'melody', 'chip-pulse', 'bt', 0.45, 0.2, 0.08, 0.15, { lo: 67, hi: 88, density: 0.45 }),
      P('perc', 'perc', 'drums', 'kit-chip', 't', 0.5, 0, 0.05, 0, { style: 'chip', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-chip', 'c', 1, 0, 0.05, 0, { style: 'chip', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-tri', 'c', 0.7, 0, 0, 0, { style: 'octave' }),
      P('lead', 'lead', 'melody', 'chip-pulse', 'c', 0.7, 0.1, 0.08, 0.2, { lo: 62, hi: 86, density: 0.6 }),
    ],
  },
  'sixteen-bit': {
    id: 'sixteen-bit',
    added: true,
    name: '16-bit console',
    description:
      'Like a 16-bit console soundtrack: FM electric piano and FM brass, a slapping FM bass, FM arpeggios and crunchy sampled drums, a little funky. FM synthesis is what those consoles used, so it sounds right.',
    tempo: [96, 150],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'E', 'F', 'G', 'A', 'Bb'],
    scales: ['minor', 'dorian', 'mixolydian', 'major', 'harmonic-minor', 'lydian'],
    swing: 0.08,
    swingGrid: 0.25,
    human: 0.002,
    reverb: { size: 0.5, rt60: 1.4, damp: 0.5, mix: 0.2 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.12 },
    signature: ['arp', 'keys'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-glass', 'btc', 0.3, 0, 0.4, 0, { lo: 52, hi: 72, voices: 3 }),
      P('arp', 'arp', 'arp', 'arp-fm', 'btc', 0.35, 0.3, 0.25, 0.3, { lo: 60, hi: 84, rate: 0.25, pattern: 'updown' }),
      P('keys', 'melody', 'melody', 'fm-epiano', 'bt', 0.5, -0.15, 0.35, 0.25, { lo: 60, hi: 82, density: 0.45 }),
      P('softbass', 'bass', 'bass', 'fm-bass', 'bt', 0.45, 0, 0.05, 0, { style: 'roots' }),
      P('perc', 'perc', 'drums', 'kit-tracker', 't', 0.5, 0, 0.15, 0, { style: 'sixteen', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-tracker', 'c', 1, 0, 0.15, 0, { style: 'sixteen', kind: 'main' }),
      P('bass', 'bass', 'bass', 'fm-bass', 'c', 0.7, 0, 0.05, 0, { style: 'synco' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.65, 0.1, 0.3, 0.2, { lo: 62, hi: 84, density: 0.55 }),
    ],
  },
  boomer: {
    id: 'boomer',
    added: true,
    name: 'Boomer shooter (90s FPS metal)',
    description:
      'Like a 90s demon shooter: drop-tuned metal guitar riffs over industrial clank and a dark drone, double kick, a snarling saw lead. The guitars are synthesised: heavy and convincing in a game, but not a real band.',
    tempo: [128, 176],
    waltz: 0,
    bars: 16,
    hr: 1,
    keys: ['E', 'D', 'C#', 'C', 'B'],
    scales: ['phrygian', 'minor', 'locrian', 'harmonic-minor', 'phrygian-dominant', 'pentatonic-minor'],
    swing: 0,
    human: 0.004,
    reverb: { size: 0.55, rt60: 1.6, damp: 0.55, mix: 0.22 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.1 },
    signature: ['gtrL', 'gtrR', 'chug', 'clank'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.35, 0, 0.3, 0, { dissonant: true }),
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.35, 0, 0.5, 0, { lo: 48, hi: 67, voices: 3 }),
      P('clank', 'perc', 'drums', 'kit-industrial', 'b', 0.35, 0, 0.6, 0.3, { style: 'industrial', kind: 'sparse' }),
      P('chug', 'pulse', 'guitar', 'guitar-metal', 't', 0.45, -0.6, 0.1, 0, { mode: 'chug', lo: 35, hi: 47 }),
      P('perc', 'perc', 'drums', 'kit-metal', 't', 0.5, 0, 0.2, 0, { style: 'boomer', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-metal', 'c', 1, 0, 0.2, 0, { style: 'boomer', kind: 'main' }),
      P('gtrL', 'pulse', 'guitar', 'guitar-metal', 'c', 0.5, -0.75, 0.1, 0, { mode: 'full', lo: 35, hi: 47 }),
      P('gtrR', 'pulse', 'guitar', 'guitar-metal', 'c', 0.5, 0.75, 0.1, 0, { mode: 'full', lo: 35, hi: 47 }),
      P('bass', 'bass', 'bass', 'bass-dist', 'c', 0.6, 0, 0.05, 0, { style: 'pulse8' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.6, 0.1, 0.3, 0.25, { lo: 60, hi: 81, density: 0.5, bends: true }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.45, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  synthwave: {
    id: 'synthwave',
    added: true,
    name: 'Synthwave / 80s',
    description:
      'Neon 80s: wide supersaw chords, sixteenth-note arpeggios, a pumping octave bass, a big gated-reverb snare and synth toms, a soaring saw lead. Synthesis is at home here.',
    tempo: [84, 118],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['A', 'E', 'D', 'F#', 'C', 'G'],
    scales: ['minor', 'dorian', 'mixolydian', 'lydian', 'major'],
    swing: 0,
    human: 0.003,
    reverb: { size: 0.85, rt60: 2.8, damp: 0.45, mix: 0.38 },
    delay: { beats: 0.75, fb: 0.42, mix: 0.22 },
    signature: ['arp', 'pad'],
    parts: [
      P('pad', 'pad', 'pad', 'supersaw', 'btc', 0.35, 0, 0.55, 0.1, { lo: 52, hi: 74, voices: 4 }),
      P('arp', 'arp', 'arp', 'arp-pluck', 'btc', 0.35, -0.3, 0.3, 0.45, { lo: 57, hi: 81, rate: 0.25, pattern: 'updown' }),
      P('softbass', 'bass', 'bass', 'bass-sub', 'b', 0.45, 0, 0, 0, { style: 'roots' }),
      P('bells', 'melody', 'melody', 'bell', 'bt', 0.35, 0.35, 0.6, 0.35, { lo: 72, hi: 91, sparse: true, density: 0.3 }),
      P('perc', 'perc', 'drums', 'kit-80s', 't', 0.5, 0, 0.25, 0, { style: 'synthwave', kind: 'perc' }),
      P('bassline', 'bass', 'pulse', 'bass-synth', 'tc', 0.55, 0, 0.05, 0, { lo: 33, hi: 45, grid: 0.25, pattern: 'straight', notes: 'octave' }),
      P('drums', 'drums', 'drums', 'kit-80s', 'c', 1, 0, 0.3, 0, { style: 'synthwave', kind: 'main' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.6, 0.1, 0.4, 0.4, { lo: 62, hi: 84, density: 0.5 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.25, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  techno: {
    id: 'techno',
    added: true,
    name: 'Techno',
    description:
      'A hard four-on-the-floor kick, off-beat open hats and claps, a squelching acid bass line, echoing dub chord stabs, and a breakdown without the kick before the loop drops back in. Synthesis is how techno is made.',
    tempo: [124, 140],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['A', 'F', 'G', 'C', 'D', 'E'],
    scales: ['minor', 'phrygian', 'dorian', 'locrian'],
    swing: 0,
    human: 0.001,
    reverb: { size: 0.6, rt60: 2, damp: 0.6, mix: 0.22 },
    delay: { beats: 0.75, fb: 0.5, mix: 0.25 },
    arrangement: 'drop',
    signature: ['stabs'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.25, 0, 0.3, 0),
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.25, 0, 0.5, 0, { lo: 50, hi: 69, voices: 3 }),
      P('stabs', 'pulse', 'stab', 'arp-pluck', 'btc', 0.35, 0.25, 0.3, 0.5, { lo: 55, hi: 72, pattern: 'dub', voices: 3 }),
      P('perc', 'perc', 'drums', 'kit-909', 'bt', 0.5, 0, 0.1, 0, { style: 'four', kind: 'perc' }),
      P('acid', 'bass', 'bass', 'bass-acid', 'tc', 0.55, 0, 0.05, 0.15, { style: 'acid' }),
      P('drums', 'drums', 'drums', 'kit-909', 'c', 1, 0, 0.15, 0, { style: 'four', kind: 'main' }),
      P('lead', 'lead', 'melody', 'lead-saw', 'c', 0.4, 0.15, 0.35, 0.4, { lo: 60, hi: 79, density: 0.3, legato: 0.45 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  trance: {
    id: 'trance',
    added: true,
    name: 'Trance',
    description:
      'Euphoric: a four-on-the-floor kick with off-beat hats, a rolling sixteenth-note bass, gated trance plucks and huge supersaw chords and lead, a breakdown before the drop. Synthesis is how trance is made.',
    tempo: [132, 142],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['A', 'F', 'G', 'C', 'D', 'E', 'B'],
    scales: ['minor', 'harmonic-minor', 'dorian', 'major'],
    swing: 0,
    human: 0.001,
    reverb: { size: 0.85, rt60: 3, damp: 0.4, mix: 0.38 },
    delay: { beats: 0.75, fb: 0.45, mix: 0.25 },
    arrangement: 'drop',
    signature: ['pluck', 'pad'],
    parts: [
      P('pad', 'pad', 'pad', 'supersaw', 'btc', 0.4, 0, 0.6, 0.1, { lo: 52, hi: 76, voices: 4 }),
      P('pluck', 'arp', 'arp', 'pluck-trance', 'btc', 0.4, -0.25, 0.35, 0.45, { lo: 60, hi: 84, rate: 0.25, pattern: 'random' }),
      P('perc', 'perc', 'drums', 'kit-909', 't', 0.5, 0, 0.2, 0, { style: 'trance', kind: 'perc' }),
      P('bass', 'bass', 'pulse', 'bass-synth', 'tc', 0.55, 0, 0.05, 0, { lo: 33, hi: 45, grid: 0.25, pattern: 'rolling', notes: 'root' }),
      P('drums', 'drums', 'drums', 'kit-909', 'c', 1, 0, 0.2, 0, { style: 'trance', kind: 'main' }),
      P('lead', 'lead', 'melody', 'supersaw', 'c', 0.6, 0.05, 0.45, 0.35, { lo: 64, hi: 86, density: 0.55 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  dnb: {
    id: 'dnb',
    added: true,
    name: 'Drum and bass',
    description:
      'Fast breakbeats at 170 and up (a two-step kick and snare with ghost notes and chopped fills), a growling reese bass, dark pads and a liquid electric-piano tune. The breaks are synthesised, not sampled.',
    tempo: [168, 178],
    waltz: 0,
    // (Fast: 32 bars, so the loop is not too short.)
    bars: 32,
    hr: 2,
    keys: ['F', 'E', 'G', 'D', 'A', 'C'],
    scales: ['minor', 'dorian', 'phrygian', 'harmonic-minor'],
    swing: 0,
    human: 0.002,
    reverb: { size: 0.75, rt60: 2.4, damp: 0.5, mix: 0.3 },
    delay: { beats: 0.75, fb: 0.4, mix: 0.2 },
    arrangement: 'drop',
    signature: ['arp'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.35, 0, 0.6, 0, { lo: 50, hi: 72, voices: 3 }),
      P('arp', 'arp', 'arp', 'arp-pluck', 'bt', 0.3, 0.3, 0.35, 0.45, { lo: 60, hi: 84, rate: 0.5, pattern: 'random' }),
      P('perc', 'perc', 'drums', 'kit-break', 't', 0.55, 0, 0.2, 0, { style: 'dnb', kind: 'perc' }),
      P('subb', 'bass', 'bass', 'bass-sub', 't', 0.45, 0, 0, 0, { style: 'roots' }),
      P('drums', 'drums', 'drums', 'kit-break', 'c', 1, 0, 0.18, 0, { style: 'dnb', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-reese', 'c', 0.65, 0, 0.05, 0, { style: 'reese' }),
      P('lead', 'lead', 'melody', 'keys', 'c', 0.45, 0.15, 0.5, 0.35, { lo: 64, hi: 86, density: 0.4 }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.3, 0, 0.5, 0, { kind: 'risers' }),
    ],
  },
  metal: {
    id: 'metal',
    added: true,
    name: 'Heavy metal',
    description:
      'Galloping palm-muted riffs on a heavy, drop-tuned metal guitar, sixteenth-note double kick, a growling bass that gallops with them, a clean picked intro and a wailing bending lead. Heavy and convincing in a game; the guitars are synthesised, not a real band.',
    tempo: [140, 200],
    waltz: 0,
    // (Fast: 32 bars, so the loop is not too short.)
    bars: 32,
    hr: 1,
    keys: ['E', 'D', 'C#', 'C', 'B', 'Eb'],
    scales: ['phrygian', 'minor', 'harmonic-minor', 'phrygian-dominant', 'locrian', 'pentatonic-minor'],
    swing: 0,
    human: 0.003,
    reverb: { size: 0.45, rt60: 1.4, damp: 0.5, mix: 0.18 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.1 },
    signature: ['gtrL', 'gtrR', 'chugL', 'chugR'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.25, 0, 0.4, 0, { lo: 50, hi: 70, voices: 3 }),
      P('clean', 'arp', 'arp', 'lute', 'bt', 0.5, 0.2, 0.35, 0.25, { lo: 52, hi: 76, rate: 0.5, pattern: 'updown' }),
      P('chugL', 'pulse', 'guitar', 'guitar-metal', 't', 0.45, -0.7, 0.1, 0, { mode: 'gallop', lo: 38, hi: 49 }),
      P('chugR', 'pulse', 'guitar', 'guitar-metal', 't', 0.45, 0.7, 0.1, 0, { mode: 'gallop', lo: 38, hi: 49 }),
      P('perc', 'perc', 'drums', 'kit-metal', 't', 0.55, 0, 0.18, 0, { style: 'doublekick', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-metal', 'c', 1, 0, 0.18, 0, { style: 'doublekick', kind: 'main' }),
      P('gtrL', 'pulse', 'guitar', 'guitar-metal', 'c', 0.5, -0.8, 0.1, 0, { mode: 'gallop', lo: 38, hi: 49 }),
      P('gtrR', 'pulse', 'guitar', 'guitar-metal', 'c', 0.5, 0.8, 0.1, 0, { mode: 'gallop', lo: 38, hi: 49 }),
      P('bass', 'bass', 'bass', 'bass-dist', 'c', 0.6, 0, 0, 0, { style: 'gallop' }),
      P('lead', 'lead', 'melody', 'guitar-lead', 'c', 0.65, 0.05, 0.3, 0.22, { lo: 59, hi: 83, density: 0.6, bends: true }),
    ],
  },
  thrash: {
    id: 'thrash',
    added: true,
    name: 'Thrash metal',
    description:
      'Flat out: tremolo-picked riffs, the skank beat (kick and snare trading eighth notes) at 176 to 220, a pounding bass and a shredding lead. Synthesised guitars: fast and aggressive, not a real band.',
    tempo: [176, 220],
    waltz: 0,
    // (Fast: 32 bars, so the loop is not too short.)
    bars: 32,
    hr: 2,
    keys: ['E', 'A', 'D', 'F#', 'C'],
    scales: ['phrygian', 'locrian', 'minor', 'phrygian-dominant', 'harmonic-minor'],
    swing: 0,
    human: 0.003,
    reverb: { size: 0.35, rt60: 1.1, damp: 0.5, mix: 0.14 },
    delay: null,
    signature: ['gtrL', 'gtrR', 'riffb'],
    parts: [
      P('pad', 'pad', 'pad', 'pad-dark', 'btc', 0.3, 0, 0.4, 0, { lo: 48, hi: 67, voices: 3 }),
      P('riffb', 'pulse', 'guitar', 'guitar-metal', 'bt', 0.4, -0.5, 0.1, 0, { mode: 'chug', lo: 40, hi: 52 }),
      P('perc', 'perc', 'drums', 'kit-metal', 't', 0.55, 0, 0.15, 0, { style: 'skank', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-metal', 'c', 1, 0, 0.15, 0, { style: 'skank', kind: 'main' }),
      P('gtrL', 'pulse', 'guitar', 'guitar-metal', 'c', 0.5, -0.8, 0.1, 0, { mode: 'tremolo', lo: 40, hi: 52 }),
      P('gtrR', 'pulse', 'guitar', 'guitar-metal', 'c', 0.5, 0.8, 0.1, 0, { mode: 'tremolo', lo: 40, hi: 52 }),
      P('bass', 'bass', 'bass', 'bass-dist', 'c', 0.6, 0, 0, 0, { style: 'pulse8' }),
      P('lead', 'lead', 'melody', 'guitar-lead', 'c', 0.65, 0.05, 0.25, 0.15, { lo: 60, hi: 86, density: 0.7, bends: true }),
    ],
  },
  hiphop: {
    id: 'hiphop',
    added: true,
    name: 'Hip-hop (boom bap)',
    description:
      'A laid-back boom-bap beat with a heavy swing, dusty sampled-style drums, electric-piano chords, a walking bass, vinyl crackle and a flute hook. The drums and keys are synthesised, not samples.',
    tempo: [84, 98],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'Eb', 'F', 'G', 'A', 'Bb'],
    scales: ['minor', 'dorian', 'pentatonic-minor', 'harmonic-minor', 'mixolydian'],
    swing: 0.45,
    swingGrid: 0.25,
    human: 0.012,
    reverb: { size: 0.4, rt60: 1.2, damp: 0.65, mix: 0.18 },
    delay: { beats: 0.75, fb: 0.3, mix: 0.12 },
    signature: ['keys', 'vinyl'],
    parts: [
      P('vinyl', 'fx', 'fx', 'vinyl', 'btc', 0.18, 0, 0, 0, { kind: 'wind' }),
      P('keys', 'pad', 'stab', 'keys', 'btc', 0.45, -0.15, 0.35, 0.2, { lo: 55, hi: 74, pattern: 'boombap', voices: 4 }),
      P('melody', 'melody', 'melody', 'bell', 'bt', 0.3, 0.3, 0.5, 0.3, { lo: 72, hi: 88, sparse: true, density: 0.3 }),
      P('perc', 'perc', 'drums', 'kit-break', 't', 0.55, 0, 0.15, 0, { style: 'boombap', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-break', 'c', 1, 0, 0.15, 0, { style: 'boombap', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-sub', 'tc', 0.6, 0, 0, 0, { style: 'walk' }),
      P('lead', 'lead', 'melody', 'flute', 'c', 0.45, 0.15, 0.4, 0.2, { lo: 67, hi: 86, density: 0.35 }),
    ],
  },
  trap: {
    id: 'trap',
    added: true,
    name: 'Trap',
    description:
      'Half-time drums (the snare on beat three) with rolling hi-hats in triplets and rolls, booming 808 bass that follows the kick and slides, a dark choir and a bell melody. Synthesis does 808s and trap drums very well.',
    tempo: [130, 150],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C#', 'D', 'F', 'F#', 'G', 'A'],
    scales: ['minor', 'harmonic-minor', 'phrygian', 'pentatonic-minor'],
    swing: 0,
    human: 0.002,
    reverb: { size: 0.7, rt60: 2.2, damp: 0.55, mix: 0.28 },
    delay: { beats: 0.75, fb: 0.35, mix: 0.18 },
    signature: ['bells'],
    parts: [
      P('pad', 'pad', 'pad', 'choir', 'btc', 0.3, 0, 0.6, 0, { lo: 52, hi: 72, voices: 3 }),
      P('bells', 'melody', 'melody', 'bell', 'bt', 0.4, 0.25, 0.55, 0.35, { lo: 72, hi: 91, density: 0.4 }),
      P('perc', 'perc', 'drums', 'kit-trap', 't', 0.55, 0, 0.15, 0, { style: 'trap', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-trap', 'c', 1, 0, 0.15, 0, { style: 'trap', kind: 'main' }),
      P('808', 'bass', 'bass', 'bass-808', 'tc', 0.7, 0, 0, 0, { style: '808' }),
      P('lead', 'lead', 'melody', 'pluck-trance', 'c', 0.5, -0.1, 0.4, 0.3, { lo: 64, hi: 84, density: 0.45 }),
    ],
  },
  cinematic: {
    id: 'cinematic',
    added: true,
    name: 'Cinematic / epic',
    description:
      'A film trailer: a driving string ostinato, big taiko and tom rhythms, orchestra hits, horns and choir, a lonely piano in the calm layer, risers and huge impacts. Synthesised orchestra: big and dramatic, but not a real one.',
    tempo: [80, 120],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['D', 'C', 'E', 'F', 'G', 'A'],
    scales: ['minor', 'dorian', 'harmonic-minor', 'lydian', 'phrygian'],
    swing: 0,
    human: 0.008,
    reverb: { size: 0.95, rt60: 4, damp: 0.5, mix: 0.46 },
    delay: null,
    signature: ['hits', 'ostinato', 'choir'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.3, 0, 0.5, 0, { fifth: true }),
      P('strings', 'pad', 'pad', 'strings', 'btc', 0.45, 0, 0.55, 0, { lo: 48, hi: 72, voices: 4 }),
      P('piano', 'melody', 'melody', 'keys', 'b', 0.4, 0.2, 0.6, 0.25, { lo: 60, hi: 84, sparse: true, density: 0.3 }),
      P('ostinato', 'pulse', 'pulse', 'strings', 'tc', 0.4, -0.2, 0.4, 0, { lo: 50, hi: 62, grid: 0.25, pattern: '332', notes: 'root5' }),
      P('choir', 'pad', 'pad', 'choir', 'tc', 0.35, 0, 0.6, 0, { lo: 55, hi: 74, voices: 3 }),
      P('perc', 'perc', 'drums', 'kit-orchestral', 't', 0.55, 0, 0.4, 0, { style: 'cinematic', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-orchestral', 'c', 0.9, 0, 0.4, 0, { style: 'cinematic', kind: 'main' }),
      P('hits', 'pulse', 'stab', 'orch-hit', 'c', 0.5, 0, 0.45, 0, { lo: 48, hi: 60, pattern: 'hits', single: true }),
      P('horns', 'lead', 'melody', 'horns', 'c', 0.65, -0.1, 0.5, 0, { lo: 55, hi: 76, density: 0.4, legato: 1 }),
      P('bass', 'bass', 'bass', 'bass-sub', 'c', 0.5, 0, 0, 0, { style: 'roots' }),
      P('risers', 'fx', 'fx', 'riser', 'tc', 0.3, 0, 0.5, 0, { kind: 'risers' }),
      P('impacts', 'fx', 'fx', 'impact', 'c', 0.55, 0, 0.5, 0, { kind: 'impacts' }),
    ],
  },
  orchestral: {
    id: 'orchestral',
    added: true,
    name: 'Orchestral',
    description:
      'A classical orchestra: strings, harp, a flute tune, warm horns, timpani and a trumpet-like brass theme in the full layer, sometimes in three. Synthesised instruments: a game score, not a real orchestra.',
    tempo: [72, 120],
    waltz: 0.2,
    bars: 16,
    hr: 1,
    keys: ['C', 'D', 'Eb', 'F', 'G', 'A', 'Bb'],
    scales: ['major', 'minor', 'dorian', 'mixolydian', 'lydian', 'harmonic-minor'],
    swing: 0,
    human: 0.012,
    reverb: { size: 0.9, rt60: 3, damp: 0.5, mix: 0.42 },
    delay: null,
    signature: ['strings', 'horns', 'harp'],
    parts: [
      P('strings', 'pad', 'pad', 'strings', 'btc', 0.45, 0, 0.5, 0, { lo: 48, hi: 74, voices: 4 }),
      P('harp', 'arp', 'arp', 'harp', 'bt', 0.4, -0.3, 0.45, 0, { lo: 55, hi: 84, rate: 0.5, pattern: 'updown' }),
      P('flute', 'melody', 'melody', 'flute', 'bt', 0.5, 0.25, 0.45, 0, { lo: 67, hi: 88, density: 0.45 }),
      P('horns', 'pad', 'pad', 'horns', 'tc', 0.35, -0.2, 0.5, 0, { lo: 46, hi: 65, voices: 3 }),
      P('timpani', 'perc', 'timpani', 'timpani', 'tc', 0.55, -0.1, 0.4, 0),
      P('perc', 'perc', 'drums', 'kit-orchestral', 't', 0.45, 0, 0.4, 0, { style: 'orchestra', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-orchestral', 'c', 0.8, 0, 0.45, 0, { style: 'orchestra', kind: 'main' }),
      P('bass', 'bass', 'bass', 'strings', 'c', 0.5, 0, 0.3, 0, { style: 'march' }),
      P('lead', 'lead', 'melody', 'brass', 'c', 0.65, 0, 0.45, 0, { lo: 58, hi: 79, density: 0.5 }),
    ],
  },
  ambient: {
    id: 'ambient',
    added: true,
    name: 'Ambient',
    description:
      'Slow and spacious: warm and glassy pads, a drone, scattered bells in a long echo, soft wind, and only light, soft beats in the full layer. Synthesis does this style very well.',
    tempo: [60, 90],
    waltz: 0,
    bars: 16,
    hr: 2,
    keys: ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
    scales: ['lydian', 'major', 'dorian', 'pentatonic-major', 'mixolydian', 'minor'],
    swing: 0,
    human: 0.02,
    reverb: { size: 0.98, rt60: 6, damp: 0.55, mix: 0.55 },
    delay: { beats: 1.5, fb: 0.5, mix: 0.25 },
    signature: ['bells', 'glass'],
    parts: [
      P('drone', 'drone', 'drone', 'drone', 'btc', 0.35, 0, 0.5, 0, { fifth: true }),
      P('pad', 'pad', 'pad', 'pad-warm', 'btc', 0.45, 0, 0.7, 0, { lo: 50, hi: 74, voices: 4 }),
      P('bells', 'melody', 'melody', 'bell', 'btc', 0.35, 0.3, 0.7, 0.45, { lo: 67, hi: 91, sparse: true, density: 0.25 }),
      P('wind', 'fx', 'fx', 'wind', 'bt', 0.15, 0, 0.3, 0, { kind: 'wind', pitch: 79 }),
      P('glass', 'pad', 'pad', 'pad-glass', 'tc', 0.3, 0, 0.7, 0.2, { lo: 60, hi: 79, voices: 3 }),
      P('arp', 'arp', 'arp', 'arp-fm', 'tc', 0.25, -0.3, 0.6, 0.5, { lo: 60, hi: 84, rate: 1, pattern: 'random' }),
      P('perc', 'perc', 'drums', 'kit-electro', 'tc', 0.35, 0, 0.5, 0.2, { style: 'ambient', kind: 'perc' }),
      P('drums', 'drums', 'drums', 'kit-electro', 'c', 0.6, 0, 0.5, 0.2, { style: 'ambient', kind: 'main' }),
      P('bass', 'bass', 'bass', 'bass-sub', 'c', 0.45, 0, 0, 0, { style: 'roots' }),
      P('lead', 'lead', 'melody', 'keys', 'c', 0.45, 0.1, 0.6, 0.4, { lo: 60, hi: 84, density: 0.35, sparse: true }),
    ],
  },
};

/** Drum patterns: one string per drum per bar of 16 sixteenths (or 12 in 3/4). */
export interface Groove {
  [drum: number]: string;
}

export interface DrumStyle {
  main: Groove[];
  perc: Groove[];
  sparse?: Groove;
  /** Patterns for 3/4 time (12 steps), when the style has them. */
  main3?: Groove[];
  perc3?: Groove[];
  fill: 'toms' | 'snare' | 'tracker' | 'taiko' | 'march' | 'metal' | 'none' | 'roll' | 'break';
  /** The accent at the start of a phrase (crash, or a boom). */
  crash: number;
  /** MX: the kick goes on through fills (four on the floor). */
  keepKick?: boolean;
}

// Pattern letters: X accent, x normal, - soft, g ghost, o open hat, r roll (two quick hits), . rest
// (MX: and t, a triplet roll: three hits in a sixteenth).
export const DRUM_STYLES: Record<DrumStyleId, DrumStyle> = {
  rock: {
    main: [
      { 36: 'x.....x.x.......', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.....x.x.x.....', 38: '....X.......X..g', 42: 'x.x.x.x.x.x.x.xo' },
      { 36: 'x.x...x.x.x...x.', 38: '....X..g....X...', 42: 'x-x-x-x-x-x-x-x-' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x...............' },
      { 42: 'x-x-x-x-x-x-x-x-', 36: 'x.......x.......', 41: '..............x.' },
    ],
    fill: 'toms',
    crash: 49,
  },
  metal: {
    main: [
      { 36: 'x.x.x.x.x.x.x.x.', 38: '....X.......X...', 51: 'x...x...x...x...' },
      { 36: 'xxxxxxxxxxxxxxxx', 38: '....X.......X...', 51: 'x.x.x.x.x.x.x.x.' },
    ],
    perc: [{ 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' }],
    fill: 'toms',
    crash: 49,
  },
  electro: {
    main: [
      { 36: 'x...x...x...x...', 39: '....X.......X...', 42: 'xgxgxgxgxgxgxgxg' },
      { 36: 'x..x..x...x..x..', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 46: '.....o.......o..' },
      { 36: 'x...x...x...x.x.', 39: '....X.......X...', 42: 'xgxoxgxgxgxoxgxg' },
    ],
    perc: [
      { 42: 'xgxgxgxgxgxgxgxg', 37: '...x......x.....' },
      { 70: 'x-x-x-x-x-x-x-x-', 36: 'x.......x.......', 42: '..x...x...x...x.' },
    ],
    fill: 'snare',
    crash: 49,
  },
  tracker: {
    main: [
      { 36: 'x.....x...x.....', 38: '....X.......X..x', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.....x.x.x...x.', 38: '....X.......X.gx', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.x...x.x.x...x.', 38: '....X..x....X...', 42: 'xxxxxxxxxxxxxxxx' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' },
      { 42: 'x-x-x-x-x-x-x-x-', 36: 'x.....x...x.....' },
    ],
    fill: 'tracker',
    crash: 49,
  },
  industrial: {
    main: [
      { 36: 'x...x...x...x...', 38: '....X.......X...', 42: 'x-x-x-x-x-x-x-x-', 56: '..x.......x..x..' },
      { 36: 'x..x..x.x...x...', 39: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 56: '......x.......x.' },
      { 36: 'x.x.x...x.x.x...', 38: '....X.......X...', 42: 'xxxxxxxxxxxxxxxx', 56: '..x...x...x...x.' },
    ],
    perc: [
      { 42: 'x-x-x-x-x-x-x-x-', 56: '..x.......x.....', 39: '............x...' },
      { 42: 'xgxgxgxgxgxgxgxg', 56: '......x.......x.', 36: 'x...............' },
    ],
    sparse: { 56: 'x...............' },
    fill: 'metal',
    crash: 49,
  },
  march: {
    main: [
      { 38: 'X.rxX.x.X.rxX.xx', 36: 'X.......x.......' },
      { 38: 'X.x.X.rxX.x.rrrr', 36: 'X.......x.......' },
    ],
    perc: [
      { 38: 'x...x.g.x...x.g.', 36: 'x.......x.......' },
      { 38: 'x.g.x.g.x.g.x.r.', 36: 'x...............' },
    ],
    fill: 'march',
    crash: 49,
  },
  horror: {
    main: [
      { 35: 'X.........x.....', 38: '........X.......', 41: '......x.....x...', 56: '..............x.' },
      { 35: 'X.....x...x.....', 38: '........X.......', 41: '..x.......x...x.', 42: 'x.x.x.x.x.x.x.x.' },
    ],
    perc: [
      { 33: 'x...............', 37: '....x.......x...' },
      { 33: 'x.......x.......', 37: '..x...x...x...x.' },
    ],
    fill: 'taiko',
    crash: 35,
  },
  survival: {
    main: [{ 35: 'X.........x.....', 38: '........X.......', 41: '......x.....x...' }],
    perc: [
      { 33: 'x...............', 37: 'x.x.x.x.x.x.x.x.' },
      { 33: 'x.......x.......', 37: '..x...x...x...x.' },
    ],
    fill: 'taiko',
    crash: 35,
  },
  folk: {
    main: [
      { 36: 'x..x..x.x.......', 38: '....x.......x...', 54: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x..x..x.x..x....', 38: '....x.......x.x.', 54: 'x-x-x-x-x-x-x-x-' },
    ],
    perc: [
      { 36: 'x.....x.........', 70: 'x-x-x-x-x-x-x-x-' },
      { 36: 'x.......x.......', 54: '..x...x...x...x.' },
    ],
    main3: [{ 36: 'x.......x...', 38: '....x.....x.', 54: 'x.x.x.x.x.x.' }],
    perc3: [{ 36: 'x...........', 70: 'x-x-x-x-x-x-' }],
    fill: 'toms',
    crash: 49,
  },
  epic: {
    main: [
      { 35: 'X.......x.x.....', 41: '....x.......x...', 38: '....x.......x...' },
      { 35: 'X.....x.x.....x.', 41: '..x.x...x...x.x.', 38: '....X.......X...' },
    ],
    perc: [{ 41: 'x.......x.......', 42: '..x...x...x...x.' }],
    fill: 'taiko',
    crash: 49,
  },
  soft: {
    main: [{ 36: 'x.......x.......', 37: '....x.......x...', 42: '..x...x...x...x.' }],
    perc: [
      { 42: '..x...x...x...x.', 70: 'x-x-x-x-x-x-x-x-' },
      { 70: 'x-x-x-x-x-x-x-x-', 37: '....x.......x...' },
    ],
    fill: 'snare',
    crash: 49,
  },
  // MX (owner, 2026-12-12): the new genres' grooves. 't' is a triplet roll (three hits in a sixteenth).
  // Techno: four on the floor, off-beat open hats, claps on two and four.
  four: {
    main: [
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 39: '....x.......x...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 39: '....X.......X...', 42: 'xxxxxxxxxxxxxxxx', 37: '......x.......x.' },
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 39: '....X.......X..x', 42: 'xxxxxxxxxxxxxxxx', 37: '...x..x....x..x.' },
    ],
    perc: [
      { 36: 'x...x...x...x...', 42: '..x...x...x...x.' },
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 37: '......x.......x.' },
    ],
    fill: 'snare',
    crash: 49,
    keepKick: true,
  },
  // Trance: four on the floor, off-beat open hats, sixteenth hats, claps.
  trance: {
    main: [
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 39: '....x.......x...' },
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 39: '....x.......x...', 42: 'x.xxx.xxx.xxx.xx' },
      { 36: 'x...x...x...x...', 46: '..x...x...x...x.', 39: '....X.......X...', 42: 'xxxxxxxxxxxxxxxx', 38: '..............xx' },
    ],
    perc: [
      { 36: 'x...x...x...x...', 42: '..x...x...x...x.' },
      { 46: '..x...x...x...x.', 42: 'x.xxx.xxx.xxx.xx', 36: 'x.......x.......' },
    ],
    fill: 'snare',
    crash: 49,
    keepKick: true,
  },
  // Drum and bass: the two-step break (kick on one and the and of three, snare on two and four) with ghost snares.
  dnb: {
    main: [
      { 36: 'x.........x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.........x..x..', 38: '....X..g.g..X...', 42: 'x.xxx.x.x.xxx.x.' },
      { 36: 'x.x.......x.....', 38: '....X..g.x..X..g', 42: 'xxxxxxxxxxxxxxxx', 51: 'x...x...x...x...' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 70: 'x-x-x-x-x-x-x-x-' },
      { 42: 'xxxxxxxxxxxxxxxx', 37: '....x.......x...' },
    ],
    fill: 'break',
    crash: 49,
  },
  // Thrash: the skank beat (kick on the beat, snare on every off-beat eighth), then double time and a blast.
  skank: {
    main: [
      { 36: 'x...x...x...x...', 38: '..X...X...X...X.', 51: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.x.x.x.x.x.x.x.', 38: '....X.......X...', 51: 'x.x.x.x.x.x.x.x.' },
      { 36: 'xxxxxxxxxxxxxxxx', 38: '..X...X...X...X.', 42: 'x.x.x.x.x.x.x.x.' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x...x...x...x...' },
      { 51: 'x.x.x.x.x.x.x.x.', 36: 'x.x.x.x.x.x.x.x.' },
    ],
    fill: 'toms',
    crash: 49,
  },
  // Metal: galloping and running sixteenth-note double kick under a backbeat.
  doublekick: {
    main: [
      { 36: 'x.xxx.xxx.xxx.xx', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'xxxxxxxxxxxxxxxx', 38: '....X.......X...', 51: 'x...x...x...x...' },
      { 36: 'xxxxxxxxxxxxxxxx', 38: '....X..x....X...', 51: 'x.x.x.x.x.x.x.x.' },
    ],
    perc: [
      { 36: 'x.x.x.x.x.x.x.x.', 42: 'x.x.x.x.x.x.x.x.' },
      { 51: 'x.x.x.x.x.x.x.x.', 36: 'x.xxx.xxx.xxx.xx' },
    ],
    fill: 'toms',
    crash: 49,
  },
  // Hip-hop: boom bap (a lazy kick, a hard snare on two and four, swung hats), few fills.
  boombap: {
    main: [
      { 36: 'x.........x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x......x..x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 46: '..............x.' },
      { 36: 'x.x....x..x..x..', 38: '....X..g....X...', 42: 'x.xgx.x.x.xgx.x.' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 37: '....x.......x...' },
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.........x.....' },
    ],
    fill: 'none',
    crash: 46,
  },
  // Trap: half time (the snare on three), rolling hats with triplet rolls, a sparse 808 kick.
  trap: {
    main: [
      { 36: 'x......x..x.....', 38: '........X.......', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x......x...x....', 38: '........X.......', 42: 'x.x.xtx.x.x.xxxt' },
      { 36: 'x.....x...x..x..', 38: '........X.......', 42: 'xxxtxxxxxxtxxxtx', 46: '......x.........' },
    ],
    perc: [
      { 42: 'x.x.x.x.xtx.x.x.', 36: 'x...............' },
      { 42: 'xxxxxxxtxxxxxtxx', 37: '....x.......x...' },
    ],
    fill: 'roll',
    crash: 49,
  },
  // Synthwave: a steady kick, a gated snare on two and four, sixteenth hats; synth-tom fills.
  synthwave: {
    main: [
      { 36: 'x.......x.......', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x...x...x...x...', 38: '....X.......X...', 42: 'xxxxxxxxxxxxxxxx' },
      { 36: 'x...x...x..xx...', 38: '....X.......X...', 42: 'x-x-x-x-x-x-x-x-', 46: '..............x.' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' },
      { 42: 'xxxxxxxxxxxxxxxx', 70: '..x...x...x...x.' },
    ],
    fill: 'toms',
    crash: 49,
  },
  // 8-bit: simple chip beats on the noise channel.
  chip: {
    main: [
      { 36: 'x.......x.......', 38: '....x.......x...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.....x.x.......', 38: '....x.......x..x', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x.x...x.x.x...x.', 38: '....x..x....x...', 42: 'xxxxxxxxxxxxxxxx' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' },
      { 42: 'x.xxx.xxx.xxx.xx', 38: '............x...' },
    ],
    fill: 'tracker',
    crash: 49,
  },
  // 16-bit: funky, syncopated console grooves.
  sixteen: {
    main: [
      { 36: 'x.....x...x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' },
      { 36: 'x..x..x...x..x..', 38: '....X..x....X...', 42: 'x.xxx.x.x.xxx.x.' },
      { 36: 'x.x...x.x.x...x.', 38: '....X..g.x..X..g', 42: 'xxxxxxxxxxxxxxxx', 46: '.......x........' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' },
      { 70: 'x-x-x-x-x-x-x-x-', 37: '..x...x...x...x.' },
    ],
    fill: 'snare',
    crash: 49,
  },
  // Boomer shooter: rock-metal beats with industrial clank, double kick at the top.
  boomer: {
    main: [
      { 36: 'x.....x.x.x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 56: '..............x.' },
      { 36: 'x.x.x.x.x.x.x.x.', 38: '....X.......X...', 51: 'x...x...x...x...', 56: '..x.......x.....' },
      { 36: 'xxxxxxxxxxxxxxxx', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 56: '..x.......x.....' },
    ],
    perc: [
      { 42: 'x.x.x.x.x.x.x.x.', 36: 'x.......x.......' },
      { 56: '..x.......x.....', 36: 'x...x...x...x...', 42: 'x-x-x-x-x-x-x-x-' },
    ],
    fill: 'toms',
    crash: 49,
  },
  // Cinematic: taiko and tom ostinatos under a backbeat.
  cinematic: {
    main: [
      { 35: 'X.....x.x.....x.', 41: '..x.x...x.x.x.x.', 38: '....X.......X...' },
      { 35: 'X..x..x.X..x..x.', 41: 'x.x.x.x.x.x.x.x.', 45: '..x...x...x...x.', 38: '....X.......X...' },
    ],
    perc: [
      { 41: 'x.....x.x.....x.', 35: 'x...............' },
      { 41: 'x.x.x.x.x.x.x.x.', 35: 'x.......x.......' },
    ],
    fill: 'taiko',
    crash: 49,
  },
  // Orchestral: bass drum and snare as an orchestra plays them, a roll into each section.
  orchestra: {
    main: [
      { 35: 'X.......x.......', 38: '........x.......' },
      { 35: 'X...x...X...x...', 38: '....x.......x.r.' },
    ],
    perc: [{ 35: 'x...............' }, { 35: 'x.......x.......', 38: '............r...' }],
    main3: [{ 35: 'X...........', 38: '....x...x...' }],
    perc3: [{ 35: 'x...........' }],
    fill: 'march',
    crash: 49,
  },
  // Ambient: soft kick, rim and shaker.
  ambient: {
    main: [
      { 36: 'x.......x.......', 37: '....x.......x...', 70: '..x...x...x...x.' },
      { 36: 'x.........x.....', 37: '....x.......x...', 42: '..x...x...x...x.', 70: 'x-x-x-x-x-x-x-x-' },
    ],
    perc: [{ 70: 'x-x-x-x-x-x-x-x-' }, { 37: '....x.......x...', 70: '..x...x...x...x.' }],
    fill: 'none',
    crash: 49,
  },
};
