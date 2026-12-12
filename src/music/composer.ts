/**
 * The composer: turns a recipe into a score (notes for each part).
 *
 * A track is built from 4-bar phrases labelled by section (e.g. AABB). Each
 * section gets a chord progression from the mood, and each melodic part gets
 * a short motif per section that it repeats, moves with the chords, varies
 * and ends with a cadence. Bass follows the chord roots, drums play the
 * genre's grooves with fills at phrase ends. Timing and loudness are nudged a
 * little by the seeded random numbers so it doesn't sound mechanical.
 */
import { Rng } from './rng';
import { DRUM_STYLES, GENRE_DEFS, MOOD_DEFS, type DrumStyleId, type GenreDef, type Groove, type MoodDef, type PartPlan } from './styles';
import { DRUM } from './synth';
import { chordPcs, nearestPc, parseChord, parseKey, scalePcs, scaleTonality, SCALES, voiceLead, type Chord } from './theory';
import type { MusicRecipe, NoteEvent, PartRole, ScaleId, Score, ScorePart } from './types';
import { arrange, familyInstrument, makeForm, makeRiff, makeSectionForm, mutateGroove, varyFork, walkProgression } from './variety';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const mod = (x: number, m: number) => ((x % m) + m) % m;

/** A recipe with every field filled in and in range. */
export function cleanRecipe(r: MusicRecipe): MusicRecipe {
  const mood = MOOD_DEFS[r.mood] ? r.mood : 'tense';
  const genre = GENRE_DEFS[r.genre] ? r.genre : 'horror';
  const out: MusicRecipe = {
    ...r,
    v: 1,
    name: typeof r.name === 'string' ? r.name : 'Untitled',
    seed: Math.floor(Math.abs(num(r.seed, 1))) % 4294967296,
    mood,
    genre,
    intensity: clamp(num(r.intensity, 0.5), 0, 1),
  };
  // VARY: 1 or nothing.
  if (out.vary !== 1) delete out.vary;
  // MX: the shaping settings are kept when they can be used (numbers in range, a blend that is another genre), else
  // dropped, so a recipe without them, or with nonsense in them, makes exactly the tune it made before.
  if (out.blend !== undefined && (!GENRE_DEFS[out.blend] || out.blend === genre)) delete out.blend;
  for (const k of SHAPE_KEYS) {
    const x = out[k];
    if (x === undefined) continue;
    if (typeof x === 'number' && Number.isFinite(x)) out[k] = clamp(x, 0, 1);
    else delete out[k];
  }
  if (out.sections !== undefined) {
    if (typeof out.sections === 'number' && Number.isFinite(out.sections)) out.sections = clamp(Math.round(out.sections), 1, 4);
    else delete out.sections;
  }
  return out;
}

/** MX: the 0 … 1 shaping settings. */
const SHAPE_KEYS = ['melody', 'harmony', 'rhythm', 'syncopation', 'drive'] as const;

/** MX: a fork for the shaping settings and new genres' own randomness (labels no older fork uses, so old tunes keep theirs). */
const mxFork = (root: Rng, label: string) => root.fork('mx:' + label);

interface Slot {
  t: number;
  d: number;
  chord: Chord;
  pcs: number[];
  /** Pitch class of the chord root. */
  root: number;
  letter: string;
}

interface Phrase {
  t: number;
  bar: number;
  letter: string;
  /** How many phrases with this letter came before. */
  occurrence: number;
  /** Is the next phrase a different section (or the loop end)? */
  sectionEnd: boolean;
  /** Is this the first phrase of its section? */
  sectionStart: boolean;
}

interface Ctx {
  bpm: number;
  bpb: number;
  bars: number;
  total: number;
  key: number;
  scale: ScaleId;
  pcs: number[];
  mood: MoodDef;
  genre: GenreDef;
  intensity: number;
  swing: number;
  slots: Slot[];
  phrases: Phrase[];
  /** Seconds per beat. */
  spb: number;
  seed: number;
  /** VARY: the variety forks' root (variety.ts), or null: as before. */
  vary: Rng | null;
  /** MX: the recipe's shaping settings (each left out: as before), and the root for their forks. */
  shape: { melody?: number; harmony?: number; rhythm?: number; syncopation?: number };
  root: Rng;
  /** MX: kick drum times (beats) of the last main drum part composed, for a bass that locks to the kick (808). */
  kicks: number[] | null;
  /** The form's section letters, in order of first appearance. */
  letters: string[];
}

const FORMS: Record<number, string> = { 2: 'AB', 3: 'AAB', 4: 'AABB', 5: 'AABBC', 6: 'AABBCC', 7: 'AABBCCB', 8: 'AABBCCAB' };

