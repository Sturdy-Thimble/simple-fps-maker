// ARSENAL (owner, 2026-12-12, master prompt Parts 3 and 19): dual-wielding in the real game, headless. A second copy
// offers a choice (never made for the player); compatibility comes only from the weapon's metadata; two guns fire in
// turn at the weapon's cadence with their own magazines; reloads, switching, aiming (a camera zoom, never the sights)
// and saves.
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { withRule } from '../project/gameMode';
import { ALL_WEAPON_IDS, AMMO_TYPES } from '../project/rules';
import { PACK_WEAPON_LIST } from '../assets/weaponPacks';
import { emptyStory } from '../project/story';
import type { Floor, GameSettings, Level, ThingType, WeaponId } from '../project/types';
import type { Game } from './game';
import { WEAPONS } from './weapons';
import { canDual, dualOf, placeDual, OFFER_TIME, DUAL_GAP } from './dualWield';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const TICK = 1 / 60;

/** A hall facing east: the player at (3, 5); `items`: things to place (type, x). */
function hall(items: [Exclude<ThingType, 'player_start'>, number, number?][] = [], own: WeaponId[] = ['pistol']): Level {
  const base = createLevel('arsenal', 30, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 28, h: 12 }, LOOK);
  f = placeThing(f, 'exit', { x: 26, y: 10 }, 0, 'exit');
  items.forEach(([type, x, y], i) => (f = placeThing(f, type, { x, y: y ?? 5 }, 180, `i${i}`)));
  const l = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return { ...l, startWeapons: own };
}
const base = (): GameSettings => defaultSettings('', 'x');
function start(level: Level, s: GameSettings = base()): Game {
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.5);
  return g;
}
/** The test's way into private state (as gameMode-rules.test.ts does). */
const inner = (g: Game) =>
  g as unknown as {
    takePickup(p: { type: string; amount?: number }, dry: boolean): boolean;
    reserve: Record<string, number>;
    mags: Record<string, number>;
  };
/** Walk onto the pickup at x = 6 (the hall's second copy). */
const walkOnto = (g: Game) => {
  g.teleport(6.5, 5.5, 0);
  g.simulate({}, 0.1);
};
/** A game holding two pistols (picked up and chosen), both loaded. */
function dualPistols(s: GameSettings = base()): Game {
  const g = start(hall([['weapon_pistol', 6]]), s);
  walkOnto(g);
  g.simulate({ dual: true }, 0.5);
  return g;
}

