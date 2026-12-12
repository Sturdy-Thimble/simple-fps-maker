/**
 * MX (owner, 2026-12-12): tunes made before the new styles, instruments and settings sound exactly as they did.
 * These hashes were taken from the code as it was before that work (commit 86f9fed): the 40 built-in tunes as recipes,
 * composed and composed with VARY; every old style in every mood (three seeds, two energies, with and without VARY);
 * six rendered layers and every stinger, sample for sample. A recipe without the new fields must make the same music.
 * If a change to how old tunes sound is ever wanted on purpose, say so and take new hashes; never to make this pass.
 *
 * AU (owner, 2026-12-12: "music is super screechy and annoying. needs to automatically be quieter and use less annoying
 * synths"; "needs better overall mixing"): wanted on purpose. The six rendered layers and the seven stingers were
 * re-taken after that work (gentler patches, quieter cymbals, bright lines an octave lower at render time, the reverb
 * and echo sends cleaned, the master set to LUFS with a treble shelf and centred lows, the limiter's one-shot start
 * fixed). Only rendering changed: every composition hash above and below (the notes, the 40 tunes, every old style in
 * every mood, with and without VARY) is the one taken at 86f9fed, unchanged.
 */
import { describe, expect, it } from 'vitest';
import { cleanRecipe, compose, MOODS, MUSIC_LIBRARY, renderStinger, renderTrack, STINGERS, type GenreId, type MusicRecipe } from './index';
import { hashString } from './rng';

