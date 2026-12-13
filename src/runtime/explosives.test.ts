/**
 * EX (owner 2026-12-12: "explosive weapon variety"): the explosive weapons of the weapon library in the real game
 * (headless.ts: the game's own Game class, no screen). Each has its own way of going off, and every one of them keeps the
 * game's collision: walls, floors and ceilings stop it (a storey's floor with no thickness too: FL-1), it rests on real
 * surfaces, and its blast never reaches through a floor.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { withRule } from '../project/gameMode';
import { emptyStory } from '../project/story';
import { getPackWeapon, PACK_WEAPON_LIST } from '../assets/weaponPacks';
import { WEAPON_AMMO } from '../project/rules';
import { FLOOR_SPACING, type Floor, type GameSettings, type Level, type WeaponId } from '../project/types';
import type { Game, GameState } from './game';
import { WEAPONS } from './weapons';
import { GUEST_EVENTS, guestEvent } from '../net/protocol';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const EXPLOSIVES = ['dynamite', 'proximity_mine', 'demolition_charge', 'vortex_charge', 'limpet_launcher', 'swarm_launcher', 'cluster_launcher'] as const;
type Ex = (typeof EXPLOSIVES)[number];

interface Inside {
  player: { x: number; y: number; z: number; yaw: number; pitch: number; eyeZ: number };
  rockets: { x: number; y: number; z: number; vx: number; vy: number; vz: number; weapon?: string; ex?: Record<string, unknown> }[];
}
const inside = (g: Game) => g as unknown as Inside;

/** A hall facing east, 30 × 10, ceiling 8 steps (or `ceiling`); zombies (speed 0) at [x, y] cells, the player at (3, 5). */
function hall(zombies: [number, number][] = [], ceiling = 8): Level {
  const base = createLevel('ex', 32, 10);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 30, h: 10 }, { ...LOOK, ceilingHeight: ceiling });
  zombies.forEach(([x, y], i) => (f = placeThing(f, 'enemy_zombie', { x, y }, 180, `z${i}`, { speed: 0 })));
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}
const settings = (): GameSettings => defaultSettings('', 'x');
function start(level: Level, s: GameSettings = settings()): Game {
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.3);
  return g;
}
function arm(g: Game, w: WeaponId): void {
  g.giveWeapon(w);
  g.simulate({ weapon: w }, 0.6);
  expect(g.state().weapon).toBe(w);
}
const charges = (g: Game): GameState['shotsFlying'] => g.state().shotsFlying.filter((s) => s.charge);
const zombieHealth = (g: Game, id = 'z0') => g.state().enemies.find((e) => e.id === id)!.health;
/** Face a point (map x, y, height in steps) from the player's eye. */
function face(g: Game, x: number, y: number, z: number): void {
  const p = inside(g).player;
  p.yaw = Math.atan2(y - p.y, x - p.x);
  p.pitch = Math.atan2((z - p.eyeZ) / 8, Math.hypot(x - p.x, y - p.y));
}
/** One pull of the trigger (a tick of fire, then let go). */
const pull = (g: Game) => g.simulate({ fire: true }, 0.02);

