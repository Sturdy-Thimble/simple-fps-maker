/**
 * COMBAT (owner 2026-12-12), in the real game (headless.ts: the game's own Game class, no screen):
 * - Part 4: every shotgun pellet is its own traced hit: one blast can hurt several enemies, each only by the pellets
 *   that reach it (with falloff over distance), walls stop pellets, no pellet hurts twice;
 * - Part 5: snipers and high-powered rifles go on through enemies (less each time, never the same one twice, a boss or
 *   a wall stops them unless set for walls); any gun can be set to;
 * - Part 7: held fire keeps a melee weapon swinging at its pace, letting go stops it; damage only on a real hit; swords
 *   sweep (several enemies, each once), clubs knock back, spears reach further; a switch drops a swing in the air;
 * - Part 8: Quick Melee held repeats the same swing (one code path) and the gun comes back after.
 * Every number here is the game's own (seeded random numbers: the same every run).
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory } from '../project/story';
import { withWeaponSettings, weaponSettingsOf } from '../project/rules';
import type { Floor, GameSettings, Level, WeaponId, WeaponSettings } from '../project/types';
import type { Game } from './game';
import { newDesign } from '../weaponstudio/def';
import { registerProjectWeapons, type WeaponArtSource } from '../weaponstudio/engine';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** [id, type, cell x, cell y]: an enemy that stays where it is and does no harm (so the numbers are the weapon's alone). */
type Foe = readonly [string, string, number, number];

/** A long hall facing east, the player at cell (3, 6); `walls`: wall cells. */
function hall(foes: readonly Foe[], walls: readonly [number, number][] = []): Level {
  const base = createLevel('combat', 40, 13);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 13 }, LOOK);
  if (walls.length)
    f = updateCells(
      f,
      walls.map(([x, y]) => y * f.width + x),
      (c) => ({ ...c, kind: 'wall' }),
    );
  for (const [id, type, x, y] of foes) f = placeThing(f, `enemy_${type}`, { x, y }, 180, id, { speed: 0, damage: 0, health: 5000, aggression: 0 });
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 6 }, 0);
}

const settings = (change?: (s: GameSettings) => GameSettings): GameSettings => {
  const s = defaultSettings('', 'x');
  return change ? change(s) : s;
};
/** A weapon's Game settings with some numbers changed (as the Weapons tab stores them). */
const withWeapon = (w: WeaponId, patch: Partial<WeaponSettings>) => (s: GameSettings) => ({
  ...s,
  weapons: withWeaponSettings(s.weapons, w, { ...weaponSettingsOf(s, w), ...patch }),
});

interface Inside {
  brain: { hurt(e: { id: string }, amount: number): boolean };
  player: { x: number; y: number; yaw: number; pitch: number };
  enemies: { id: string; x: number; y: number; health: number; mode: string }[];
}
const inside = (g: Game) => g as unknown as Inside;

/** Start the game with `weapon` in hand; every hurt an enemy takes is written down (who, how much). */
function start(level: Level, s: GameSettings, weapon?: WeaponId): { g: Game; hits: [string, number][] } {
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.3);
  if (weapon) {
    g.giveWeapon(weapon);
    g.simulate({ weapon }, 0.6);
    expect(g.state().weapon).toBe(weapon);
  }
  const hits: [string, number][] = [];
  const brain = inside(g).brain;
  const hurt = brain.hurt.bind(brain);
  brain.hurt = (e, amount) => {
    hits.push([e.id, amount]);
    return hurt(e, amount);
  };
  return { g, hits };
}
/** One pull of the trigger (or one swing), then time for it to land. */
function shoot(g: Game, after = 0.5): void {
  g.simulate({ fire: true }, 1 / 60);
  g.simulate({}, after);
}
const by = (hits: [string, number][], id: string) => hits.filter(([e]) => e === id).map(([, a]) => a);
const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
const health = (g: Game, id: string) => inside(g).enemies.find((e) => e.id === id)!.health;