/** Compose a recipe into a score. */
export function compose(recipe: MusicRecipe): Score {
  const r = cleanRecipe(recipe);
  const root = new Rng(r.seed);
  const mood = MOOD_DEFS[r.mood];
  const genre = GENRE_DEFS[r.genre];
  // MX: a second genre blended in (its drums, bass and signature parts); left out, as before.
  const blend = r.blend ? GENRE_DEFS[r.blend] : null;
  const [tempoLo, tempoHi] = blend ? [(2 * genre.tempo[0] + blend.tempo[0]) / 3, (2 * genre.tempo[1] + blend.tempo[1]) / 3] : genre.tempo;
  const energy = clamp(0.5 * mood.energy + 0.5 * r.intensity, 0, 1);
  // VARY: the seed writes more than the melodies (variety.ts); without it, exactly as before.
  const vary = r.vary === 1;

  const tr = root.fork('tempo');
  const bpm =
    r.tempo !== undefined
      ? Math.round(clamp(num(r.tempo, 100), 40, 220))
      : Math.round(tempoLo + (tempoHi - tempoLo) * clamp(energy + (vary ? varyFork(root, 'tempo').range(-0.3, 0.3) : tr.range(-0.12, 0.12)), 0, 1));
  const bpb = root.fork('meter').chance(genre.waltz * (1 - mood.energy)) ? 3 : 4;
  const bars = clamp(Math.round(num(r.bars, genre.bars) / 4) * 4, 8, 32);
  const key = parseKey(r.key) ?? parseKey(root.fork('key').pick(genre.keys)) ?? 0;
  const scale: ScaleId =
    r.scale && SCALES[r.scale]
      ? r.scale
      : (() => {
          const both = mood.scales.filter((s) => genre.scales.includes(s));
          const list = both.length ? both : mood.scales;
          // Earlier scales in the mood's list fit it best (VARY: any of them as often).
          if (vary) return varyFork(root, 'scale').pick(list);
          return root.fork('scale').weighted(
            list,
            list.map((_, i) => 1 / (i + 1)),
          );
        })();
  const tonality = scaleTonality(scale);

  // Form: one letter per 4-bar phrase.
  // (MX: a set number of sections writes its own form.)
  const form =
    r.sections !== undefined
      ? makeSectionForm(mxFork(root, 'form'), bars / 4, r.sections)
      : vary
        ? makeForm(varyFork(root, 'form'), bars / 4)
        : (FORMS[bars / 4] ?? 'AABB');
  const letters = [...new Set(form)];
  const progPool = mood.prog[tonality].length ? mood.prog[tonality] : mood.prog[tonality === 'major' ? 'minor' : 'major'];
  const pr = root.fork('progressions');
  const order = [...progPool.keys()];
  // Shuffle the progression list (seeded) and give each section its own.
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(pr.next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const progs: Record<string, string[]> = {};
  // VARY: most sections walk a new progression from the mood's own chord moves.
  const vp = vary ? varyFork(root, 'progressions') : null;
  letters.forEach((l, i) => (progs[l] = vp && vp.chance(0.7) ? walkProgression(progPool, vp) : progPool[order[i % order.length]]));
  // MX: richer harmony walks longer progressions (5 to 8 chords) through the mood's chord moves.
  if (r.harmony !== undefined && r.harmony >= 0.5) {
    const hp = mxFork(root, 'progressions');
    for (const l of letters) progs[l] = walkProgression(progPool, hp, 4 + Math.round((r.harmony - 0.5) * 8));
  }

  // Harmonic rhythm: bars per chord.
  let hr = genre.hr;
  if (vary && varyFork(root, 'hr').chance(0.35)) hr = hr >= 2 ? 1 : 2;
  // MX: richer harmony changes chord every bar, plainer harmony every two.
  if (r.harmony !== undefined) hr = r.harmony >= 0.66 ? 1 : r.harmony <= 0.25 ? 2 : hr;
  if (bpm >= 150 && hr < 2) hr = 2;
  if (bpm < 75 && hr > 1 && root.fork('hr').chance(0.5)) hr = 1;
  if (r.mood === 'frantic' && hr > 1) hr = 1;

  const slots: Slot[] = [];
  const phrases: Phrase[] = [];
  const seen: Record<string, number> = {};
  const counter: Record<string, number> = {};
  for (let p = 0; p < form.length; p++) {
    const letter = form[p];
    const occurrence = seen[letter] ?? 0;
    seen[letter] = occurrence + 1;
    const next = form[(p + 1) % form.length];
    const prev = form[(p - 1 + form.length) % form.length];
    phrases.push({
      t: p * 4 * bpb,
      bar: p * 4,
      letter,
      occurrence,
      sectionEnd: next !== letter || p === form.length - 1,
      sectionStart: prev !== letter || p === 0,
    });
    const prog = progs[letter];
    for (let b = 0; b < 4; b += hr) {
      const k = counter[letter] ?? 0;
      counter[letter] = k + 1;
      const chord = parseChord(prog[k % prog.length]);
      slots.push({ t: (p * 4 + b) * bpb, d: hr * bpb, chord, pcs: chordPcs(chord, key), root: (key + chord.root) % 12, letter });
    }
    // Restart the progression at each new section.
    if (next !== letter) counter[letter] = 0;
  }
  // Lead back to the top: the last chord becomes the turnaround (half of it, when chords are long).
  const last = slots[slots.length - 1];
  if (last.chord.root === 0) {
    const turn = parseChord(mood.turn[tonality]);
    const slot = { ...last, chord: turn, pcs: chordPcs(turn, key), root: (key + turn.root) % 12 };
    if (last.d >= 2 * bpb) {
      last.d /= 2;
      slots.push({ ...slot, t: last.t + last.d, d: last.d });
    } else slots[slots.length - 1] = slot;
  }

  // MX: harmony 0 … 1: bare triads or power chords … sevenths, ninths and elevenths.
  if (r.harmony !== undefined) extendChords(slots, key, scale, r.harmony, mood, mxFork(root, 'harmony'));

  const total = bars * bpb;
  const c: Ctx = {
    bpm,
    bpb,
    bars,
    total,
    key,
    scale,
    pcs: scalePcs(scale, key),
    mood,
    genre,
    intensity: r.intensity,
    swing: clamp(num(r.swing, genre.swing), 0, 1),
    slots,
    phrases,
    spb: 60 / bpm,
    seed: r.seed,
    vary: vary ? varyFork(root, 'parts') : null,
    shape: { melody: r.melody, harmony: r.harmony, rhythm: r.rhythm, syncopation: r.syncopation },
    root,
    kicks: null,
    letters,
  };
  if (vary) {
    // VARY: the same mood, its melodies a little busier or sparser, higher or lower, its chord colours more or less often.
    const vm = varyFork(root, 'mood');
    c.mood = {
      ...mood,
      density: mood.density * vm.range(0.75, 1.3),
      register: mood.register + vm.int(-3, 3),
      colorProb: clamp(mood.colorProb * vm.range(0.6, 1.5), 0, 1),
    };
    if (r.swing === undefined && genre.swing > 0) c.swing = clamp(genre.swing + varyFork(root, 'swing').range(-0.12, 0.15), 0, 1);
  }

  const parts: ScorePart[] = [];
  for (const plan of blend ? blendPlans(genre, blend) : genre.parts) {
    const role = plan.role as PartRole;
    if (r.layers && r.layers[role] === false) continue;
    const inst = r.instruments?.[role] ?? (vary ? familyInstrument(plan.inst, varyFork(root, 'inst:' + plan.id)) : plan.inst);
    const rng = root.fork('part:' + plan.id);
    const notes = generate(c, plan, rng, root.fork('pattern:' + plan.gen + ':' + String(plan.opt?.mode ?? '')));
    // MX: syncopation pushes notes ahead of the beat; a later 808 follows this kick.
    if (r.syncopation !== undefined) syncopate(c, plan, notes, mxFork(root, 'sync:' + plan.id), r.syncopation);
    if (plan.gen === 'drums' && plan.opt?.kind === 'main') c.kicks = notes.filter((n) => n.p === DRUM.kick || n.p === DRUM.boom).map((n) => n.t);
    finish(c, plan, notes, rng);
    const layers: [boolean, boolean, boolean] = [plan.layers.includes('b'), plan.layers.includes('t'), plan.layers.includes('c')];
    parts.push({ id: plan.id, role, inst, layers, pan: plan.pan, gain: plan.gain, rev: plan.rev, dly: plan.dly, notes });
  }
  // VARY: the arrangement (a breakdown, a hook that comes in late).
  if (vary) arrange(parts, phrases, 4 * bpb, varyFork(root, 'arrange'));
  // MX: dance genres drop the kick and bass for the phrase before the loop comes round (a breakdown, then the drop).
  if (genre.arrangement === 'drop') dropArrange(parts, phrases, 4 * bpb);

  const rv = r.reverb;
  const reverb =
    rv === undefined
      ? { size: genre.reverb.size, mix: genre.reverb.mix, damp: genre.reverb.damp, rt60: genre.reverb.rt60 }
      : { size: clamp(rv, 0, 1), mix: 0.08 + 0.55 * clamp(rv, 0, 1), damp: genre.reverb.damp, rt60: 0.7 + 5 * clamp(rv, 0, 1) };
  return {
    bpm,
    beatsPerBar: bpb,
    bars,
    key,
    scale,
    form,
    chords: slots.map((s) => ({ t: s.t, d: s.d, symbol: s.chord.symbol })),
    parts,
    reverb,
    delay: genre.delay ? { beats: genre.delay.beats, feedback: genre.delay.fb, mix: genre.delay.mix } : null,
    fullLevel: r.intensity < 0.34 ? 0 : r.intensity < 0.67 ? 1 : 2,
    ...(r.drive !== undefined ? { drive: r.drive } : {}),
  };
}

// ---------------------------------------------------------------------------
// MX: blends, harmony, syncopation and the dance-music breakdown

const RHYTHM_ROLES: readonly PartRole[] = ['drums', 'perc', 'bass'];

/**
 * A blend: the first genre keeps its harmony and tune (pads, drones, melodies, arpeggios, effects); the second brings
 * its rhythm section (drums, percussion, bass) and its signature parts (metal's guitars, trance's plucks…).
 */
export function blendPlans(first: GenreDef, second: GenreDef): PartPlan[] {
  const sig = new Set(second.signature ?? []);
  const keep = first.parts.filter((p) => !RHYTHM_ROLES.includes(p.role));
  const add = second.parts
    .filter((p) => RHYTHM_ROLES.includes(p.role) || sig.has(p.id))
    .map((p) => ({ ...p, id: 'x-' + p.id, gain: RHYTHM_ROLES.includes(p.role) ? p.gain : p.gain * 0.85 }));
  return [...keep, ...add];
}

/**
 * Harmony 0 … 1. Below 0.25 the chords are bare triads (a power chord below 0.1); above it they gain a seventh, then a
 * ninth, then an eleventh, each a note of the scale where one fits (a diatonic seventh), more often the higher it is.
 */
function extendChords(slots: Slot[], key: number, scale: ScaleId, h: number, mood: MoodDef, rng: Rng): void {
  const inScale = scalePcs(scale, key);
  const has = (pc: number) => inScale.includes(mod(pc, 12));
  for (const s of slots) {
    const ch = s.chord;
    const base = ch.symbol.replace(/(maj7|add9|b9|7)+$/, '');
    let tones: number[];
    let symbol: string;
    if (h < 0.25) {
      tones = h < 0.1 ? [0, 7] : ch.tones.slice(0, 3);
      symbol = h < 0.1 ? base.replace(/[°o+]$/, '') + '5' : base;
    } else {
      tones = ch.tones.slice(0, 3);
      symbol = base;
      const root = key + ch.root;
      const dim = tones[1] === 3 && tones[2] === 6;
      if (rng.chance(clamp((h - 0.3) / 0.35, 0, 1))) {
        const sev = dim ? (has(root + 10) ? 10 : 9) : has(root + 11) && !has(root + 10) ? 11 : 10;
        tones.push(sev);
        symbol += sev === 11 ? 'maj7' : '7';
        if (rng.chance(clamp((h - 0.55) / 0.3, 0, 1))) {
          const ninth = has(root + 2) ? 14 : mood.dissonance > 0.6 ? 13 : 0;
          if (ninth) {
            tones.push(ninth);
            symbol += ninth === 13 ? '(b9)' : '(9)';
          }
          if (rng.chance(clamp((h - 0.8) / 0.2, 0, 1) * 0.6)) {
            const eleventh = tones[1] === 3 && has(root + 5) ? 17 : has(root + 6) ? 18 : 0;
            if (eleventh) {
              tones.push(eleventh);
              symbol += eleventh === 18 ? '(#11)' : '(11)';
            }
          }
        }
      }
    }
    s.chord = { symbol, root: ch.root, tones };
    s.pcs = chordPcs(s.chord, key);
  }
}

/**
 * Syncopation 0 … 1: tune, bass and chord notes on a beat (not a bar's first) are pushed ahead of it by a sixteenth or
 * an eighth (anticipations, tied over); the kick gains off-beat hits and some of its on-beat hits move to the off-beat.
 */
function syncopate(c: Ctx, plan: PartPlan, notes: NoteEvent[], rng: Rng, s: number): void {
  const onBeat = (t: number) => Math.abs(t - Math.round(t)) < 1e-6;
  if (plan.gen === 'melody' || plan.gen === 'bass' || plan.gen === 'stab') {
    const p = s * (plan.gen === 'bass' ? 0.6 : 0.75);
    // (The notes of one chord move together.)
    const moved = new Map<number, number>();
    for (const n of notes) {
      if (!onBeat(n.t) || mod(n.t, c.bpb) < 1e-6) continue;
      let shift = moved.get(n.t);
      if (shift === undefined) moved.set(n.t, (shift = rng.chance(p) ? (rng.chance(0.55) ? 0.5 : 0.25) : 0));
      n.t -= shift;
      n.d += shift;
    }
  } else if (plan.gen === 'drums' && plan.opt?.kind === 'main') {
    const kick = notes.find((n) => n.p === DRUM.kick || n.p === DRUM.boom)?.p;
    if (kick === undefined) return;
    for (const n of notes) {
      if (n.p !== kick || !onBeat(n.t) || mod(n.t, c.bpb) < 1e-6 || !rng.chance(s * 0.5)) continue;
      n.t -= rng.chance(0.5) ? 0.5 : 0.25;
    }
    for (let bar = 0; bar < c.bars; bar++) {
      const hits = Math.round(s * 2 + rng.range(-0.4, 0.4));
      for (let k = 0; k < hits; k++) {
        const pos = rng.pick(c.bpb === 3 ? [0.75, 1.5, 2.75] : [0.75, 1.5, 1.75, 2.5, 3.25, 3.75]);
        notes.push({ t: bar * c.bpb + pos, d: 0.25, p: kick, v: 0.7 });
      }
    }
  }
}

/** The breakdown: the phrase before the loop comes round plays without its kick and bass. */
function dropArrange(parts: ScorePart[], phrases: readonly Phrase[], beatsPerPhrase: number): void {
  if (phrases.length < 4) return;
  const from = phrases[phrases.length - 2].t;
  const inside = (t: number) => t >= from - 0.1 && t < from + beatsPerPhrase - 0.1;
  for (const p of parts) {
    if (p.role === 'bass') p.notes = p.notes.filter((n) => !inside(n.t));
    else if (p.role === 'drums') p.notes = p.notes.filter((n) => !(inside(n.t) && (n.p === DRUM.kick || n.p === DRUM.boom)));
  }
}

// ---------------------------------------------------------------------------
// Helpers

function slotAt(c: Ctx, t: number): Slot {
  const tt = mod(t, c.total);
  for (let i = c.slots.length - 1; i >= 0; i--) if (c.slots[i].t <= tt + 1e-6) return c.slots[i];
  return c.slots[0];
}

function phraseAt(c: Ctx, bar: number): Phrase {
  return c.phrases[Math.min(c.phrases.length - 1, Math.floor(bar / 4))];
}

/** Notes allowed over a chord: the scale, minus notes a half-step above a chord note, plus the chord notes. */
function allowed(c: Ctx, s: Slot): number[] {
  const out = c.pcs.filter((pc) => s.pcs.includes(pc) || !s.pcs.some((ct) => mod(pc - ct, 12) === 1));
  for (const ct of s.pcs) if (!out.includes(ct)) out.push(ct);
  return out;
}

/** The chord-tone MIDI note nearest `m`, preferring direction `dir` on ties. */
function nearestChordTone(pcs: number[], m: number, dir = 0): number {
  let best = m;
  let bestD = Infinity;
  for (const pc of pcs) {
    for (const cand of [nearestPc(pc, m), nearestPc(pc, m) + 12, nearestPc(pc, m) - 12]) {
      const d = Math.abs(cand - m) + (dir !== 0 && Math.sign(cand - m) === -dir ? 0.1 : 0);
      if (d < bestD) {
        bestD = d;
        best = cand;
      }
    }
  }
  return best;
}

/** The next note above (dir 1) or below (dir -1) `from` whose pitch class is in `pcs`. */
function stepBeyond(pcs: number[], from: number, dir: number): number {
  for (let k = 1; k <= 12; k++) {
    const m = from + dir * k;
    if (pcs.includes(mod(m, 12))) return m;
  }
  return from;
}

function snapAllowed(pcsAllowed: number[], m: number): number {
  if (pcsAllowed.includes(mod(Math.round(m), 12))) return Math.round(m);
  for (let k = 1; k < 6; k++) {
    if (pcsAllowed.includes(mod(Math.round(m) + k, 12))) return Math.round(m) + k;
    if (pcsAllowed.includes(mod(Math.round(m) - k, 12))) return Math.round(m) - k;
  }
  return Math.round(m);
}

function fitRange(m: number, lo: number, hi: number): number {
  while (m > hi) m -= 12;
  while (m < lo) m += 12;
  return m;
}

/** Root note of a slot in a register, near `centre`. */
function rootIn(s: Slot, lo: number, hi: number, centre = (lo + hi) / 2): number {
  return fitRange(nearestPc(s.root, centre), lo, hi);
}

/** How strong a position in the bar is (1 downbeat … 0.25 sixteenths). */
function metric(pos: number, bpb: number): number {
  const frac = mod(pos, 1);
  const beat = Math.floor(mod(pos, bpb));
  if (frac < 1e-6) return beat === 0 ? 1 : bpb === 4 && beat === 2 ? 0.85 : 0.7;
  if (Math.abs(frac - 0.5) < 1e-6) return 0.45;
  return 0.25;
}

// ---------------------------------------------------------------------------
// Generators

function generate(c: Ctx, plan: PartPlan, rng: Rng, pattern: Rng): NoteEvent[] {
  const o = plan.opt ?? {};
  switch (plan.gen) {
    case 'pad':
      return genPad(c, o, rng);
    case 'drone':
      return genDrone(c, o);
    case 'bass':
      return genBass(c, o, rng);
    case 'melody':
      return genMelody(c, o, rng, c.shape.melody !== undefined ? mxFork(c.root, 'melody:' + plan.id) : null);
    case 'arp':
      return genArp(c, o, rng);
    case 'pulse':
      return genPulse(c, o);
    case 'guitar':
      return genGuitar(c, o, pattern);
    case 'drums':
      return genDrums(c, o, pattern);
    case 'timpani':
      return genTimpani(c);
    case 'fx':
      return genFx(c, o, rng);
    case 'stab':
      return genStab(c, o, rng);
  }
}

type Opt = NonNullable<PartPlan['opt']>;

function genPad(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const lo = num(o.lo, 50);
  const hi = num(o.hi, 72);
  // (MX: rich harmony gets one more voice, so its sevenths and ninths are heard.)
  const voices = num(o.voices, 4) + (c.shape.harmony !== undefined && c.shape.harmony > 0.6 ? 1 : 0);
  const out: NoteEvent[] = [];
  let prev: number[] | null = null;
  let held: NoteEvent[] = [];
  for (const s of c.slots) {
    const pcs = [...s.pcs];
    if (c.mood.color.length && rng.chance(c.mood.colorProb) && pcs.length < voices) pcs.push((s.root + rng.pick(c.mood.color)) % 12);
    const v = voiceLead(pcs, prev, voices, lo, hi);
    const same = prev && held.length && v.length === prev.length && v.every((m, i) => m === prev![i]);
    if (same) {
      for (const n of held) n.d += s.d;
    } else {
      held = v.map((m) => ({ t: s.t, d: s.d, p: m, v: 0.6 + rng.range(-0.05, 0.05) }));
      out.push(...held);
    }
    prev = v;
  }
  return out;
}

function genDrone(c: Ctx, o: Opt): NoteEvent[] {
  const out: NoteEvent[] = [];
  const base = fitRange(c.key + 36, 33, 45);
  const barB = 4 * c.bpb;
  // One long note per section, on the key note (or the section's first chord root).
  let start = 0;
  let pitch = base;
  const flush = (end: number) => {
    out.push({ t: start - 0.5, d: end - start + 1, p: pitch, v: 0.7 });
    if (o.fifth) out.push({ t: start - 0.5, d: end - start + 1, p: pitch + 7, v: 0.45 });
  };
  for (const ph of c.phrases) {
    const s = slotAt(c, ph.t);
    const want = ph.letter === 'A' ? base : fitRange(nearestPc(s.root, base), 33, 45);
    if (ph.t === 0) {
      pitch = want;
      continue;
    }
    if (want !== pitch) {
      flush(ph.t);
      start = ph.t;
      pitch = want;
    }
  }
  flush(c.total);
  // Horror: a second, clashing voice (a half-step or a tritone up) in the later sections.
  if (o.dissonant && c.mood.dissonance > 0.3) {
    for (const ph of c.phrases) {
      if (ph.letter === 'A') continue;
      out.push({ t: ph.t, d: barB, p: base + (c.mood.dissonance > 0.6 ? 13 : 6), v: 0.35 });
    }
  }
  return out;
}

function genBass(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const style = String(o.style ?? 'roots');
  const lo = 28;
  const hi = 45;
  const out: NoteEvent[] = [];
  const synco = rng.pick(['x..x..x...x..x..', 'x.x..x.x..x.x...', 'x..x.x..x..x.x..', 'x...x.xx..x.x...']);
  // (MX styles: one acid line and one re-hit pattern per section.)
  const acid: Record<string, AcidStep[]> = {};
  const reese: Record<string, string> = {};
  for (let si = 0; si < c.slots.length; si++) {
    const s = c.slots[si];
    const next = c.slots[(si + 1) % c.slots.length];
    const r0 = rootIn(s, lo, hi, 36);
    const fifth = r0 + 7 <= hi + 2 ? r0 + 7 : r0 - 5;
    const nextRoot = rootIn(next, lo, hi, 36);
    const end = s.t + s.d;
    const push = (t: number, d: number, p: number, v: number, a?: number) => {
      if (t < end - 1e-6) out.push({ t, d: Math.min(d, end - t), p, v, a });
    };
    if (style === 'roots') {
      push(s.t, s.d * 0.98, r0, 0.8);
    } else if (style === 'pulse8' || style === 'octave') {
      for (let t = s.t; t < end - 1e-6; t += 0.5) {
        const onBeat = mod(t, 1) < 1e-6;
        let p = r0;
        if (style === 'octave' && !onBeat) p = r0 + 12;
        else if (style === 'pulse8' && c.intensity > 0.6 && !onBeat && rng.chance(0.15)) p = r0 + 12;
        push(t, 0.45, p, onBeat ? 0.9 : 0.7);
      }
    } else if (style === 'march') {
      for (let t = s.t; t < end - 1e-6; t += 1) {
        const beat = Math.round(mod(t, c.bpb));
        if (c.bpb === 3) push(t, 0.8, beat === 0 ? r0 : fifth, beat === 0 ? 0.9 : 0.6);
        else if (beat === 0 || beat === 2) push(t, 1.6, beat === 0 ? r0 : fifth, beat === 0 ? 0.9 : 0.75);
      }
    } else if (style === 'synco') {
      for (let bar = s.t; bar < end - 1e-6; bar += c.bpb) {
        for (let k = 0; k < c.bpb * 4; k++) {
          if (synco[k % 16] !== 'x') continue;
          const t = bar + k * 0.25;
          let p = r0;
          if (k > 8 && rng.chance(0.2)) p = rng.chance(0.5) ? r0 + 12 : fifth;
          push(t, 0.4, p, k % 4 === 0 ? 0.9 : 0.7);
        }
      }
    } else if (style === 'acid') {
      // MX: an acid line: sixteenths, some tied, accents (a = 2), jumps to the octave and the chord's other notes.
      const line = (acid[s.letter] ??= acidLine(rng));
      for (let bar = s.t; bar < end - 1e-6; bar += c.bpb)
        for (let k = 0; k < c.bpb * 4; k++) {
          const step = line[k % 16];
          if (!step) continue;
          const p = step.up ? r0 + 12 : step.alt ? fitRange(nearestPc(s.pcs[step.alt % s.pcs.length], r0 + 5), r0, r0 + 12) : r0;
          push(bar + k * 0.25, step.tie ? 0.48 : 0.2, p, step.acc ? 0.95 : 0.7, step.acc ? 2 : undefined);
        }
    } else if (style === '808') {
      // MX: the 808 plays with the kick and rings until the next hit; now and then it slides up an octave (a = 2).
      const lo808 = fitRange(nearestPc(s.root, 33), 28, 40);
      const hits = (c.kicks && c.kicks.length ? c.kicks : [0, 1.75, 2.5].flatMap((x) => Array.from({ length: c.bars }, (_, b) => b * c.bpb + x)))
        .filter((t) => t >= s.t - 1e-6 && t < end - 1e-6)
        .sort((a, b) => a - b);
      if (!hits.length || hits[0] > s.t + 1e-6) hits.unshift(s.t);
      hits.forEach((t, i) => {
        const next = i + 1 < hits.length ? hits[i + 1] : end;
        const slide = i > 0 && rng.chance(0.18);
        push(t, Math.max(0.25, next - t - 0.05), slide ? lo808 + 12 : lo808, i === 0 ? 0.95 : 0.8, slide ? 2 : undefined);
      });
    } else if (style === 'reese') {
      // MX: long, growling notes with a syncopated re-hit (drum and bass).
      const pat = (reese[s.letter] ??= rng.pick(['x.....x.........', 'x.........x.....', 'x.......x.x.....', 'x.....x...x.....']));
      for (let bar = s.t; bar < end - 1e-6; bar += c.bpb) {
        const on = [...pat].map((ch, k) => (ch === 'x' ? k * 0.25 : -1)).filter((x) => x >= 0 && x < c.bpb);
        on.forEach((o, i) => push(bar + o, (i + 1 < on.length ? on[i + 1] : c.bpb) - o - 0.05, i > 0 && rng.chance(0.25) ? r0 + 12 : r0, i === 0 ? 0.9 : 0.75));
      }
    } else if (style === 'walk') {
      // MX: a walking hip-hop bass: the root, then the fifth, the seventh or the octave on the off-beats, swung.
      for (let bar = s.t; bar < end - 1e-6; bar += c.bpb) {
        push(bar, 1.4, r0, 0.9);
        for (const o of c.bpb === 3 ? [1.5, 2.5] : [1.5, 2.5, 3, 3.5]) {
          if (!rng.chance(o === 1.5 ? 0.8 : 0.5)) continue;
          const p = rng.pick([fifth, r0 + 12, r0 + (c.pcs.includes(mod(s.root + 10, 12)) ? 10 : 7), r0]);
          push(bar + o, 0.45, p, 0.7);
        }
      }
    } else if (style === 'gallop') {
      // MX: metal gallops: an eighth and two sixteenths on every beat, with the guitars.
      for (let t = s.t; t < end - 1e-6; t += 1) {
        push(t, 0.45, r0, 0.9);
        push(t + 0.5, 0.2, r0, 0.7);
        push(t + 0.75, 0.2, r0, 0.75);
      }
    }
    // A walking note into the next chord.
    if (style !== 'roots' && style !== '808' && style !== 'walk' && nextRoot !== r0 && rng.chance(0.5)) {
      const t = end - 0.5;
      const approach = nextRoot + (nextRoot > r0 ? -1 : 1) * (rng.chance(0.5) ? 1 : 2);
      for (let i = out.length - 1; i >= 0 && out[i].t >= t - 1e-6; i--) out.splice(i, 1);
      push(t, 0.45, approach, 0.75);
    }
  }
  return out;
}

/** MX: one sixteenth of an acid line (null: a rest). */
type AcidStep = { up: boolean; alt: number; tie: boolean; acc: boolean } | null;

function acidLine(rng: Rng): AcidStep[] {
  return Array.from({ length: 16 }, (_, k) =>
    k === 0 || rng.chance(k % 4 === 0 ? 0.8 : 0.55)
      ? { up: rng.chance(0.2), alt: rng.chance(0.2) ? rng.int(1, 3) : 0, tie: rng.chance(0.25), acc: rng.chance(0.28) }
      : null,
  );
}

interface Motif {
  rhythm: { o: number; d: number }[];
  steps: number[];
}

function makeRhythm(rng: Rng, beats: number, grid: number, density: number, legato: number, bpb: number): { o: number; d: number }[] {
  const steps = Math.round(beats / grid);
  const onsets: number[] = [];
  for (let k = 0; k < steps; k++) {
    const pos = k * grid;
    const p = k === 0 ? 0.9 : clamp(density * metric(pos, bpb) * 1.3, 0, 0.95);
    if (rng.chance(p)) onsets.push(pos);
  }
  if (onsets.length === 0) onsets.push(0);
  return onsets.map((o, i) => {
    const next = i + 1 < onsets.length ? onsets[i + 1] : beats;
    return { o, d: Math.max(grid * 0.5, (next - o) * legato) };
  });
}

function makeMotif(rng: Rng, beats: number, grid: number, density: number, legato: number, bpb: number, m?: number): Motif {
  const rhythm = makeRhythm(rng, beats, grid, density, legato, bpb);
  const shape = rng.pick(['arch', 'rise', 'fall', 'wave']);
  const steps: number[] = [0];
  let prev = 0;
  for (let i = 1; i < rhythm.length; i++) {
    let dir = shape === 'rise' ? 1 : shape === 'fall' ? -1 : shape === 'arch' ? (i < rhythm.length / 2 ? 1 : -1) : i % 2 ? 1 : -1;
    if (rng.chance(0.3)) dir = -dir;
    // (MX melody complexity: plain tunes repeat and step; complex ones leap, up to a sixth.)
    let size =
      m === undefined
        ? rng.weighted([0, 1, 2, 3, 4], [0.1, 0.5, 0.25, 0.1, 0.05])
        : rng.weighted([0, 1, 2, 3, 4, 5], [0.03 + 0.3 * (1 - m), 0.6 - 0.3 * m, 0.2 + 0.05 * m, 0.04 + 0.22 * m, 0.02 + 0.18 * m, 0.14 * m]);
    // After a leap, step back the other way.
    if (Math.abs(prev) >= 3) {
      dir = -Math.sign(prev);
      size = 1;
    }
    prev = size * dir;
    steps.push(prev);
  }
  return { rhythm, steps };
}

/**
 * A melody: per section, a motif of 1 or 2 bars. Each 4-bar phrase states it,
 * repeats it moved to the new chord, varies it, then ends on a long note
 * (a chord tone; the home note at the end of a section).
 */
function genMelody(c: Ctx, o: Opt, rng: Rng, mx: Rng | null): NoteEvent[] {
  const lo = num(o.lo, 60) + c.mood.register;
  const hi = num(o.hi, 84) + c.mood.register;
  const sparse = !!o.sparse;
  let density = clamp(num(o.density, 0.5) * c.mood.density + (sparse ? 0 : 0.2 * (c.intensity - 0.5)), 0.1, 0.95);
  let grid = sparse ? 1 : c.bpm > 150 ? 0.5 : rng.chance(0.25 + 0.3 * c.intensity) ? 0.25 : 0.5;
  // MX melody complexity: 0 a few long notes on the beat … 1 busy sixteenths.
  const mc = c.shape.melody;
  if (mc !== undefined) {
    density = clamp(density * (0.4 + 1.2 * mc), 0.06, 0.97);
    if (mc >= 0.7) grid = c.bpm > 150 || sparse ? 0.5 : 0.25;
    else if (mc <= 0.3) grid = mc <= 0.12 ? 1 : Math.max(grid, 0.5);
  }
  const legato = num(o.legato, sparse ? 1 : rng.range(0.7, 0.95));
  const detune = num(o.detune, 0) * c.mood.dissonance;
  const bends = !!o.bends;
  const bpb = c.bpb;
  const motifs: Record<string, Motif & { bars: number }> = {};
  const out: NoteEvent[] = [];
  let last = Math.round((lo + hi) / 2);

  const place = (t: number, d: number, m: number, v: number, strong: boolean, dir: number) => {
    const s = slotAt(c, t);
    const ok = allowed(c, s);
    let p = strong ? nearestChordTone(s.pcs, m, dir) : snapAllowed(ok, m);
    // A moving line shouldn't stall on the note it just played: go on to the next note that fits.
    if (dir !== 0 && p === last) p = stepBeyond(strong ? s.pcs : ok, last, dir);
    p = fitRange(p, lo, hi);
    const ev: NoteEvent = { t, d, p, v };
    if (detune) ev.p += rng.range(-detune, detune);
    if (bends && d >= 1 && rng.chance(0.35)) ev.a = 2;
    out.push(ev);
    last = p;
  };

  for (const ph of c.phrases) {
    let m = motifs[ph.letter];
    if (!m) {
      const bars = sparse ? 2 : rng.chance(0.5) ? 1 : 2;
      const mm = makeMotif(rng, bars * bpb, grid, density, legato, bpb, mc);
      m = motifs[ph.letter] = { ...mm, bars };
    }
    const second = ph.occurrence % 2 === 1;
    const lift = ph.occurrence >= 2 && hi - last > 7 ? 12 : 0;
    // Statements: bar offsets and how each is varied.
    const plan: { at: number; kind: 'orig' | 'seq' | 'var' | 'cad' }[] =
      m.bars === 1
        ? [
            { at: 0, kind: 'orig' },
            { at: 1, kind: 'seq' },
            { at: 2, kind: 'var' },
            { at: 3, kind: 'cad' },
          ]
        : [
            { at: 0, kind: 'orig' },
            { at: 2, kind: 'cad' },
          ];
    for (const st of plan) {
      const t0 = ph.t + st.at * bpb;
      const s = slotAt(c, t0);
      // Start on a chord tone near where the tune is now (a little higher for a sequence).
      let start = nearestChordTone(s.pcs, last + (st.kind === 'seq' ? 2 : 0), 0);
      if (st.kind === 'orig' && ph.occurrence === 0 && ph.t === 0) start = nearestChordTone(s.pcs, Math.round((lo * 2 + hi) / 3), 0);
      start = fitRange(start + (st.kind === 'orig' ? lift : 0), lo, hi);
      if (st.kind === 'cad') {
        // Cadence: the first notes of the motif, then a long note on a chord tone.
        const span = m.bars === 1 ? bpb : 2 * bpb;
        const take = m.rhythm.filter((r) => r.o < span * 0.5);
        let deg = start;
        for (let i = 0; i < take.length; i++) {
          deg = stepScale(c, deg, m.steps[i] ?? 0);
          place(t0 + take[i].o, take[i].d, deg, 0.7, metric(take[i].o, bpb) >= 0.7, Math.sign(m.steps[i] ?? 0));
        }
        const tEnd = t0 + span * 0.5;
        const sEnd = slotAt(c, tEnd);
        const home = ph.sectionEnd || second;
        const targetPc = home ? (rng.chance(0.7) ? c.key : sEnd.root) : rng.pick(sEnd.pcs.slice(1).length ? sEnd.pcs.slice(1) : sEnd.pcs);
        const target = fitRange(nearestPc(targetPc, last), lo, hi);
        const dLong = ph.t + 4 * bpb - tEnd - (sparse ? 0 : 0.5);
        if (dLong > 0.2) {
          out.push({ t: tEnd, d: dLong, p: target + (detune ? rng.range(-detune, detune) : 0), v: 0.72, a: bends && rng.chance(0.4) ? 2 : undefined });
          last = target;
        }
        continue;
      }
      let deg = start;
      for (let i = 0; i < m.rhythm.length; i++) {
        let step = m.steps[i];
        if (st.kind === 'var' && i >= m.rhythm.length - 2) step = rng.pick([-2, -1, 1, 2]);
        if (st.kind === 'var' && i === 0) step = 0;
        deg = i === 0 ? start : stepScale(c, deg, step);
        const ro = m.rhythm[i];
        // A variation sometimes drops or splits a note.
        if (st.kind === 'var' && i > 0 && rng.chance(0.15)) continue;
        const strong = metric(ro.o, bpb) >= 0.7 || ro.d >= 1;
        const accent = metric(ro.o, bpb) >= 0.85 ? 0.12 : 0;
        place(t0 + ro.o, ro.d, deg, 0.62 + accent + rng.range(-0.05, 0.05), strong, Math.sign(step));
      }
    }
  }
  // MX melody complexity above 0.5: ornaments. A long note sometimes becomes a turn (the note, a neighbour, the note)
  // or gets a quick grace note from a step away.
  if (mx && mc !== undefined && mc > 0.5) {
    const extra: NoteEvent[] = [];
    for (const n of out) {
      if (n.d < 0.75 || !mx.chance((mc - 0.5) * 1.3)) continue;
      const nb = stepScale(c, n.p, mx.chance(0.5) ? 1 : -1);
      if (nb < lo || nb > hi) continue;
      if (mx.chance(0.5)) {
        // A turn: the note, its neighbour, the note again.
        const q = Math.min(0.25, n.d / 4);
        extra.push({ t: n.t + q, d: q, p: nb, v: n.v * 0.85 }, { t: n.t + 2 * q, d: n.d - 2 * q, p: n.p, v: n.v * 0.9 });
        n.d = q;
      } else {
        // A grace note just before it.
        extra.push({ t: n.t - 0.125, d: 0.125, p: nb, v: n.v * 0.7 });
      }
    }
    out.push(...extra);
    out.sort((a, b) => a.t - b.t);
  }
  return out;
}

/** Move `steps` scale degrees from MIDI note m (snapping m to the scale first). */
function stepScale(c: Ctx, m: number, steps: number): number {
  const scale = SCALES[c.scale];
  const L = scale.length;
  // Find the scale degree at or just below m.
  let base = Math.round(m);
  for (let k = 0; k < 12; k++) {
    if (c.pcs.includes(mod(base, 12))) break;
    base--;
  }
  const rel = mod(base - c.key, 12);
  let idx = scale.indexOf(rel);
  if (idx < 0) idx = 0;
  const octave = Math.floor((base - c.key - rel) / 12);
  const deg = octave * L + idx + steps;
  return c.key + Math.floor(deg / L) * 12 + scale[mod(deg, L)];
}

function genArp(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const lo = num(o.lo, 57);
  const hi = num(o.hi, 81);
  const chip = !!o.chip;
  const rate = num(o.rate, 0.5) * (chip && c.bpm > 140 ? 2 : 1);
  const pattern = String(o.pattern ?? 'up');
  const out: NoteEvent[] = [];
  const shuffles: Record<string, number[]> = {};
  for (const s of c.slots) {
    const base = nearestChordTone(s.pcs, lo + 2, 1);
    const tones: number[] = [];
    for (let m = base; m <= Math.min(hi, base + (chip ? 12 : 19)); m++) if (s.pcs.includes(mod(m, 12))) tones.push(m);
    if (tones.length === 0) continue;
    let seq = tones;
    if (pattern === 'down') seq = [...tones].reverse();
    else if (pattern === 'updown') seq = [...tones, ...tones.slice(1, -1).reverse()];
    else if (pattern === 'random') {
      const order = (shuffles[s.letter] ??= Array.from({ length: 8 }, () => rng.int(0, 7)));
      seq = order.map((i) => tones[i % tones.length]);
    }
    let k = 0;
    for (let t = s.t; t < s.t + s.d - 1e-6; t += rate, k++) {
      const pos = mod(t, c.bpb);
      // Restart the pattern each bar so it locks to the beat.
      if (pos < 1e-6) k = 0;
      const p = seq[k % seq.length];
      const v = (metric(pos, c.bpb) >= 0.7 ? 0.72 : 0.55) + rng.range(-0.04, 0.04);
      out.push({ t, d: rate * (chip ? 0.9 : 0.8), p, v, a: chip && k % 4 === 0 ? 2 : undefined });
    }
  }
  return out;
}

const PULSE_PATTERNS: Record<string, string> = {
  straight: 'xxxxxxxx',
  '332': 'x..x..x.',
  march: 'x.xxx.xx',
  offbeat: '.x.x.x.x',
  // MX: trance's rolling bass (three sixteenths after each beat).
  rolling: '.xxx.xxx',
};

function genPulse(c: Ctx, o: Opt): NoteEvent[] {
  const lo = num(o.lo, 43);
  const hi = num(o.hi, 55);
  const grid = num(o.grid, 0.5);
  const pat = PULSE_PATTERNS[String(o.pattern ?? 'straight')] ?? PULSE_PATTERNS.straight;
  const notes = String(o.notes ?? 'root');
  const out: NoteEvent[] = [];
  for (const s of c.slots) {
    const r0 = rootIn(s, lo, hi, lo + 5);
    let k = 0;
    for (let t = s.t; t < s.t + s.d - 1e-6; t += grid, k++) {
      if (mod(t, c.bpb) < 1e-6) k = 0;
      const ch = pat[k % pat.length];
      if (ch === '.') continue;
      let p = r0;
      if (notes === 'root5' && k % 4 === 2) p = r0 + 7 <= hi + 3 ? r0 + 7 : r0 - 5;
      if (notes === 'octave' && k % 2 === 1) p = r0 + 12;
      const accent = k % pat.length === 0 ? 0.85 : 0.6;
      out.push({ t, d: grid * 0.55, p, v: accent, a: 1 });
    }
  }
  return out;
}

const CHUGS = ['x.xxx.xxx.xxx.xx', 'xxx.xxx.xx.xxx.x', 'x.x.xxx.x.x.xxxx', 'xx.xx.x.xx.xx.x.'];
/** MX: metal gallops and thrash tremolo picking (O a ringing chord, x a muted one). */
const GALLOPS = ['x.xxx.xxx.xxx.xx', 'O.xxx.xxx.xxO...', 'x.xxx.xxO...x.xx', 'xx.xxx.xxx.xO...'];
const TREMOLOS = ['xxxxxxxxxxxxxxxx', 'Oxxxxxxxxxxxxxxx', 'xxxxxxxxOxxxxxxx', 'Oxxxxxx.Oxxxxxx.'];
const RIFFS = ['O.....x.x.O.....', 'Oxx.xx.xOxx.xx.x', 'O..xx.x.O..xx.xx', 'O.......Oxxxxxxx', 'Oxxx..xxOxxx..x.'];

/** Synth guitar: palm-muted chugs (x) and ringing power chords (O). */
function genGuitar(c: Ctx, o: Opt, pattern: Rng): NoteEvent[] {
  const mode = String(o.mode ?? 'full');
  const gLo = num(o.lo, 40);
  const gHi = num(o.hi, 51);
  const out: NoteEvent[] = [];
  const pats: Record<string, string> = {};
  const gr = c.vary ? c.vary.fork('guitar:' + mode) : null;
  const steps = c.bpb * 4;
  for (let bar = 0; bar < c.bars; bar++) {
    const ph = phraseAt(c, bar);
    // (VARY: most riffs are written new, in the same notation.)
    const pat = (pats[ph.letter + (bar % 2)] ??=
      gr && gr.chance(0.65)
        ? makeRiff(gr, mode)
        : mode === 'chug'
          ? pattern.pick(CHUGS)
          : mode === 'gallop'
            ? pattern.pick(GALLOPS)
            : mode === 'tremolo'
              ? pattern.pick(TREMOLOS)
              : pattern.pick(RIFFS));
    const t0 = bar * c.bpb;
    for (let k = 0; k < steps; k++) {
      const ch = pat[k % 16];
      if (ch === '.') continue;
      const t = t0 + k * 0.25;
      // (MX: drop-tuned genres set their own range.)
      const root = rootIn(slotAt(c, t), gLo, gHi, (gLo + gHi) / 2 - 0.5);
      if (ch === 'O') out.push({ t, d: 0.25, p: root, v: 0.9, x: [7, 12] });
      else out.push({ t, d: 0.2, p: root, v: k % 4 === 0 ? 0.85 : 0.7, a: 1, x: [7, 12] });
    }
  }
  // Ringing chords last until the next hit (or the end of the bar).
  for (let i = 0; i < out.length; i++) {
    const n = out[i];
    if (n.a === 1) continue;
    const barEnd = (Math.floor(n.t / c.bpb) + 1) * c.bpb;
    const end = Math.min(barEnd, i + 1 < out.length ? out[i + 1].t : barEnd);
    n.d = Math.max(0.25, end - n.t - 0.05);
  }
  return out;
}

const VEL: Record<string, number> = { X: 1, x: 0.8, '-': 0.55, g: 0.35, o: 0.75, r: 0.7 };

function genDrums(c: Ctx, o: Opt, pattern: Rng): NoteEvent[] {
  let styleId = String(o.style ?? 'rock') as DrumStyleId;
  if (styleId === 'rock' && (c.intensity > 0.78 || c.mood.id === 'frantic')) styleId = 'metal';
  const style = DRUM_STYLES[styleId] ?? DRUM_STYLES.rock;
  const kind = String(o.kind ?? 'main');
  const steps = c.bpb * 4;
  const out: NoteEvent[] = [];
  if (kind === 'sparse') {
    for (const ph of c.phrases) {
      out.push({ t: ph.t, d: 0.25, p: DRUM.metal, v: 0.7 });
      if (pattern.chance(0.6)) out.push({ t: ph.t + 2 * c.bpb + pattern.int(0, c.bpb - 1), d: 0.25, p: DRUM.metal, v: 0.5 });
    }
    return out;
  }
  const list = (c.bpb === 3 ? (kind === 'main' ? style.main3 : style.perc3) : undefined) ?? (kind === 'main' ? style.main : style.perc);
  const dv = c.vary ? c.vary.fork('drums:' + kind) : null;
  // (VARY: the style's next groove up or down, and each section's played its own way.)
  // (MX rhythm complexity: the style's plainer or busier groove.)
  const rc = c.shape.rhythm;
  const rShift = rc === undefined ? 0 : rc < 0.25 ? -1 : rc > 0.75 ? 1 : 0;
  const base = Math.max(0, Math.min(list.length - 1, Math.floor(c.intensity * list.length) + (dv ? dv.int(-1, 1) : 0) + rShift));
  const grooves: Record<string, Groove> = {};
  for (const l of 'ABC') grooves[l] = list[l === 'A' ? base : Math.min(list.length - 1, base + (pattern.chance(0.6) ? 1 : 0))];
  if (dv) for (const l of 'ABC') grooves[l] = mutateGroove(grooves[l], dv, c.intensity);
  // (MX: sections D and on, with a set number of sections, take the next groove up.)
  if (c.letters.includes('D')) {
    const dr = mxFork(c.root, 'grooves:' + kind);
    for (const l of c.letters) if (!grooves[l]) grooves[l] = list[Math.min(list.length - 1, base + 1 + (dr.chance(0.4) ? 1 : 0))] ?? grooves.A;
  }
  if (rc !== undefined) {
    const rr = mxFork(c.root, 'rhythm:' + kind);
    for (const l of Object.keys(grooves)) grooves[l] = shapeGroove(grooves[l], rc, rr);
  }
  const fillEvery = rc === undefined ? (c.intensity > 0.6 ? 1 : 2) : rc > 0.6 ? 1 : rc < 0.25 ? 4 : 2;
  for (let bar = 0; bar < c.bars; bar++) {
    const ph = phraseAt(c, bar);
    const g = grooves[ph.letter] ?? grooves.A;
    const lastBar = bar % 4 === 3;
    const fill = kind === 'main' && style.fill !== 'none' && lastBar && (ph.sectionEnd || (ph.occurrence + 1) % fillEvery === 0);
    const fillBeats = fill ? (c.intensity > 0.7 || (rc !== undefined && rc > 0.85) ? 2 : 1) : 0;
    const t0 = bar * c.bpb;
    for (const key of Object.keys(g)) {
      const code = Number(key);
      const line = g[code];
      for (let k = 0; k < steps; k++) {
        const ch = line[k % line.length];
        if (ch === '.' || ch === undefined) continue;
        const pos = k * 0.25;
        if (fillBeats && pos >= c.bpb - fillBeats && !(style.keepKick && code === DRUM.kick)) continue;
        let p = code;
        if (ch === 'o') p = DRUM.openHat;
        const isHat = code === DRUM.hat || code === DRUM.shaker || code === DRUM.ride || code === DRUM.tambourine || code === DRUM.rim;
        let v = VEL[ch] ?? 0.8;
        if (isHat) v *= metric(pos, c.bpb) >= 0.7 ? 1 : 0.8;
        if (ch === 'r') {
          out.push({ t: t0 + pos, d: 0.12, p, v: 0.5 });
          out.push({ t: t0 + pos + 0.125, d: 0.12, p, v: 0.65 });
        } else if (ch === 't') {
          // MX: a triplet roll (trap hats): three hits in a sixteenth.
          for (let i = 0; i < 3; i++) out.push({ t: t0 + pos + i / 12, d: 1 / 12, p, v: 0.45 + 0.12 * i });
        } else out.push({ t: t0 + pos, d: 0.25, p, v });
      }
    }
    if (fill) out.push(...fillNotes(style.fill, t0 + c.bpb - fillBeats, fillBeats));
    if (kind === 'main' && bar % 4 === 0 && (ph.sectionStart || c.intensity > 0.5)) {
      out.push({ t: t0, d: 0.25, p: style.crash, v: 0.85 });
      if (style.crash === DRUM.crash && !Object.keys(g).includes(String(DRUM.kick))) out.push({ t: t0, d: 0.25, p: DRUM.boom, v: 0.7 });
    }
  }
  return out;
}

function fillNotes(kind: string, t: number, beats: number): NoteEvent[] {
  const out: NoteEvent[] = [];
  const n16 = beats * 4;
  const ramp = (i: number, n: number) => 0.5 + 0.5 * (i / Math.max(1, n - 1));
  if (kind === 'toms') {
    const seq = beats >= 2 ? [38, 38, 48, 48, 45, 45, 41, 41] : [38, 48, 45, 41];
    for (let i = 0; i < n16; i++) out.push({ t: t + i * 0.25, d: 0.25, p: seq[i % seq.length], v: ramp(i, n16) });
  } else if (kind === 'snare' || kind === 'tracker') {
    for (let i = 0; i < n16; i++) out.push({ t: t + i * 0.25, d: 0.25, p: DRUM.snare, v: 0.35 + 0.65 * (i / Math.max(1, n16 - 1)) });
    if (kind === 'tracker') out.push({ t, d: 0.25, p: DRUM.kick, v: 0.9 });
  } else if (kind === 'march') {
    for (let i = 0; i < n16 * 2; i++) out.push({ t: t + i * 0.125, d: 0.12, p: DRUM.snare, v: 0.25 + 0.7 * (i / Math.max(1, n16 * 2 - 1)) });
  } else if (kind === 'taiko') {
    for (let i = 0; i < beats * 2; i++) out.push({ t: t + i * 0.5, d: 0.5, p: DRUM.boom, v: 0.6 + 0.4 * (i / Math.max(1, beats * 2 - 1)) });
    for (let i = 0; i < 4; i++) out.push({ t: t + beats - 1 + i * 0.25, d: 0.25, p: i < 2 ? DRUM.tomMid : DRUM.tomLow, v: 0.7 + i * 0.08 });
  } else if (kind === 'metal') {
    for (let i = 0; i < n16; i++) out.push({ t: t + i * 0.25, d: 0.25, p: i % 2 ? DRUM.metal : DRUM.snare, v: ramp(i, n16) });
  } else if (kind === 'roll') {
    // MX trap: hi-hat rolls speeding up (sixteenths, triplets, thirty-seconds) and a last snare.
    let x = t;
    const end = t + beats;
    while (x < end - 1e-6) {
      const left = end - x;
      const step = left > beats * 0.66 ? 0.25 : left > beats * 0.33 ? 1 / 6 : 0.125;
      out.push({ t: x, d: step, p: DRUM.hat, v: 0.45 + 0.5 * ((x - t) / beats) });
      x += step;
    }
    out.push({ t: end - 0.25, d: 0.25, p: DRUM.snare, v: 0.7 });
  } else if (kind === 'break') {
    // MX drum and bass: a chopped break (kick and snare cut up, ghost notes, a last double snare).
    const chop = ['k', '.', 's', 'g', '.', 'k', 's', '.', 'k', 's', 'g', 's', 'k', '.', 's', 's'];
    const off = 16 - n16;
    for (let i = 0; i < n16; i++) {
      const ch = chop[(off + i) % 16];
      if (ch === '.') continue;
      out.push({ t: t + i * 0.25, d: 0.25, p: ch === 'k' ? DRUM.kick : DRUM.snare, v: ch === 'g' ? 0.35 : ramp(i, n16) });
    }
  }
  return out;
}

/**
 * MX rhythm complexity: below 0.3 a groove loses its ghost notes and its hats thin to eighths; above 0.6 the hats fill
 * in to sixteenths and ghost snares appear between the backbeats, more the higher it is.
 */
function shapeGroove(g: Groove, r: number, rng: Rng): Groove {
  const out: Groove = {};
  const hatCodes: number[] = [DRUM.hat, DRUM.shaker, DRUM.ride];
  for (const key of Object.keys(g)) {
    const code = Number(key);
    let line = g[code];
    if (r < 0.3) {
      line = [...line].map((ch, k) => (ch === 'g' || (hatCodes.includes(code) && k % 2 === 1 && r < 0.15) || ch === 't' ? '.' : ch)).join('');
    } else if (r > 0.6 && hatCodes.includes(code)) {
      const fill = (r - 0.6) / 0.4;
      line = [...line].map((ch, k) => (ch === '.' && k % 2 === 1 && rng.chance(0.3 + 0.6 * fill) ? '-' : ch)).join('');
    }
    out[code] = line;
  }
  if (r > 0.6 && g[DRUM.snare]) {
    const n = Math.round((r - 0.6) * 10);
    const s = [...g[DRUM.snare]];
    for (let i = 0; i < n; i++) {
      const k = rng.pick([3, 6, 7, 9, 10, 14, 15].filter((x) => x < s.length));
      if (s[k] === '.') s[k] = 'g';
    }
    out[DRUM.snare] = s.join('');
  }
  return out;
}

/**
 * MX: chord stabs. dub: short off-beat chords echoing in the delay (techno); boombap: electric-piano chords held to the
 * next hit (hip-hop); hits: orchestra hits on each phrase's first beat and a syncopated figure into the next phrase
 * (one note each when `single`: the instrument builds the chord itself).
 */
const STABS: Record<string, string[]> = {
  dub: ['..x...x...x...x.', '...x..x....x..x.', '..x..x....x..x..', '......x.......x.'],
  boombap: ['x.......x.x.....', 'x.....x.....x...', 'x..x......x.....', 'x.........x..x..'],
  hits: ['x...............', 'x.......x.......', 'x.....x.........'],
};

function genStab(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const lo = num(o.lo, 55);
  const hi = num(o.hi, 72);
  const voices = num(o.voices, 3);
  const kind = String(o.pattern ?? 'dub');
  const list = STABS[kind] ?? STABS.dub;
  const steps = c.bpb * 4;
  const out: NoteEvent[] = [];
  const pats: Record<string, string> = {};
  let prev: number[] | null = null;
  for (let bar = 0; bar < c.bars; bar++) {
    const ph = phraseAt(c, bar);
    const inPhrase = bar % 4;
    const pat = (pats[ph.letter + (kind === 'hits' ? inPhrase : bar % 2)] ??=
      kind === 'hits'
        ? inPhrase === 0
          ? 'x...............'
          : inPhrase === 3
            ? rng.pick(['x.....x...x.....', '......x...x...x.', 'x.....x.....x...'])
            : ''
        : rng.pick(list));
    const hitsAt: number[] = [];
    for (let k = 0; k < steps; k++) if (pat[k % 16] === 'x') hitsAt.push(k * 0.25);
    hitsAt.forEach((pos, i) => {
      const t = bar * c.bpb + pos;
      const s = slotAt(c, t);
      const len = kind === 'boombap' ? Math.min(1.5, (i + 1 < hitsAt.length ? hitsAt[i + 1] : c.bpb) - pos) - 0.05 : kind === 'hits' ? 0.9 : 0.2;
      const vel = (pos === 0 ? 0.9 : 0.75) + rng.range(-0.05, 0.05);
      if (o.single) {
        out.push({ t, d: len, p: rootIn(s, lo, hi), v: vel });
        return;
      }
      const v = voiceLead(s.pcs, prev, voices, lo, hi);
      prev = v;
      for (const m of v) out.push({ t, d: len, p: m, v: vel });
    });
  }
  return out;
}

function genTimpani(c: Ctx): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const s of c.slots) {
    const r0 = rootIn(s, 40, 52, 45);
    out.push({ t: s.t, d: 1, p: r0, v: 0.85 });
    for (let t = s.t + c.bpb; t < s.t + s.d - 1e-6; t += c.bpb) out.push({ t, d: 1, p: r0, v: 0.6 });
  }
  // A roll into each new section.
  for (const ph of c.phrases) {
    if (!ph.sectionEnd) continue;
    const t = ph.t + 4 * c.bpb - 1;
    const s = slotAt(c, t);
    const r0 = rootIn(s, 40, 52, 45);
    for (let i = 0; i < 6; i++) out.push({ t: t + i / 6, d: 0.2, p: r0, v: 0.35 + i * 0.1 });
  }
  return out;
}

