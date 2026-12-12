/**
 * Shared checks for the library tests (split over several files so they run
 * in parallel): every built-in track, every layer, at 22.05 kHz.
 */
import { describe, expect, it } from 'vitest';
import { analyse, MUSIC_LIBRARY, renderTrack } from './index';
import { HI3K_MAX, HI6K_MAX, measureMix } from './measure';
import { LAYER_LUFS, PEAK_CEILING } from './render';

export function checkLibrary(part: number, parts: number): void {
  const size = Math.ceil(MUSIC_LIBRARY.length / parts);
  const tracks = MUSIC_LIBRARY.slice(part * size, (part + 1) * size);
  describe(`library tracks ${part * size + 1} to ${part * size + tracks.length}`, () => {
    for (const t of tracks) {
      it(`${t.id}: loops cleanly in every layer, at a sensible loudness`, () => {
        const layers = (['base', 'tension', 'combat'] as const).map((layer) => renderTrack(t.recipe, { sampleRate: 22050, layer }));
        const stats = layers.map((tr) => analyse(tr));
        const mix = layers.map((tr) => measureMix(tr.left, tr.right, 22050));
        for (let i = 0; i < 3; i++) {
          const a = stats[i];
          expect(layers[i].left.length).toBe(layers[0].left.length);
          expect(a.bad).toBe(false);
          expect(a.loopJump).toBeLessThan(5);
          // AU (owner, 2026-12-12: "needs to automatically be quieter"): the loudness is set to the ear now (LUFS, the
          // layer's own: −18, −17, −16), not as RMS (−17.5, −16.5, −15.5 dBFS, which let a bright tune be 5.6 dB louder
          // to the ear than a dark one). So the RMS window moves down with the music (it was −19 to −13 dBFS) and stays
          // as a sanity check; the LUFS one is the real, tighter check. The peaks stop at the limiter's ceiling (0.9).
          expect(Math.abs(mix[i].lufs - LAYER_LUFS[i])).toBeLessThan(0.5);
          expect(a.rmsDb).toBeGreaterThan(-24);
          expect(a.rmsDb).toBeLessThan(-15);
          expect(a.peak).toBeLessThanOrEqual(PEAK_CEILING + 0.005);
          expect(mix[i].clips).toBe(0);
          expect(mix[i].hi3k).toBeLessThan(HI3K_MAX);
          expect(mix[i].hi6k).toBeLessThan(HI6K_MAX);
          expect(Math.abs(a.dc)).toBeLessThan(0.01);
        }
        expect(stats[2].rms).toBeGreaterThan(stats[0].rms);
        expect(mix[2].lufs).toBeGreaterThan(mix[0].lufs + 1.5);
        expect(layers[0].seconds).toBeGreaterThan(8);
        expect(layers[0].seconds).toBeLessThan(80);
      }, 180000);
    }
  });
}
