/**
 * COMBAT (owner 2026-12-12), Part 2: weapon metadata. Every weapon carries its category, dual wielding, penetration and
 * swing, from its kind as it comes (src/project/weaponMeta.ts) or from its own data; adding a weapon needs data only;
 * the creator's changes are saved only when made, and old projects load exactly as before. Parts 10 and 11: the themed
 * loadouts gain Fantasy, with real library weapons and fallbacks.
 */
import { describe, expect, it } from 'vitest';
import { parseWeaponPack } from '../assets/weaponPacks';
import { createLevel, defaultSettings } from '../project/defaults';
import { LOADOUTS, loadoutOf, resolveLoadout, withLoadout } from '../project/gameMode';
import { setMapPlayerStart } from '../project/maps';
import { createRoom } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { isMelee, isWeapon, normalizeRules, startWeapons, weaponSettingsOf, withWeaponSettings, WEAPON_AMMO } from '../project/rules';
import { emptyStory } from '../project/story';
import { dualCadence, falloffDefault, hitsPerShot, meleeStyleOf, readCombatSettings } from '../project/weaponMeta';
import type { GameSettings, WeaponId } from '../project/types';
import { WEAPONS, packWeaponDef } from './weapons';

const def = (id: string) => WEAPONS[id as WeaponId];

describe('category and dual wielding', () => {
  it('pistols, revolvers, SMGs, shotguns and assault rifles may be carried two at once; launchers, bows, snipers, miniguns and melee may not', () => {
    for (const w of [
      'pistol',
      'magnum',
      'smg',
      'shotgun',
      'double',
      'rifle',
      'compact_pistol',
      'service_revolver',
      'military_smg',
      'tactical_shotgun',
      'military_rifle',
    ])
      expect(def(w).dual?.allowed, w).toBe(true);
    for (const w of ['rocket', 'grenade', 'sniper', 'minigun', 'shortbow', 'crossbow', 'knife', 'axe', 'arming_sword', 'hunting_rifle', 'lmg', 'throwing_rock'])
      expect(def(w).dual?.allowed, w).toBe(false);
    // Already drawn as a pair: not doubled again.
    expect(def('dual_pistols').dual?.allowed).toBe(false);
    expect(def('dual_smgs').dual?.allowed).toBe(false);
  });

  it('every weapon has a category and a dual entry; the hands take turns at 0.8 of the weapon’s own wait', () => {
    for (const d of Object.values(WEAPONS)) {
      expect(d.category, d.id).toBeTruthy();
      expect(d.dual, d.id).toBeTruthy();
      expect(d.dual!.cadence, d.id).toBeCloseTo(dualCadence(d.rate), 6);
      // (Deliberate, not a machine gun: two together fire at most about a quarter faster than one, as they come.)
      if (d.dual!.allowed) expect(1 / d.dual!.cadence, d.id).toBeLessThanOrEqual((1 / d.rate) * 1.26);
    }
    expect(def('pistol').category).toBe('pistol');
    expect(def('magnum').category).toBe('revolver');
    expect(def('sniper').category).toBe('sniper');
    expect(def('knife').category).toBe('melee');
    // (0.8 of its 0.3 s wait: INT-3.)
    expect(def('pistol').dual).toEqual({ allowed: true, cadence: 0.24 });
  });

  it('in the game the cadence follows the creator’s shots per second', () => {
    const s = defaultSettings('', 'x');
    const faster = { ...s, weapons: withWeaponSettings(s.weapons, 'pistol', { ...weaponSettingsOf(s, 'pistol'), shotsPerSecond: 5 }) };
    const g = headlessGame(room(), { settings: faster, story: emptyStory() });
    expect(g.defs.pistol.dual).toEqual({ allowed: true, cadence: 0.16 });
  });
});