describe('Part 4: shotgun pellets, each its own hit', () => {
  it('one blast hurts two enemies side by side; each loses exactly what the pellets that reached it did', () => {
    const wide = withWeapon('shotgun', { pellets: 20, spread: 20 });
    const { g, hits } = start(
      hall([
        ['a', 'zombie', 7, 5],
        ['b', 'zombie', 7, 7],
        ['far', 'zombie', 4, 11],
      ]),
      settings(wide),
      'shotgun',
    );
    const before = { a: health(g, 'a'), b: health(g, 'b') };
    shoot(g);
    const a = by(hits, 'a');
    const b = by(hits, 'b');
    expect(a.length, 'pellets that hit a').toBeGreaterThan(0);
    expect(b.length, 'pellets that hit b').toBeGreaterThan(0);
    // No flat cone: the one well off to the side (about 79 degrees) is untouched.
    expect(by(hits, 'far')).toEqual([]);
    // Never more hits than pellets; each enemy's health went down by exactly its pellets' damage.
    expect(a.length + b.length).toBeLessThanOrEqual(20);
    expect(before.a - health(g, 'a')).toBe(sum(a));
    expect(before.b - health(g, 'b')).toBe(sum(b));
    // Every hit is one pellet's damage (9, rolled 85–115 %), never a whole blast's.
    for (const d of [...a, ...b]) {
      expect(d).toBeGreaterThanOrEqual(7);
      expect(d).toBeLessThanOrEqual(11);
    }
  });

  it('a tight pattern puts every pellet into one enemy; a wide one far fewer', () => {
    const tight = start(hall([['z', 'zombie', 8, 6]]), settings(withWeapon('shotgun', { spread: 0.5 })), 'shotgun');
    shoot(tight.g);
    expect(by(tight.hits, 'z').length).toBe(7);
    const wide = start(hall([['z', 'zombie', 8, 6]]), settings(withWeapon('shotgun', { spread: 25 })), 'shotgun');
    shoot(wide.g);
    expect(by(wide.hits, 'z').length).toBeLessThan(5);
  });

  it('pellets lose damage with distance (shotguns as they come); turned off, they do not', () => {
    const near = start(hall([['z', 'zombie', 6, 6]]), settings(withWeapon('shotgun', { spread: 0 })), 'shotgun');
    shoot(near.g);
    const far = start(hall([['z', 'zombie', 23, 6]]), settings(withWeapon('shotgun', { spread: 0 })), 'shotgun');
    shoot(far.g);
    const n = by(near.hits, 'z');
    const f = by(far.hits, 'z');
    expect(n.length).toBe(7);
    expect(f.length).toBe(7);
    // At about 20 cells of a 24-cell range: full damage to 12, half at 24, so about two thirds.
    const ratio = sum(f) / sum(n);
    expect(ratio).toBeGreaterThan(0.55);
    expect(ratio).toBeLessThan(0.8);
    const flat = start(hall([['z', 'zombie', 23, 6]]), settings(withWeapon('shotgun', { spread: 0, falloff: null })), 'shotgun');
    shoot(flat.g);
    expect(sum(by(flat.hits, 'z')) / sum(n)).toBeGreaterThan(0.85);
  });

  it('a wall stops pellets: an enemy behind it is never hurt', () => {
    const { g, hits } = start(
      hall(
        [['z', 'zombie', 9, 6]],
        [
          [6, 5],
          [6, 6],
          [6, 7],
        ],
      ),
      settings(withWeapon('shotgun', { spread: 3 })),
      'shotgun',
    );
    shoot(g);
    expect(hits).toEqual([]);
  });

  it('the creator sets pellets per weapon: 12 pellets, 12 hits on one enemy', () => {
    const { g, hits } = start(hall([['z', 'zombie', 6, 6]]), settings(withWeapon('shotgun', { pellets: 12, spread: 0 })), 'shotgun');
    shoot(g);
    expect(by(hits, 'z').length).toBe(12);
    expect(g.defs.shotgun.pellets).toBe(12);
  });
});