const BEFORE: Record<string, string> = {
  'lib:hospital-ward': 'f6bfb978',
  'libvary:hospital-ward': 'db40a645',
  'libclean:hospital-ward': 'bf0735b2',
  'lib:demon-base': '3876947a',
  'libvary:demon-base': '29300537',
  'libclean:demon-base': '3a3f285a',
  'lib:military-bunker': '49c0fd72',
  'libvary:military-bunker': '5b9dd1c7',
  'libclean:military-bunker': '1399479a',
  'lib:scifi-station': 'd838fde',
  'libvary:scifi-station': 'a2d9ba2',
  'libclean:scifi-station': '345ce7b6',
  'lib:fantasy-keep': 'a96ec937',
  'libvary:fantasy-keep': '8b6cb12c',
  'libclean:fantasy-keep': 'd20910f5',
  'lib:frozen-outpost': '2f7e9e75',
  'libvary:frozen-outpost': '8f7d8e12',
  'libclean:frozen-outpost': 'fb55b602',
  'lib:title-theme': '5017f92d',
  'libvary:title-theme': 'efab24ad',
  'libclean:title-theme': '9f259f8b',
  'lib:boss-fight': '1ef1a4ae',
  'libvary:boss-fight': 'ade4f419',
  'libclean:boss-fight': 'c6571a41',
  'lib:blast-radius': 'ea29a7c4',
  'libvary:blast-radius': '8e62cf8f',
  'libclean:blast-radius': 'b9530eba',
  'lib:tech-base': '934c3a89',
  'libvary:tech-base': '4e2d8a35',
  'libclean:tech-base': '863cb2c2',
  'lib:sewer-crawl': '88b68325',
  'libvary:sewer-crawl': 'a6e3c98b',
  'libclean:sewer-crawl': '4aa605be',
  'lib:last-stand': '446b1a6d',
  'libvary:last-stand': '64b2080e',
  'libclean:last-stand': '152f36c7',
  'lib:arena-of-ash': '88f71d9d',
  'libvary:arena-of-ash': 'c5bca7b5',
  'libclean:arena-of-ash': 'bdf95ee7',
  'lib:steel-rain': '750d6e6d',
  'libvary:steel-rain': 'b76c44f8',
  'libclean:steel-rain': '52cb2f1',
  'lib:hell-gate': '121f843f',
  'libvary:hell-gate': '72d3ead2',
  'libclean:hell-gate': 'e13d76d8',
  'lib:march-of-iron': '28c9c623',
  'libvary:march-of-iron': '59fe2a2a',
  'libclean:march-of-iron': 'd1e33a2f',
  'lib:victory-parade': '2cd10afc',
  'libvary:victory-parade': '74626dd3',
  'libclean:victory-parade': '57c37e3e',
  'lib:beachhead': '29f66b36',
  'libvary:beachhead': '57025a49',
  'libclean:beachhead': '7136b749',
  'lib:fallen-comrades': 'f82d95ef',
  'libvary:fallen-comrades': 'dcfe3c95',
  'libclean:fallen-comrades': '85dbd8e1',
  'lib:neon-corridor': 'be65a2d9',
  'libvary:neon-corridor': 'b593443e',
  'libclean:neon-corridor': '71f70b6a',
  'lib:lost-signal': 'ef5a87ed',
  'libvary:lost-signal': 'f12e1a28',
  'libclean:lost-signal': '494ee34e',
  'lib:reactor-breach': '35a508c',
  'libvary:reactor-breach': 'cacaaca7',
  'libclean:reactor-breach': '6c05b363',
  'lib:starfall': 'a7bae65b',
  'libvary:starfall': 'c46710fe',
  'libclean:starfall': '8a52a7f3',
  'lib:hydroponics-bay': 'd71a6c81',
  'libvary:hydroponics-bay': '1bea7378',
  'libclean:hydroponics-bay': '186e9a7',
  'lib:the-hearth': '961feae4',
  'libvary:the-hearth': '70130404',
  'libclean:the-hearth': 'fb2352ef',
  'lib:dragon-pass': '6547fa10',
  'libvary:dragon-pass': 'ceccab8c',
  'libclean:dragon-pass': 'c2480e68',
  'lib:the-crypt': '641f34e7',
  'libvary:the-crypt': '3abaeb4b',
  'libclean:the-crypt': '3ad7810b',
  'lib:ruins-in-rain': '4eae196a',
  'libvary:ruins-in-rain': '4bea7446',
  'libclean:ruins-in-rain': '8bcf3979',
  'lib:the-basement': 'ff261df2',
  'libvary:the-basement': 'f972f5a8',
  'libclean:the-basement': '38bd15a7',
  'lib:something-follows': '98a64ada',
  'libvary:something-follows': '7366d2f2',
  'libclean:something-follows': '51f9957f',
  'lib:requiem': 'abea6fdf',
  'libvary:requiem': '8e18895e',
  'libclean:requiem': '2a741506',
  'lib:assembly-line': '755c9be',
  'libvary:assembly-line': '7b14426',
  'libclean:assembly-line': '878a223f',
  'lib:blood-forge': '9068e92e',
  'libvary:blood-forge': '7fc5e49a',
  'libclean:blood-forge': 'af89bcf6',
  'lib:last-light': '8ca64597',
  'libvary:last-light': 'aa1a4522',
  'libclean:last-light': 'ac9a6b5b',
  'lib:the-hunt': '9c490f94',
  'libvary:the-hunt': '61ffbbdb',
  'libclean:the-hunt': '7467af52',
  'lib:quiet-menu': 'da5d9bf9',
  'libvary:quiet-menu': '38b14b4c',
  'libclean:quiet-menu': 'a75bc3d',
  'lib:dark-menu': 'd6a2613e',
  'libvary:dark-menu': '2c61e252',
  'libclean:dark-menu': '11101a44',
  'lib:end-credits': 'eb0a23d7',
  'libvary:end-credits': '8139850b',
  'libclean:end-credits': '8bba2036',
  'lib:wild-country': '83637e0f',
  'libvary:wild-country': 'f5100586',
  'libclean:wild-country': 'd227fbc8',
  'lib:first-hunters': '54513be8',
  'libvary:first-hunters': '50e8a315',
  'libclean:first-hunters': '9a289f0f',
  'genre:horror': '847efbde',
  'genre:industrial': 'c85691db',
  'genre:action': '67df9d32',
  'genre:military': '94fad5b8',
  'genre:scifi': '33893fa',
  'genre:retro': 'c312e1b6',
  'genre:fantasy': 'ca4e7edd',
  'genre:survival': 'dda4f894',
  'genre:menu': '6704d21d',
  // AU (2026-12-12): re-taken after the new mix (see the note at the top). At 86f9fed they were 65f9fe9e, d705fcf4,
  // d84a35e9, ecb785e6, ce0b7129, e4e18d63 and 7f576028, 7d9900bf, b639c12f, 633d419a, 6411524d, aadf7435, 7792cbb2.
  'render:r1:base': '5d933f5a',
  'render:r1:tension': '836b2a2e',
  'render:r1:combat': '5e250fa1',
  'render:r2:base': '4a40adff',
  'render:r2:tension': '26878cf1',
  'render:r2:combat': '6f57c660',
  'stinger:victory': '85efb299',
  'stinger:death': 'a72fc0c7',
  'stinger:secret': 'b68baeb',
  'stinger:item': '91f28184',
  'stinger:boss': '380deb1e',
  'stinger:level-start': '45c4883b',
  'stinger:danger': 'a9f7c8bd',
};