describe('EX: the explosive weapons in the library', () => {
  it('every one loads, with its own explosive block, and no two work the same way (no weapon twice under two names)', () => {
    const sig = new Set<string>();
    for (const id of EXPLOSIVES) {
      const p = getPackWeapon(id);
      expect(p, id).toBeTruthy();
      expect(p!.explosive, id).toBeTruthy();
      expect(p!.kind, id).toBe('launcher');
      const e = WEAPONS[id as WeaponId].explosive!;
      const s = JSON.stringify([e.detonation, e.sticks ?? 'none', e.salvo ?? 1, !!e.cluster, !!e.pull, !!e.thrown]);
      expect(sig.has(s), `${id} works like another explosive (${s})`).toBe(false);
      sig.add(s);
    }
    // Every explosive library weapon is one of these (none left unchecked), and the old launchers have no block.
    expect(
      PACK_WEAPON_LIST.filter((w) => w.explosive)
        .map((w) => w.id)
        .sort(),
    ).toEqual([...EXPLOSIVES].sort());
    for (const id of ['rocket', 'grenade', 'single_grenade', 'multi_rocket', 'guided_launcher', 'poison_launcher'] as WeaponId[])
      expect(WEAPONS[id].explosive, id).toBeUndefined();
  });

  it('their ammunition: grenades, rockets for the swarm launcher, energy cells for the vortex charge (15 a throw)', () => {
    const want: Record<Ex, string> = {
      dynamite: 'grenades',
      proximity_mine: 'grenades',
      demolition_charge: 'grenades',
      vortex_charge: 'cells',
      limpet_launcher: 'grenades',
      swarm_launcher: 'rockets',
      cluster_launcher: 'grenades',
    };
    for (const id of EXPLOSIVES) expect(WEAPON_AMMO[id as WeaponId], id).toBe(want[id]);
    expect(WEAPONS['vortex_charge' as WeaponId].ammoPerShot).toBe(15);
  });
});

