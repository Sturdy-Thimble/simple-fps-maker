/**
 * BD (owner, 2026-12-12): "make it to where when you open doors they stay open". The game rule Doors stay open
 * (GameSettings.doorsStayOpen, Game settings → Game mode): on, an ordinary door opened by the player or an enemy stays
 * open, a key door too once unlocked; doors worked by a switch or a button still open and close by it, a map's event
 * still shuts its door, and checkpoints, restarts and saves keep the doors as they were. Off (and every project saved
 * before the rule): doors close by themselves after DOOR_WAIT (4 s), exactly as before. The game's own Game class.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, createProject, defaultSettings } from '../project/defaults';
import { doorsStayOpenOn, withRule } from '../project/gameMode';
import { setMapPlayerStart } from '../project/maps';
import { normalizeProject } from '../project/normalize';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { GameEvent } from '../project/story';
import type { Cell, Floor, GameSettings, Level, Thing } from '../project/types';
import type { Game } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });

/**
 * A hall (inside x 1..38, y 1..10) cut by a wall at x 16 with one door at (16, 5); the start at (3, 5) facing east.
 * `door`: how that door opens (plain, a red key, or remote: only from a switch or button).
 */
function hall(o: { door?: 'plain' | 'key' | 'remote'; more?: (f: Floor) => Floor } = {}): Level {
  const base = createLevel('bd-doors', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 16 });
  const wall: number[] = [];
  for (let y = 1; y <= 10; y++) if (y !== 5) wall.push(y * f.width + 16);
  f = updateCells(f, wall, (c) => ({ ...c, kind: 'wall' }) as Cell);
  f = placeDoor(f, { x: 16, y: 5 }, { texture: 'door_metal', key: o.door === 'key' ? 'red' : null, remote: o.door === 'remote' });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  if (o.more) f = o.more(f);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}

const rule = (level: Level, on: boolean): GameSettings => withRule(defaultSettings('', level.id), 'doorsStayOpen', on);
const game = (level: Level, on: boolean, extra: Partial<Parameters<typeof headlessGame>[1]> = {}) =>
  headlessGame(level, { settings: rule(level, on), ...extra });
const door = (g: Game) => g.state().doors.find((d) => d.x === 16 && d.y === 5)!.open;
const face = (g: Game, deg: number) => ((g as unknown as { player: { yaw: number } }).player.yaw = (deg * Math.PI) / 180);
function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
/** The player opens the door from the west side, then walks away from it. */
function openByHand(g: Game): void {
  g.teleport(15.5, 5.5, 0);
  face(g, 0);
  g.simulate({ use: true }, 0.15);
  g.simulate({}, 1);
  stand(g, 10.5, 5.5, 0.1);
}

describe('the setting', () => {
  it('new projects have it on; a project saved before it (missing) plays as before (off); only "on" is stored', () => {
    const p = createProject('New');
    expect(p.settings.doorsStayOpen).toBe(true);
    expect(doorsStayOpenOn(p.settings)).toBe(true);
    const raw = JSON.parse(JSON.stringify(p));
    expect(normalizeProject(raw).project.settings.doorsStayOpen).toBe(true);
    delete raw.settings.doorsStayOpen;
    expect(normalizeProject(raw).project.settings.doorsStayOpen).toBeUndefined();
    expect(doorsStayOpenOn(normalizeProject(raw).project.settings)).toBe(false);
    for (const junk of [false, 'yes', 1, null]) {
      raw.settings.doorsStayOpen = junk;
      expect(normalizeProject(raw).project.settings.doorsStayOpen).toBeUndefined();
    }
    expect('doorsStayOpen' in withRule(p.settings, 'doorsStayOpen', false)).toBe(false);
    expect(withRule(withRule(p.settings, 'doorsStayOpen', false), 'doorsStayOpen', true).doorsStayOpen).toBe(true);
  });
});

