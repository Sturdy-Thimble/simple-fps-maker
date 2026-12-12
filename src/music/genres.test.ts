/**
 * MX (owner, 2026-12-12): the new styles each have their own character (speed, drums, bass, instruments, form), the new
 * instruments are real synthesis that sounds as it should, the new settings do what they say (measured), blends mix two
 * styles, and New tune still never repeats itself in any of them.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  ALL_MUSIC_GENRES,
  analyse,
  cleanRecipe,
  compose,
  fingerprint,
  freshSeed,
  MUSIC_GENRES,
  renderStinger,
  renderTrack,
  similarity,
  STINGERS,
  TOO_ALIKE,
  type GenreId,
  type InstrumentId,
  type MoodId,
  type MusicRecipe,
  type NoteEvent,
  type Score,
} from './index';
import { integratedLufs } from './measure';
import { LAYER_LUFS } from './render';
import { GENRE_DEFS } from './styles';
import { DRUM, INSTRUMENTS, Voice } from './synth';

// Composing and rendering many tunes is heavy: with every other test running at once it can take a while.
vi.setConfig({ testTimeout: 60_000 });

const NEW: GenreId[] = [
  'chiptune',
  'sixteen-bit',
  'boomer',
  'synthwave',
  'techno',
  'trance',
  'dnb',
  'metal',
  'thrash',
  'hiphop',
  'trap',
  'cinematic',
  'orchestral',
  'ambient',
];
const MOODS: MoodId[] = ['dread', 'tense', 'eerie', 'sad', 'calm', 'heroic', 'driving', 'frantic', 'mysterious', 'triumphant'];
const rec = (genre: GenreId, seed: number, extra: Partial<MusicRecipe> = {}, mood: MoodId = 'driving'): MusicRecipe => ({
  v: 1,
  name: 'T',
  seed,
  mood,
  genre,
  intensity: 0.7,
  ...extra,
});
const seeds = Array.from({ length: 8 }, (_, i) => 100 + i * 7919);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const part = (s: Score, id: string) => s.parts.find((p) => p.id === id);
const kicks = (ns: readonly NoteEvent[]) => ns.filter((n) => n.p === DRUM.kick || n.p === DRUM.boom);
/** Off the beat by more than the humanising wobble. */
const offBeat = (t: number) => Math.abs(t - Math.round(t)) > 0.06;
/** Position in the bar, in sixteenths (0 … 15), rounded. */
const step = (t: number, bpb = 4) => Math.round((((t % bpb) + bpb) % bpb) * 4) % (bpb * 4);
/** Accented snares outside the fill bars (each phrase's last bar), as steps in the bar. */
const backbeat = (ns: readonly NoteEvent[]) => ns.filter((n) => n.p === DRUM.snare && n.v > 0.9 && Math.floor((n.t + 0.1) / 4) % 4 !== 3).map((n) => step(n.t));
/** The phrase before the loop comes round (the breakdown in dance styles), in beats. */
const breakdown = (sc: Score) => [(sc.bars - 8) * sc.beatsPerBar - 0.1, (sc.bars - 4) * sc.beatsPerBar - 0.1] as const;