describe('which weapons can be dual-wielded comes only from their metadata', () => {
  it('as they come (COMBAT metadata): pistols, revolvers, submachine guns, shotguns, assault rifles and energy guns can; snipers, launchers, bows, melee cannot', () => {
    for (const w of ['pistol', 'magnum', 'smg', 'shotgun', 'double', 'rifle', 'plasma'] as WeaponId[]) expect(canDual(WEAPONS[w]), w).toBe(true);
    for (const w of ['sniper', 'rocket', 'grenade', 'minigun', 'shortbow', 'crossbow', 'knife', 'axe'] as WeaponId[])
      expect(canDual(WEAPONS[w]), w).toBe(false);
    // Each has a deliberate cadence (seconds between the left and the right gun), never machine-gun fast.
    expect(dualOf(WEAPONS.pistol).cadence).toBeGreaterThanOrEqual(0.15);
    expect(dualOf(WEAPONS.shotgun).cadence).toBeGreaterThan(dualOf(WEAPONS.pistol).cadence);
  });

  it('library shotguns and assault rifles are eligible too (their kind), library snipers are not', () => {
    const paired = (p: { tags: string[] }) => p.tags.some((t) => ['akimbo', 'two guns', 'dual'].includes(t.toLowerCase()));
    const of = (cats: string[]) => PACK_WEAPON_LIST.filter((p) => cats.includes(WEAPONS[p.id as WeaponId].category ?? '') && !paired(p));
    const shotguns = of(['shotgun', 'auto-shotgun', 'double']);
    const rifles = of(['rifle', 'burst-rifle']);
    expect(shotguns.length).toBeGreaterThan(0);
    expect(rifles.length).toBeGreaterThan(0);
    for (const p of [...shotguns, ...rifles]) expect(canDual(WEAPONS[p.id as WeaponId]), p.id).toBe(true);
    for (const p of PACK_WEAPON_LIST.filter((q) => q.base === 'sniper')) expect(canDual(WEAPONS[p.id as WeaponId]), p.id).toBe(false);
    // Already drawn as a pair (akimbo): never doubled again.
    for (const p of PACK_WEAPON_LIST.filter(paired)) expect(canDual(WEAPONS[p.id as WeaponId]), p.id).toBe(false);
  });

  it("a weapon's own metadata wins both ways (no category is hard-coded)", () => {
    expect(canDual({ ...WEAPONS.sniper, dual: { allowed: true, cadence: 0.5 } })).toBe(true);
    expect(canDual({ ...WEAPONS.pistol, dual: { allowed: false, cadence: 0.2 } })).toBe(false);
    expect(dualOf({ ...WEAPONS.pistol, dual: { allowed: true, cadence: 0.4 } }).cadence).toBe(0.4);
    // But never a bow's draw or a melee swing from two hands, whatever it says.
    expect(canDual({ ...WEAPONS.longbow, dual: { allowed: true, cadence: 0.5 } })).toBe(false);
    expect(canDual({ ...WEAPONS.knife, dual: { allowed: true, cadence: 0.5 } })).toBe(false);
  });
});

describe('picking up a second copy', () => {
  it('offers the choice and changes nothing until the player chooses; not choosing keeps them separate', () => {
    const g = start(hall([['weapon_pistol', 6]]));
    const bullets = g.state().reserve.bullets;
    walkOnto(g);
    let s = g.state();
    expect(s.dual!.twins).toEqual(['pistol']);
    expect(s.dual!.offer).toBe('pistol');
    expect(s.dual!.active).toBe(false);
    expect(s.owned.filter((w) => w === 'pistol')).toHaveLength(1);
    // Its ammunition goes to the spare ammunition, as a copy's always did.
    expect(s.reserve.bullets).toBe(bullets + 12);
    expect(s.pickups.find((p) => p.type === 'weapon_pistol')!.taken).toBe(true);
    g.simulate({}, OFFER_TIME + 0.5);
    s = g.state();
    expect(s.dual!.offer).toBeNull();
    expect(s.dual!.active).toBe(false);
    expect(s.dual!.on).toEqual([]);
  });

  it('B takes the two: both in hand after the switch, the second gun loaded from the spare ammunition (no rounds from nowhere)', () => {
    const g = start(hall([['weapon_pistol', 6]]));
    walkOnto(g);
    const total = () => g.state().reserve.bullets + g.state().ammo! + (g.state().dual!.left ?? 0);
    const before = total();
    g.simulate({ dual: true }, 0.5);
    const s = g.state();
    expect(s.dual!.active).toBe(true);
    expect(s.dual!.on).toEqual(['pistol']);
    expect(s.dual!.left).toBe(12);
    expect(s.dual!.right).toBe(12);
    expect(total()).toBe(before);
  });

  it('kept separate, it can be changed later: B switches between one and two', () => {
    const g = start(hall([['weapon_pistol', 6]]));
    walkOnto(g);
    g.declineDual();
    expect(g.state().dual!.offer).toBeNull();
    g.simulate({}, 0.5);
    expect(g.state().dual!.active).toBe(false);
    g.simulate({ dual: true }, 0.5);
    expect(g.state().dual!.active).toBe(true);
    g.simulate({ dual: true }, 0.5);
    expect(g.state().dual!.active).toBe(false);
    expect(g.state().dual!.twins).toEqual(['pistol']);
  });

  it('at most two: a third copy with full ammunition is left on the floor; one that cannot be dual-wielded is as before', () => {
    const g = start(hall([['weapon_pistol', 6]]));
    walkOnto(g);
    g.setReserve('bullets', 9999);
    expect(inner(g).takePickup({ type: 'weapon_pistol' }, true)).toBe(false);
    // A sniper rifle (not dual-wieldable): a second one with full ammunition stays, as before.
    g.giveWeapon('sniper');
    for (const a of AMMO_TYPES) g.setReserve(a, 9999);
    expect(inner(g).takePickup({ type: 'weapon_sniper' }, true)).toBe(false);
    expect(g.state().dual!.twins).toEqual(['pistol']);
  });

  it('AR-12: the pickup message says the ammunition in the same words as for any copy ("Shotgun: +2 shells")', () => {
    const g = start(hall([['weapon_pistol', 6]]));
    const said: string[] = [];
    g.onMessage = (t) => said.push(t);
    g.setReserve('bullets', 46);
    walkOnto(g);
    expect(said.some((t) => /^Pistol: \+\d+ bullets, a second one\.$/.test(t))).toBe(true);
  });

  it('a second copy is worth taking even with full ammunition (the second gun)', () => {
    const g = start(hall());
    g.setReserve('bullets', 9999);
    expect(inner(g).takePickup({ type: 'weapon_pistol' }, true)).toBe(true);
  });
});