describe('Part 5: penetration', () => {
  const line: Foe[] = [
    ['e1', 'zombie', 7, 6],
    ['e2', 'zombie', 9, 6],
    ['e3', 'zombie', 11, 6],
    ['e4', 'zombie', 13, 6],
  ];

  it('a sniper bullet goes through two enemies into a third, 70 % each time, never the same one twice', () => {
    const { g, hits } = start(hall(line), settings(), 'sniper');
    expect(g.defs.sniper.penetration).toEqual({ enemies: 2, keep: 70, walls: 0 });
    shoot(g, 0.2);
    expect(hits.map(([e]) => e)).toEqual(['e1', 'e2', 'e3']);
    const [d1, d2, d3] = hits.map(([, a]) => a);
    expect(d2).toBe(Math.max(1, Math.round(d1 * 0.7)));
    expect(d3).toBe(Math.max(1, Math.round(d1 * 0.49)));
  });

  it('a pistol stops at the first enemy (as before)', () => {
    const { g, hits } = start(hall(line), settings(), 'pistol');
    expect(g.defs.pistol.penetration).toBeUndefined();
    shoot(g, 0.2);
    expect(hits.map(([e]) => e)).toEqual(['e1']);
  });

  it('any gun can be set to go through (Game settings → Weapons): a pistol through one more, at half damage', () => {
    const { g, hits } = start(hall(line), settings(withWeapon('pistol', { penetration: { enemies: 1, keep: 50, walls: 0 } })), 'pistol');
    shoot(g, 0.2);
    expect(hits.map(([e]) => e)).toEqual(['e1', 'e2']);
    expect(hits[1][1]).toBe(Math.max(1, Math.round(hits[0][1] * 0.5)));
  });

  it('a sniper set to 0 stops at the first', () => {
    const { g, hits } = start(hall(line), settings(withWeapon('sniper', { penetration: { enemies: 0, keep: 70, walls: 0 } })), 'sniper');
    expect(g.defs.sniper.penetration).toBeUndefined();
    shoot(g, 0.2);
    expect(hits.map(([e]) => e)).toEqual(['e1']);
  });

  it('a wall stops it; set for walls, it goes through one and on (less again)', () => {
    const wall: [number, number][] = [[8, 6]];
    const stopped = start(
      hall(
        [
          ['e1', 'zombie', 6, 6],
          ['e2', 'zombie', 10, 6],
        ],
        wall,
      ),
      settings(),
      'sniper',
    );
    shoot(stopped.g, 0.2);
    expect(stopped.hits.map(([e]) => e)).toEqual(['e1']);
    const through = start(
      hall(
        [
          ['e1', 'zombie', 6, 6],
          ['e2', 'zombie', 10, 6],
        ],
        wall,
      ),
      settings(withWeapon('sniper', { penetration: { enemies: 2, keep: 70, walls: 1.2 } })),
      'sniper',
    );
    shoot(through.g, 0.2);
    expect(through.hits.map(([e]) => e)).toEqual(['e1', 'e2']);
    // Through the enemy (70 %) and the wall (70 % again).
    expect(through.hits[1][1]).toBe(Math.max(1, Math.round(through.hits[0][1] * 0.49)));
  });

  it('a boss stops it (armoured): the enemy behind it is safe', () => {
    const { g, hits } = start(
      hall([
        ['boss', 'boss', 8, 6],
        ['e2', 'zombie', 12, 6],
      ]),
      settings(),
      'sniper',
    );
    shoot(g, 0.2);
    expect(hits.map(([e]) => e)).toEqual(['boss']);
  });
});