describe('the new styles', () => {
  it('are in the maker’s list (ALL_MUSIC_GENRES); the first nine stay MUSIC_GENRES, as the built-in tunes and scripts use it', () => {
    expect(ALL_MUSIC_GENRES.map((g) => g.id)).toEqual([...MUSIC_GENRES.map((g) => g.id), ...NEW]);
    expect(MUSIC_GENRES.map((g) => g.id)).toEqual(['horror', 'industrial', 'action', 'military', 'scifi', 'retro', 'fantasy', 'survival', 'menu']);
    for (const g of ALL_MUSIC_GENRES) expect(g.description.length, g.id).toBeGreaterThan(20);
  });

  it('are all listed, each with every layer filled and an honest description', () => {
    for (const g of NEW) {
      const def = GENRE_DEFS[g];
      expect(def, g).toBeDefined();
      expect(def.description.length).toBeGreaterThan(60);
      for (const l of 'btc')
        expect(
          def.parts.some((p) => p.layers.includes(l)),
          `${g} layer ${l}`,
        ).toBe(true);
      expect(
        def.parts.some((p) => p.role === 'drums'),
        g,
      ).toBe(true);
      expect(
        def.parts.some((p) => p.role === 'bass'),
        g,
      ).toBe(true);
    }
  });

  it('keep to their own speeds (drum and bass at 168 and up, thrash at 176 and up, hip-hop and ambient slow)', () => {
    const bpm = (g: GenreId) => MOODS.flatMap((m) => seeds.slice(0, 3).map((s) => compose(rec(g, s, {}, m)).bpm));
    for (const g of NEW) {
      const b = bpm(g);
      const [lo, hi] = GENRE_DEFS[g].tempo;
      expect(Math.min(...b), g).toBeGreaterThanOrEqual(lo);
      expect(Math.max(...b), g).toBeLessThanOrEqual(hi);
    }
    expect(Math.min(...bpm('dnb'))).toBeGreaterThanOrEqual(168);
    expect(Math.min(...bpm('thrash'))).toBeGreaterThanOrEqual(176);
    expect(Math.max(...bpm('hiphop'))).toBeLessThanOrEqual(98);
    expect(Math.max(...bpm('ambient'))).toBeLessThanOrEqual(90);
    expect(Math.min(...bpm('trance'))).toBeGreaterThanOrEqual(132);
  });

  it('play their own drums: four on the floor, two-step breaks, double kick, half time with triplet hats, boom bap, the skank beat', () => {
    for (const s of seeds.slice(0, 4)) {
      // Techno and trance: a kick on every beat (bar the breakdown before the loop comes round).
      for (const g of ['techno', 'trance'] as GenreId[]) {
        const sc = compose(rec(g, s, { intensity: 0.8 }));
        // (A note humanised to just before the top of the loop wraps round to its end.)
        const total = sc.bars * sc.beatsPerBar;
        const k = kicks(part(sc, 'drums')!.notes).map((n) => ({ ...n, t: n.t > total - 0.1 ? n.t - total : n.t }));
        const firstPhrases = k.filter((n) => n.t < 8 * sc.beatsPerBar);
        expect(firstPhrases.filter((n) => !offBeat(n.t)).length, g).toBeGreaterThanOrEqual(8 * 4);
        // The breakdown: no kick in the phrase before the loop comes round.
        const [a, b] = breakdown(sc);
        expect(k.filter((n) => n.t >= a && n.t < b).length, g).toBe(0);
      }
      // Drum and bass: snares on beats two and four, the kick's second hit late (the two-step).
      const dnb = part(compose(rec('dnb', s, { intensity: 0.6 })), 'drums')!.notes;
      const snareSteps = backbeat(dnb);
      expect(snareSteps.filter((x) => x === 4 || x === 12).length / snareSteps.length).toBeGreaterThan(0.9);
      expect(kicks(dnb).some((n) => step(n.t) === 10)).toBe(true);
      // Metal: sixteenth-note double kick (12 or more kicks a bar).
      const metal = compose(rec('metal', s, { intensity: 0.9 }));
      expect(kicks(part(metal, 'drums')!.notes).length / metal.bars).toBeGreaterThan(10);
      // Trap: the snare on beat three only (half time) and hi-hat triplets (hits a twelfth of a beat apart).
      const trap = part(compose(rec('trap', s, { intensity: 0.7 })), 'drums')!.notes;
      const ts = backbeat(trap);
      expect(ts.filter((x) => x === 8).length / ts.length).toBeGreaterThan(0.9);
      const hats = trap.filter((n) => n.p === DRUM.hat).sort((a, b) => a.t - b.t);
      expect(hats.some((n, i) => i > 0 && Math.abs(n.t - hats[i - 1].t - 1 / 12) < 0.02)).toBe(true);
      // Hip-hop: boom bap (snare on two and four), swung sixteenths.
      const hh = compose(rec('hiphop', s, { intensity: 0.5 }));
      const hs = backbeat(part(hh, 'drums')!.notes);
      expect(hs.filter((x) => x === 4 || x === 12).length / hs.length).toBeGreaterThan(0.9);
      // Thrash: the skank beat (snares on the off-beat eighths) in its first groove (the first section).
      const th = part(compose(rec('thrash', s, { intensity: 0.2 })), 'drums')!.notes;
      const tsn = backbeat(th.filter((n) => n.t < 12));
      expect(tsn.filter((x) => x % 4 === 2).length / tsn.length).toBeGreaterThan(0.9);
    }
  });

  it('play their own bass: acid accents, an 808 that follows the kick, long reese notes, gallops, a walking bass', () => {
    for (const s of seeds.slice(0, 4)) {
      const techno = compose(rec('techno', s));
      const acid = part(techno, 'acid')!;
      expect(acid.inst).toBe('bass-acid');
      expect(acid.notes.some((n) => n.a === 2)).toBe(true);
      expect(acid.notes.filter((n) => offBeat(n.t)).length / acid.notes.length).toBeGreaterThan(0.3);

      const trap = compose(rec('trap', s));
      const kt = kicks(part(trap, 'drums')!.notes).map((n) => n.t);
      const b808 = part(trap, '808')!;
      expect(b808.inst).toBe('bass-808');
      const onKick = b808.notes.filter((n) => kt.some((k) => Math.abs(k - n.t) < 0.05)).length;
      expect(onKick / b808.notes.length).toBeGreaterThan(0.8);

      const dnb = compose(rec('dnb', s));
      expect(mean(part(dnb, 'bass')!.notes.map((n) => n.d))).toBeGreaterThan(0.9);

      const metal = compose(rec('metal', s));
      const gal = part(metal, 'bass')!.notes.map((n) => step(n.t) % 4);
      expect(gal.filter((x) => x === 0 || x === 2 || x === 3).length / gal.length).toBeGreaterThan(0.9);

      const hh = compose(rec('hiphop', s));
      expect(part(hh, 'bass')!.notes.some((n) => offBeat(n.t))).toBe(true);
    }
  });

  it('use their own instruments', () => {
    const uses: Partial<Record<GenreId, InstrumentId[]>> = {
      chiptune: ['chip-pulse', 'bass-tri', 'kit-chip'],
      'sixteen-bit': ['fm-epiano', 'fm-bass', 'arp-fm'],
      boomer: ['guitar-metal', 'kit-metal', 'kit-industrial'],
      synthwave: ['supersaw', 'kit-80s'],
      techno: ['bass-acid', 'kit-909'],
      trance: ['supersaw', 'pluck-trance', 'kit-909'],
      dnb: ['bass-reese', 'kit-break'],
      metal: ['guitar-metal', 'kit-metal'],
      thrash: ['guitar-metal', 'kit-metal'],
      hiphop: ['vinyl', 'kit-break', 'keys'],
      trap: ['bass-808', 'kit-trap'],
      cinematic: ['orch-hit', 'horns', 'kit-orchestral'],
      orchestral: ['strings', 'harp', 'horns', 'timpani'],
      ambient: ['pad-warm', 'pad-glass', 'bell'],
    };
    for (const g of NEW) {
      const insts = new Set(compose(rec(g, 7)).parts.map((p) => p.inst));
      for (const i of uses[g] ?? []) expect(insts.has(i), `${g} uses ${i}`).toBe(true);
    }
  });

  it('dance styles break down before the drop; the others keep their drums going', () => {
    for (const g of NEW) {
      const sc = compose(rec(g, 11, { intensity: 0.8 }));
      const k = kicks(sc.parts.filter((p) => p.role === 'drums').flatMap((p) => p.notes));
      const [a, b] = breakdown(sc);
      const inBreak = k.filter((n) => n.t >= a && n.t < b).length;
      if (GENRE_DEFS[g].arrangement === 'drop') expect(inBreak, g).toBe(0);
      else expect(inBreak, g).toBeGreaterThan(0);
    }
    expect(['techno', 'trance', 'dnb'].every((g) => GENRE_DEFS[g as GenreId].arrangement === 'drop')).toBe(true);
  });

  it('loop cleanly in every layer at the library loudness, the full layer louder than the calm one', () => {
    for (const g of NEW) {
      const r = rec(g, 3, { bars: 8 });
      const tracks = (['base', 'tension', 'combat'] as const).map((layer) => renderTrack(r, { sampleRate: 11025, layer }));
      const stats = tracks.map((t) => analyse(t));
      for (const [i, a] of stats.entries()) {
        expect(a.bad, g).toBe(false);
        // AU (2026-12-12): set to the ear (LUFS) now, quieter; the RMS window moved down with it (it was −19 to −13 dBFS).
        expect(Math.abs(integratedLufs(tracks[i].left, tracks[i].right, 11025) - LAYER_LUFS[i]), g).toBeLessThan(0.5);
        expect(a.rmsDb, g).toBeGreaterThan(-24);
        expect(a.rmsDb, g).toBeLessThan(-15);
        expect(a.peak, g).toBeLessThanOrEqual(0.95);
        expect(a.loopJump, g).toBeLessThan(5);
        expect(Math.abs(a.dc), g).toBeLessThan(0.01);
      }
      expect(stats[2].rms, g).toBeGreaterThan(stats[0].rms);
    }
  }, 300_000);

  it('have their own stingers: every stinger in every new style is clean, 1 to 7 s, and not the classic retro one', () => {
    for (const g of NEW) {
      const r = rec(g, 4);
      for (const s of STINGERS) {
        const t = renderStinger(s.id, r, { sampleRate: 11025 });
        const a = analyse(t);
        expect(a.bad, `${g} ${s.id}`).toBe(false);
        expect(a.peak, `${g} ${s.id}`).toBeLessThanOrEqual(0.95);
        expect(t.seconds, `${g} ${s.id}`).toBeGreaterThan(1);
        expect(t.seconds, `${g} ${s.id}`).toBeLessThan(7);
      }
      const mine = renderStinger('victory', r, { sampleRate: 11025 }).left;
      const plain = renderStinger('victory', { ...r, genre: 'retro' }, { sampleRate: 11025 }).left;
      const n = Math.min(mine.length, plain.length);
      let diff = 0;
      for (let i = 0; i < n; i++) diff += Math.abs(mine[i] - plain[i]);
      expect(diff / n + Math.abs(mine.length - plain.length), g).toBeGreaterThan(0.001);
    }
  }, 120_000);
});

