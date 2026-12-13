// SV (owner, 2026-12-12): where saved games live: per game and per scope, written safely (write new, check, then
// switch), one at a time, with clear words when storage is full or blocked, and never touching another slot.
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { QuickSave } from '../runtime/game';
import { decodeSave, encodeSave, makeSave, MANUAL_SLOT_IDS, QUICK_SLOT, SAVE_VERSION, type GameSave } from '../runtime/saveFormat';
import { actionOfKey, bindingsOf, GAME_ACTIONS, reservedKey, schemeKeys } from './prefs';
import {
  ALL_SLOTS,
  idbBackend,
  localBackend,
  memoryBackend,
  openSaveStore,
  pack,
  saveFileName,
  storageProblem,
  unpack,
  type SaveBackend,
  type Stored,
} from './saveSlots';

/** A small but complete quick save (what Game.snapshot() makes), on map `level`, with `health`. */
function state(level = 'lvl_1', health = 77, x = 3.5): QuickSave {
  return {
    level,
    time: 12,
    playTime: 34,
    player: { x, y: 5.5, z: 0, vz: 0, yaw: 0.5, pitch: 0, onGround: true, eyeZ: 5 },
    health,
    armor: 25,
    owned: ['knife', 'pistol'],
    mags: { pistol: 9 } as QuickSave['mags'],
    reserve: { bullets: 40, shells: 0, rockets: 0 } as QuickSave['reserve'],
    weapon: 'pistol',
    keys: ['red'],
    backpack: 1,
    powers: [],
    kills: 2,
    itemsTaken: 3,
    secrets: [],
    seen: [new Uint8Array([0, 1, 1, 0, 1, 0, 0, 0, 1])],
    mapRevealed: false,
    ambient: null,
    hidden: [],
    enemies: [],
    pickups: [],
    doors: [],
    switches: [],
    lifts: [],
    barrels: [],
    usables: [],
    read: [],
    collected: [],
    story: { fired: [], inside: [], time: 12, allKilled: false },
  } as QuickSave;
}
const rec = (slot: string, s: QuickSave = state(), game = 'prj_a'): GameSave =>
  makeSave({
    game: { id: game, title: 'Game A' },
    app: 'test',
    slot,
    run: { target: 'maps', pos: { episode: 0, level: 0 }, level: s.level, difficulty: 'medium', carry: null, keep: null, journal: [] },
    label: { map: 'Hall', mission: null, mode: 'Every map', difficulty: 'Medium' },
    state: s,
  });

/** localStorage stand-in with a size limit (characters), like a browser's. */
function fakeStorage(limit = Infinity): Storage {
  const m = new Map<string, string>();
  const size = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const was = m.get(k);
      m.set(k, v);
      if (size() > limit) {
        if (was === undefined) m.delete(k);
        else m.set(k, was);
        throw new DOMException('full', 'QuotaExceededError');
      }
    },
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

/** A backend over `inner` that fails in the way asked. */
function failing(how: { put?: unknown; commit?: unknown; garble?: boolean }, inner: SaveBackend): SaveBackend {
  return {
    where: 'memory',
    get: (k) => inner.get(k),
    async put(k, v) {
      if (how.put) throw how.put;
      await inner.put(k, how.garble ? ({ z: 'none', text: '{"broken":' } as Stored) : v);
    },
    async commit(k, s, v) {
      if (how.commit) throw how.commit;
      await inner.commit(k, s, v);
    },
    remove: (k) => inner.remove(k),
  };
}