describe('two guns firing', () => {
  it('hold fire: left and right in turn at the cadence, never both at once, each from its own magazine; letting go stops at once', () => {
    const g = dualPistols();
    const cadence = dualOf(WEAPONS.pistol).cadence;
    let shots = g.state().shots;
    const times: number[] = [];
    const sides: string[] = [];
    let t = 0;
    let lastL = g.state().dual!.left!;
    let lastR = g.state().dual!.right!;
    for (let i = 0; i < 90; i++) {
      g.simulate({ fire: true }, TICK);
      t += TICK;
      const s = g.state();
      const n = s.shots - shots;
      expect(n).toBeLessThanOrEqual(1);
      if (n) {
        times.push(t);
        sides.push(s.dual!.left! < lastL ? 'L' : s.dual!.right! < lastR ? 'R' : '?');
      }
      shots = s.shots;
      lastL = s.dual!.left!;
      lastR = s.dual!.right!;
    }
    expect(times.length).toBeGreaterThanOrEqual(6);
    expect(sides.slice(0, 6)).toEqual(['R', 'L', 'R', 'L', 'R', 'L']);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(cadence - TICK - 1e-6);
    // Each gun keeps the pistol's own wait between its shots (0.3 s).
    for (let i = 2; i < times.length; i++) expect(times[i] - times[i - 2]).toBeGreaterThanOrEqual(WEAPONS.pistol.rate - TICK - 1e-6);
    // Let go: no more shots.
    const after = g.state().shots;
    g.simulate({}, 1);
    expect(g.state().shots).toBe(after);
  });

  it('an empty gun lets the other fire alone; both empty, both reload together from the spare ammunition', () => {
    const g = dualPistols();
    g.setReserve('bullets', 30);
    let reloading = false;
    for (let i = 0; i < 60 && !reloading; i++) {
      g.simulate({ fire: true }, 0.1);
      reloading = g.state().reloading;
    }
    expect(reloading).toBe(true);
    const shots = g.state().shots;
    // No firing during the reload.
    g.simulate({ fire: true }, 0.5);
    expect(g.state().shots).toBe(shots);
    g.simulate({}, 1.5);
    const s = g.state();
    expect(s.reloading).toBe(false);
    expect(s.dual!.right).toBe(12);
    expect(s.dual!.left).toBe(12);
    expect(s.reserve.bullets).toBe(6);
  });

  it('the reload key reloads both; pressing it again during the reload does nothing more; switching away cancels it safely', () => {
    const g = dualPistols();
    g.setReserve('bullets', 50);
    g.simulate({ fire: true }, 0.25);
    const s0 = g.state();
    expect(s0.dual!.left! + s0.dual!.right!).toBeLessThan(24);
    g.simulate({ reload: true }, 0.05);
    expect(g.state().reloading).toBe(true);
    g.simulate({ reload: true }, 0.05);
    g.simulate({ reload: true }, 0.05);
    // Switched away mid-reload: no rounds move.
    g.giveWeapon('shotgun');
    const mid = g.state();
    g.simulate({ weapon: 'shotgun' }, 0.5);
    expect(g.state().reloading).toBe(false);
    expect(g.state().reserve.bullets).toBe(mid.reserve.bullets);
    // Back to the pistols: still two (the player's choice is kept), the magazines as they were.
    g.simulate({ weapon: 'pistol' }, 0.5);
    const back = g.state();
    expect(back.dual!.active).toBe(true);
    expect(back.dual!.left! + back.dual!.right!).toBe(s0.dual!.left! + s0.dual!.right!);
    g.simulate({ reload: true }, 2);
    expect(g.state().dual!.left).toBe(12);
    expect(g.state().dual!.right).toBe(12);
  });

  it('Reloading off ("Classic"): both guns fire from the ammunition, no magazines, R does nothing', () => {
    const g = dualPistols(withRule(base(), 'reloading', false));
    g.setReserve('bullets', 40);
    g.simulate({}, 0.1);
    const pool = g.state().reserve.bullets;
    g.simulate({ reload: true }, 0.2);
    expect(g.state().reloading).toBe(false);
    for (let i = 0; i < 30; i++) g.simulate({ fire: true }, 0.1);
    expect(g.state().reloading).toBe(false);
    expect(g.state().reserve.bullets).toBeLessThan(pool - 10);
  });

  it('two shotguns: each shot is its own, with every pellet (the same shot code as one shotgun)', () => {
    const g = start(
      hall(
        [
          ['weapon_shotgun', 6],
          ['enemy_zombie', 9],
        ],
        ['shotgun'],
      ),
    );
    walkOnto(g);
    g.simulate({ dual: true }, 0.6);
    g.teleport(4, 5, 0);
    g.simulate({}, 0.05);
    expect(g.state().dual!.active).toBe(true);
    const z0 = g.state().enemies[0].health;
    const s0 = g.state().shots;
    g.simulate({ fire: true }, dualOf(WEAPONS.shotgun).cadence + 0.05);
    const s = g.state();
    expect(s.shots - s0).toBe(2);
    expect(s.dual!.right).toBe(7);
    expect(s.dual!.left).toBe(7);
    expect(s.enemies[0].health).toBeLessThan(z0);
  });
});

