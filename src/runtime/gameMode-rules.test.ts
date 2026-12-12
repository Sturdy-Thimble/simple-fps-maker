// GM (owner, 2026-12-12): the Game mode rules change how the game really plays: Reloading off ("Classic"), Quick
// Melee (the real close-up weapon, then the gun at once), the themed starting loadout, and gore and paintball for all.
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { withLoadout, withPreset, withRule } from '../project/gameMode';
import { AMMO_TYPES } from '../project/rules';
import { emptyStory } from '../project/story';
import type { Floor, GameSettings, Level, WeaponId } from '../project/types';
import type { Game } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** A hall facing east; `zombieAt`: a zombie that far ahead (none: an empty hall). */
function hall(zombieAt?: number, own?: WeaponId[]): Level {
  const base = createLevel('game-mode', 24, 10);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 22, h: 10 }, LOOK);
  f = placeThing(f, 'exit', { x: 20, y: 8 }, 0, 'exit');
  if (zombieAt !== undefined) f = placeThing(f, 'enemy_zombie', { x: 3 + zombieAt, y: 5 }, 180, 'z');
  const l = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return own ? { ...l, startWeapons: own } : l;
}
const base = (): GameSettings => defaultSettings('', 'x');
function start(level: Level, s: GameSettings): Game {
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.5);
  return g;
}
const zombie = (g: Game) => g.state().enemies.find((e) => e.type === 'zombie')!;

describe('Reloading off ("Classic")', () => {
  it('fires past a magazine with no reload; the reload key does nothing; one count, all the ammunition', () => {
    const g = start(hall(), withRule(base(), 'reloading', false));
    g.giveWeapon('rifle');
    g.simulate({ weapon: 'rifle' }, 1);
    g.setReserve('bullets', 120);
    g.simulate({}, 0.1);
    const pool = g.state().ammo!;
    expect(pool).toBe(120);
    expect(g.state().reserve.bullets).toBe(120);
    // The reload key: nothing to reload.
    g.simulate({ reload: true }, 0.3);
    expect(g.state().reloading).toBe(false);
    // Hold fire for longer than a magazine (30 rounds at 10 a second) lasts: it never stops to reload.
    let reloaded = false;
    const shots0 = g.state().shots;
    for (let i = 0; i < 50; i++) {
      g.simulate({ fire: true }, 0.1);
      reloaded ||= g.state().reloading;
    }
    const fired = g.state().shots - shots0;
    expect(reloaded).toBe(false);
    expect(fired).toBeGreaterThan(30 + 10);
    expect(g.state().ammo).toBe(pool - fired);
    expect(g.state().reserve.bullets).toBe(pool - fired);
  });

  it('the HUD shows the one count (no "magazine / spare"); Reloading on shows both as before', () => {
    for (const on of [false, true]) {
      const g = start(hall(), withRule(base(), 'reloading', on));
      let hud: Parameters<Game['onHud']>[0] | null = null;
      g.onHud = (h) => (hud = h);
      g.refreshHud();
      expect(hud!.weapon).toBe('pistol');
      if (on) {
        expect(hud!.magazine).toBe(12);
        expect(hud!.reserve).not.toBeNull();
      } else {
        expect(hud!.magazine).toBe(0);
        expect(hud!.reserve).toBeNull();
        expect(hud!.ammo).toBe(g.state().reserve.bullets);
      }
    }
  });

  it('a weapon that holds one round still takes its reload time between shots (never faster than before)', () => {
    const g = start(hall(), withRule(base(), 'reloading', false));
    g.giveWeapon('rocket');
    g.simulate({ weapon: 'rocket' }, 1);
    const s0 = g.state().shots;
    // One second of fire: 1 shot a second plus 1.2 s to load it again: one shot, not two.
    g.simulate({ fire: true }, 1.5);
    expect(g.state().shots - s0).toBe(1);
  });

  it('a Max ammo box is left when every kind of ammunition is full (no magazines to fill); taken when one is short', () => {
    const g = start(hall(), withRule(base(), 'reloading', false));
    g.giveWeapon('rifle');
    g.giveWeapon('shotgun');
    for (const a of AMMO_TYPES) g.setReserve(a, 99999);
    g.simulate({}, 0.1);
    const take = (g as unknown as { takePickup(p: { type: string }, dry: boolean): boolean }).takePickup.bind(g);
    expect(take({ type: 'ammo_all' }, true)).toBe(false);
    g.setReserve('bullets', 10);
    expect(take({ type: 'ammo_all' }, true)).toBe(true);
  });
});

describe('Reloading on (as before)', () => {
  it('an empty magazine reloads; the reload key reloads; the magazine is full after', () => {
    const g = start(hall(), base());
    g.giveWeapon('rifle');
    g.simulate({ weapon: 'rifle' }, 1);
    g.setReserve('bullets', 100);
    let reloaded = false;
    for (let i = 0; i < 40; i++) {
      g.simulate({ fire: true }, 0.1);
      reloaded ||= g.state().reloading;
    }
    expect(reloaded).toBe(true);
    g.simulate({}, 3);
    g.simulate({ fire: true }, 0.25);
    g.simulate({ reload: true }, 0.05);
    expect(g.state().reloading).toBe(true);
    g.simulate({}, 2.5);
    expect(g.state().ammo).toBe(30);
  });
});