describe('EX: each explosive behaves as it says, in the game', () => {
  it('dynamite: thrown, it bounces off a body and the floor and goes off only when its fuse burns down (2.6 s)', () => {
    const g = start(hall([[8, 5]]));
    arm(g, 'dynamite' as WeaponId);
    const full = zombieHealth(g);
    face(g, 8.5, 5.5, 3);
    pull(g);
    expect(charges(g)).toHaveLength(1);
    g.simulate({}, 2.2);
    // Still lit: it hit the zombie and the floor but has not gone off.
    expect(charges(g)).toHaveLength(1);
    expect(zombieHealth(g)).toBe(full);
    g.simulate({}, 0.8);
    expect(charges(g)).toHaveLength(0);
    expect(zombieHealth(g)).toBeLessThan(full);
  });

  it('proximity mine: settles on the floor, arms, waits while no one is near (not even its thrower), goes off when an enemy comes', () => {
    const g = start(hall([[20, 2]]));
    arm(g, 'proximity_mine' as WeaponId);
    face(g, 6, 5.5, 0);
    pull(g);
    g.simulate({}, 1.6);
    const [m] = charges(g);
    expect(m.charge).toMatchObject({ rest: true, armed: true, tripped: false });
    // It lies on the floor (just above it, in the open).
    expect(m.z).toBeGreaterThanOrEqual(0);
    expect(m.z).toBeLessThan(0.5);
    // Its thrower walking over it does not set it off.
    g.teleport(m.x, m.y, 0);
    g.simulate({}, 2);
    expect(charges(g)).toHaveLength(1);
    g.teleport(3.5, 5.5, 0);
    const full = zombieHealth(g);
    g.moveEnemy('z0', m.x + 0.9, m.y);
    g.simulate({}, 0.1);
    expect(charges(g)[0].charge!.tripped).toBe(true);
    g.simulate({}, 0.6);
    expect(charges(g)).toHaveLength(0);
    expect(zombieHealth(g)).toBeLessThan(full);
  });

  it('a charge that hits a body bounces off it and comes down on the floor (it never hangs in the body)', () => {
    const g = start(hall([[5, 5]]));
    arm(g, 'dynamite' as WeaponId);
    // Thrown down onto the zombie's head from right beside it.
    g.teleport(4.6, 5.5, 0);
    face(g, 5.5, 5.5, 5);
    pull(g);
    g.simulate({}, 1.2);
    const [c] = charges(g);
    expect(c).toBeTruthy();
    expect(c.z).toBeLessThan(0.6);
    // A mine (not yet armed) dropped straight down onto its head: off the body, onto the floor beside it.
    const z = g.state().enemies[0];
    inside(g).rockets.push({ x: z.x, y: z.y, z: z.z + 5, vx: 0, vy: 0, vz: 0, weapon: 'proximity_mine', ex: { arm: 60 }, gravity: 70 } as never);
    g.simulate({}, 1.5);
    const m = charges(g).find((s) => (s.weapon as string) === 'proximity_mine')!;
    expect(m.charge!.rest).toBe(true);
    expect(m.z).toBeLessThan(0.6);
  });

  it('proximity mine: five out at most (a sixth takes the oldest away)', () => {
    const g = start(hall());
    arm(g, 'proximity_mine' as WeaponId);
    g.setReserve('grenades', 30);
    for (let i = 0; i < 6; i++) {
      face(g, 5 + i, 2 + i, 0);
      pull(g);
      g.simulate({}, 1.5);
    }
    expect(charges(g)).toHaveLength(5);
  });

  it('demolition charge: sticks to a wall, waits for good, goes off when its thrower presses aim (it does not aim)', () => {
    const g = start(hall([[10, 2]]));
    arm(g, 'demolition_charge' as WeaponId);
    // At the north wall beside the zombie, from close by (a charge is tossed, not fired: it does not go far).
    g.teleport(8.5, 3.5, 0);
    face(g, 8.5, 0, 5);
    pull(g);
    g.simulate({}, 1);
    const [c] = charges(g);
    expect(c.charge).toMatchObject({ stuck: 'surface', rest: false });
    // On the wall (not the floor): just this side of it, off the ground.
    expect(c.y).toBeGreaterThan(1);
    expect(c.y).toBeLessThan(1.2);
    expect(c.z).toBeGreaterThan(1);
    g.teleport(3.5, 5.5, 0);
    const full = zombieHealth(g);
    g.simulate({}, 5);
    expect(charges(g)).toHaveLength(1);
    expect(zombieHealth(g)).toBe(full);
    // Aim: no zoom, and every charge out goes off.
    g.simulate({ aim: true }, 0.3);
    expect(g.state().aim.t).toBe(0);
    g.simulate({}, 0.3);
    expect(charges(g)).toHaveLength(0);
    expect(zombieHealth(g)).toBeLessThan(full);
  });

  it('demolition charge: stuck to an enemy, it goes where the enemy goes', () => {
    const g = start(hall([[7, 5]]));
    arm(g, 'demolition_charge' as WeaponId);
    face(g, 7.5, 5.5, 3);
    pull(g);
    g.simulate({}, 0.6);
    expect(charges(g)[0].charge!.stuck).toBe('enemy');
    g.moveEnemy('z0', 12.5, 7.5);
    g.simulate({}, 0.1);
    const [c] = charges(g);
    expect(Math.hypot(c.x - 12.5, c.y - 7.5)).toBeLessThan(0.8);
  });

  it('limpet launcher: the limpet sticks to the enemy it hits and goes off 1.5 s later', () => {
    const g = start(hall([[9, 5]]));
    arm(g, 'limpet_launcher' as WeaponId);
    const full = zombieHealth(g);
    face(g, 9.5, 5.5, 5.5);
    pull(g);
    g.simulate({}, 0.5);
    expect(charges(g)[0].charge!.stuck).toBe('enemy');
    expect(zombieHealth(g)).toBe(full);
    g.simulate({}, 1.3);
    expect(charges(g)).toHaveLength(0);
    expect(zombieHealth(g)).toBeLessThan(full);
  });

  it('swarm launcher: one round fires a fan of five rockets, each its own small blast', () => {
    const g = start(
      hall([
        [13, 4],
        [13, 5],
        [13, 6],
      ]),
    );
    arm(g, 'swarm_launcher' as WeaponId);
    const before = g.state().ammo!;
    face(g, 13.5, 5.5, 3);
    pull(g);
    const flying = g.state().shotsFlying.filter((s) => (s.weapon as string) === 'swarm_launcher');
    expect(flying).toHaveLength(5);
    expect(g.state().ammo).toBe(before - 1);
    // They fan out: the outer ones head well apart.
    const r = inside(g).rockets.filter((q) => q.weapon === 'swarm_launcher');
    const yaws = r.map((q) => Math.atan2(q.vy, q.vx)).sort((a, b) => a - b);
    expect(yaws[4] - yaws[0]).toBeGreaterThan(0.12);
    const hp = ['z0', 'z1', 'z2'].map((id) => zombieHealth(g, id));
    g.simulate({}, 2);
    expect(g.state().shotsFlying).toHaveLength(0);
    // More than one zombie of the three caught.
    expect(['z0', 'z1', 'z2'].filter((id, i) => zombieHealth(g, id) < hp[i]).length).toBeGreaterThan(1);
  });

  it('cluster launcher: the shell bursts on the first thing it touches and scatters six bomblets that go off within a second', () => {
    const g = start(hall([[12, 5]]));
    arm(g, 'cluster_launcher' as WeaponId);
    face(g, 10, 5.5, 0);
    pull(g);
    let most = 0;
    let saw = false;
    for (let t = 0; t < 3; t += 0.05) {
      g.simulate({}, 0.05);
      const b = charges(g).filter((s) => s.charge!.bomblet).length;
      most = Math.max(most, b);
      saw ||= b > 0;
    }
    expect(saw).toBe(true);
    expect(most).toBe(6);
    expect(charges(g)).toHaveLength(0);
    expect(zombieHealth(g)).toBeLessThan(100);
  });

  it('vortex charge: settles, pulls the enemy near it in, then bursts; it uses 15 energy cells', () => {
    const g = start(hall([[9, 7]]));
    arm(g, 'vortex_charge' as WeaponId);
    g.setReserve('cells', 100);
    const mag = g.state().ammo!;
    face(g, 8, 5.5, 0);
    pull(g);
    expect(g.state().ammo).toBe(mag - 15);
    let pulled = false;
    let gap0 = Infinity;
    let gapMin = Infinity;
    const full = zombieHealth(g);
    for (let t = 0; t < 3.5; t += 0.05) {
      g.simulate({}, 0.05);
      const c = charges(g)[0];
      if (!c) break;
      const z = g.state().enemies[0];
      const gap = Math.hypot(z.x - c.x, z.y - c.y);
      if (c.charge!.pulling) {
        if (!pulled) gap0 = gap;
        pulled = true;
        gapMin = Math.min(gapMin, gap);
      }
    }
    expect(pulled).toBe(true);
    expect(gapMin).toBeLessThan(gap0 - 0.5);
    expect(charges(g)).toHaveLength(0);
    expect(zombieHealth(g)).toBeLessThan(full);
  });
});