const OLD_GENRES: GenreId[] = ['horror', 'industrial', 'action', 'military', 'scifi', 'retro', 'fantasy', 'survival', 'menu'];
const h = (s: string) => hashString(s).toString(16);
const samples = (a: Float32Array) => Array.from(a, (x) => Math.round(x * 1e5)).join(',');

describe('tunes made before the new styles and settings are unchanged', () => {
  it('the 40 built-in tunes compose, vary and clean exactly as before', () => {
    const old = MUSIC_LIBRARY.slice(0, 40);
    expect(old.map((t) => t.id)).toEqual(
      Object.keys(BEFORE)
        .filter((k) => k.startsWith('lib:'))
        .map((k) => k.slice(4)),
    );
    for (const t of old) {
      expect(h(JSON.stringify(compose(t.recipe))), t.id).toBe(BEFORE['lib:' + t.id]);
      expect(h(JSON.stringify(compose({ ...t.recipe, vary: 1 }))), t.id + ' vary').toBe(BEFORE['libvary:' + t.id]);
      expect(h(JSON.stringify(cleanRecipe(t.recipe))), t.id + ' clean').toBe(BEFORE['libclean:' + t.id]);
    }
  }, 120_000);

  it('every old style, in every mood, composes exactly as before', () => {
    for (const g of OLD_GENRES) {
      const parts: string[] = [];
      for (const m of MOODS)
        for (const seed of [1, 77, 4242])
          for (const intensity of [0.2, 0.8])
            for (const vary of [false, true]) {
              const r: MusicRecipe = { v: 1, name: 'p', seed, mood: m.id, genre: g, intensity, ...(vary ? { vary: 1 as const } : {}) };
              parts.push(JSON.stringify(compose(r)));
            }
      expect(h(parts.join('|')), g).toBe(BEFORE['genre:' + g]);
    }
  }, 120_000);

  it('renders the same samples, layer by layer, and the same stingers', () => {
    const r1: MusicRecipe = { v: 1, name: 'R1', seed: 42, mood: 'driving', genre: 'retro', intensity: 0.7, tempo: 140, bars: 8 };
    const r2: MusicRecipe = { v: 1, name: 'R2', seed: 9, mood: 'dread', genre: 'action', intensity: 0.9, bars: 8, vary: 1, reverb: 0.4, swing: 0.2 };
    for (const [name, r] of [
      ['r1', r1],
      ['r2', r2],
    ] as const)
      for (const layer of ['base', 'tension', 'combat'] as const) {
        const tr = renderTrack(r, { sampleRate: 8000, layer });
        expect(h(samples(tr.left) + '|' + samples(tr.right)), `${name} ${layer}`).toBe(BEFORE[`render:${name}:${layer}`]);
      }
    for (const s of STINGERS) expect(h(samples(renderStinger(s.id, r1, { sampleRate: 8000 }).left)), s.id).toBe(BEFORE['stinger:' + s.id]);
  }, 120_000);

  it('a recipe with the new settings set to nothing (or drive 0) makes the same samples as one without them', () => {
    const r: MusicRecipe = { v: 1, name: 'R', seed: 5, mood: 'tense', genre: 'scifi', intensity: 0.6, bars: 8, tempo: 120 };
    const plain = renderTrack(r, { sampleRate: 8000, layer: 'combat' });
    const set = renderTrack({ ...r, drive: 0, blend: 'scifi' }, { sampleRate: 8000, layer: 'combat' });
    expect(samples(set.left)).toBe(samples(plain.left));
    expect(samples(set.right)).toBe(samples(plain.right));
  }, 120_000);
});