describe('Doors stay open: on', () => {
  it('a door the player opens stays open long after the 4 seconds it used to wait', () => {
    const g = game(hall(), true);
    expect(door(g)).toBe(0);
    openByHand(g);
    expect(door(g)).toBe(1);
    g.simulate({}, 12);
    expect(door(g)).toBe(1);
  });

  it('a key door stays open once its key opens it (and stays locked without the key)', () => {
    const level = hall({ door: 'key', more: (f) => placeThing(f, 'key_red', { x: 8, y: 5 }, 0, 'kr') });
    const g = game(level, true);
    openByHand(g);
    expect(door(g)).toBe(0);
    stand(g, 8.5, 5.5);
    expect(g.state().keys).toContain('red');
    openByHand(g);
    expect(door(g)).toBe(1);
    g.simulate({}, 12);
    expect(door(g)).toBe(1);
  });

  it('a door an enemy opens on its way to the player stays open', () => {
    const level = hall({ more: (f) => placeThing(f, 'enemy_zombie', { x: 24, y: 5 }, 180, 'z') });
    const g = game(level, true);
    g.wakeAll();
    let s = g.state();
    for (let i = 0; i < 40 && door(g) < 1; i++) {
      g.simulate({}, 0.5);
      s = g.state();
    }
    expect(door(g), 'the zombie opened the door').toBe(1);
    // The zombie can go anywhere now; the door stays open whatever it does.
    g.simulate({}, 10);
    expect(door(g)).toBe(1);
    void s;
  });

  it('a lever still opens and shuts its door; a button still opens it for a few seconds only', () => {
    const level = hall({
      door: 'remote',
      more: (f) =>
        push(push(f, { id: 'lever', type: 'switch', x: 12.5, y: 1.5, angle: 270, links: [{ x: 16, y: 5 }] }), {
          id: 'button',
          type: 'button',
          x: 10.5,
          y: 1.5,
          angle: 270,
          links: [{ x: 16, y: 5 }],
        }),
    });
    const g = game(level, true);
    // By hand: the remote door will not open.
    openByHand(g);
    expect(door(g)).toBe(0);
    // The lever: on opens and holds it, off shuts it.
    g.teleport(12.5, 1.5, 0);
    face(g, 270);
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 8);
    expect(g.state().switches.find((s) => s.type === 'switch')!.on).toBe(true);
    expect(door(g)).toBe(1);
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 2);
    expect(g.state().switches.find((s) => s.type === 'switch')!.on).toBe(false);
    expect(door(g)).toBe(0);
    // The button: open for a few seconds, then shut, as before.
    g.teleport(10.5, 1.5, 0);
    face(g, 270);
    g.simulate({ use: true }, 0.1);
    g.simulate({}, 1.2);
    expect(door(g)).toBe(1);
    g.simulate({}, 9);
    expect(door(g)).toBe(0);
  });

  it('a map event that shuts the door still shuts it (a trap), even one the player opened', () => {
    const base = hall();
    const fl = base.floors[0].id;
    const ev: GameEvent = {
      id: 'trap',
      name: 'trap',
      trigger: { kind: 'enter', area: { floor: fl, x: 6, y: 4, w: 1, h: 3 } },
      actions: [{ do: 'door', floor: fl, x: 16, y: 5, open: false }],
      once: true,
    };
    const level: Level = { ...base, story: { ...base.story, events: [ev] } };
    const g = game(level, true);
    openByHand(g);
    expect(door(g)).toBe(1);
    stand(g, 6.5, 5.5, 2);
    expect(door(g), 'the event shut it').toBe(0);
  });

  it('back to a checkpoint (Normal): doors as they were at the checkpoint; a restart closes every door', () => {
    const level = hall({
      more: (f) => push(f, { id: 'cp1', type: 'checkpoint', x: 12.5, y: 5.5, angle: 0, props: { order: 1 } }),
    });
    const g = game(level, true);
    // Open before the checkpoint: open at the checkpoint, open after coming back, and it stays so.
    openByHand(g);
    stand(g, 12.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 10);
    expect(door(g)).toBe(1);
    g.restart();
    expect(door(g)).toBe(0);
  });

  it('back to a checkpoint (Normal): a door opened after the checkpoint is shut again, and opens again by hand', () => {
    const level = hall({
      more: (f) => push(f, { id: 'cp1', type: 'checkpoint', x: 12.5, y: 5.5, angle: 0, props: { order: 1 } }),
    });
    const g = game(level, true);
    stand(g, 12.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    openByHand(g);
    expect(door(g)).toBe(1);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 0.2);
    expect(door(g)).toBe(0);
    openByHand(g);
    g.simulate({}, 10);
    expect(door(g)).toBe(1);
  });

  it('Persistent World Respawn: a door opened stays open after dying', () => {
    const level = hall();
    const settings: GameSettings = { ...rule(level, true), checkpointRespawn: 'persistent' };
    const g = headlessGame(level, { settings });
    openByHand(g);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 10);
    expect(door(g)).toBe(1);
  });

  it('a saved game keeps the door open, and it stays open after loading (the save keeps its own shape)', () => {
    const level = hall();
    const g = game(level, true);
    openByHand(g);
    const save = g.snapshot()!;
    expect(Object.keys(save.doors[0]).sort()).toEqual(['floor', 'held', 'open', 'target', 'wait', 'x', 'y']);
    const h = game(level, true);
    expect(h.restore(JSON.parse(JSON.stringify(save)))).toBe(true);
    h.simulate({}, 10);
    expect(door(h)).toBe(1);
  });
});

describe('Doors stay open: off (and older projects): exactly as before', () => {
  it('a door the player opens closes by itself a few seconds later', () => {
    const g = game(hall(), false);
    openByHand(g);
    expect(door(g)).toBe(1);
    g.simulate({}, 8);
    expect(door(g)).toBe(0);
  });

  it('an older project (no rule stored) plays the same as off', () => {
    const level = hall();
    const settings = defaultSettings('', level.id);
    delete settings.doorsStayOpen;
    const g = headlessGame(level, { settings });
    openByHand(g);
    g.simulate({}, 8);
    expect(door(g)).toBe(0);
  });

  it('a key door closes again too, and an enemy-opened door shuts behind it', () => {
    const level = hall({ door: 'key', more: (f) => placeThing(f, 'key_red', { x: 8, y: 5 }, 0, 'kr') });
    const g = game(level, false);
    stand(g, 8.5, 5.5);
    openByHand(g);
    expect(door(g)).toBe(1);
    g.simulate({}, 8);
    expect(door(g)).toBe(0);
    const z = hall({ more: (f) => placeThing(f, 'enemy_zombie', { x: 24, y: 5 }, 180, 'z') });
    const e = game(z, false);
    e.wakeAll();
    for (let i = 0; i < 40 && door(e) < 1; i++) e.simulate({}, 0.5);
    expect(door(e)).toBe(1);
    // Stand back out of its way (it cannot close on anyone): within a few seconds after it is through, it shuts.
    let shut = false;
    for (let i = 0; i < 40 && !shut; i++) {
      e.simulate({}, 0.5);
      shut = door(e) === 0;
    }
    expect(shut).toBe(true);
  });
});