describe('aiming with two guns', () => {
  it('zooms the camera (no sights raised); letting go zooms back; one weapon aims down the sights exactly as before', () => {
    const single = start(hall());
    single.simulate({ aim: true }, 0.5);
    expect(single.state().aim.t).toBe(1);
    const adsZoom = single.state().aim.zoom;
    expect(adsZoom).toBeCloseTo(1.3, 5);
    const g = dualPistols();
    g.simulate({ aim: true }, 0.5);
    let s = g.state();
    expect(s.aim.t).toBe(0);
    expect(s.dual!.zoom).toBe(1);
    expect(s.aim.zoom).toBeCloseTo(1.3, 5);
    // Part way: a smooth zoom.
    g.simulate({}, 0.1);
    s = g.state();
    expect(s.aim.zoom).toBeGreaterThan(1);
    expect(s.aim.zoom).toBeLessThan(1.3);
    g.simulate({}, 0.5);
    expect(g.state().aim.zoom).toBe(1);
    // The creator's zoom and speed (Game settings → Aiming).
    const own = base();
    own.aim = { ...own.aim, dualZoom: 2, dualSpeed: 0.5 };
    const z = dualPistols(own);
    z.simulate({ aim: true }, 0.25);
    expect(z.state().aim.zoom).toBeGreaterThan(1.2);
    expect(z.state().aim.zoom).toBeLessThan(2);
    z.simulate({ aim: true }, 0.4);
    expect(z.state().aim.zoom).toBeCloseTo(2, 5);
    // Hip-fire only: no zoom either.
    const off = base();
    off.aim = { ...off.aim, mode: 'off' };
    const h = dualPistols(off);
    h.simulate({ aim: true }, 0.5);
    expect(h.state().aim.zoom).toBe(1);
  });
});

