import { describe, expect, it } from 'vitest';
import { planCampaign } from './bible';
import { missionOptions, missionBrief } from './build';
import { missionEnvironment } from './environments';
import { normalizeSettings } from './settings';
import { STUB_STORY } from './storyEntry';
import { gameplayStory } from './gameplay';
import { generateMap } from '../generator';

const optionsOf = (settings: Parameters<typeof planCampaign>[0]) => {
  const { bible } = planCampaign(settings, STUB_STORY);
  return bible.outline.map((_, i) => ({ bible, i, opts: missionOptions(bible, i, missionBrief(bible, i, gameplayStory(bible, i))) }));
};

describe('campaign environments (ENV)', () => {
  it('classic (absent) settings give every mission exactly the options it had', () => {
    const base = { length: 6, genre: 'urban' as const, seed: 'ENV-CLASSIC', mapSize: 'medium' as const };
    const before = optionsOf(base).map((x) => x.opts);
    const classic = optionsOf({ ...base, environments: 'classic' }).map((x) => x.opts);
    expect(classic).toEqual(before);
    for (const o of before) {
      expect(o.liquids).toBeUndefined();
      expect(o.underground).toBeUndefined();
    }
  });

  it('varied settings give missions buildings, levels underground, liquids, and a bigger last map', () => {
    const varied = optionsOf({ length: 8, genre: 'urban', seed: 'ENV-VARIED', mapSize: 'medium', environments: 'varied' }).map((x) => x.opts);
    expect(varied.every((o) => o.liquids === 'some' || o.liquids === 'lots')).toBe(true);
    expect(varied.some((o) => o.structure)).toBe(true);
    expect(varied[varied.length - 1].size).toBe('large');
    // Not all the same: at least two different kinds of build across the campaign.
    expect(new Set(varied.map((o) => `${o.structure ?? '-'}:${o.underground ?? '-'}`)).size).toBeGreaterThan(1);
  });

  it('a building place gains floors over the campaign; underground places get levels under them', () => {
    const early = missionEnvironment({ kind: 'hospital', theme: 'zombie' }, 0, false, false, 'C1', 'medium');
    const late = missionEnvironment({ kind: 'hospital', theme: 'zombie' }, 1, true, true, 'C2', 'medium');
    expect(early.structure).toBe('building');
    expect(late.floors!).toBeGreaterThan(early.floors!);
    const bunker = missionEnvironment({ kind: 'command_bunker', theme: 'military' }, 0.8, false, false, 'C3', 'large');
    expect(bunker).toMatchObject({ underground: 'deep', undergroundKind: 'bunker' });
    const volcano = missionEnvironment({ kind: 'volcanic_valley', theme: 'prehistoric' }, 0.5, false, false, 'C4', 'large');
    expect(volcano.liquidKinds).toContain('lava');
    expect(volcano.pits).toBe('some');
    const office = missionEnvironment({ kind: 'office_tower', theme: 'urban' }, 0.2, false, false, 'C5', 'medium');
    expect(office.liquidKinds ?? []).not.toContain('lava');
  });

  it("a campaign description's environment words reach every mission", () => {
    const o = missionEnvironment({ kind: 'factory', theme: 'industrial' }, 0.5, false, false, 'C6', 'medium', 'A campaign through flooded factories with toxic waste and deep sewers.');
    expect(o.liquidKinds).toEqual(expect.arrayContaining(['toxic', 'water']));
    expect(o.underground).toBe('deep');
    expect(o.undergroundKind).toBe('sewer');
  });

  it('settings read back keep varied, classic and the Huge size; unknown values are dropped', () => {
    expect(normalizeSettings({ environments: 'varied', mapSize: 'huge' })).toMatchObject({ environments: 'varied', mapSize: 'huge' });
    expect(normalizeSettings({ environments: 'classic' }).environments).toBe('classic');
    expect(normalizeSettings({ environments: 'weird' }).environments).toBeUndefined();
  });

  it('a varied mission map is made and passes the checks', () => {
    const all = optionsOf({ length: 4, genre: 'urban', seed: 'ENV-BUILD', mapSize: 'small', environments: 'varied' });
    const pick = all.find((x) => x.opts.structure === 'building') ?? all[0];
    const r = generateMap({ ...pick.opts, music: false });
    expect(r.ok).toBe(true);
  }, 60000);
});