describe('the new instruments', () => {
  const SR = 22050;
  const v = new Voice();
  /** One note, straight from the instrument (no mix): d beats at 120 a minute. */
  const play = (id: InstrumentId, ev: Partial<NoteEvent> = {}) => {
    const e: NoteEvent = { t: 0, d: 2, p: 57, v: 0.8, ...ev };
    const inst = INSTRUMENTS[id];
    const gate = Math.round(e.d * 0.5 * SR);
    const n = inst.length(e, gate, SR);
    v.ensure(n + 1);
    v.L.fill(0, 0, n + 1);
    v.R.fill(0, 0, n + 1);
    inst.render(v, e, gate, n, SR, 12345);
    return { L: v.L.slice(0, n), R: (inst.stereo ? v.R : v.L).slice(0, n), n };
  };
  const rms = (x: Float32Array, a = 0, b = x.length) => Math.sqrt(x.subarray(a, b).reduce((s, y) => s + y * y, 0) / Math.max(1, b - a));
  /** Brightness: the energy of the slope over the energy (high for buzzy sounds). */
  const bright = (x: Float32Array, a = 0, b = x.length) => {
    let d = 0;
    let s = 0;
    for (let i = a + 1; i < b; i++) {
      d += (x[i] - x[i - 1]) ** 2;
      s += x[i] * x[i];
    }
    return d / Math.max(1e-12, s);
  };
  /** Zero crossings a second (a pitch measure for simple tones). */
  const zc = (x: Float32Array, a: number, b: number) => {
    let c = 0;
    for (let i = a + 1; i < b; i++) if (x[i - 1] <= 0 !== x[i] <= 0) c++;
    return (c / 2) * (SR / (b - a));
  };
  const NEW_INST: InstrumentId[] = [
    'supersaw',
    'pluck-trance',
    'bass-808',
    'bass-reese',
    'bass-acid',
    'bass-tri',
    'chip-pulse',
    'fm-epiano',
    'fm-bass',
    'arp-fm',
    'guitar-metal',
    'orch-hit',
    'horns',
    'vinyl',
  ];

  it('each makes a finite, audible, bounded sound', () => {
    for (const id of NEW_INST) {
      const { L, R } = play(id, { p: id.startsWith('bass') || id === 'fm-bass' ? 36 : 60 });
      expect(L.every(Number.isFinite) && R.every(Number.isFinite), id).toBe(true);
      expect(rms(L), id).toBeGreaterThan(0.005);
      expect(Math.max(...L.map(Math.abs)), id).toBeLessThan(2);
    }
  });

  it('chip pulse: a raw pulse at 12.5 or 25 per cent duty (a = 2: a square), its volume in 16 steps', () => {
    const duty = (x: Float32Array) => {
      const seg = x.subarray(Math.round(0.1 * SR), Math.round(0.3 * SR));
      return seg.filter((y) => y > 0).length / seg.length;
    };
    const narrow = duty(play('chip-pulse', { p: 69 }).L);
    const square = duty(play('chip-pulse', { p: 69, a: 2 }).L);
    expect(narrow).toBeLessThan(0.32);
    expect(square).toBeGreaterThan(0.42);
    expect(square).toBeLessThan(0.58);
  });

  it('triangle bass: stepped to 16 levels like a 4-bit chip', () => {
    const { L } = play('bass-tri', { p: 45 });
    const seg = L.subarray(Math.round(0.05 * SR), Math.round(0.3 * SR));
    const levels = new Set(Array.from(seg, (y) => Math.round(y * 1e4)));
    // (A few thousand samples on 16 or so levels, give or take the edges; a smooth triangle would have hundreds.)
    expect(seg.length).toBeGreaterThan(5000);
    expect(levels.size).toBeLessThanOrEqual(20);
  });

  it('supersaw: wide (left and right differ) and bright', () => {
    const { L, R } = play('supersaw', { p: 60 });
    let same = 0;
    for (let i = 0; i < L.length; i++) same += L[i] * R[i];
    const corr = same / (rms(L) * rms(R) * L.length);
    expect(corr).toBeLessThan(0.9);
    expect(bright(L)).toBeGreaterThan(bright(play('pad-warm', { p: 60 }).L));
  });

  it('808: drops into its note from above (higher at the start than after it)', () => {
    const { L } = play('bass-808', { p: 36 });
    const early = zc(L, 0, Math.round(0.02 * SR));
    const late = zc(L, Math.round(0.2 * SR), Math.round(0.6 * SR));
    expect(early).toBeGreaterThan(late * 1.2);
    expect(Math.abs(late - 65.4) / 65.4).toBeLessThan(0.15);
  });

  it('acid bass: an accent (a = 2) is brighter and louder', () => {
    const plain = play('bass-acid', { p: 45, d: 0.5 }).L;
    const acc = play('bass-acid', { p: 45, d: 0.5, a: 2 }).L;
    expect(rms(acc)).toBeGreaterThan(rms(plain));
    expect(bright(acc, 0, Math.round(0.1 * SR))).toBeGreaterThan(bright(plain, 0, Math.round(0.1 * SR)));
  });

  it('metal guitar: heavily driven (dense) and brighter than the old synth guitar; palm-muted notes are short and darker', () => {
    const open = play('guitar-metal', { p: 40 });
    const crest = Math.max(...open.L.map(Math.abs)) / rms(open.L, 0, Math.round(0.5 * SR));
    expect(crest).toBeLessThan(3.2);
    const muted = play('guitar-metal', { p: 40, a: 1, d: 0.25 });
    expect(muted.n).toBeLessThan(open.n);
    expect(bright(muted.L, 0, Math.round(0.08 * SR))).toBeLessThan(bright(open.L, 0, Math.round(0.08 * SR)));
  });

  it('kits: an 808 kick rings long, the gated snare stops dead, chip drums are noise-channel steps', () => {
    const kick808 = play('kit-trap', { p: DRUM.kick, d: 0.25 });
    const kick909 = play('kit-909', { p: DRUM.kick, d: 0.25 });
    expect(kick808.n).toBeGreaterThan(kick909.n);
    const gated = play('kit-80s', { p: DRUM.snare, d: 0.25 }).L;
    const rock = play('kit-rock', { p: DRUM.snare, d: 0.25 }).L;
    const held = (x: Float32Array) => rms(x, Math.round(0.12 * SR), Math.round(0.19 * SR));
    const after = (x: Float32Array) => rms(x, Math.round(0.26 * SR), Math.min(x.length, Math.round(0.33 * SR)));
    // Held up longer than a plain snare, then nothing (the plain snare still rings).
    expect(held(gated)).toBeGreaterThan(held(rock));
    expect(after(gated)).toBeLessThan(held(gated) * 0.01);
    expect(after(rock)).toBeGreaterThan(held(rock) * 0.2);
    const chip = play('kit-chip', { p: DRUM.snare, d: 0.25 }).L;
    expect(rms(chip)).toBeGreaterThan(0.01);
  });
});

