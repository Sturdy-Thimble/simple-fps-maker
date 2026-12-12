/**
 * Types for the music generator. A small JSON "recipe" (saved in projects)
 * becomes a score of notes, and the score becomes a looping stereo track.
 */

export type MoodId = 'dread' | 'tense' | 'eerie' | 'sad' | 'calm' | 'heroic' | 'driving' | 'frantic' | 'mysterious' | 'triumphant';

export type GenreId =
  | 'horror'
  | 'industrial'
  | 'action'
  | 'military'
  | 'scifi'
  | 'retro'
  | 'fantasy'
  | 'survival'
  | 'menu'
  // MX (owner, 2026-12-12: new genres, each with its own character).
  | 'chiptune'
  | 'sixteen-bit'
  | 'boomer'
  | 'synthwave'
  | 'techno'
  | 'trance'
  | 'dnb'
  | 'metal'
  | 'thrash'
  | 'hiphop'
  | 'trap'
  | 'cinematic'
  | 'orchestral'
  | 'ambient';

export type ScaleId =
  | 'major'
  | 'minor'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'locrian'
  | 'harmonic-minor'
  | 'phrygian-dominant'
  | 'pentatonic-major'
  | 'pentatonic-minor'
  | 'whole-tone';

/** The parts of a track a recipe can switch off or give another instrument. */
export type PartRole = 'pad' | 'drone' | 'bass' | 'lead' | 'melody' | 'arp' | 'pulse' | 'drums' | 'perc' | 'fx';

/** The instruments, all made in code. */
export type InstrumentId =
  | 'pad-warm'
  | 'pad-dark'
  | 'pad-glass'
  | 'strings'
  | 'choir'
  | 'drone'
  | 'organ'
  | 'keys'
  | 'bell'
  | 'music-box'
  | 'harp'
  | 'lute'
  | 'flute'
  | 'brass'
  | 'lead-saw'
  | 'lead-square'
  | 'guitar'
  | 'guitar-lead'
  | 'bass-sub'
  | 'bass-synth'
  | 'bass-pulse'
  | 'bass-dist'
  | 'bass-pluck'
  | 'arp-pluck'
  | 'arp-square'
  | 'timpani'
  | 'kit-rock'
  | 'kit-electro'
  | 'kit-tracker'
  | 'kit-industrial'
  | 'kit-orchestral'
  | 'kit-horror'
  | 'kit-folk'
  | 'riser'
  | 'impact'
  | 'swell'
  | 'wind'
  | 'resonator'
  // MX: new instruments (synth.ts says how each is made).
  | 'supersaw'
  | 'pluck-trance'
  | 'bass-808'
  | 'bass-reese'
  | 'bass-acid'
  | 'bass-tri'
  | 'chip-pulse'
  | 'fm-epiano'
  | 'fm-bass'
  | 'arp-fm'
  | 'guitar-metal'
  | 'orch-hit'
  | 'horns'
  | 'vinyl'
  | 'kit-trap'
  | 'kit-break'
  | 'kit-chip'
  | 'kit-909'
  | 'kit-metal'
  | 'kit-80s';

/** Which adaptive layer to render. 'full' is the track as the recipe's intensity sets it. */
export type MusicLayer = 'full' | 'base' | 'tension' | 'combat';

/**
 * A recipe: everything needed to make a track. Small and JSON-safe, because it
 * is what gets saved in projects and exported games.
 */