describe('saved-game storage', () => {
  it('IndexedDB: a save is written and read back whole; seven slots, the quicksave first; empty slots say so', async () => {
    const b = await idbBackend(new IDBFactory());
    expect(b?.where).toBe('indexeddb');
    const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: b! });
    expect(ALL_SLOTS).toEqual([QUICK_SLOT, ...MANUAL_SLOT_IDS]);
    expect(MANUAL_SLOT_IDS.length).toBe(6);
    expect((await store.list()).map((s) => s.state)).toEqual(Array(7).fill('empty'));
    expect(await store.write('slot-2', rec('slot-2'))).toEqual({ ok: true });
    const info = await store.read('slot-2');
    expect(info.state).toBe('ok');
    expect(info.save!.state.health).toBe(77);
    expect([...info.save!.state.seen[0]]).toEqual([0, 1, 1, 0, 1, 0, 0, 0, 1]);
    expect(info.save!.slot).toBe('slot-2');
    expect(info.save!.version).toBe(SAVE_VERSION);
    expect((await store.list()).map((s) => s.state)).toEqual(['empty', 'empty', 'ok', 'empty', 'empty', 'empty', 'empty']);
    // The copy written beside the slot while saving is gone.
    expect(await b!.get('game/prj_a/slot-2~new')).toBeNull();
  });

  it("per game: two exported games (and the editor's Playtest) never see or touch each other's saves", async () => {
    const b = await idbBackend(new IDBFactory());
    const a = openSaveStore({ game: 'prj_a', scope: 'game', backend: b! });
    const other = openSaveStore({ game: 'prj_b', scope: 'game', backend: b! });
    const editor = openSaveStore({ game: 'prj_a', scope: 'editor', backend: b! });
    await a.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_1', 50)));
    await other.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_9', 90), 'prj_b'));
    expect((await a.read(QUICK_SLOT)).save!.state.health).toBe(50);
    expect((await other.read(QUICK_SLOT)).save!.state.health).toBe(90);
    expect((await editor.read(QUICK_SLOT)).state).toBe('empty');
    // A save handed to the wrong game (a file, a copied record) is flagged, not loaded.
    const raw = await unpack(await b!.get('game/prj_b/quick'));
    await b!.put('game/prj_a/slot-1', { z: 'none', text: raw! });
    const flagged = await a.read('slot-1');
    expect(flagged.state).toBe('other-game');
    expect(flagged.message).toMatch(/another game/);
  });

  it('the quicksave overwrites only its own slot; manual slots stay as they are', async () => {
    const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: memoryBackend() });
    await store.write('slot-1', rec('slot-1', state('lvl_1', 11)));
    await store.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_1', 22)));
    await store.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_1', 33)));
    expect((await store.read(QUICK_SLOT)).save!.state.health).toBe(33);
    expect((await store.read('slot-1')).save!.state.health).toBe(11);
    // Writing into a slot that does not exist is refused.
    expect(await store.write('slot-9', rec('slot-9'))).toMatchObject({ ok: false });
  });

  it('no save spam: writes go one at a time, and a quicksave pressed again while one is written replaces the one waiting', async () => {
    const inner = memoryBackend();
    let puts = 0;
    let busy = 0;
    let overlap = false;
    const slow: SaveBackend = {
      where: 'memory',
      get: (k) => inner.get(k),
      async put(k, v) {
        busy++;
        if (busy > 1) overlap = true;
        puts++;
        await new Promise((r) => setTimeout(r, 5));
        await inner.put(k, v);
        busy--;
      },
      commit: (k, s, v) => inner.commit(k, s, v),
      remove: (k) => inner.remove(k),
    };
    const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: slow });
    // Pressed five times at once: one write, of the last.
    const burst = await Promise.all([10, 20, 30, 40, 50].map((h) => store.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_1', h)))));
    expect(burst.every((r) => r.ok)).toBe(true);
    expect(puts).toBe(1);
    expect((await store.read(QUICK_SLOT)).save!.state.health).toBe(50);
    // One being written, then four more pressed meanwhile: the first finishes, then one more (the last of the four).
    puts = 0;
    const first = store.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_1', 60)));
    await new Promise((r) => setTimeout(r, 1));
    const more = [70, 80, 90, 100].map((h) => store.write(QUICK_SLOT, rec(QUICK_SLOT, state('lvl_1', h))));
    expect((await Promise.all([first, ...more])).every((r) => r.ok)).toBe(true);
    expect(overlap).toBe(false);
    expect(puts).toBe(2);
    expect((await store.read(QUICK_SLOT)).save!.state.health).toBe(100);
    // Another slot written meanwhile waits its turn too (never at the same time).
    await Promise.all([store.write('slot-1', rec('slot-1')), store.write('slot-2', rec('slot-2')), store.write(QUICK_SLOT, rec(QUICK_SLOT))]);
    expect(overlap).toBe(false);
  });

  it('safe write: a failure at any step leaves the previous save exactly as it was', async () => {
    for (const how of [
      { put: new DOMException('full', 'QuotaExceededError') },
      { commit: new DOMException('full', 'QuotaExceededError') },
      { commit: new Error('the tab closed') },
      { garble: true },
    ]) {
      const inner = memoryBackend();
      const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: inner });
      expect(await store.write('slot-3', rec('slot-3', state('lvl_1', 61)))).toEqual({ ok: true });
      const broken = openSaveStore({ game: 'prj_a', scope: 'game', backend: failing(how, inner) });
      const r = await broken.write('slot-3', rec('slot-3', state('lvl_1', 99)));
      expect(r.ok, JSON.stringify(how)).toBe(false);
      const left = await store.read('slot-3');
      expect(left.state).toBe('ok');
      expect(left.save!.state.health, JSON.stringify(how)).toBe(61);
      // Nothing half-written is left beside it.
      expect(await inner.get('game/prj_a/slot-3~new')).toBeNull();
    }
  });

  it('says plainly when storage is full or blocked', () => {
    const full = storageProblem(new DOMException('x', 'QuotaExceededError'));
    expect(full.kind).toBe('quota');
    expect(full.message).toMatch(/full/);
    expect(full.message).toMatch(/previous save is unchanged/);
    const blocked = storageProblem(new DOMException('x', 'SecurityError'));
    expect(blocked.kind).toBe('blocked');
    expect(blocked.message).toMatch(/Export the save to a file/);
    expect(storageProblem(new Error('boom')).kind).toBe('failed');
  });

  it('localStorage when IndexedDB is refused: works, and a full storage keeps the previous save', async () => {
    const ls = fakeStorage(1_000_000);
    const b = localBackend(ls)!;
    expect(b.where).toBe('localstorage');
    const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: b });
    expect(await store.write('slot-1', rec('slot-1', state('lvl_1', 44)))).toEqual({ ok: true });
    expect((await store.read('slot-1')).save!.state.health).toBe(44);
    expect([...Array(ls.length)].map((_, i) => ls.key(i))).toEqual(['sfm.gamesave.game.prj_a.slot-1']);
    // Now nearly full: the next save does not fit.
    const tight = fakeStorage((ls.getItem('sfm.gamesave.game.prj_a.slot-1')!.length + 40) * 1.5);
    tight.setItem('sfm.gamesave.game.prj_a.slot-1', ls.getItem('sfm.gamesave.game.prj_a.slot-1')!);
    const small = openSaveStore({ game: 'prj_a', scope: 'game', backend: localBackend(tight)! });
    const big = state('lvl_1', 55);
    big.seen = [new Uint8Array(20000).map((_, i) => (i * 7919) % 251)];
    const r = await small.write('slot-1', rec('slot-1', big));
    expect(r).toMatchObject({ ok: false, kind: 'quota' });
    expect((await small.read('slot-1')).save!.state.health).toBe(44);
    // Blocked localStorage: none.
    const blocked = {
      setItem: () => {
        throw new DOMException('no', 'SecurityError');
      },
    } as unknown as Storage;
    expect(localBackend(blocked)).toBeNull();
  });

  it('flags damaged and newer saves in their slot instead of hiding or deleting them; Delete empties a slot', async () => {
    const b = memoryBackend();
    const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: b });
    await b.put('game/prj_a/slot-4', { z: 'none', text: '{"format":"sfm-game-save","vers' });
    await b.put('game/prj_a/slot-5', { z: 'gzip', data: new Uint8Array([1, 2, 3, 4]) });
    const newer = JSON.parse(encodeSave(rec('slot-6')));
    newer.version = SAVE_VERSION + 3;
    await b.put('game/prj_a/slot-6', { z: 'none', text: JSON.stringify(newer) });
    const list = await store.list();
    expect(list.find((s) => s.slot === 'slot-4')!.state).toBe('corrupt');
    expect(list.find((s) => s.slot === 'slot-5')!.state).toBe('corrupt');
    const n = list.find((s) => s.slot === 'slot-6')!;
    expect(n.state).toBe('newer');
    expect(n.label?.map).toBe('Hall');
    // Still there: nothing was thrown away by reading.
    expect(await b.get('game/prj_a/slot-4')).not.toBeNull();
    expect(await store.remove('slot-4')).toEqual({ ok: true });
    expect((await store.read('slot-4')).state).toBe('empty');
  });

  it('packs saves with gzip where the browser can, and reads plain ones too; export gives the plain save text', async () => {
    const text = encodeSave(rec('slot-1'));
    const packed = await pack(text);
    expect(await unpack(packed)).toBe(text);
    if (packed.z === 'gzip') expect(packed.data.length).toBeLessThan(text.length);
    expect(await unpack({ z: 'none', text })).toBe(text);
    const store = openSaveStore({ game: 'prj_a', scope: 'game', backend: memoryBackend() });
    await store.write('slot-1', rec('slot-1'));
    const out = await store.exportText('slot-1');
    expect(decodeSave(out, 'prj_a').ok).toBe(true);
    expect(await store.exportText('slot-2')).toBeNull();
    expect(saveFileName('My: Game', 'Slot 2', new Date(2026, 11, 12, 14, 3).getTime())).toBe('My Game - Slot 2 - 2026-12-12 14-03.sfmsave');
  });
});

