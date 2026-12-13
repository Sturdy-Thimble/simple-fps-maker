// ARSENAL (owner, 2026-12-12, master prompt Parts 9 and 19): the weapon wheel in the real game, headless. It lists what
// the player carries once each (two of a weapon as its own entry), points with the mouse or a stick, takes out the
// entry pointed at on letting go (nothing new: no change), never fires or swings while open, and number keys and cycling
// still work.
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory } from '../project/story';
import type { Floor, GameSettings, Level, WeaponId } from '../project/types';
import type { Game } from './game';
import { entryAt, entryDirection, fromWheelId, wheelId, WHEEL_DEAD } from './weaponWheel';
import { canDual } from './dualWield';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function hall(own: WeaponId[], second = false): Level {
  const base = createLevel('wheel', 30, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 28, h: 12 }, LOOK);
  f = placeThing(f, 'exit', { x: 26, y: 10 }, 0, 'exit');
  if (second) f = placeThing(f, 'weapon_pistol', { x: 6, y: 5 }, 0, 'second');
  const l = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return { ...l, startWeapons: own };
}
const base = (): GameSettings => defaultSettings('', 'x');
function start(own: WeaponId[] = ['knife', 'pistol', 'shotgun', 'rocket'], second = false, s: GameSettings = base()): Game {
  const g = headlessGame(hall(own, second), { settings: s, story: emptyStory() });
  g.simulate({ weapon: 'pistol' }, 0.5);
  return g;
}
/** Point the mouse at an entry (as the player's screen lays them out) and let go. */
function pointAt(g: Game, id: string): void {
  const entries = g.wheelEntries();
  const i = entries.findIndex((e) => e.id === id);
  const d = entryDirection(i, entries.length);
  g.wheelPoint(d.x * 100, d.y * 100);
}

describe('the weapon wheel lists what the player carries', () => {
  it('each weapon once, in slot order, with its kind and ammunition; melee and explosives too', () => {
    const g = start();
    const e = g.wheelEntries();
    expect(e.map((x) => x.id)).toEqual(['knife', 'pistol', 'shotgun', 'rocket']);
    expect(e.find((x) => x.id === 'knife')).toMatchObject({ kind: 'melee', ammo: null, state: 'ready' });
    expect(e.find((x) => x.id === 'rocket')!.kind).toBe('explosive');
    expect(e.find((x) => x.id === 'pistol')).toMatchObject({ kind: 'gun', ammo: 12 });
    expect(new Set(e.map((x) => x.id)).size).toBe(e.length);
  });

  it('an empty weapon shows empty; two of a weapon have their own entry (no duplicate instances)', () => {
    const g = start(['pistol', 'shotgun'], true);
    g.setReserve('shells', 0);
    (g as unknown as { mags: Record<string, number> }).mags.shotgun = 0;
    g.teleport(6.5, 5.5, 0);
    g.simulate({}, 0.1);
    const e = g.wheelEntries();
    expect(e.map((x) => x.id)).toEqual(['pistol', 'pistol+2', 'shotgun']);
    expect(e.find((x) => x.id === 'shotgun')!.state).toBe('empty');
    expect(e.find((x) => x.id === 'pistol+2')).toMatchObject({ dual: true, weapon: 'pistol', state: 'ready' });
    // Online, two of a weapon are locked (shown, not allowed).
    (g as unknown as { net: unknown }).net = { role: 'guest' };
    (g as unknown as { dualOk: Map<string, boolean> }).dualOk.clear();
    expect(g.wheelEntries().find((x) => x.id === 'pistol+2')).toMatchObject({ state: 'locked', note: 'Not in online games' });
  });
});

