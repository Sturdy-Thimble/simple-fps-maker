/**
 * EX (owner 2026-12-12: "expand the weapon library and systems with a wider variety of explosive weapons, each with a
 * distinct gameplay identity"): how the shots of an explosive weapon of the weapon library fly, stick, settle, wait and
 * go off, by the numbers in its `explosive` block (src/assets/explosive.ts). Every weapon is data: a stick of dynamite,
 * a proximity mine, a remote demolition charge, a sticky limpet, a salvo of small rockets, a cluster shell, a vortex
 * charge are the same few rules with different numbers.
 *
 * The game (src/runtime/game.ts) keeps these shots with its other flying shots (its `rockets`), so they are drawn, sent
 * to guests online and cleared on a restart as every shot is; a shot with charge state (`ex`) is flown here instead of
 * by the rocket and grenade code, which is left exactly as it was (weapons without the block play as before).
 *
 * Collision is the game's own (ChargeHost): walls, floors and ceilings through crossesSurface (FL-1: a storey's floor
 * with no thickness stops a charge as a solid one does), bodies through its shotStrikes, blasts through its blast
 * (never through a floor). Laid and stuck charges rest on real surfaces: a mine settles on the floor under it (and rides
 * a lift), a charge stuck to a wall stays at the last open point before it, one stuck to a body goes where it goes.
 */
import type { WeaponDef } from './weapons';
import { crossesSurface, type Space } from '../project/space';

/** Where a charge is stuck: on a surface, or on a body (an enemy by id, a player by slot) at an offset from its feet. */
export type Stuck =
  { on: 'surface' } | { on: 'enemy'; id: string; dx: number; dy: number; dz: number } | { on: 'fighter'; slot: number; dx: number; dy: number; dz: number };

/** What a flying shot of an explosive weapon carries besides a rocket's own state. */
export interface ChargeState {
  /** Seconds left before it goes off by itself (fuse charges; a proximity or remote charge with a fuse; bomblets). */
  fuse?: number;
  /** Stuck to a surface or a body. */
  stuck?: Stuck;
  /** Settled on a floor (it rides a lift under it). */
  rest?: boolean;
  /** Seconds until it is armed (proximity charges). */
  arm?: number;
  /** Tripped or set off: seconds until the blast. */
  trip?: number;
  /** A cluster's bomblet: its own blast (it bursts into nothing more). */
  bomb?: { damage: number; radius: number };
  /** A vortex: seconds of pulling left before the blast. */
  pull?: number;
  /** A bot's remote charge (a bot has no aim control): it goes off when someone comes near, as a proximity charge does. */
  botRemote?: boolean;
}

/** The part of the game's flying shot this module reads and changes (game.ts Rocket). */
export interface ChargeShot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  flown: number;
  owner: number;
  weapon?: string;
  boost?: number;
  gravity?: number;
  ex?: ChargeState;
}

/** What the game lends: its space, its collision and its blast. */
export interface ChargeHost {
  space: Space;
  /** Height steps to map units (a cell is 8 steps; enemies.ts UNIT). */
  unit: number;
  pointAt(x: number, y: number, z: number): 'open' | 'solid' | 'sky';
  /** The body a shot runs into at (x, y, z): an enemy, a barrel or another player (game.ts shotStrikes). */
  strikes(
    r: ChargeShot,
    x: number,
    y: number,
    z: number,
  ): { enemy?: { id: string; x: number; y: number; z: number }; barrel?: object; fighter?: { slot: number; x: number; y: number; z: number } } | null;
  /** Where an enemy (by id) or a player (by slot) stands now; null when dead or gone. */
  bodyAt(s: Exclude<Stuck, { on: 'surface' }>): { x: number; y: number; z: number } | null;
  /** The floor (height steps) at or under (x, y, z), lifts included. */
  floorBelow(x: number, y: number, z: number): number;
  /** Water slows shots down: the share of time that passes for a shot here (1 in the open). */
  drag(x: number, y: number, z: number): number;
  /** Someone a proximity charge goes off for, within `reach` of (x, y, z) with a clear line: not its thrower, nor a friend. */
  trips(x: number, y: number, z: number, reach: number, owner: number): boolean;
  /** A blast at the charge: its weapon's damage and radius, or a bomblet's. */
  explode(r: ChargeShot, def: WeaponDef, x: number, y: number, z: number, bomb?: { damage: number; radius: number }): void;
  /** Bodies within `radius` pulled `dist` map units towards (x, y, z) (walls stop them; a boss stands firm). */
  pullTowards(x: number, y: number, z: number, radius: number, dist: number): void;
  /** A new shot in the air (a cluster's bomblets). */
  add(r: ChargeShot): void;
  rand(): number;
  sound(id: 'stick' | 'bounce' | 'arm' | 'trip', x: number, y: number, z: number): void;
}