describe('Quicksave and Quickload keys', () => {
  it('are F5 and F9 to begin with in both layouts, used by nothing else', () => {
    for (const scheme of ['standard', 'alternative'] as const) {
      const keys = schemeKeys(scheme);
      expect(keys.quickSave).toEqual(['F5']);
      expect(keys.quickLoad).toEqual(['F9']);
      expect(GAME_ACTIONS.filter((a) => keys[a.id].includes('F5')).map((a) => a.id)).toEqual(['quickSave']);
      expect(GAME_ACTIONS.filter((a) => keys[a.id].includes('F9')).map((a) => a.id)).toEqual(['quickLoad']);
    }
    expect(GAME_ACTIONS.map((a) => a.id)).toContain('quickSave');
  });

  it('can be changed: F5 and F9 are no longer kept back, and a moved key works', () => {
    expect(reservedKey('F5')).toBeNull();
    expect(reservedKey('F9')).toBeNull();
    const b = bindingsOf({ scheme: 'standard', keys: { quickSave: ['F6'], quickLoad: ['F7'] } });
    expect(actionOfKey(b, 'F6')).toBe('quickSave');
    expect(actionOfKey(b, 'F7')).toBe('quickLoad');
    expect(actionOfKey(b, 'F5')).toBeNull();
    // A player who gave F5 to another action before keeps it (the new Quicksave waits for a key of its own).
    const old = bindingsOf({ scheme: 'standard', keys: { use: ['F5'] } });
    expect(actionOfKey(old, 'F5')).toBe('use');
    expect(old.quickSave).toEqual([]);
  });
});