describe('Part 7: melee', () => {
  it('held fire keeps swinging at the weapon’s pace; letting go stops it at once (the swing under way lands)', () => {
    const { g } = start(hall([]), settings(), 'knife');
    const s0 = g.state().shots;
    g.simulate({ fire: true }, 2);
    const held = g.state().shots - s0;
    // 0.42 s a swing: four or five swings in two seconds.
    expect(held).toBeGreaterThanOrEqual(4);
    expect(held).toBeLessThanOrEqual(5);
    const s1 = g.state().shots;
    g.simulate({}, 2);
    expect(g.state().shots).toBe(s1);
  });

  it('a held swing moves with the player; damage only lands on an enemy really in reach', () => {
    const { g, hits } = start(hall([['z', 'zombie', 7, 6]]), settings(), 'knife');
    const x0 = g.state().x;
    g.simulate({ fire: true, forward: 1 }, 0.5);
    expect(g.state().x).toBeGreaterThan(x0 + 0.5);
    // Still out of reach (the knife reaches 1.25 cells): nothing hurt.
    expect(hits).toEqual([]);
    g.simulate({}, 0.5);
    // In reach now: a swing lands (once a swing).
    inside(g).player.x = 6.6;
    shoot(g, 0.45);
    expect(by(hits, 'z').length).toBe(1);
  });

  it('a sword sweeps: two enemies side by side in front are both struck, each once; a knife strikes one', () => {
    const pair: Foe[] = [
      ['a', 'zombie', 4, 5],
      ['b', 'zombie', 4, 7],
    ];
    const sword = start(hall(pair), settings(), 'arming_sword' as WeaponId);
    expect(sword.g.defs['arming_sword' as WeaponId].melee).toMatchObject({ style: 'sweep' });
    inside(sword.g).player.x = 3.6;
    shoot(sword.g, 0.6);
    expect(by(sword.hits, 'a').length).toBe(1);
    expect(by(sword.hits, 'b').length).toBe(1);
    const knife = start(hall(pair), settings(), 'knife');
    inside(knife.g).player.x = 3.6;
    // Aimed between the two: a slash strikes along its line only.
    inside(knife.g).player.yaw = Math.atan2(-1, 1);
    shoot(knife.g, 0.6);
    expect(knife.hits.length).toBe(1);
  });

  it('one swing never strikes the same enemy twice, however many lines of its sweep cross it', () => {
    const { g, hits } = start(hall([['z', 'zombie', 4, 6]]), settings(), 'arming_sword' as WeaponId);
    inside(g).player.x = 3.6;
    shoot(g, 0.6);
    expect(hits.length).toBe(1);
  });

  it('a club knocks an enemy back; a knife does not', () => {
    const club = start(hall([['z', 'zombie', 4, 6]]), settings(), 'club' as WeaponId);
    expect(club.g.defs['club' as WeaponId].melee).toMatchObject({ style: 'blunt' });
    inside(club.g).player.x = 3.6;
    const x0 = inside(club.g).enemies[0].x;
    shoot(club.g, 0.6);
    expect(club.hits.length).toBe(1);
    expect(inside(club.g).enemies[0].x).toBeGreaterThan(x0 + 0.3);
    const knife = start(hall([['z', 'zombie', 4, 6]]), settings(), 'knife');
    inside(knife.g).player.x = 3.6;
    const k0 = inside(knife.g).enemies[0].x;
    shoot(knife.g, 0.6);
    expect(knife.hits.length).toBe(1);
    expect(inside(knife.g).enemies[0].x).toBeCloseTo(k0, 5);
  });

  it('a spear thrusts further than a knife reaches', () => {
    const spear = start(hall([['z', 'zombie', 5, 6]]), settings(), 'spear' as WeaponId);
    expect(spear.g.defs['spear' as WeaponId].melee).toMatchObject({ style: 'thrust', arc: 0 });
    shoot(spear.g, 0.8);
    expect(spear.hits.length).toBe(1);
    const knife = start(hall([['z', 'zombie', 5, 6]]), settings(), 'knife');
    shoot(knife.g, 0.8);
    expect(knife.hits).toEqual([]);
  });

  it('held fire never starts a swing before the last one landed (CB-6: a Weapon Studio blade whose blow lands after its pace)', () => {
    const art: WeaponArtSource = { frame: () => 'about:blank', version: () => '' };
    const d = newDesign('knife', 'Slow blade', 'ws_slow');
    d.stats = { ...d.stats, shotsPerSecond: 3, hitAt: 0.5 };
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    try {
      const { g, hits } = start(hall([['z', 'zombie', 4, 6]]), settings(), 'ws_slow' as WeaponId);
      expect(g.defs['ws_slow' as WeaponId].hitAt).toBeGreaterThan(g.defs['ws_slow' as WeaponId].rate);
      inside(g).player.x = 3.6;
      g.simulate({ fire: true }, 2);
      // Before: each new swing replaced the one in the air, so none landed while fire was held.
      expect(hits.length).toBeGreaterThanOrEqual(3);
    } finally {
      registerProjectWeapons(null, art);
    }
  });

  it('a swing still in the air when the weapon is switched never lands', () => {
    const { g, hits } = start(hall([['z', 'zombie', 4, 6]]), settings(), 'arming_sword' as WeaponId);
    expect(g.defs['arming_sword' as WeaponId].hitAt).toBeGreaterThan(0.05);
    inside(g).player.x = 3.6;
    g.simulate({ fire: true }, 1 / 60);
    g.simulate({ weapon: 'pistol' }, 0.8);
    expect(hits).toEqual([]);
    expect(g.state().weapon).toBe('pistol');
  });
});

