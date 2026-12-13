// SV (owner, 2026-12-12): the saved-game format: versioned, checked before loading, repaired where safe, migrated from
// older saves, refusing newer ones and other games' saves, compact, and keeping what it does not know. And a whole game
// put back from a save in a new game (as after closing and reopening the page).
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory } from '../project/story';
import type { Cell, Floor, GameSettings, Level, Thing } from '../project/types';
import type { Game, QuickSave } from './game';
import { decodeSave, encodeSave, makeSave, MIGRATIONS, QUICK_SLOT, SAVE_FORMAT, SAVE_VERSION, type GameSave, type SaveRun } from './saveFormat';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });

/**
 * One hall (x 1..38): start (3, 5) facing east | checkpoint 1 at (8, 5) | shotgun (12, 7), red key (12, 3), health
 * pack (13, 5), zombie z1 (16, 8) | red door at 19 | zombie z2 (24, 8) | checkpoint 2 at (27, 5) | exit (37, 5).
 */
function build(): Level {
  const base = createLevel('sv-format', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 16 });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  f = push(f, { id: 'cp1', type: 'checkpoint', x: 8.5, y: 5.5, props: { order: 1 } });
  f = push(f, { id: 'cp2', type: 'checkpoint', x: 27.5, y: 5.5, props: { order: 2 } });
  f = placeThing(f, 'weapon_shotgun', { x: 12, y: 7 }, 0, 'gun');
  f = placeThing(f, 'key_red', { x: 12, y: 3 }, 0, 'kr');
  f = placeThing(f, 'pickup_health', { x: 13, y: 5 }, 0, 'hp');
  // ARSENAL: a second pistol (carried twice, held two at a time).
  f = placeThing(f, 'weapon_pistol', { x: 10, y: 3 }, 0, 'p2');
  f = push(f, { id: 'z1', type: 'enemy_zombie', x: 16.5, y: 8.5 });
  f = push(f, { id: 'z2', type: 'enemy_zombie', x: 24.5, y: 8.5 });
  const wall: number[] = [];
  for (let y = 1; y <= 10; y++) if (y !== 5) wall.push(y * f.width + 19);
  f = updateCells(f, wall, (c) => ({ ...c, kind: 'wall' }) as Cell);
  f = placeDoor(f, { x: 19, y: 5 }, { texture: 'door_metal', key: 'red' });
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}

function newGame(level: Level, edit: (s: GameSettings) => void = () => {}): Game {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  s.difficulty = { ...s.difficulty, default: 'medium' };
  edit(s);
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}
const walk = (g: Game, x: number, y: number, secs = 0.4) => {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
};
function kill(g: Game, id: string): void {
  for (let i = 0; i < 300; i++) {
    const e = g.state().enemies.find((q) => q.id === id)!;
    if (e.mode === 'dead') return;
    const s = g.state();
    g.player.yaw = Math.atan2(e.y - s.y, e.x - s.x);
    g.player.pitch = 0;
    g.setCondition(100);
    g.simulate({ fire: true }, 0.1);
  }
}

const RUN: Omit<SaveRun, 'level'> = { target: 'maps', pos: { episode: 0, level: 0 }, difficulty: 'medium', carry: null, keep: null, journal: ['doc1'] };
const LABEL = { map: 'Hall', mission: null, mode: 'Every map', difficulty: 'Medium' };
const save = (state: QuickSave, game = 'prj_a'): GameSave =>
  makeSave({
    game: { id: game, title: 'Game A' },
    app: 'test',
    slot: QUICK_SLOT,
    run: { ...RUN, level: state.level },
    label: LABEL,
    state,
    now: 1_700_000_000_000,
  });

/** What must come back exactly: place, condition, kit, keys, score, enemies, items, doors, switches, checkpoint. */
function picture(g: Game) {
  const s = g.state();
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    at: [r(s.x), r(s.y), r(s.z)],
    health: s.health,
    armor: s.armor,
    weapon: s.weapon,
    owned: [...s.owned].sort(),
    reserve: s.reserve,
    keys: [...s.keys].sort(),
    kills: s.kills,
    checkpoint: s.checkpoint,
    dual: s.dual ? { twins: s.dual.twins, on: s.dual.on, left: s.dual.left } : null,
    enemies: s.enemies.map((e) => ({ id: e.id, mode: e.mode === 'attack' ? 'chase' : e.mode, health: Math.round(e.health), x: r(e.x), y: r(e.y) })),
    pickups: s.pickups.map((p) => `${p.type}@${Math.floor(p.x)},${Math.floor(p.y)}:${p.taken}`),
    doors: (s as unknown as { doors?: unknown }).doors ?? null,
  };
}

