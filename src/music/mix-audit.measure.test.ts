// AU (owner, 2026-12-12: "music is super screechy and annoying"): measures the music as the game plays it (22.05 kHz)
// and writes the numbers to a JSON file, so a change to the sound can be compared before and after:
// every built-in tune (calm and fight layers), two made tunes per style at low and high energy, and every stinger in
// every style. For each mix: peak, clips, RMS, LUFS, crest, centroid, energy above 3 and 6 kHz; for each part: its
// share of the mix and of the mix's energy above 3 kHz (which parts make it bright).
//
//   SFM_MUSIC_MEASURE=out.json SFM_MUSIC_GROUP=lib|made|sting npx vitest run src/music/mix-audit.measure.test.ts

import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { compose } from './composer';
import { ALL_MUSIC_GENRES, MOODS, MUSIC_LIBRARY, renderStinger, STINGERS } from './index';
import { maxShortTermLufs, measureMix, powerSpectrum, spectralShape } from './measure';
import { LAYER_LUFS, renderScoreGen, runSync } from './render';
import type { MusicLayer, MusicRecipe } from './types';

const OUT = process.env.SFM_MUSIC_MEASURE;
const GROUP = process.env.SFM_MUSIC_GROUP ?? 'all';
/** Only the tunes whose id matches (a regular expression), for a quick look. */
const ONLY = process.env.SFM_MUSIC_ONLY ? new RegExp(process.env.SFM_MUSIC_ONLY) : null;
const wanted = (id: string) => !ONLY || ONLY.test(id);
const SR = 22050;

/** Two made tunes per style (as the music maker makes them: VARY on), each at low and high energy. */
export function madeRecipes(): MusicRecipe[] {
  const out: MusicRecipe[] = [];
  ALL_MUSIC_GENRES.forEach((g, gi) => {
    const moods = [MOODS[(gi * 3) % MOODS.length].id, MOODS[(gi * 3 + 5) % MOODS.length].id];
    moods.forEach((mood, k) => {
      for (const intensity of [0.2, 0.85]) out.push({ v: 1, name: `${g.id}-${k}`, seed: 1000 + gi * 37 + k * 501, mood, genre: g.id, intensity, vary: 1 });
    });
  });
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function measureRecipe(recipe: MusicRecipe, layer: MusicLayer) {
  const score = compose(recipe);
  const level = layer === 'full' ? score.fullLevel : { base: 0, tension: 1, combat: 2 }[layer];
  const parts: Record<string, unknown>[] = [];
  const raw: { id: string; role: string; inst: string; e: number; h3: number; h6: number; c: number }[] = [];
  const tr = runSync(
    renderScoreGen(score, {
      sampleRate: SR,
      level: level as number,
      loop: true,
      targetDb: LAYER_LUFS[level as number],
      onPart: (p, L, R, g) => {
        let e = 0;
        for (let i = 0; i < L.length; i++) e += L[i] * L[i] + R[i] * R[i];
        const s = spectralShape(powerSpectrum(L, R), SR);
        raw.push({ id: p.id, role: p.role, inst: p.inst, e: e * g * g, h3: s.hi3k, h6: s.hi6k, c: s.centroid });
      },
    }),
  );
  const tot = raw.reduce((a, p) => a + p.e, 0) || 1;
  const hiTot = raw.reduce((a, p) => a + p.e * p.h3, 0) || 1;
  for (const p of raw)
    parts.push({
      id: p.id,
      role: p.role,
      inst: p.inst,
      share: r3(p.e / tot),
      hi3k: r3(p.h3),
      hi6k: r3(p.h6),
      centroid: Math.round(p.c),
      hiShare: r3((p.e * p.h3) / hiTot),
    });
  const m = measureMix(tr.left, tr.right, SR);
  return { ...round(m), seconds: r3(tr.seconds), parts };
}

const round = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? r3(v) : v]));

describe.runIf(!!OUT)('measure the music', () => {
  it('writes every measurement', async () => {
    const out: Record<string, unknown>[] = [];
    if (GROUP === 'all' || GROUP === 'lib')
      for (const t of MUSIC_LIBRARY.filter((x) => wanted(x.id)))
        for (const layer of ['base', 'combat'] as const) out.push({ kind: 'lib', id: t.id, genre: t.recipe.genre, layer, ...measureRecipe(t.recipe, layer) });
    if (GROUP === 'all' || GROUP === 'made')
      for (const r of madeRecipes().filter((x) => wanted(`${x.name}@${x.intensity}`)))
        out.push({ kind: 'made', id: `${r.name}@${r.intensity}`, genre: r.genre, layer: 'full', ...measureRecipe(r, 'full') });
    if (GROUP === 'all' || GROUP === 'sting') {
      const made = madeRecipes().filter((r) => r.intensity > 0.5 && r.name.endsWith('-0') && wanted(r.genre));
      for (const r of made)
        for (const s of STINGERS) {
          const t = renderStinger(s.id, r, { sampleRate: SR });
          out.push({
            kind: 'sting',
            id: `${r.genre}:${s.id}`,
            genre: r.genre,
            layer: 'sting',
            ...round(measureMix(t.left, t.right, SR)),
            seconds: r3(t.seconds),
          });
        }
    }
    if (GROUP === 'sfx') {
      // The game's sounds as the game plays them (through the effects output at 0.5), for the music-under-effects check.
      const { renderGame, withSeed } = await import('../runtime/sound-polish-measure');
      const { OfflineRenderer } = await import('../runtime/sound-offline');
      const { Sounds } = await import('../runtime/sound');
      const ids = ['pistol', 'shotgun', 'rifle', 'pickup', 'hurt', 'zombie_sight', 'soldier_pain', 'key'] as const;
      for (const id of ids) {
        const r = renderGame(id as never, 1, 2, SR);
        out.push({ kind: 'sfx', id, momentary: r3(maxShortTermLufs(r.left, r.right, SR, 0.4)), peak: r3(measureMix(r.left, r.right, SR).peak) });
      }
      for (const run of [false, true]) {
        const r = withSeed(1, () => {
          const ctx = new OfflineRenderer(SR);
          const s = new Sounds(ctx.asContext as unknown as AudioContext, ctx.asContext.destination);
          s.step('concrete', { run, gain: run ? 0.75 : 0.55 });
          return ctx.render(1);
        });
        out.push({
          kind: 'sfx',
          id: run ? 'step-run' : 'step-walk',
          momentary: r3(maxShortTermLufs(r.left, r.right, SR, 0.4)),
          peak: r3(measureMix(r.left, r.right, SR).peak),
        });
      }
    }
    if (GROUP === 'pitch')
      for (const r of [...MUSIC_LIBRARY.map((t) => t.recipe), ...madeRecipes()])
        for (const p of compose(r).parts) {
          if (p.role === 'drums' || p.role === 'perc' || p.notes.length === 0) continue;
          const w = p.notes.reduce((a, n) => a + n.d, 0) || 1;
          const mean = p.notes.reduce((a, n) => a + n.p * n.d, 0) / w;
          const ps = p.notes.map((n) => n.p).sort((a, b) => a - b);
          out.push({
            tune: r.name,
            genre: r.genre,
            id: p.id,
            role: p.role,
            inst: p.inst,
            mean: r3(mean),
            p90: ps[Math.floor(ps.length * 0.9)],
            max: ps[ps.length - 1],
          });
        }
    writeFileSync(OUT!, JSON.stringify(out, null, 1));
  }, 3_600_000);
});