describe('EX: blasts hurt once, by their own numbers', () => {
  it('a charge going off right by an enemy hurts it at most its damage, once', () => {
    for (const id of ['dynamite', 'proximity_mine', 'limpet_launcher', 'demolition_charge'] as unknown as WeaponId[]) {
      const g = start(hall([[7, 5]]));
      g.setCondition(200);
      arm(g, id);
      const full = zombieHealth(g);
      face(g, 7.5, 5.5, 2);
      pull(g);
      g.simulate({}, 1.4);
      g.moveEnemy('z0', 7.5, 5.5);
      if ((id as string) === 'demolition_charge') g.simulate({ aim: true }, 0.1);
      g.simulate({}, 4);
      const lost = full - Math.max(0, zombieHealth(g));
      expect(lost, id).toBeGreaterThan(0);
      expect(lost, id).toBeLessThanOrEqual(WEAPONS[id].damage);
    }
  });
});

describe('EX: walls, floors and ceilings stop every charge; no blast through a storey floor (FL-1)', () => {
  /** Two storeys as the generator builds them: the upper floor lying on the ground floor's ceiling. A zombie below. */
  function storeys(): Level {
    let level = createLevel('ex2', 24, 12);
    level = addFloor(level, 'top').level;
    const [f0, f1] = level.floors;
    level = editFloor(level, f0.id, (f) => createRoom(f, { x: 0, y: 0, w: 24, h: 12 }, { ...LOOK, ceilingHeight: FLOOR_SPACING }));
    level = editFloor(level, f1.id, (f) => createRoom(f, { x: 0, y: 0, w: 24, h: 12 }, { ...LOOK, ceilingHeight: 8 }));
    level = editFloor(level, level.floors[0].id, (f) => placeThing(f, 'enemy_zombie', { x: 9, y: 5 }, 0, 'z0', { speed: 0 }));
    return setMapPlayerStart(level, level.floors[1].id, { x: 6, y: 5 }, 0);
  }

  for (const id of EXPLOSIVES)
    it(`${id}: aimed down at a zombie under the floor, nothing goes through and the zombie is not hurt`, () => {
      const g = start(storeys());
      arm(g, id as WeaponId);
      g.setReserve('cells', 100);
      const full = zombieHealth(g);
      // At the zombie's feet, through the floor.
      face(g, 9.5, 5.5, 0);
      pull(g);
      for (let t = 0; t < 2; t += 0.1) {
        g.simulate({}, 0.1);
        for (const s of g.state().shotsFlying) expect(s.z, `${id} under the upper floor`).toBeGreaterThanOrEqual(FLOOR_SPACING - 0.01);
      }
      // A remote charge is set off; the others go off by themselves.
      g.simulate({ aim: true }, 0.1);
      g.simulate({}, 3);
      expect(zombieHealth(g), `${id} through the floor`).toBe(full);
      expect(g.state().z).toBe(FLOOR_SPACING);
    });

  it('a charge thrown up under a low ceiling comes down again (never through it)', () => {
    const g = start(hall([], 6));
    arm(g, 'dynamite' as WeaponId);
    const p = inside(g).player;
    p.pitch = 1.2;
    pull(g);
    let top = 0;
    let bottom = Infinity;
    let seen = 0;
    for (let t = 0; t < 2.4; t += 0.01) {
      g.simulate({}, 0.01);
      for (const s of charges(g)) {
        top = Math.max(top, s.z);
        bottom = Math.min(bottom, s.z);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(top).toBeLessThanOrEqual(6);
    // (It meets the ceiling at once, from the hand, and falls back to the floor: never above the ceiling, never below the floor.)
    expect(bottom).toBeGreaterThanOrEqual(0);
  });

  it('a charge thrown at a wall stops at it: a limpet sticks on this side, never past it', () => {
    const level = hall([], 16);
    // A wall across x = 12.
    const f0 = level.floors[0];
    const wallCells: number[] = [];
    for (let y = 1; y < 9; y++) wallCells.push(y * f0.width + 12);
    const walled = editFloor(level, f0.id, (f) => updateCells(f, wallCells, (c) => ({ ...c, kind: 'wall' })));
    const g = start(walled);
    arm(g, 'limpet_launcher' as WeaponId);
    face(g, 12, 5.5, 9);
    pull(g);
    g.simulate({}, 0.8);
    const [c] = charges(g);
    expect(c.charge!.stuck).toBe('surface');
    expect(c.x).toBeLessThan(12);
    expect(c.x).toBeGreaterThan(11.5);
  });
});

describe('EX: ammunition, reload and the Classic rule', () => {
  it('limpet launcher: five rounds, then it reloads from grenades (2.4 s)', () => {
    const g = start(hall());
    arm(g, 'limpet_launcher' as WeaponId);
    g.setReserve('grenades', 20);
    face(g, 20, 5.5, 4);
    for (let i = 0; i < 5; i++) {
      pull(g);
      g.simulate({}, 0.85);
    }
    expect(g.state().ammo).toBe(0);
    expect(g.state().reloading).toBe(true);
    g.simulate({}, 2.6);
    expect(g.state().ammo).toBe(5);
    expect(g.state().reserve.grenades).toBe(15);
  });

  it('Reloading off ("Classic"): charges come straight from the grenades, one a throw, at the weapon\'s own pace', () => {
    const g = start(hall(), withRule(settings(), 'reloading', false));
    arm(g, 'dynamite' as WeaponId);
    g.setReserve('grenades', 10);
    g.simulate({}, 0.1);
    face(g, 20, 5.5, 4);
    pull(g);
    expect(g.state().reserve.grenades).toBe(9);
  });

  it('old launchers are not changed: a rocket and a grenade fly as before (no charge state)', () => {
    for (const w of ['rocket', 'grenade'] as WeaponId[]) {
      const g = start(hall());
      arm(g, w);
      face(g, 20, 5.5, 4);
      pull(g);
      const s = g.state().shotsFlying;
      expect(s, w).toHaveLength(1);
      expect(s[0].charge, w).toBeUndefined();
    }
  });
});

describe('EX: online', () => {
  it("a guest's press of aim reaches the host as a 'boom' event, with nothing else riding on it", () => {
    expect(GUEST_EVENTS.has('boom')).toBe(true);
    expect(guestEvent({ k: 'boom', x: 5, w: 'rocket' })).toEqual({ k: 'boom' });
  });
});

describe('EX: saving, loading and many charges at once', () => {
  it('a laid mine and a charge on a wall are still there after a load; a stick of dynamite in the air is not', () => {
    const g = start(hall());
    arm(g, 'proximity_mine' as WeaponId);
    face(g, 6, 5.5, 0);
    pull(g);
    g.simulate({}, 1.6);
    arm(g, 'demolition_charge' as WeaponId);
    face(g, 9.5, 0, 4);
    pull(g);
    g.simulate({}, 1);
    arm(g, 'dynamite' as WeaponId);
    face(g, 20, 5.5, 5);
    pull(g);
    g.simulate({}, 0.1);
    expect(charges(g)).toHaveLength(3);
    const save = g.snapshot()!;
    expect(save.charges).toHaveLength(2);
    // Round trip as the game keeps it (text).
    const kept = JSON.parse(JSON.stringify(save));
    g.simulate({}, 0.2);
    expect(g.restore(kept)).toBe(true);
    const back = charges(g);
    expect(back).toHaveLength(2);
    expect(back.map((c) => c.weapon).sort()).toEqual(['demolition_charge', 'proximity_mine']);
    expect(back.find((c) => (c.weapon as string) === 'proximity_mine')!.charge).toMatchObject({ rest: true, armed: true });
    expect(back.find((c) => (c.weapon as string) === 'demolition_charge')!.charge!.stuck).toBe('surface');
    // An older save (no charges) loads with none.
    const { charges: _c, ...old } = kept;
    expect(g.restore(old)).toBe(true);
    expect(charges(g)).toHaveLength(0);
  });

  it('many shots at once: a long stream of salvos and bomblets stays quick and leaves nothing behind', () => {
    const g = start(hall());
    arm(g, 'swarm_launcher' as WeaponId);
    g.setReserve('rockets', 30);
    face(g, 25, 5.5, 4);
    const t0 = performance.now();
    let most = 0;
    for (let i = 0; i < 60; i++) {
      g.simulate({ fire: true }, 0.1);
      most = Math.max(most, g.state().shotsFlying.length);
    }
    arm(g, 'cluster_launcher' as WeaponId);
    g.setReserve('grenades', 30);
    face(g, 15, 5.5, 0);
    for (let i = 0; i < 60; i++) {
      g.simulate({ fire: true }, 0.1);
      most = Math.max(most, g.state().shotsFlying.length);
    }
    g.simulate({}, 4);
    const ms = performance.now() - t0;
    expect(most).toBeGreaterThan(5);
    expect(g.state().shotsFlying).toHaveLength(0);
    // 16 seconds of play with up to dozens of shots: well under real time even on a busy machine.
    expect(ms).toBeLessThan(16000);
  });
});