describe('the two guns on screen', () => {
  it('right as drawn, left its mirror; never overlapping in the middle', () => {
    const right = [{ id: 'pistol/idle', x: 305, y: 252, w: 157, h: 148 }];
    const out = placeDual(right, right, { x0: 305, x1: 462 }, { w: 640, h: 400 });
    const [r, l] = out;
    expect(r.flip).toBeFalsy();
    expect(l.flip).toBe(true);
    expect(r.x).toBeGreaterThanOrEqual(320 + DUAL_GAP - 1e-6);
    expect(l.x + l.w).toBeLessThanOrEqual(320 - DUAL_GAP + 1e-6);
    // Symmetrical.
    expect(l.x).toBeCloseTo(640 - r.x - r.w, 6);
    expect(l.y).toBeCloseTo(r.y, 6);
  });

  it('both pictures are drawn while moving, firing and reloading; the one-weapon view is unchanged', () => {
    const g = dualPistols();
    g.simulate({ forward: 1, fire: true }, 0.25);
    let s = g.state();
    expect(s.dual!.frames[0]).toMatch(/^pistol\//);
    expect(s.dual!.frames[1]).toMatch(/^pistol\//);
    g.simulate({ reload: true }, 0.3);
    s = g.state();
    expect(s.reloading).toBe(true);
    expect(s.dual!.frames[0]).toMatch(/^pistol\//);
    // One weapon: no second picture.
    g.simulate({ weapon: 'pistol', dual: true }, 0.5);
    expect(g.state().dual!.active).toBe(false);
    expect(g.state().dual!.frames).toEqual([null, null]);
    expect(g.state().viewFrame).toMatch(/^pistol\//);
  });
});

describe('saves keep dual-wielding (Game.snapshot / restore)', () => {
  it("the weapons carried twice, the choice and the left gun's magazine come back; an older save has none", () => {
    const g = dualPistols();
    g.simulate({ fire: true }, 0.25);
    const saved = g.snapshot()!;
    expect(saved.dual).toBeTruthy();
    const left = g.state().dual!.left;
    g.simulate({ dual: true }, 0.5);
    g.simulate({ reload: true }, 2);
    expect(g.restore(saved)).toBe(true);
    g.simulate({}, 0.05);
    const s = g.state();
    expect(s.dual!.twins).toEqual(['pistol']);
    expect(s.dual!.on).toEqual(['pistol']);
    expect(s.dual!.active).toBe(true);
    expect(s.dual!.left).toBe(left);
    // An older save (no dual): nothing carried twice.
    const { dual: _gone, ...older } = saved;
    expect(g.restore(older)).toBe(true);
    expect(g.state().dual!.twins).toEqual([]);
    expect(g.state().dual!.active).toBe(false);
  });

  it('the next map: carried along with the weapons', () => {
    const g = dualPistols();
    const carry = g.carryOut();
    expect(carry.dual?.twins).toEqual(['pistol']);
    const next = headlessGame(hall(), { settings: base(), story: emptyStory(), carry });
    next.simulate({}, 0.5);
    expect(next.state().dual!.active).toBe(true);
    // A game with nothing carried twice stores nothing new.
    expect(start(hall()).carryOut().dual).toBeUndefined();
    expect(start(hall()).snapshot()!.dual).toBeUndefined();
  });
});

describe('every weapon id still has a def (the dual field is optional)', () => {
  it('no weapon needs it', () => {
    for (const w of ALL_WEAPON_IDS) expect(WEAPONS[w]).toBeTruthy();
  });
});