describe('the new settings (each left out: as before)', () => {
  it('cleanRecipe keeps good values and drops or fixes bad ones', () => {
    const base = rec('trance', 1);
    expect(cleanRecipe({ ...base, blend: 'metal', melody: 0.3, harmony: 1, rhythm: 0, syncopation: 0.5, drive: 0.25, sections: 3 })).toMatchObject({
      blend: 'metal',
      melody: 0.3,
      harmony: 1,
      rhythm: 0,
      syncopation: 0.5,
      drive: 0.25,
      sections: 3,
    });
    const bad = cleanRecipe({ ...base, blend: 'trance', melody: 7, harmony: -1, rhythm: NaN, drive: 'loud' as never, sections: 9 });
    expect(bad.blend).toBeUndefined();
    expect(bad.melody).toBe(1);
    expect(bad.harmony).toBe(0);
    expect('rhythm' in bad).toBe(false);
    expect('drive' in bad).toBe(false);
    expect(bad.sections).toBe(4);
    expect(cleanRecipe({ ...base, blend: 'polka' as GenreId, sections: 2.4 })).toMatchObject({ sections: 2 });
    expect(cleanRecipe({ ...base, blend: 'polka' as GenreId }).blend).toBeUndefined();
    expect(cleanRecipe({ ...base, sections: 0 }).sections).toBe(1);
  });

  it('melody: 0 a few long notes … 1 busy, leaping and ornamented (measured)', () => {
    const measure = (m: number) => {
      const per: number[] = [];
      const leap: number[] = [];
      for (const g of ['synthwave', 'retro', 'fantasy'] as GenreId[])
        for (const s of seeds) {
          const sc = compose(rec(g, s, { melody: m }));
          for (const p of sc.parts.filter((x) => x.role === 'lead' || x.role === 'melody')) {
            per.push(p.notes.length / sc.bars);
            const ns = [...p.notes].sort((a, b) => a.t - b.t);
            for (let i = 1; i < ns.length; i++) leap.push(Math.abs(ns[i].p - ns[i - 1].p));
          }
        }
      return { notes: mean(per), leap: mean(leap) };
    };
    const [m0, m5, m1] = [measure(0), measure(0.5), measure(1)];
    // Measured: about 1.4, 3.0 and 6.7 notes a bar; steps of about 2.3, 3.4 and 3.4 semitones.
    expect(m5.notes).toBeGreaterThan(m0.notes * 1.6);
    expect(m1.notes).toBeGreaterThan(m5.notes * 1.6);
    expect(m1.leap).toBeGreaterThan(m0.leap + 0.6);
  });

  it('harmony: 0 power chords, low triads, high sevenths and ninths with a chord every bar (measured)', () => {
    const measure = (h: number) => {
      let ext = 0;
      let nine = 0;
      let pow = 0;
      let n = 0;
      const perBar: number[] = [];
      for (const g of ['synthwave', 'fantasy', 'orchestral'] as GenreId[])
        for (const s of seeds) {
          const sc = compose(rec(g, s, { harmony: h }, 'calm'));
          for (const c of sc.chords) {
            n++;
            if (/7/.test(c.symbol)) ext++;
            if (/9|11/.test(c.symbol)) nine++;
            if (/5$/.test(c.symbol)) pow++;
          }
          perBar.push(sc.chords.length / sc.bars);
        }
      return { ext: ext / n, nine: nine / n, pow: pow / n, perBar: mean(perBar) };
    };
    const [h0, h2, h7, h1] = [measure(0), measure(0.2), measure(0.7), measure(1)];
    expect(h0.pow).toBe(1);
    expect(h2.pow).toBe(0);
    expect(h2.ext).toBe(0);
    expect(h7.ext).toBeGreaterThan(0.9);
    expect(h1.nine).toBeGreaterThan(h7.nine);
    expect(h1.perBar).toBeGreaterThan(h0.perBar * 1.6);
  });

  it('rhythm: 0 the plainest groove … 1 the busiest, with ghost notes and fills (measured hits a bar)', () => {
    const hits = (r: number) =>
      mean(
        (['techno', 'action', 'hiphop', 'dnb'] as GenreId[]).flatMap((g) =>
          seeds.map((s) => {
            const sc = compose(rec(g, s, { rhythm: r }));
            return part(sc, 'drums')!.notes.length / sc.bars;
          }),
        ),
      );
    // Measured: about 16, 25 and 29 hits a bar.
    const [r0, r5, r1] = [hits(0), hits(0.5), hits(1)];
    expect(r5).toBeGreaterThan(r0 * 1.25);
    expect(r1).toBeGreaterThan(r5 * 1.08);
  });

  it('syncopation: more tune and bass notes, and kicks, off the beat (measured)', () => {
    const measure = (y: number) => {
      const tn: number[] = [];
      const kk: number[] = [];
      for (const g of ['synthwave', 'techno', 'action'] as GenreId[])
        for (const s of seeds) {
          const sc = compose(rec(g, s, { syncopation: y }));
          const ns = sc.parts.filter((p) => p.role === 'lead' || p.role === 'melody' || p.role === 'bass').flatMap((p) => p.notes);
          tn.push(ns.filter((n) => offBeat(n.t)).length / ns.length);
          const k = kicks(part(sc, 'drums')!.notes);
          kk.push(k.filter((n) => offBeat(n.t)).length / k.length);
        }
      return { tune: mean(tn), kick: mean(kk) };
    };
    // Measured: 55 %, 63 % and 71 % of tune and bass notes off the beat; 29 %, 52 % and 68 % of kicks.
    const [y0, y5, y1] = [measure(0), measure(0.5), measure(1)];
    expect(y5.tune).toBeGreaterThan(y0.tune + 0.04);
    expect(y1.tune).toBeGreaterThan(y5.tune + 0.04);
    expect(y5.kick).toBeGreaterThan(y0.kick + 0.1);
    expect(y1.kick).toBeGreaterThan(y5.kick + 0.08);
  });

  it('sections: the form has exactly that many sections', () => {
    for (const n of [1, 2, 3, 4])
      for (const s of seeds) {
        expect(new Set(compose(rec('trance', s, { sections: n, bars: 32 })).form).size).toBe(n);
        expect(new Set(compose(rec('horror', s, { sections: n, bars: 16 })).form).size).toBe(n);
      }
    // Fewer phrases than sections: as many as fit.
    expect(new Set(compose(rec('retro', 1, { sections: 4, bars: 8 })).form).size).toBe(2);
  });

  it('drive: denser and grittier at the same loudness (a lower crest factor, measured); 0 changes nothing', () => {
    const crest = (d?: number) => {
      const t = renderTrack(rec('synthwave', 42, { bars: 8, tempo: 120, ...(d === undefined ? {} : { drive: d }) }), { sampleRate: 11025, layer: 'combat' });
      const a = analyse(t);
      return { crest: a.peak / a.rms, db: a.rmsDb };
    };
    // Measured: about 5.2, 3.0 and 2.5.
    const [d0, d5, d1] = [crest(), crest(0.5), crest(1)];
    expect(d5.crest).toBeLessThan(d0.crest * 0.75);
    expect(d1.crest).toBeLessThan(d5.crest);
    expect(Math.abs(d1.db - d0.db)).toBeLessThan(1);
    expect(crest(0).crest).toBe(d0.crest);
  });

  it('blend: the first style’s tune and chords with the second style’s drums, bass and signature parts', () => {
    const sc = compose(rec('horror', 5, { blend: 'metal' }, 'tense'));
    const ids = sc.parts.map((p) => p.id);
    expect(ids).toContain('musicbox');
    expect(ids).toContain('x-drums');
    expect(ids).toContain('x-gtrL');
    expect(sc.parts.find((p) => p.id === 'x-drums')!.inst).toBe('kit-metal');
    expect(sc.parts.filter((p) => p.role === 'drums' && !p.id.startsWith('x-'))).toHaveLength(0);
    // The speed meets in between (two parts the first style, one the second).
    const [h, m] = [GENRE_DEFS.horror.tempo, GENRE_DEFS.metal.tempo];
    expect(sc.bpm).toBeGreaterThanOrEqual(Math.floor((2 * h[0] + m[0]) / 3));
    expect(sc.bpm).toBeLessThanOrEqual(Math.ceil((2 * h[1] + m[1]) / 3));
    // A blend sounds healthy.
    const a = analyse(renderTrack(rec('trance', 2, { blend: 'dnb', bars: 8 }), { sampleRate: 11025, layer: 'combat' }));
    expect(a.bad).toBe(false);
    expect(a.peak).toBeLessThanOrEqual(0.95);
    // Every pair of styles blends into a score with drums and a tune.
    for (const g of NEW)
      for (const b of ['horror', 'retro', 'metal', 'trap'] as GenreId[]) {
        if (g === b) continue;
        const x = compose(rec(g, 9, { blend: b }));
        expect(
          x.parts.some((p) => p.role === 'drums'),
          `${g}+${b}`,
        ).toBe(true);
        expect(
          x.parts.some((p) => p.role === 'lead' || p.role === 'melody' || p.role === 'arp'),
          `${g}+${b}`,
        ).toBe(true);
      }
  });
});