describe('using the wheel', () => {
  it('opens on the weapon in hand; pointing and letting go takes the weapon out; letting go without pointing keeps it', () => {
    const g = start();
    expect(g.openWheel('keys')).toBe(true);
    let s = g.state();
    expect(s.wheel!.pick).toBe('pistol');
    expect(s.wheel!.current).toBe('pistol');
    // A small movement is not a choice.
    g.wheelPoint(WHEEL_DEAD / 3, 0);
    expect(g.state().wheel!.pick).toBe('pistol');
    g.closeWheel('keys');
    g.simulate({}, 0.5);
    expect(g.state().weapon).toBe('pistol');
    // Point at the shotgun: it comes out.
    g.openWheel('keys');
    pointAt(g, 'shotgun');
    expect(g.state().wheel!.pick).toBe('shotgun');
    g.closeWheel('keys');
    s = g.state();
    expect(s.wheel).toBeNull();
    g.simulate({}, 0.5);
    expect(g.state().weapon).toBe('shotgun');
  });

  it('no shooting or quick melee while it is open; held fire shoots again once it closes', () => {
    const g = start();
    const shots = g.state().shots;
    g.openWheel('keys');
    g.simulate({ fire: true }, 0.5);
    g.simulate({ fire: true, melee: true }, 0.5);
    expect(g.state().shots).toBe(shots);
    expect(g.state().quickMelee.swinging).toBe(false);
    g.closeWheel('keys');
    g.simulate({ fire: true }, 0.2);
    expect(g.state().shots).toBeGreaterThan(shots);
  });

  it('a drawn bow is let down when the wheel opens (no arrow flies)', () => {
    const g = start(['shortbow', 'pistol']);
    g.simulate({ weapon: 'shortbow' }, 0.5);
    g.simulate({ fire: true }, 0.4);
    expect(g.state().draw).toBeGreaterThan(0);
    const shots = g.state().shots;
    g.openWheel('keys');
    g.simulate({ fire: true }, 0.3);
    g.simulate({}, 0.3);
    expect(g.state().shots).toBe(shots);
    expect(g.state().draw).toBe(0);
  });

  it('a controller stick points; pausing closes the wheel with no change; it stays open while any input holds it', () => {
    const g = start();
    g.openWheel('pad');
    g.openWheel('keys');
    const e = g.wheelEntries();
    const i = e.findIndex((x) => x.id === 'rocket');
    const d = entryDirection(i, e.length);
    g.wheelStick(d.x * 0.3, d.y * 0.3);
    expect(g.state().wheel!.pick).toBe('pistol');
    g.wheelStick(d.x, d.y);
    expect(g.state().wheel!.pick).toBe('rocket');
    g.closeWheel('keys');
    expect(g.state().wheel).not.toBeNull();
    g.setPaused(true);
    expect(g.state().wheel).toBeNull();
    g.setPaused(false);
    g.simulate({}, 0.5);
    expect(g.state().weapon).toBe('pistol');
  });

  it("two of a weapon: choosing its entry holds two (the player's choice from then on); its single entry holds one", () => {
    const g = start(['pistol', 'shotgun'], true);
    g.teleport(6.5, 5.5, 0);
    g.simulate({}, 0.1);
    g.declineDual();
    g.openWheel('keys');
    pointAt(g, 'pistol+2');
    g.closeWheel('keys');
    g.simulate({}, 0.5);
    expect(g.state().dual!.active).toBe(true);
    // Away and back with a number key: still two.
    g.simulate({ weapon: 'shotgun' }, 0.5);
    g.selectSlot(2);
    g.simulate({}, 0.5);
    expect(g.state().dual!.active).toBe(true);
    // The single entry: one again.
    g.openWheel('keys');
    expect(g.state().wheel!.current).toBe('pistol+2');
    pointAt(g, 'pistol');
    g.closeWheel('keys');
    g.simulate({}, 0.5);
    expect(g.state().weapon).toBe('pistol');
    expect(g.state().dual!.active).toBe(false);
  });

  it('number keys and weapon cycling work as before', () => {
    const g = start();
    g.selectSlot(3);
    g.simulate({}, 0.5);
    expect(g.state().weapon).toBe('shotgun');
    g.simulate({ cycle: 1 }, 0.5);
    expect(g.state().weapon).toBe('rocket');
    g.simulate({ cycle: -1 }, 0.5);
    expect(g.state().weapon).toBe('shotgun');
  });

  it('slow motion or pause while open only when the player chose it, and never in a multiplayer game', () => {
    const g = start();
    const speed = () => (g as unknown as { wheelSpeed(): number }).wheelSpeed();
    g.openWheel('keys');
    expect(speed()).toBe(1);
    g.wheelTime = 'slow';
    expect(speed()).toBeCloseTo(0.3, 6);
    g.wheelTime = 'pause';
    expect(speed()).toBe(0);
    g.closeWheel('keys');
    expect(speed()).toBe(1);
    g.openWheel('keys');
    (g as unknown as { match: unknown }).match = {};
    expect(speed()).toBe(1);
  });
});