describe('penetration, falloff and swing as they come', () => {
  it('snipers and high-powered rifles go through enemies; pistols, shotguns, assault rifles and launchers do not', () => {
    expect(def('sniper').penetration).toEqual({ enemies: 2, keep: 70, walls: 0 });
    expect(def('anti_materiel').penetration).toEqual({ enemies: 3, keep: 80, walls: 0 });
    expect(def('battle_rifle').penetration).toEqual({ enemies: 1, keep: 50, walls: 0 });
    expect(def('marksman_rifle').penetration?.enemies).toBe(1);
    for (const w of ['pistol', 'magnum', 'shotgun', 'rifle', 'smg', 'minigun', 'rocket', 'plasma', 'longbow']) expect(def(w).penetration, w).toBeUndefined();
    // Bows and crossbows keep theirs where they were: archery.pierce in Game settings (the same idea for arrows).
    expect(weaponSettingsOf(defaultSettings('', 'x'), 'longbow').archery?.pierce).toBe(1);
    // Never through walls as they come.
    for (const d of Object.values(WEAPONS)) expect(d.penetration?.walls ?? 0, d.id).toBe(0);
  });

  it('shotguns lose damage with distance as they come; one-bullet guns do not (as before)', () => {
    expect(falloffDefault(7, 24)).toEqual({ start: 12, end: 24, min: 50 });
    expect(falloffDefault(1, 40)).toBeUndefined();
    const g = headlessGame(room(), { settings: defaultSettings('', 'x'), story: emptyStory() });
    expect(g.defs.shotgun.hit?.falloff).toEqual({ start: 12, end: 24, min: 50 });
    expect(g.defs.double.hit?.falloff).toEqual({ start: 10, end: 20, min: 50 });
    expect(g.defs['slug_shotgun' as WeaponId].hit).toBeUndefined();
    for (const w of ['pistol', 'rifle', 'sniper', 'magnum', 'knife'] as WeaponId[]) expect(g.defs[w].hit, w).toBeUndefined();
  });

  it('each melee weapon swings its own way, from its data: knives slash, swords sweep, axes chop, clubs strike, spears thrust', () => {
    const style = (w: string) => def(w).melee?.style;
    expect(style('knife')).toBe('slash');
    expect(style('axe')).toBe('chop');
    for (const w of ['hunting_knife', 'dagger', 'bowie_knife', 'karambit']) expect(style(w), w).toBe('slash');
    for (const w of ['short_sword', 'arming_sword', 'longsword', 'energy_sword', 'enchanted_sword', 'halberd', 'scythe']) expect(style(w), w).toBe('sweep');
    for (const w of ['hatchet', 'battle_axe', 'great_axe']) expect(style(w), w).toBe('chop');
    for (const w of ['club', 'mace', 'sledgehammer', 'baseball_bat', 'crowbar', 'quarterstaff']) expect(style(w), w).toBe('blunt');
    for (const w of ['spear', 'trident', 'pike', 'lance']) expect(style(w), w).toBe('thrust');
    expect(style('brass_knuckles')).toBe('punch');
    expect(style('chainsaw')).toBe('saw');
    // A knife's slash is the old swing exactly: along the aim, one enemy, no push and no stagger roll.
    expect(def('knife').melee).toEqual({ style: 'slash', arc: 0, targets: 1, knockback: 0, stagger: 0 });
    // Swords catch several, each once; heavy clubs knock harder.
    expect(def('arming_sword').melee).toMatchObject({ arc: 100, targets: 3 });
    expect(def('sledgehammer').melee!.knockback).toBeGreaterThan(def('club').melee!.knockback);
    // Never a gun.
    for (const d of Object.values(WEAPONS)) expect(!!d.melee, d.id).toBe(isMelee(d.id));
    expect(meleeStyleOf({ id: 'x', base: 'axe', category: 'spear' })).toBe('thrust');
  });

  it('one shot can hurt no more than its pellets, each through its penetration, or a sweep’s targets (online checks use this)', () => {
    expect(hitsPerShot(def('pistol'))).toBe(1);
    expect(hitsPerShot(def('shotgun'))).toBe(7);
    expect(hitsPerShot(def('sniper'))).toBe(3);
    expect(hitsPerShot(def('arming_sword'))).toBe(3);
    expect(hitsPerShot(def('knife'))).toBe(1);
  });
});

