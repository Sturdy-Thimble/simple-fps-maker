/**
 * AU (owner, 2026-12-12: "music … needs to automatically be quieter"): a player who never touched the volumes starts
 * with the music under the sound effects; a volume the player set is kept exactly, and the five volumes are still kept
 * together (sfm.play.volumes).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const storage = (init: Record<string, string>) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const load = async (init: Record<string, string>) => {
  const ls = storage(init);
  vi.stubGlobal('localStorage', ls);
  vi.resetModules();
  return { ls, mod: await import('./prefs') };
};

describe('the music volume a player starts with', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('unset: the music starts quieter than the sound effects', async () => {
    const { mod } = await load({});
    const p = mod.prefs();
    expect(p.volMusic).toBe(mod.DEFAULT_MUSIC_VOLUME);
    expect(p.volSfx).toBe(mod.DEFAULT_SFX_VOLUME);
    expect(mod.DEFAULT_MUSIC_VOLUME).toBeLessThan(mod.DEFAULT_SFX_VOLUME);
    expect(mod.DEFAULT_MUSIC_VOLUME).toBeGreaterThanOrEqual(0.4);
    // The other volumes are as they were.
    expect([p.volVoice, p.volMaster, p.volAmbience]).toEqual([1, 1, 1]);
  });

  it('a volume the player set is kept as set, full volume included, and saved with the others', async () => {
    for (const music of [1, 0.8, 0.25, 0]) {
      const { mod } = await load({ 'sfm.play.volumes': JSON.stringify({ music, sfx: 0.7 }) });
      expect(mod.prefs().volMusic).toBe(music);
      expect(mod.prefs().volSfx).toBe(0.7);
    }
    const { ls, mod } = await load({});
    mod.setPrefs({ volSfx: 0.5 });
    // Changing another volume stores the music at its starting level, so it stays there.
    expect(JSON.parse(ls.m.get('sfm.play.volumes')!)).toMatchObject({ music: mod.DEFAULT_MUSIC_VOLUME, sfx: 0.5 });
    mod.setPrefs({ volMusic: 1 });
    expect(JSON.parse(ls.m.get('sfm.play.volumes')!).music).toBe(1);
    const again = await load(Object.fromEntries(ls.m));
    expect(again.mod.prefs().volMusic).toBe(1);
  });
});