/** A grenade's fall (height steps a second a second) and bounce: gravity 1 and the bounce when a block names none. */
export const CHARGE_GRAVITY = 70;
export const CHARGE_BOUNCE = 0.5;
/** A charge slower than this (map units a second) on a floor settles there. */
const SETTLE = 0.6;
/** A shot still flying after this long, or fallen this far under the map, is cleared away. */
const LONGEST_FLIGHT = 30;
const FELL_OUT = -200;
/** A bomblet: how it bounces and how long it waits. */
const BOMBLET = { bounce: 0.45, fuse: [0.45, 1.0] as const };

/** A charge laid or stuck: it no longer flies (and leaves no smoke trail). */
export const isLaid = (r: ChargeShot): boolean => !!r.ex && (!!r.ex.rest || !!r.ex.stuck);

/** The charge state a new shot of this weapon starts with (null: not an explosive weapon of the library). */
export function newCharge(def: WeaponDef): ChargeState | null {
  const e = def.explosive;
  if (!e) return null;
  const st: ChargeState = {};
  if (e.fuse && e.fuse > 0) st.fuse = e.fuse;
  if (e.detonation === 'proximity') st.arm = e.arm ?? 1;
  return st;
}

/** How fast a new charge of this weapon falls (height steps a second a second): its block's, else its base's kind. */
export function chargeGravity(def: WeaponDef): number {
  const g = def.explosive?.gravity;
  if (g !== undefined) return g * CHARGE_GRAVITY;
  return def.projectile?.kind === 'grenade' ? CHARGE_GRAVITY : 0;
}

/**
 * The directions of a salvo: `n` shots fanned evenly across `spread` radians either side of (yaw, pitch), each a little
 * up or down so they do not fly as one.
 */
export function salvoAims(yaw: number, pitch: number, n: number, spread: number, rand: () => number): { yaw: number; pitch: number }[] {
  if (n <= 1) return [{ yaw, pitch }];
  return Array.from({ length: n }, (_, i) => ({
    yaw: yaw + (i / (n - 1) - 0.5) * 2 * spread,
    pitch: pitch + (rand() * 2 - 1) * spread * 0.35,
  }));
}

/** A charge goes off: a vortex first pulls (it stays where it is), then everything bursts; a cluster throws out its bomblets. */
function goOff(h: ChargeHost, r: ChargeShot, def: WeaponDef): boolean {
  const ex = r.ex!;
  const e = def.explosive;
  if (e?.pull && e.pull.seconds > 0 && ex.pull === undefined && !ex.bomb) {
    ex.pull = e.pull.seconds;
    delete ex.fuse;
    delete ex.trip;
    r.vx = r.vy = r.vz = 0;
    if (!ex.stuck) ex.rest = true;
    return true;
  }
  h.explode(r, def, r.x, r.y, r.z, ex.bomb);
  if (e?.cluster && !ex.bomb) {
    const c = e.cluster;
    const damage = Math.max(1, Math.round(def.damage * c.share * (r.boost ?? 1)));
    for (let i = 0; i < c.count; i++) {
      const a = (i / c.count) * Math.PI * 2 + h.rand() * 0.6;
      const sp = 2.5 + h.rand() * 3;
      h.add({
        x: r.x,
        y: r.y,
        z: r.z + 0.2,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: 9 + h.rand() * 7,
        age: 0,
        flown: 0,
        owner: r.owner,
        ...(r.weapon ? { weapon: r.weapon } : {}),
        gravity: CHARGE_GRAVITY,
        ex: { fuse: BOMBLET.fuse[0] + h.rand() * (BOMBLET.fuse[1] - BOMBLET.fuse[0]), bomb: { damage, radius: c.radius } },
      });
    }
  }
  return false;
}

