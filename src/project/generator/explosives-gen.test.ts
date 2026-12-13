/**
 * EX (owner 2026-12-12: "generate explosives appropriate to the theme"): the explosive weapons of the weapon library on
 * generated maps. Each theme gets the ones that fit it (a frontier's dynamite, a base's mines and charges, a techbase's
 * rocket swarm, a station's vortex charge; none in the old worlds, in horror or in the city), and the generator's rules
 * for explosives hold for them as for the old launchers: at most one kind of explosive on a map, never early on the way,
 * never handed out twice, every pickup reachable (the map check proves it) and on walkable floor.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { buildOnce, codeFrom, DEFAULT_CONTEXT, generateMap, normalizeOptions, type GenOptions } from './index';
import { STOREY_SWITCH } from './storeys';
import { themeKit, allThemes } from './catalog';
import { THEMES } from './themes';
import { isAutomatic, roundFactor, weaponCategory } from './weaponMix';
import { getPackWeapon } from '../../assets/weaponPacks';

const NEW = ['dynamite', 'proximity_mine', 'demolition_charge', 'vortex_charge', 'limpet_launcher', 'swarm_launcher', 'cluster_launcher'];
const kitOf = (id: string) => themeKit(THEMES.find((t) => t.id === id)!);
const newIn = (id: string) =>
  kitOf(id)
    .arms.filter((a) => NEW.includes(a.id))
    .map((a) => a.id)
    .sort();

describe('EX: explosives per theme', () => {
  it('every new explosive is an explosive (not automatic), and a heavy weapon', () => {
    for (const id of NEW) {
      expect(weaponCategory(id), id).toBe('explosive');
      expect(isAutomatic(id), id).toBe(false);
    }
    for (const t of allThemes())
      for (const a of themeKit(t).arms.filter((x) => NEW.includes(x.id))) expect(a.tier, `${t.id} ${a.id}`).toBeGreaterThanOrEqual(4);
  });

  it('each theme gets the explosives that fit it', () => {
    expect(newIn('western')).toEqual(['dynamite']);
    expect(newIn('zombie')).toEqual(['dynamite']);
    expect(newIn('postapoc')).toEqual(['dynamite']);
    expect(newIn('scifi')).toEqual(['vortex_charge']);
    expect(newIn('hell')).toEqual(['limpet_launcher', 'swarm_launcher']);
    expect(newIn('military')).toEqual(['cluster_launcher', 'demolition_charge', 'dynamite', 'limpet_launcher', 'proximity_mine', 'swarm_launcher']);
    expect(newIn('industrial')).toEqual(['cluster_launcher', 'demolition_charge', 'dynamite', 'limpet_launcher', 'proximity_mine', 'swarm_launcher']);
    // None in the old worlds (no explosives before gunpowder), in horror (tension, not firepower), the city or the wild.
    for (const id of ['fantasy', 'ancient', 'prehistoric', 'horror', 'urban', 'wilderness']) expect(newIn(id), id).toEqual([]);
    // The sci-fi theme still has only weapons that use energy cells (the vortex charge does).
    for (const a of kitOf('scifi').arms) expect(a.ammo === null || a.ammo === 'cells', a.id).toBe(true);
    expect(getPackWeapon('vortex_charge')!.base).toBe('plasma');
  });
});

describe('EX: explosives on generated maps keep the generator rules', () => {
  const CODES = ['AAAA-AAAA', 'K7QM-29XA', 'BCDE-2345', 'MNPQ-RSTU', 'WPN1-0001', 'WPN2-0002'];
  const seen = new Set<string>();
  for (const theme of ['military', 'industrial', 'hell', 'western', 'zombie', 'scifi'])
    it(`${theme}: one explosive kind at most, not early on the way, reachable on walkable floor (6 codes, small and medium)`, () => {
      for (const code of CODES)
        for (const size of ['small', 'medium'] as const) {
          const o: Partial<GenOptions> = { theme, code, size, mode: 'campaign', difficulty: 'medium', weapons: 'theme', music: false };
          const r = generateMap(o);
          const what = `${theme} ${code} ${size}`;
          expect(r.ok, `${what}: ${r.check.failures.join(' | ')}`).toBe(true);
          const things = r.level.floors.flatMap((fl, fi) => fl.things.map((t) => ({ t, fl, fi })));
          const booms = things.filter(({ t }) => t.type.startsWith('weapon_') && weaponCategory(t.type.slice(7)) === 'explosive');
          const kinds = new Set(booms.map(({ t }) => t.type.slice(7)));
          expect(kinds.size, `${what}: explosive kinds ${[...kinds]}`).toBeLessThanOrEqual(1);
          for (const { t, fl } of booms) {
            seen.add(t.type.slice(7));
            const x = Math.floor(t.x);
            const y = Math.floor(t.y);
            expect(fl.cells[y * fl.width + x]?.kind, `${what}: ${t.type} on floor`).toBe('floor');
          }
          // The map check finds every thing reachable (a pickup in a wall or shut away fails it).
          expect(
            r.check.failures.filter((f) => /reach|weapon/i.test(f)),
            what,
          ).toEqual([]);
        }
    });

  it('the new explosives do turn up on generated maps', () => {
    expect([...seen].filter((id) => NEW.includes(id)).length, `seen: ${[...seen]}`).toBeGreaterThan(0);
  });
});

describe('BD-12: the ammunition a map counts for its explosives (populate.ts roundDamage, weaponMix.ts roundFactor)', () => {
  it('a vortex charge shares its damage between the 15 cells a throw takes; a salvo and a cluster count every blast; others as before', () => {
    expect(roundFactor('vortex_charge')).toBeCloseTo(1 / 15);
    expect(roundFactor('swarm_launcher')).toBe(5);
    expect(roundFactor('cluster_launcher')).toBe(4);
    for (const id of ['dynamite', 'proximity_mine', 'demolition_charge', 'limpet_launcher', 'rocket', 'grenade', 'multi_rocket', 'plasma', 'shotgun'])
      expect(roundFactor(id), id).toBe(1);
  });

  // The storeys test's first variations (random theme, towers on and off), and a few codes of every theme that has
  // the new explosives: none fails its check on too much (or too little) ammunition. UZWQ-ERB2 (towers on) counted one
  // box of energy cells as 40 × 110 (the vortex charge's damage a cell) and failed at 5.42× the enemies' health.
  const was = { ...STOREY_SWITCH };
  afterAll(() => Object.assign(STOREY_SWITCH, was));
  it('first variations: no map fails on its ammunition (UZWQ-ERB2 and codes of the themes with explosives)', () => {
    const SETTINGS = ['indoor', 'fortress', 'town', 'mixed'] as const;
    const opts: Partial<GenOptions>[] = [];
    for (let k = 0; k < 8; k++)
      opts.push({
        mode: 'campaign',
        size: k % 2 ? 'large' : 'medium',
        setting: SETTINGS[Math.floor(k / 2) % 4],
        code: codeFrom(5200 + k * 11),
        theme: 'random',
      });
    expect(opts.map((o) => o.code)).toContain('UZWQ-ERB2');
    for (const theme of ['military', 'industrial', 'hell', 'scifi', 'western', 'zombie', 'postapoc'])
      for (const code of ['UZWQ-ERB2', 'K7QM-29XA', 'MNPQ-RSTU']) opts.push({ mode: 'campaign', size: 'medium', code, theme });
    const bad: string[] = [];
    for (const o of opts) {
      const g = normalizeOptions(o);
      for (const towers of [false, true]) {
        STOREY_SWITCH.on = towers;
        STOREY_SWITCH.stack = true;
        STOREY_SWITCH.roofs = false;
        STOREY_SWITCH.bridges = false;
        const r = buildOnce(g, DEFAULT_CONTEXT, 0);
        for (const f of r.check.failures) if (/ammunition/.test(f)) bad.push(`${o.theme} ${o.code} ${o.setting ?? ''} towers ${towers}: ${f}`);
        // One kind of explosive at most, the secret closet's too (a random mix's closet could add a second).
        const ids = r.level.floors.flatMap((fl) => fl.things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)));
        const kinds = new Set(ids.filter((id) => weaponCategory(id) === 'explosive'));
        if (kinds.size > 1) bad.push(`${o.theme} ${o.code} towers ${towers}: explosives ${[...kinds]}`);
      }
    }
    expect(bad).toEqual([]);
  }, 300_000);
});

describe('EX-10: the last ammunition a map needs is spread out, not stacked at one way in (populate.ts, the LVL top-up)', () => {
  it('co-op Insane, military MNPQ-RSTU (its multi-rocket launcher needs many boxes of 3 rockets): no two boxes side by side', () => {
    const r = generateMap({ mode: 'coop', size: 'medium', difficulty: 'insane', code: 'MNPQ-RSTU', theme: 'military', complexity: 3, music: false });
    expect(r.ok, r.check.failures.join(' | ')).toBe(true);
    const ammo = r.level.floors[0].things.filter((t) => t.type.startsWith('ammo_'));
    expect(ammo.length).toBeGreaterThan(3);
    // Before: five boxes of rockets in a row, 1 cell apart, at the first room's way in.
    for (const t of ammo) {
      const gap = Math.min(...ammo.filter((u) => u !== t).map((u) => Math.hypot(u.x - t.x, u.y - t.y)));
      expect(gap, `${t.type} at ${t.x}, ${t.y}`).toBeGreaterThan(3);
    }
  }, 60_000);
});