describe('a new weapon needs data only', () => {
  const PNG = 'data:image/png;base64,AAAA';
  const frame = (file: string) => ({ file, x: 0, y: 0, w: 10, h: 10, muzzle: [5, 5] });
  const pack = {
    pack: 'test-combat',
    weapons: {
      test_pistol: {
        name: 'Test pistol',
        base: 'pistol',
        stats: { damage: 20, shotsPerSecond: 2, magazine: 8, reload: 1, range: 40 },
        frames: { idle: frame('i.png') },
        pickup: 'p',
        semi: true,
        dual: { allowed: false },
        penetration: { enemies: 1, keep: 40 },
        falloff: { start: 10, end: 30, min: 60 },
      },
      test_blade: {
        name: 'Test blade',
        base: 'knife',
        stats: { damage: 30, shotsPerSecond: 2, magazine: 0, reload: 0, range: 1.4 },
        frames: { idle: frame('i.png') },
        pickup: 'p',
        melee: { style: 'sweep', arc: 60, targets: 2 },
      },
    },
  };
  const url = (f: string) => (['i.png', 'p.png'].includes(f) ? PNG : '');

  it('its data sets its fire mode, dual wielding, penetration, falloff and swing', () => {
    const r = parseWeaponPack(pack, 'test', url, new Set(['pistol', 'knife']));
    expect(r.problems).toEqual([]);
    const gun = r.weapons.find((w) => w.id === 'test_pistol')!;
    expect(gun).toMatchObject({
      semi: true,
      dual: { allowed: false, cadence: 0 },
      penetration: { enemies: 1, keep: 40, walls: 0 },
      falloff: { start: 10, end: 30, min: 60 },
    });
    const g = packWeaponDef(gun, WEAPONS.pistol);
    expect(g.semi).toBe(true);
    expect(g.dual).toEqual({ allowed: false, cadence: 0.4 });
    expect(g.penetration).toEqual({ enemies: 1, keep: 40, walls: 0 });
    const blade = packWeaponDef(
      r.weapons.find((w) => w.id === 'test_blade')!,
      WEAPONS.knife,
    );
    expect(blade.melee).toEqual({ style: 'sweep', arc: 60, targets: 2, knockback: 0, stagger: 0 });
  });

  it('bad data is ignored, never a crash: the kind’s own is used', () => {
    const bad = JSON.parse(JSON.stringify(pack));
    bad.weapons.test_pistol.penetration = { enemies: 'lots' };
    bad.weapons.test_pistol.dual = 'yes';
    bad.weapons.test_blade.melee = { style: 'whirlwind' };
    const r = parseWeaponPack(bad, 'test', url, new Set(['pistol', 'knife']));
    expect(r.problems).toEqual([]);
    expect(r.weapons.find((w) => w.id === 'test_pistol')!.penetration).toBeUndefined();
    expect(r.weapons.find((w) => w.id === 'test_pistol')!.dual).toBeUndefined();
    expect(r.weapons.find((w) => w.id === 'test_blade')!.melee).toBeUndefined();
    const g = packWeaponDef(
      r.weapons.find((w) => w.id === 'test_pistol')!,
      WEAPONS.pistol,
    );
    expect(g.dual?.allowed).toBe(true);
  });
});