describe('the save format', () => {
  it('a whole game comes back exactly in a new game: play, save, play on, load (as after closing and reopening)', () => {
    const level = build();
    const g = newGame(level);
    walk(g, 8.5, 5.5); // checkpoint 1
    walk(g, 12.5, 7.5); // shotgun
    walk(g, 12.5, 3.5); // red key
    walk(g, 10.5, 3.5); // a second pistol
    g.simulate({ dual: true }, 0.5); // held two at a time
    g.damage(40);
    walk(g, 13.5, 5.5); // health pack
    walk(g, 14.5, 5.5);
    kill(g, 'z1');
    g.damage(10);
    const before = picture(g);
    expect(before.keys).toContain('red');
    expect(before.owned).toContain('shotgun');
    expect(before.kills).toBe(1);
    expect(before.checkpoint).toBe(1);
    expect(before.dual?.twins).toEqual(['pistol']);
    expect(before.dual?.on).toEqual(['pistol']);
    const text = encodeSave(save(g.snapshot()!));
    // Play on: through the door, the second zombie killed, checkpoint 2, hurt.
    walk(g, 21.5, 5.5);
    kill(g, 'z2');
    walk(g, 27.5, 5.5);
    g.damage(30);
    expect(picture(g)).not.toEqual(before);
    // Load in a new game of the same map (the page was closed and opened again).
    const c = decodeSave(text, 'prj_a');
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const fresh = newGame(level);
    expect(fresh.restore(c.save.state)).toBe(true);
    expect(picture(fresh)).toEqual(before);
    // And in the same game.
    expect(g.restore(c.save.state)).toBe(true);
    expect(picture(g)).toEqual(before);
    // Nothing stuck: the game runs on, the enemies left still act, the player can move.
    const x0 = fresh.state().x;
    fresh.simulate({ forward: 1 }, 0.5);
    expect(fresh.state().x).not.toBe(x0);
  });

  it("a checkpoint and a save never overwrite each other; dying after loading goes back to the save's checkpoint", () => {
    const level = build();
    const g = newGame(level);
    walk(g, 8.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    const text = encodeSave(save(g.snapshot()!));
    walk(g, 12.5, 3.5);
    walk(g, 21.5, 5.5);
    walk(g, 27.5, 5.5);
    expect(g.state().checkpoint).toBe(2);
    // The save still holds checkpoint 1 (reaching checkpoint 2 did not touch it).
    const c = decodeSave(text, 'prj_a');
    expect(c.ok && c.save.state.checkpoint?.n).toBe(1);
    if (!c.ok) return;
    // Loading the save goes back to then, checkpoint 1 included; a death then comes back to checkpoint 1.
    g.restore(c.save.state);
    expect(g.state().checkpoint).toBe(1);
    g.damage(10000);
    expect(g.state().dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    expect(Math.round(g.state().x)).toBe(9);
  });

  it('is versioned and says what it is; typed arrays, endless numbers, Maps and Sets come back; unknown fields are kept', () => {
    const g = newGame(build());
    walk(g, 8.5, 5.5);
    const state = g.snapshot()!;
    const s = save({ ...state, dualWield: { left: 'pistol', right: 'pistol' }, futureThing: [{ x: 1, y: 2 }] } as unknown as QuickSave);
    const text = encodeSave({ ...s, extra: 'kept' } as GameSave);
    const raw = JSON.parse(text);
    expect(raw.format).toBe(SAVE_FORMAT);
    expect(raw.version).toBe(SAVE_VERSION);
    expect(raw.game).toEqual({ id: 'prj_a', title: 'Game A' });
    const c = decodeSave(text, 'prj_a');
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.migrated).toBe(false);
    expect(c.save.state.seen[0]).toBeInstanceOf(Uint8Array);
    expect([...c.save.state.seen[0]]).toEqual([...state.seen[0]]);
    expect((c.save.state as unknown as { dualWield: unknown }).dualWield).toEqual({ left: 'pistol', right: 'pistol' });
    expect((c.save.state as unknown as { futureThing: unknown }).futureThing).toEqual([{ x: 1, y: 2 }]);
    expect((c.save as unknown as { extra: string }).extra).toBe('kept');
    expect(c.save.run.journal).toEqual(['doc1']);
    expect(c.save.label.map).toBe('Hall');
    // Endless numbers (a power-up for the whole map is -1 in a save, but enemies keep Infinity timers).
    const inf = decodeSave(encodeSave(save({ ...state, ambient: null, enemies: state.enemies.map((e) => ({ ...e, lookIn: Infinity })) })), 'prj_a');
    expect(inf.ok && inf.save.state.enemies[0].lookIn).toBe(Infinity);
  });

  it("is compact: the map seen is packed as bits, an enemy's target and the checkpoint's own map seen are left out", () => {
    const g = newGame(build());
    walk(g, 8.5, 5.5);
    walk(g, 14.5, 5.5);
    g.simulate({}, 1);
    const state = g.snapshot()!;
    const text = encodeSave(save(state));
    const plain = JSON.stringify(state.seen.map((a) => Array.from(a)));
    const packed = JSON.stringify(JSON.parse(text).state.seen);
    expect(packed.length).toBeLessThan(plain.length / 3);
    const raw = JSON.parse(text);
    expect(raw.state.checkpoint.save.seen).toEqual([]);
    for (const e of raw.state.enemies) expect(e.foe).toBeUndefined();
  });

  it("refuses a damaged save, something that is not a save, another game's save and a newer version, saying why", () => {
    const g = newGame(build());
    const text = encodeSave(save(g.snapshot()!));
    const cut = decodeSave(text.slice(0, Math.floor(text.length / 2)), 'prj_a');
    expect(cut).toMatchObject({ ok: false, problem: 'corrupt' });
    expect(decodeSave('', 'prj_a')).toMatchObject({ ok: false, problem: 'corrupt' });
    expect(decodeSave('[1,2,3]', 'prj_a')).toMatchObject({ ok: false, problem: 'corrupt' });
    expect(decodeSave('{"hello":"world"}', 'prj_a')).toMatchObject({ ok: false, problem: 'corrupt', message: 'This is not a saved game.' });
    const other = decodeSave(text, 'prj_b');
    expect(other).toMatchObject({ ok: false, problem: 'other-game' });
    expect(!other.ok && other.message).toContain('Game A');
    const newer = JSON.parse(text);
    newer.version = SAVE_VERSION + 1;
    const n = decodeSave(JSON.stringify(newer), 'prj_a');
    expect(n).toMatchObject({ ok: false, problem: 'newer' });
    expect(!n.ok && n.message).toMatch(/newer version/);
    // What can still be read is given, for the slot list.
    expect(!n.ok && n.label?.map).toBe('Hall');
  });

  it('fills in what may safely be missing, refuses what may not, and loads health above the cap as 133', () => {
    const level = build();
    const g = newGame(level);
    const raw = JSON.parse(encodeSave(save(g.snapshot()!)));
    for (const k of ['seen', 'read', 'collected', 'hidden', 'lifts', 'barrels', 'usables', 'secrets', 'kills', 'mags', 'backpack', 'time']) delete raw.state[k];
    raw.state.health = 200;
    const c = decodeSave(JSON.stringify(raw), 'prj_a');
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.save.state.health).toBe(133);
    expect(c.notes.join(' ')).toMatch(/133/);
    expect(c.save.state.seen).toEqual([]);
    expect(c.save.state.kills).toBe(0);
    expect(c.save.state.backpack).toBe(1);
    // It still loads.
    expect(newGame(level).restore(c.save.state)).toBe(true);
    for (const k of ['player', 'enemies', 'pickups', 'doors', 'switches', 'story', 'owned', 'weapon', 'level']) {
      const bad = JSON.parse(encodeSave(save(g.snapshot()!)));
      delete bad.state[k];
      expect(decodeSave(JSON.stringify(bad), 'prj_a'), k).toMatchObject({ ok: false, problem: 'invalid' });
    }
    const noGame = JSON.parse(encodeSave(save(g.snapshot()!)));
    delete noGame.game;
    expect(decodeSave(JSON.stringify(noGame), 'prj_a')).toMatchObject({ ok: false, problem: 'invalid' });
  });

  it('brings an older save up to date: a bare quick save (version 0, as kept over a page reload) becomes a save of its map', () => {
    expect(typeof MIGRATIONS[0]).toBe('function');
    const level = build();
    const g = newGame(level);
    walk(g, 12.5, 7.5);
    const state = g.snapshot()!;
    // The text Session kept over a page reload before (its typed arrays as plain lists).
    const old = JSON.stringify(state, (_k, v) => (ArrayBuffer.isView(v) ? { $kept: v.constructor.name, v: Array.from(v as Uint8Array) } : v));
    const c = decodeSave(old, 'prj_a');
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.migrated).toBe(true);
    expect(c.save.version).toBe(SAVE_VERSION);
    expect(c.save.run.level).toBe(state.level);
    expect(c.save.run.pos).toEqual({ episode: -1, level: -1 });
    const fresh = newGame(level);
    expect(fresh.restore(c.save.state)).toBe(true);
    expect(fresh.state().owned).toContain('shotgun');
  });

  it('keeps explosive charges laid or stuck to a wall (EX `charges`), drops damaged ones with a note; an older save has none', () => {
    const level = build();
    const g = newGame(level);
    const state = g.snapshot()!;
    const charges = [
      { w: 'proximity_mine', x: 6.5, y: 5.5, z: 0, owner: 0, rest: true, arm: 0 },
      { w: 'demolition_charge', x: 9.5, y: 1.02, z: 4, owner: 0, rest: false, fuse: 2.5, boost: 2 },
    ];
    const c = decodeSave(encodeSave(save({ ...state, charges } as QuickSave)), 'prj_a');
    expect(c.ok && c.save.state.charges).toEqual(charges);
    const bad = decodeSave(encodeSave(save({ ...state, charges: [...charges, { w: 'proximity_mine', x: 'here' }, 7] } as unknown as QuickSave)), 'prj_a');
    expect(bad.ok && bad.save.state.charges).toEqual(charges);
    expect(bad.ok && bad.notes.join(' ')).toMatch(/charges/);
    const notList = decodeSave(encodeSave(save({ ...state, charges: { oops: 1 } } as unknown as QuickSave)), 'prj_a');
    expect(notList.ok && notList.save.state.charges).toEqual([]);
    expect(notList.ok && newGame(level).restore(notList.save.state)).toBe(true);
    const old = decodeSave(encodeSave(save(state)), 'prj_a');
    expect(old.ok && old.save.state.charges).toBeUndefined();
  });

  it('a door held open by "doors stay open" (BUILDINGS: its wait is DOOR_STAYS, never counted down) is still held open after a load', () => {
    const level = build();
    const g = newGame(level);
    const state = g.snapshot()!;
    expect(state.doors.length).toBeGreaterThan(0);
    const held = { ...state, doors: state.doors.map((d) => ({ ...d, open: 1, target: 1 as const, wait: -1e6 })) };
    const c = decodeSave(encodeSave(save(held)), 'prj_a');
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.save.state.doors[0].wait).toBe(-1e6);
    const fresh = newGame(level, (s) => {
      s.doorsStayOpen = true;
    });
    expect(fresh.restore(c.save.state)).toBe(true);
    fresh.simulate({}, 6);
    const after = fresh.snapshot()!.doors[0];
    expect(after.wait).toBe(-1e6);
    expect(after.open).toBe(1);
  });

  it('keeps ARSENAL `dual` (weapons carried twice, the choice, the left guns); unreadable dual data loads as none carried twice', () => {
    const level = build();
    const g = newGame(level);
    const state = g.snapshot()!;
    const dual = { twins: ['pistol'], on: ['pistol'], left: { pistol: 7 } };
    const c = decodeSave(encodeSave(save({ ...state, dual } as QuickSave)), 'prj_a');
    expect(c.ok && c.save.state.dual).toEqual(dual);
    const bad = decodeSave(encodeSave(save({ ...state, dual: { twins: 'pistol' } } as unknown as QuickSave)), 'prj_a');
    expect(bad.ok).toBe(true);
    if (!bad.ok) return;
    expect(bad.save.state.dual).toBeUndefined();
    expect(bad.notes.join(' ')).toMatch(/carried twice/);
    const partial = decodeSave(encodeSave(save({ ...state, dual: { twins: ['pistol'] } } as unknown as QuickSave)), 'prj_a');
    expect(partial.ok && partial.save.state.dual).toEqual({ twins: ['pistol'], on: [], left: {} });
    expect(newGame(level).restore(bad.save.state)).toBe(true);
  });

  it('a save of another map is not put into this one', () => {
    const g = newGame(build());
    const s = g.snapshot()!;
    expect(g.restore({ ...s, level: 'lvl_other' })).toBe(false);
  });

  it('Saving rule "saves only": checkpoints do nothing when playing alone (and a save cannot bring one back)', () => {
    const level = build();
    const keep = newGame(level);
    walk(keep, 8.5, 5.5);
    const withCp = keep.snapshot()!;
    expect(withCp.checkpoint?.n).toBe(1);
    const g = newGame(level, (s) => {
      s.saving = 'saves';
    });
    walk(g, 8.5, 5.5);
    expect(g.state().checkpoint).toBeFalsy();
    g.restore(withCp);
    expect(g.state().checkpoint).toBeFalsy();
    const both = newGame(level, (s) => {
      s.saving = 'checkpoints';
    });
    walk(both, 8.5, 5.5);
    expect(both.state().checkpoint).toBe(1);
  });
});
