/**
 * AU (owner, 2026-12-12: "music is super screechy and annoying. needs to automatically be quieter and use less annoying
 * synths"; "music needs better overall mixing engineering and sound selection"). The mix, measured, in every style:
 * as loud to the ear as its layer asks (LUFS), under the peak ceiling with no clipping, and not shrill (the share of
 * the sound above 3 kHz and 6 kHz kept low). Before this work tunes ran from −18 to −12.5 LUFS, a bell tune had 39% of
 * its sound above 3 kHz, and stingers reached −8.5 LUFS with 38% above 3 kHz.
 */
import { describe, expect, it, vi } from 'vitest';
import { loudnessLufs, monoLows } from './effects';
import { ALL_MUSIC_GENRES, MOODS, renderStinger, renderTrack, STINGERS, type GenreId, type MoodId, type MusicRecipe } from './index';
import { HI3K_MAX, HI6K_MAX, integratedLufs, measureMix } from './measure';
import { BELL_CEILING, BRIGHT_CEILING, LAYER_LUFS, PEAK_CEILING, registerShift, STINGER_LUFS } from './render';

vi.setConfig({ testTimeout: 300_000 });

const SR = 22050;

const recipe = (genre: GenreId, gi: number, intensity: number): MusicRecipe => ({
  v: 1,
  name: 'AU',
  seed: 300 + gi * 17,
  mood: MOODS[gi % MOODS.length].id as MoodId,
  genre,
  intensity,
  bars: 8,
});

describe('the mix in every style', () => {
  const half = Math.ceil(ALL_MUSIC_GENRES.length / 2);
  for (const [name, genres] of [
    ['first half', ALL_MUSIC_GENRES.slice(0, half)],
    ['second half', ALL_MUSIC_GENRES.slice(half)],
  ] as const)
    it(`calm and in combat (${name}): at the layer's loudness, under the ceiling, not shrill`, () => {
      for (const g of genres) {
        const gi = ALL_MUSIC_GENRES.indexOf(g);
        for (const [layer, li, intensity] of [
          ['base', 0, 0.25],
          ['combat', 2, 0.85],
        ] as const) {
          const t = renderTrack(recipe(g.id, gi, intensity), { sampleRate: SR, layer });
          const m = measureMix(t.left, t.right, SR);
          const what = `${g.id} ${layer}`;
          expect(Math.abs(m.lufs - LAYER_LUFS[li]), what).toBeLessThan(0.5);
          expect(m.peak, what).toBeLessThanOrEqual(PEAK_CEILING + 0.005);
          expect(m.clips, what).toBe(0);
          expect(m.hi3k, what).toBeLessThan(HI3K_MAX);
          expect(m.hi6k, what).toBeLessThan(HI6K_MAX);
        }
      }
    });
});

describe('stingers', () => {
  it('every stinger, in styles from soft to bright: at the stinger loudness, under the ceiling, not shrill', () => {
    for (const g of ['horror', 'retro', 'chiptune', 'trap', 'sixteen-bit', 'metal'] as GenreId[]) {
      const r = recipe(g, 3, 0.8);
      for (const s of STINGERS) {
        const t = renderStinger(s.id, r, { sampleRate: SR });
        const m = measureMix(t.left, t.right, SR);
        const what = `${g} ${s.id}`;
        expect(Math.abs(m.lufs - STINGER_LUFS), what).toBeLessThan(1);
        expect(m.peak, what).toBeLessThanOrEqual(PEAK_CEILING + 0.005);
        expect(m.clips, what).toBe(0);
        expect(m.hi3k, what).toBeLessThan(HI3K_MAX);
        expect(m.hi6k, what).toBeLessThan(HI6K_MAX);
      }
    }
  });
});

describe('the mix tools', () => {
  it('the loudness meter reads a 1 kHz tone at −20 dBFS in both channels as −20 LUFS (ITU-R BS.1770)', () => {
    const n = SR * 3;
    const L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = 0.1 * Math.sin((2 * Math.PI * 997 * i) / SR);
    const R = L.slice();
    expect(loudnessLufs(L, R, n, SR, true, new Float32Array(n))).toBeCloseTo(-20, 0);
    expect(integratedLufs(L, R, SR)).toBeCloseTo(-20, 0);
    // The same at the low rate the editor's quick previews use.
    const n2 = 11025 * 3;
    const L2 = new Float32Array(n2);
    for (let i = 0; i < n2; i++) L2[i] = 0.1 * Math.sin((2 * Math.PI * 997 * i) / 11025);
    expect(loudnessLufs(L2, L2.slice(), n2, 11025, true, new Float32Array(n2))).toBeCloseTo(-20, 0);
  });

  it('the low end is centred: a bass panned to one side comes out in both, the highs keep their place', () => {
    const n = SR * 2;
    const tone = (f: number) => Array.from({ length: n }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / SR));
    const side = (f: number) => {
      const L = Float32Array.from(tone(f));
      const R = new Float32Array(n);
      monoLows(L, R, n, SR, 140, true, new Float32Array(n));
      let l = 0;
      let r = 0;
      for (let i = n / 2; i < n; i++) {
        l += L[i] * L[i];
        r += R[i] * R[i];
      }
      return 10 * Math.log10(r / l);
    };
    // 50 Hz: within 2 dB between the sides (was all on the left). 2 kHz: still on the left (the side's high-pass turns
    // the phase a little, so about −25 dB leaks across: the place is kept).
    expect(Math.abs(side(50))).toBeLessThan(2);
    expect(side(2000)).toBeLessThan(-20);
  });

  it('a bright synth line written high plays an octave lower; a low one, a bass, drums and soft voices stay', () => {
    const notes = (p: number) => Array.from({ length: 16 }, (_, i) => ({ t: i * 0.5, d: 0.4, p, v: 0.8 }));
    expect(registerShift({ inst: 'chip-pulse', role: 'melody', notes: notes(BRIGHT_CEILING + 8) })).toBe(-12);
    expect(registerShift({ inst: 'lead-square', role: 'lead', notes: notes(BRIGHT_CEILING + 1) })).toBe(-12);
    expect(registerShift({ inst: 'lead-square', role: 'lead', notes: notes(BRIGHT_CEILING) })).toBe(0);
    expect(registerShift({ inst: 'chip-pulse', role: 'bass', notes: notes(88) })).toBe(0);
    expect(registerShift({ inst: 'music-box', role: 'melody', notes: notes(88) })).toBe(0);
    expect(registerShift({ inst: 'guitar-lead', role: 'lead', notes: notes(80) })).toBe(0);
    expect(registerShift({ inst: 'kit-chip', role: 'drums', notes: notes(88) })).toBe(0);
    expect(registerShift({ inst: 'chip-pulse', role: 'melody', notes: [] })).toBe(0);
    // A bell only above C6 (the highest chimes); the tunes' bells stay.
    expect(registerShift({ inst: 'bell', role: 'lead', notes: notes(BELL_CEILING + 7) })).toBe(-12);
    expect(registerShift({ inst: 'bell', role: 'melody', notes: notes(BELL_CEILING - 2) })).toBe(0);
  });
});