/** It bounces off what it hit: the blocked direction turns round and it loses speed (game.ts bounce, with its own bounce). */
function bounceOff(h: ChargeHost, r: ChargeShot, nx: number, ny: number, nz: number, k: number): boolean {
  const xBlocked = h.pointAt(nx, r.y, r.z) === 'solid';
  const yBlocked = h.pointAt(r.x, ny, r.z) === 'solid';
  const zBlocked = h.pointAt(r.x, r.y, nz) === 'solid' || crossesSurface(h.space, r.x, r.y, r.z, r.x, r.y, nz);
  if (xBlocked) r.vx = -r.vx * k;
  if (yBlocked) r.vy = -r.vy * k;
  const floor = zBlocked && r.vz < 0;
  if (zBlocked || (!xBlocked && !yBlocked)) {
    r.vz = -r.vz * k;
    r.vx *= 0.7;
    r.vy *= 0.7;
  }
  if (Math.hypot(r.vx, r.vy, r.vz * h.unit) > 1.2) h.sound('bounce', r.x, r.y, r.z);
  return floor;
}

/** Settle on the floor under it (just above it, in the open: a blast from there reaches the room, not the one below). */
function settle(h: ChargeHost, r: ChargeShot): void {
  r.vx = r.vy = r.vz = 0;
  r.z = h.floorBelow(r.x, r.y, r.z) + 0.1;
  r.ex!.rest = true;
}

/**
 * One tick of an explosive weapon's shot. False: it is gone (it went off, or was cleared away).
 * `range`: the weapon's range (a shot that flies straight goes off at its end, as a rocket does).
 */
export function tickCharge(h: ChargeHost, r: ChargeShot, def: WeaponDef, dt: number): boolean {
  const ex = r.ex!;
  const e = def.explosive;
  r.age += dt;
  // The timers: arming, the fuse, a trip, a vortex's pull.
  if (ex.arm !== undefined && ex.arm > 0) {
    ex.arm -= dt;
    if (ex.arm <= 0) h.sound('arm', r.x, r.y, r.z);
  }
  if (ex.pull !== undefined) {
    const radius = (e?.radius ?? def.projectile?.radius ?? 2) * 1.5;
    h.pullTowards(r.x, r.y, r.z, radius, (e?.pull?.strength ?? 0) * dt);
    ex.pull -= dt;
    if (ex.pull > 0) return true;
    h.explode(r, def, r.x, r.y, r.z);
    return false;
  }
  if (ex.fuse !== undefined) {
    ex.fuse -= dt;
    if (ex.fuse <= 0) return goOff(h, r, def);
  }
  if (ex.trip !== undefined) {
    ex.trip -= dt;
    if (ex.trip <= 0) return goOff(h, r, def);
  }
  // Stuck to a body: it goes where the body goes; the body gone (dead), it drops.
  const st = ex.stuck;
  if (st && st.on !== 'surface') {
    const b = h.bodyAt(st);
    if (b) {
      r.x = b.x + st.dx;
      r.y = b.y + st.dy;
      r.z = b.z + st.dz;
    } else {
      delete ex.stuck;
      r.vx = r.vy = r.vz = 0;
      r.gravity = CHARGE_GRAVITY;
    }
  }
  // Laid on a floor: it stays on it (rides a lift up and down); the floor gone from under it, it falls.
  if (ex.rest) {
    const f = h.floorBelow(r.x, r.y, r.z + 1);
    if (f < r.z - 0.2) {
      ex.rest = false;
      r.gravity ||= CHARGE_GRAVITY;
    } else r.z = f + 0.1;
  }
  const moving = !ex.rest && !ex.stuck;
  if (moving && !step(h, r, def, dt)) return false;
  if (r.z < FELL_OUT || (moving && r.age > LONGEST_FLIGHT)) return false;
  // Armed and laid: someone near sets it off after its delay (a proximity charge; a bot's remote charge too).
  if (ex.trip === undefined && !ex.bomb && e && (ex.arm === undefined || ex.arm <= 0) && (e.detonation === 'proximity' || ex.botRemote)) {
    if (h.trips(r.x, r.y, r.z, e.trigger ?? 1.5, r.owner)) {
      ex.trip = e.delay ?? 0.3;
      h.sound('trip', r.x, r.y, r.z);
    }
  }
  return true;
}