describe('Part 8: Quick Melee held', () => {
  it('held, it keeps swinging the close-up weapon at its pace; let go, the gun is back with its magazine', () => {
    const { g, hits } = start(hall([['z', 'zombie', 4, 6]]), settings());
    inside(g).player.x = 3.6;
    const ammo = g.state().ammo;
    const s0 = g.state().shots;
    g.simulate({ melee: true, meleeHeld: true }, 1 / 60);
    g.simulate({ meleeHeld: true }, 2);
    expect(g.state().quickMelee.swinging).toBe(true);
    const swings = g.state().shots - s0;
    // The knife: 0.42 s a swing, four or five in two seconds (a single press swings once).
    expect(swings).toBeGreaterThanOrEqual(4);
    expect(swings).toBeLessThanOrEqual(5);
    expect(by(hits, 'z').length).toBe(swings);
    g.simulate({}, 0.8);
    expect(g.state().quickMelee.swinging).toBe(false);
    expect(g.state().weapon).toBe('pistol');
    expect(g.state().ammo).toBe(ammo);
    // Firing works again straight after.
    const s1 = g.state().shots;
    shoot(g, 0.2);
    expect(g.state().shots).toBe(s1 + 1);
  });

  it('a press alone still swings once (as before)', () => {
    const { g } = start(hall([]), settings());
    const s0 = g.state().shots;
    g.simulate({ melee: true }, 1.5);
    expect(g.state().shots - s0).toBe(1);
    expect(g.state().weapon).toBe('pistol');
  });

  it('it is the same swing as in hand: a sword on Quick Melee sweeps both enemies in front', () => {
    const s = settings((x) => ({ ...x, player: { ...x.player, meleeWeapon: 'arming_sword' as WeaponId } }));
    const { g, hits } = start(
      hall([
        ['a', 'zombie', 4, 5],
        ['b', 'zombie', 4, 7],
      ]),
      s,
    );
    g.giveWeapon('arming_sword' as WeaponId);
    inside(g).player.x = 3.6;
    g.simulate({ melee: true }, 1);
    expect(by(hits, 'a').length).toBe(1);
    expect(by(hits, 'b').length).toBe(1);
    expect(g.state().weapon).toBe('pistol');
  });

  it('a weapon asked for while held ends the swinging and comes up after the swing (still held, no new swing)', () => {
    const { g } = start(hall([]), settings());
    g.giveWeapon('shotgun');
    g.simulate({ melee: true, meleeHeld: true }, 0.2);
    const s0 = g.state().shots;
    g.simulate({ meleeHeld: true, weapon: 'shotgun' }, 1.2);
    expect(g.state().quickMelee.swinging).toBe(false);
    expect(g.state().weapon).toBe('shotgun');
    expect(g.state().shots).toBe(s0);
  });

  it('held with the close-up weapon in hand, it is that weapon’s ordinary swing again and again', () => {
    const { g } = start(hall([]), settings(), 'knife');
    const s0 = g.state().shots;
    g.simulate({ melee: true, meleeHeld: true }, 1 / 60);
    g.simulate({ meleeHeld: true }, 2);
    expect(g.state().shots - s0).toBeGreaterThanOrEqual(4);
    expect(g.state().weapon).toBe('knife');
    const s1 = g.state().shots;
    g.simulate({}, 1);
    expect(g.state().shots).toBe(s1);
  });
});