export interface MusicRecipe {
  v: 1;
  name: string;
  /** Any whole number. The same seed always makes the same track. */
  seed: number;
  mood: MoodId;
  genre: GenreId;
  /** 0 (gentle) … 1 (all-out). Sets the speed, how busy it is, and which layer 'full' plays. */
  intensity: number;
  /** Beats per minute (40 … 220). Left out: chosen from the mood and genre. */
  tempo?: number;
  /** The key, e.g. 'D', 'F#', 'Bb'. Left out: chosen from the seed. */
  key?: string;
  scale?: ScaleId;
  /** Length in bars, 8 … 32 (rounded to a multiple of 4). */
  bars?: number;
  /** Swap a part's instrument, e.g. `{ lead: 'bell' }`. */
  instruments?: Partial<Record<PartRole, InstrumentId>>;
  /** Switch parts off (or back on), e.g. `{ drums: false }`. */
  layers?: Partial<Record<PartRole, boolean>>;
  /** 0 (straight) … 1 (heavy shuffle). */
  swing?: number;
  /** 0 (dry) … 1 (a cathedral). */
  reverb?: number;
  /**
   * VARY: 1: the seed also writes the form, chord progressions, chord speed, drum grooves, riffs, which instrument of
   * each family plays and the arrangement (variety.ts), so every new tune of a mood and genre is its own piece. Left
   * out: as before (tunes saved before it sound the same).
   */
  vary?: 1;
  /**
   * MX (owner, 2026-12-12): shaping the tune. Each is optional; left out, the tune is made exactly as before.
   * BLEND: a second genre mixed into the first (its drums, bass and signature parts join the first genre's harmony and tune).
   */
  blend?: GenreId;
  /** MELODY: 0 (a few plain notes, mostly steps) … 1 (busy, leaping, ornamented). */
  melody?: number;
  /** HARMONY: 0 (bare triads and power chords, slow changes) … 1 (sevenths, ninths, quick changes, longer progressions). */
  harmony?: number;
  /** RHYTHM: 0 (plain, steady beats, no fills) … 1 (busy grooves, ghost notes, fills every phrase). */
  rhythm?: number;
  /** SYNCOPATION: 0 (on the beat) … 1 (anticipated, off-beat notes and kicks). */
  syncopation?: number;
  /** SECTIONS: how many different sections the loop has, 1 (one idea) … 4 (A, B, C and D). */
  sections?: number;
  /** DRIVE: 0 (clean) … 1 (saturated, distorted, loud and dense). */
  drive?: number;
}

/** A finished stereo track (or stinger). */
export interface MusicTrack {
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
  seconds: number;
  bpm: number;
  bars: number;
  beatsPerBar: number;
}

/** One note (or drum hit) in a score. Times are in beats from the start of the loop. */
export interface NoteEvent {
  /** Start, in beats. */
  t: number;
  /** Length, in beats (how long the key is held). */
  d: number;
  /** MIDI pitch (60 = middle C). For drum kits, which drum (GM-style numbers). */
  p: number;
  /** Loudness 0 … 1. */
  v: number;
  /** Extra notes sounded with this one, in semitones (power chords). */
  x?: number[];
  /** Playing style: 1 = muted/short, 2 = bend/accent (instrument decides). */
  a?: number;
}

/** One instrument's line in a score. */
export interface ScorePart {
  id: string;
  role: PartRole;
  inst: InstrumentId;
  /** Present in [base, tension, combat]. */
  layers: [boolean, boolean, boolean];
  /** −1 (left) … 1 (right). */
  pan: number;
  /** How loud the part is while it plays, relative to the others (the renderer measures and sets it). */
  gain: number;
  /** How much goes to the reverb and the echo, 0 … 1. */
  rev: number;
  dly: number;
  notes: NoteEvent[];
}

/** The composed music, before it is turned into sound. */
export interface Score {
  bpm: number;
  beatsPerBar: number;
  bars: number;
  /** Pitch class of the key, 0 = C. */
  key: number;
  scale: ScaleId;
  /** Section letters, one per 4 bars, e.g. 'AABB'. */
  form: string;
  /** The chords, in order: start beat, length in beats, chord symbol. */
  chords: { t: number; d: number; symbol: string }[];
  parts: ScorePart[];
  reverb: { size: number; mix: number; damp: number; rt60: number };
  delay: { beats: number; feedback: number; mix: number } | null;
  /** Which layer 'full' plays: 0 base, 1 tension, 2 combat. */
  fullLevel: 0 | 1 | 2;
  /** MX: saturation on every part and the mix, 0 … 1 (the recipe's drive). Left out: clean, as before. */
  drive?: number;
}

export interface MusicChoice<T extends string> {
  id: T;
  name: string;
  description: string;
}