/** It flies one tick: falls, bounces, sticks, settles or goes off. False: it went off. */
function step(h: ChargeHost, r: ChargeShot, def: WeaponDef, dt: number): boolean {
  const ex = r.ex!;
  const e = def.explosive;
  const bomb = !!ex.bomb;
  const sticks = bomb ? 'none' : (e?.sticks ?? 'none');
  const impact = !bomb && e?.detonation === 'impact';
  const touch = !bomb && (impact || !!e?.touch);
  const k = bomb ? BOMBLET.bounce : (e?.bounce ?? CHARGE_BOUNCE);
  const mdt = dt * h.drag(r.x, r.y, r.z);
  if (r.gravity) r.vz -= r.gravity * mdt;
  const dist = Math.hypot(r.vx, r.vy, r.vz * h.unit) * mdt;
  const steps = Math.max(1, Math.ceil(dist / 0.05));
  for (let i = 0; i < steps; i++) {
    const nx = r.x + (r.vx * mdt) / steps;
    const ny = r.y + (r.vy * mdt) / steps;
    const nz = r.z + (r.vz * mdt) / steps;
    // FL-1: a floor or ceiling with no thickness stops it as a solid one does, before anyone beyond it.
    const crossed = crossesSurface(h.space, r.x, r.y, r.z, nx, ny, nz);
    const what = crossed ? 'solid' : h.pointAt(nx, ny, nz);
    const struck = crossed ? null : h.strikes(r, nx, ny, nz);
    if (what === 'sky' && !struck) {
      // Up into the open sky: it flies on and comes down again (or goes off when its time is up).
      r.x = nx;
      r.y = ny;
      r.z = nz;
      continue;
    }
    if (what === 'open' && !struck) {
      r.x = nx;
      r.y = ny;
      r.z = nz;
      r.flown += dist / steps;
      // A straight shot that hits nothing goes off at the end of its range, as a rocket does.
      if (impact && !r.gravity && r.flown >= def.range) return goOff(h, r, def);
      continue;
    }
    if (struck) {
      if (touch) return goOff(h, r, def);
      const body = struck.enemy
        ? { on: 'enemy' as const, id: struck.enemy.id, at: struck.enemy }
        : struck.fighter
          ? { on: 'fighter' as const, slot: struck.fighter.slot, at: struck.fighter }
          : null;
      if (sticks === 'any') {
        r.vx = r.vy = r.vz = 0;
        if (body?.on === 'enemy') ex.stuck = { on: 'enemy', id: body.id, dx: r.x - body.at.x, dy: r.y - body.at.y, dz: r.z - body.at.z };
        else if (body?.on === 'fighter') ex.stuck = { on: 'fighter', slot: body.slot, dx: r.x - body.at.x, dy: r.y - body.at.y, dz: r.z - body.at.z };
        else ex.stuck = { on: 'surface' };
        h.sound('stick', r.x, r.y, r.z);
        return true;
      }
      // Off a body it bounces away from it (out of it: one dropped on a head does not hang there), off a barrel back the way it came.
      if (body) {
        const dx = r.x - body.at.x;
        const dy = r.y - body.at.y;
        const d = Math.hypot(dx, dy);
        const sp = Math.max(1.5, Math.hypot(r.vx, r.vy) * k);
        const [ux, uy] = d > 1e-3 ? [dx / d, dy / d] : [-Math.sign(r.vx) || 1, 0];
        r.vx = ux * sp;
        r.vy = uy * sp;
        r.x += ux * 0.05;
        r.y += uy * 0.05;
        if (h.pointAt(r.x, r.y, r.z) !== 'open') {
          r.x -= ux * 0.05;
          r.y -= uy * 0.05;
        }
      } else {
        r.vx = -r.vx * k;
        r.vy = -r.vy * k;
      }
      continue;
    }
    // A wall, a floor or a ceiling.
    if (impact) return goOff(h, r, def);
    if (sticks === 'surface' || sticks === 'any') {
      r.vx = r.vy = r.vz = 0;
      ex.stuck = { on: 'surface' };
      h.sound('stick', r.x, r.y, r.z);
      return true;
    }
    const onFloor = bounceOff(h, r, nx, ny, nz, sticks === 'floor' ? Math.min(k, 0.3) : k);
    // A mine settles on the first floor it lands on; anything else once it is barely moving there.
    if (onFloor && (sticks === 'floor' || Math.hypot(r.vx, r.vy, r.vz * h.unit) < SETTLE)) {
      settle(h, r);
      return true;
    }
  }
  return true;
}