describe('Quick Melee', () => {
  it('swings the close-up weapon with its real damage, hits once, and the gun is back in hand with its magazine', () => {
    const quick = start(hall(1), base());
    expect(quick.state().weapon).toBe('pistol');
    const ammo = quick.state().ammo;
    const full = zombie(quick).health;
    quick.simulate({ melee: true }, 0.05);
    expect(quick.state().quickMelee).toMatchObject({ weapon: 'knife', swinging: true, gun: 'pistol' });
    quick.simulate({}, 0.6);
    const quickHit = full - zombie(quick).health;
    expect(quick.state().weapon).toBe('pistol');
    expect(quick.state().ammo).toBe(ammo);
    expect(quick.state().quickMelee.swinging).toBe(false);
    // The knife's own damage (25, give or take 15% as every hit), once: never two hits from one swing.
    expect(quickHit).toBeGreaterThanOrEqual(Math.round(25 * 0.85));
    expect(quickHit).toBeLessThanOrEqual(Math.round(25 * 1.15));
    // A swing of the knife in hand does the same.
    const hand = start(hall(1), base());
    hand.simulate({ weapon: 'knife' }, 0.8);
    const before = zombie(hand).health;
    hand.simulate({ fire: true }, 0.05);
    hand.simulate({}, 0.6);
    const handHit = before - zombie(hand).health;
    expect(handHit).toBeGreaterThanOrEqual(Math.round(25 * 0.85));
    expect(handHit).toBeLessThanOrEqual(Math.round(25 * 1.15));
  });

  it('has a cooldown: pressing again at once does not swing twice; after the rest it swings again', () => {
    const g = start(hall(), base());
    const s0 = g.state().shots;
    g.simulate({ melee: true }, 0.05);
    g.simulate({ melee: true }, 0.05);
    g.simulate({}, 0.05);
    g.simulate({ melee: true }, 0.05);
    g.simulate({}, 0.6);
    expect(g.state().shots - s0).toBe(1);
    expect(g.state().weapon).toBe('pistol');
    g.simulate({}, 0.5);
    expect(g.state().quickMelee.ready).toBe(true);
    g.simulate({ melee: true }, 0.8);
    expect(g.state().shots - s0).toBe(2);
    expect(g.state().weapon).toBe('pistol');
  });

  it('works while moving, and a reload under way is let go for it (the rounds stay)', () => {
    const g = start(hall(), base());
    g.simulate({ fire: true }, 0.05);
    g.simulate({}, 0.4);
    g.simulate({ reload: true }, 0.1);
    expect(g.state().reloading).toBe(true);
    const x0 = g.state().x;
    const s0 = g.state().shots;
    g.simulate({ forward: 1, melee: true }, 0.6);
    expect(g.state().x).toBeGreaterThan(x0 + 0.5);
    expect(g.state().shots - s0).toBe(1);
    expect(g.state().weapon).toBe('pistol');
    expect(g.state().reloading).toBe(false);
    expect(g.state().ammo).toBe(11);
  });

  it('with the close-up weapon in hand it is that weapon’s ordinary swing', () => {
    const g = start(hall(), base());
    g.simulate({ weapon: 'knife' }, 0.8);
    const s0 = g.state().shots;
    g.simulate({ melee: true }, 0.6);
    expect(g.state().shots - s0).toBe(1);
    expect(g.state().weapon).toBe('knife');
  });

  it('a weapon asked for during the swing comes up after it; off, the key does nothing', () => {
    const g = start(hall(), base());
    g.giveWeapon('shotgun');
    g.simulate({ melee: true }, 0.05);
    g.simulate({ weapon: 'shotgun' }, 1);
    expect(g.state().weapon).toBe('shotgun');
    const off = start(hall(), withRule(base(), 'quickMelee', false));
    const s0 = off.state().shots;
    off.simulate({ melee: true }, 0.6);
    expect(off.state().shots).toBe(s0);
    expect(off.state().quickMelee.weapon).toBeNull();
  });

  it('a start with no close-up weapon swings the knife without adding one to the weapons carried', () => {
    const s = base();
    s.weapons = { ...s.weapons, knife: { ...s.weapons.knife, start: false } };
    const g = start(hall(), s);
    expect(g.state().owned).not.toContain('knife');
    expect(g.state().quickMelee.weapon).toBe('knife');
    const s0 = g.state().shots;
    g.simulate({ melee: true }, 0.6);
    expect(g.state().shots - s0).toBe(1);
    expect(g.state().weapon).toBe('pistol');
    expect(g.state().owned).not.toContain('knife');
  });
});