function genFx(c: Ctx, o: Opt, rng: Rng): NoteEvent[] {
  const kind = String(o.kind ?? 'risers');
  const out: NoteEvent[] = [];
  const bar = c.bpb;
  const ends = c.phrases.filter((p) => p.sectionEnd).map((p) => p.t + 4 * bar);
  if (kind === 'risers') {
    for (const e of ends) out.push({ t: e - bar * (c.bpm > 120 ? 2 : 1), d: bar * (c.bpm > 120 ? 2 : 1), p: 0, v: 0.7 });
  } else if (kind === 'swells') {
    for (const e of ends) {
      const s = slotAt(c, e);
      out.push({ t: e - bar, d: bar, p: fitRange(nearestPc(s.root, 52), 45, 57), v: 0.7 });
    }
  } else if (kind === 'impacts') {
    for (const e of ends) out.push({ t: mod(e, c.total), d: 1, p: 0, v: 0.85 });
  } else if (kind === 'wind') {
    // Long overlapping gusts of 8 bars.
    const len = 8 * bar;
    const centre = num(o.pitch, 72);
    for (let t = 0; t < c.total - 1e-6; t += len) out.push({ t: t - bar * 0.5, d: len + bar, p: centre + rng.range(-5, 5), v: 0.7 });
  } else if (kind === 'resonator') {
    for (const ph of c.phrases) {
      if (!rng.chance(0.75)) continue;
      const choices = [c.key, c.key + 1, c.key + 6, c.key + 7];
      const p = fitRange(rng.pick(choices) + 60, 57, 76);
      out.push({ t: ph.t + rng.int(0, 1) * bar, d: 2 * bar + rng.int(0, 1) * bar, p, v: 0.6 + rng.range(-0.1, 0.1) });
    }
  }
  return out;
}

/** Swing, humanise, and keep within the loop. */
function finish(c: Ctx, plan: PartPlan, notes: NoteEvent[], rng: Rng): void {
  const timed = plan.gen !== 'fx' && plan.gen !== 'drone' && plan.gen !== 'pad';
  const human = c.genre.human / c.spb;
  const swingGrid = c.genre.swingGrid ?? (c.genre.id === 'retro' || c.genre.id === 'industrial' ? 0.25 : 0.5);
  for (const n of notes) {
    if (c.swing > 0 && timed) {
      const frac = mod(n.t, 2 * swingGrid);
      if (Math.abs(frac - swingGrid) < 1e-3) n.t += (c.swing * swingGrid) / 3;
    }
    if (timed) {
      n.t += clamp(rng.gauss() * human, -2 * human, 2 * human);
      n.v = clamp(n.v * (1 + rng.gauss() * 0.05), 0.05, 1);
    }
    n.t = mod(n.t, c.total);
  }
}