describe('New tune never repeats itself in the new styles', () => {
  it('twelve New tunes a style, as the music window makes them: no two too alike', () => {
    for (const g of NEW) {
      const recent: ReturnType<typeof fingerprint>[] = [];
      let n = 1;
      for (let k = 0; k < 12; k++) {
        const got = freshSeed(rec(g, 1, { vary: 1 }, 'tense'), recent, compose, () => 5000 + 7919 * n++);
        recent.push(got.print);
      }
      let close = 0;
      for (let i = 0; i < recent.length; i++) for (let j = i + 1; j < recent.length; j++) if (similarity(recent[i], recent[j]) >= TOO_ALIKE) close++;
      expect(close, g).toBe(0);
    }
  });

  it('a different piece from each seed (VARY): at most one too-alike pair in 24 seeds a style', () => {
    for (const g of NEW) {
      const prints = Array.from({ length: 24 }, (_, i) => fingerprint(compose(rec(g, 1000 + i * 7919, { vary: 1 }, 'tense'))));
      let close = 0;
      for (let i = 0; i < prints.length; i++) for (let j = i + 1; j < prints.length; j++) if (similarity(prints[i], prints[j]) >= TOO_ALIKE) close++;
      expect(close, g).toBeLessThanOrEqual(1);
      expect(new Set(prints.map((p) => p.form + p.chords.join())).size, g).toBeGreaterThan(18);
    }
  });
});