describe('themed starting loadouts', () => {
  const themes: [string, WeaponId, WeaponId][] = [
    ['military', 'pistol', 'tactical_knife' as WeaponId],
    ['medieval', 'shortbow', 'arming_sword' as WeaponId],
    ['ancient', 'shortbow', 'short_sword' as WeaponId],
    ['prehistoric', 'crudebow', 'spear' as WeaponId],
    ['scifi', 'energy_pistol' as WeaponId, 'energy_sword' as WeaponId],
    ['western', 'antique_revolver' as WeaponId, 'bowie_knife' as WeaponId],
    ['horror', 'pistol', 'survival_knife' as WeaponId],
  ];
  for (const [id, ranged, melee] of themes)
    it(`${id}: the ${ranged} in hand with ammunition, the ${melee} for Quick Melee`, () => {
      const g = start(hall(), withLoadout(base(), id));
      const st = g.state();
      expect(st.weapon).toBe(ranged);
      expect(st.owned).toEqual(expect.arrayContaining([ranged, melee]));
      expect(st.ammo ?? 0).toBeGreaterThan(0);
      expect(st.quickMelee.weapon).toBe(melee);
      const s0 = st.shots;
      g.simulate({ melee: true }, 1);
      expect(g.state().shots - s0).toBe(1);
      expect(g.state().weapon).toBe(ranged);
    });

  it("a map's own themed start is kept; the loadout's two weapons come along", () => {
    const g = start(hall(undefined, ['short_sword' as WeaponId, 'shortbow']), withLoadout(base(), 'western'));
    expect(g.state().owned).toEqual(expect.arrayContaining(['short_sword', 'shortbow', 'antique_revolver', 'bowie_knife']));
    expect(g.state().weapon).toBe('antique_revolver');
    expect(g.state().quickMelee.weapon).toBe('bowie_knife');
  });

  it("the creator's own start is respected: no loadout chosen, the start is as before and Quick Melee uses what is carried", () => {
    const own = start(hall(undefined, ['spear' as WeaponId, 'crudebow']), base());
    expect(own.state().owned.sort()).toEqual(['crudebow', 'spear']);
    expect(own.state().quickMelee.weapon).toBe('spear');
    const s = base();
    s.player = { ...s.player, startWeapon: 'shotgun' };
    const g = start(hall(), s);
    expect(g.state().weapon).toBe('shotgun');
    expect(g.state().quickMelee.weapon).toBe('knife');
  });
});

describe('gore and paintball for every player', () => {
  it('gore off: blood is hidden for everyone (the player option cannot turn it back on); damage as before', () => {
    const g = start(hall(4), withRule(base(), 'gore', false));
    expect(g.noGoreOn).toBe(true);
    g.noGoreOn = false; // the player's own option off: the game's rule still holds
    expect(g.noGoreOn).toBe(true);
    const full = zombie(g).health;
    g.simulate({ fire: true }, 0.05);
    g.simulate({}, 0.1);
    expect(zombie(g).health).toBeLessThan(full);
    expect(g.state().fx.made['gore-hidden'] ?? 0).toBeGreaterThan(0);
    const plain = start(hall(4), base());
    expect(plain.noGoreOn).toBe(false);
    plain.simulate({ fire: true }, 0.05);
    plain.simulate({}, 0.1);
    expect(plain.state().fx.made['gore-hidden'] ?? 0).toBe(0);
  });

  it('paintball for all: shots are paint (blue and green), with the same damage', () => {
    const paint = start(hall(4), withPreset(base(), 'paintball'));
    expect(paint.paintballOn).toBe(true);
    const plain = start(hall(4), base());
    for (const g of [paint, plain]) {
      g.simulate({ fire: true }, 0.05);
      g.simulate({}, 0.1);
    }
    const splats = (g: Game) =>
      (g.state().fx.made.pballb ?? 0) + (g.state().fx.made.pballg ?? 0) + (g.state().fx.kinds.paintb ?? 0) + (g.state().fx.kinds.paintg ?? 0);
    expect(splats(paint)).toBeGreaterThan(0);
    expect(splats(plain)).toBe(0);
    expect(zombie(paint).health).toBe(zombie(plain).health);
  });
});

describe('bots follow the Reloading rule', () => {
  type BotReload = { botReload(f: object, w: WeaponId): number };
  it('on: a bot stops to reload after a magazine of shots; off: never (a one-round weapon keeps its reload time)', () => {
    const on = start(hall(), base()) as unknown as BotReload;
    const bot = {};
    const waits = Array.from({ length: 60 }, () => on.botReload(bot, 'rifle'));
    // The rifle holds 30 and takes 1.6 s to reload: after the 30th and the 60th shot.
    expect(waits.flatMap((w, i) => (w > 0 ? [[i + 1, w]] : []))).toEqual([
      [30, 1.6],
      [60, 1.6],
    ]);
    expect(on.botReload(bot, 'knife')).toBe(0);
    const off = start(hall(), withRule(base(), 'reloading', false)) as unknown as BotReload;
    const other = {};
    expect(Array.from({ length: 90 }, () => off.botReload(other, 'rifle')).every((w) => w === 0)).toBe(true);
    expect(off.botReload(other, 'rocket')).toBe(1.2);
  });
});