// EXPLOSIVES (landed 27daab3): the seven explosive weapons are on the wheel with their ammunition; a vortex charge (15
// energy cells a throw) is usable only with 15; none is ever held two at a time; a demolition charge's aim control still
// sets its charges off (never a zoom), and not while the wheel is open.
const EXPLOSIVES = [
  'dynamite',
  'proximity_mine',
  'demolition_charge',
  'vortex_charge',
  'limpet_launcher',
  'swarm_launcher',
  'cluster_launcher',
] as unknown as WeaponId[];

describe('the wheel and the explosives', () => {
  it('lists all seven as explosives with their ammunition; the vortex charge is empty below 15 cells', () => {
    const g = start(['pistol']);
    for (const w of EXPLOSIVES) g.giveWeapon(w);
    g.simulate({}, 0.1);
    const e = g.wheelEntries();
    for (const w of EXPLOSIVES) {
      const x = e.find((q) => q.id === w)!;
      expect(x, w).toBeTruthy();
      expect(x.kind, w).toBe('explosive');
      expect(x.ammo, w).not.toBeNull();
      expect(
        e.some((q) => q.id === `${w}+2`),
        w,
      ).toBe(false);
      expect(canDual(g.defs[w]), w).toBe(false);
    }
    expect(e.find((q) => q.id === 'vortex_charge')!.state).toBe('ready');
    (g as unknown as { mags: Record<string, number> }).mags.vortex_charge = 0;
    g.setReserve('cells', 14);
    let v = g.wheelEntries().find((q) => q.id === 'vortex_charge')!;
    expect(v.state).toBe('empty');
    expect(v.note).toMatch(/15/);
    g.setReserve('cells', 15);
    v = g.wheelEntries().find((q) => q.id === 'vortex_charge')!;
    expect(v.state).toBe('ready');
  });

  it("a demolition charge's aim control sets its charges off (no zoom, no sights), and not while the wheel is open", () => {
    const g = start(['pistol']);
    g.giveWeapon('demolition_charge' as WeaponId);
    g.simulate({ weapon: 'demolition_charge' as WeaponId }, 0.6);
    g.teleport(8.5, 3.5, 0);
    const p = (g as unknown as { player: { yaw: number; pitch: number } }).player;
    p.yaw = -Math.PI / 2;
    p.pitch = 0.2;
    g.simulate({ fire: true }, 0.02);
    g.simulate({}, 1);
    const out = () => g.state().shotsFlying.filter((sh) => sh.charge).length;
    expect(out()).toBe(1);
    // The wheel open: aim does nothing.
    g.openWheel('keys');
    g.simulate({ aim: true }, 0.3);
    g.simulate({}, 0.3);
    expect(out()).toBe(1);
    g.closeWheel('keys');
    // Closed: a press of aim sets it off; never a zoom.
    g.simulate({ aim: true }, 0.3);
    expect(g.state().aim.zoom).toBe(1);
    expect(g.state().aim.t).toBe(0);
    g.simulate({}, 0.3);
    expect(out()).toBe(0);
  });
});

describe("the wheel's geometry", () => {
  it('entries go round clockwise from the top; ids say one or two', () => {
    const e = ['a', 'b', 'c', 'd'].map((id) => ({ id }) as never);
    expect((entryAt(e, 0, -1) as { id: string }).id).toBe('a');
    expect((entryAt(e, 1, 0) as { id: string }).id).toBe('b');
    expect((entryAt(e, 0, 1) as { id: string }).id).toBe('c');
    expect((entryAt(e, -1, 0) as { id: string }).id).toBe('d');
    expect(entryAt([], 1, 0)).toBeNull();
    expect(wheelId('pistol', true)).toBe('pistol+2');
    expect(fromWheelId('pistol+2')).toEqual({ weapon: 'pistol', dual: true });
    expect(fromWheelId('pistol')).toEqual({ weapon: 'pistol', dual: false });
  });
});