describe('saved projects', () => {
  it('a project without the new numbers loads exactly as before (none are added)', () => {
    const s = defaultSettings('', 'x');
    const back = normalizeRules(JSON.parse(JSON.stringify(s)) as Record<string, unknown>);
    for (const [w, ws] of Object.entries(back.weapons))
      for (const k of ['pellets', 'spread', 'falloff', 'penetration', 'melee']) expect(k in ws!, `${w}.${k}`).toBe(false);
  });

  it('the creator’s pellets, spread, falloff, penetration and swing survive saving and loading; nonsense is mended', () => {
    const s = defaultSettings('', 'x');
    const w = JSON.parse(JSON.stringify(s.weapons)) as Record<string, Record<string, unknown>>;
    w.shotgun = { ...w.shotgun, pellets: 12, spread: 6.5, falloff: { start: 5, end: 20, min: 40 } };
    w.double = { ...w.double, falloff: null };
    w.pistol = { ...w.pistol, penetration: { enemies: 1, keep: 50, walls: 0.5 } };
    w.knife = { ...w.knife, melee: { style: 'sweep', arc: 80, targets: 2, knockback: 0, stagger: 0 } };
    w.rifle = { ...w.rifle, pellets: 999, spread: -3, penetration: { enemies: 99, keep: 0, walls: 9 } };
    const back = normalizeRules({ ...JSON.parse(JSON.stringify(s)), weapons: w } as Record<string, unknown>).weapons;
    expect(back.shotgun).toMatchObject({ pellets: 12, spread: 6.5, falloff: { start: 5, end: 20, min: 40 } });
    expect(back.double.falloff).toBeNull();
    expect(back.pistol.penetration).toEqual({ enemies: 1, keep: 50, walls: 0.5 });
    expect(back.knife.melee).toEqual({ style: 'sweep', arc: 80, targets: 2, knockback: 0, stagger: 0 });
    expect(back.rifle).toMatchObject({ pellets: 40, spread: 0, penetration: { enemies: 8, keep: 5, walls: 2 } });
    // A melee weapon has no pellets; a gun no swing.
    expect(readCombatSettings({ pellets: 5, melee: { style: 'blunt' } }, true)).toEqual({
      melee: { style: 'blunt', arc: 0, targets: 1, knockback: 0.6, stagger: 50 },
    });
    expect(readCombatSettings({ melee: { style: 'blunt' } }, false)).toEqual({});
  });
});

describe('Parts 10 and 11: themed loadouts', () => {
  it('Fantasy: a fantasy crossbow in hand and an enchanted sword on Quick Melee (real library weapons, with fallbacks)', () => {
    const l = LOADOUTS.find((x) => x.id === 'fantasy')!;
    expect(l).toMatchObject({ ranged: 'fantasyxbow', melee: 'enchanted_sword' });
    expect(isWeapon(l.ranged) && !isMelee(l.ranged) && !!WEAPON_AMMO[l.ranged]).toBe(true);
    expect(isWeapon(l.melee) && isMelee(l.melee)).toBe(true);
    expect(resolveLoadout(l)).toEqual(l);
    const s = withLoadout(defaultSettings('', 'x'), 'fantasy');
    expect(startWeapons(s).sort()).toEqual(['enchanted_sword', 'fantasyxbow']);
    expect(loadoutOf(s)).toBe('fantasy');
    const g = headlessGame(room(), { settings: s, story: emptyStory() });
    g.simulate({}, 0.3);
    expect(g.state().weapon).toBe('fantasyxbow');
    expect(g.state().quickMelee.weapon).toBe('enchanted_sword');
  });

  it('a mode that turns Quick Melee off, and the creator’s own start, are respected by every loadout', () => {
    for (const l of LOADOUTS) {
      const s: GameSettings = { ...withLoadout(defaultSettings('', 'x'), l.id), quickMelee: false };
      const g = headlessGame(room(), { settings: s, story: emptyStory() });
      g.simulate({}, 0.3);
      expect(g.state().weapon, l.id).toBe(resolveLoadout(l).ranged);
      expect(g.state().quickMelee.weapon, l.id).toBeNull();
    }
  });
});

function room() {
  const base = createLevel('meta', 16, 10);
  const f = createRoom(
    { ...base.floors[0], things: [] },
    { x: 0, y: 0, w: 16, h: 10 },
    { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' },
  );
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}
