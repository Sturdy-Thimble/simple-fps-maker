/**
 * SV (owner, 2026-12-12): where saved games live, for the quicksave slot and the manual slots, in exported games and
 * in the editor's Playtest. The format is src/runtime/saveFormat.ts.
 *
 * Storage, the first that works:
 *   1. IndexedDB, database "sfm-game-saves", store "slots", one record per slot keyed "<scope>/<project id>/<slot>".
 *   2. localStorage, keys "sfm.gamesave.<scope>.<project id>.<slot>" (when the browser refuses IndexedDB for the page).
 *   3. Memory only (the browser keeps nothing for this page): saves last until the page closes, and the player is told.
 * `scope` is "game" in an exported game and "editor" in the editor's Playtest, so testing never touches players' saves.
 * The project id is the game: every new, copied or imported project gets its own, so two different exported games
 * never share a slot (two exports of the same project are versions of one game and share them, as an update should).
 *
 * Safe writes ("write new, then switch"): a save is written beside the slot first (key + "~new"), read back and checked,
 * and only then put in the slot in one step (an IndexedDB transaction, or one localStorage write) while the copy beside
 * it is removed. A write that fails or stops at any point leaves the slot's previous save exactly as it was. Writes are
 * done one at a time; a quicksave pressed again while one is still being written replaces the one waiting.
 *
 * Saves are packed with gzip where the browser can (CompressionStream), else stored as text.
 */
import {
  decodeSave,
  encodeSave,
  isSlotId,
  MANUAL_SLOT_IDS,
  QUICK_SLOT,
  bytesToBase64,
  base64ToBytes,
  type GameSave,
  type SaveLabel,
  type SaveProblem,
} from '../runtime/saveFormat';

export type SaveScope = 'game' | 'editor';
export type SaveWhere = 'indexeddb' | 'localstorage' | 'memory';

/** One slot as the lists show it. */
export interface SlotInfo {
  slot: string;
  state: 'empty' | 'ok' | SaveProblem;
  save?: GameSave;
  /** Why it cannot be loaded (any state but 'ok' and 'empty'). */
  message?: string;
  /** What could still be read of a save that cannot be loaded. */
  label?: Partial<SaveLabel>;
  savedAt?: number;
  /** Repairs made reading it (health over the cap, for one). */
  notes?: string[];
}

export type WriteResult = { ok: true } | { ok: false; kind: 'quota' | 'blocked' | 'failed'; message: string };

/** What a slot holds in storage: gzip-packed bytes or plain text. */
export type Stored = { z: 'gzip'; data: Uint8Array } | { z: 'none'; text: string };

/** A place to keep slots (IndexedDB, localStorage or memory): plain gets, puts and a switch. */
export interface SaveBackend {
  readonly where: SaveWhere;
  get(key: string): Promise<Stored | null>;
  put(key: string, value: Stored): Promise<void>;
  /** Put `value` in `key` and remove `staged`, as one step. */
  commit(key: string, staged: string, value: Stored): Promise<void>;
  remove(key: string): Promise<void>;
}

// ---------------------------------------------------------------- packing

async function streamBytes(input: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // (A damaged packed save fails here and in the reads below: caught by the callers, never left unhandled.)
  writer.write(input as Uint8Array<ArrayBuffer>).catch(() => {});
  writer.close().catch(() => {});
  const out: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.push(value);
  }
  const all = new Uint8Array(out.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of out) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

export async function pack(text: string): Promise<Stored> {
  if (!canZip()) return { z: 'none', text };
  try {
    return { z: 'gzip', data: await streamBytes(new TextEncoder().encode(text), new CompressionStream('gzip')) };
  } catch {
    return { z: 'none', text };
  }
}

/** The text of a stored save (null: it cannot be unpacked here). */
export async function unpack(v: Stored | null): Promise<string | null> {
  if (!v) return null;
  if (v.z === 'none') return typeof v.text === 'string' ? v.text : null;
  if (!(v.data instanceof Uint8Array) || !canZip()) return null;
  try {
    return new TextDecoder().decode(await streamBytes(v.data, new DecompressionStream('gzip')));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- backends

const DB_NAME = 'sfm-game-saves';
const STORE = 'slots';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('The save was stopped.', 'AbortError'));
  });
}

/** IndexedDB, or null when the browser refuses it for this page. */
export async function idbBackend(idb: IDBFactory | undefined = typeof indexedDB !== 'undefined' ? indexedDB : undefined): Promise<SaveBackend | null> {
  if (!idb) return null;
  let db: IDBDatabase;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = idb.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'key' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new DOMException('The saved games are open in another tab with an older version.', 'InvalidStateError'));
    });
  } catch {
    return null;
  }
  const row = (key: string, v: Stored) => ({ key, ...v, at: Date.now() });
  const read = (r: unknown): Stored | null => {
    if (!r || typeof r !== 'object') return null;
    const o = r as Record<string, unknown>;
    if (o.z === 'gzip' && o.data instanceof Uint8Array) return { z: 'gzip', data: o.data };
    if (o.z === 'none' && typeof o.text === 'string') return { z: 'none', text: o.text };
    return null;
  };
  return {
    where: 'indexeddb',
    async get(key) {
      return read(await req(db.transaction(STORE, 'readonly').objectStore(STORE).get(key)));
    },
    async put(key, v) {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(row(key, v));
      await done(tx);
    },
    async commit(key, staged, v) {
      const tx = db.transaction(STORE, 'readwrite');
      const s = tx.objectStore(STORE);
      s.put(row(key, v));
      s.delete(staged);
      await done(tx);
    },
    async remove(key) {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      await done(tx);
    },
  };
}

const LS_PREFIX = 'sfm.gamesave.';

/** localStorage, or null when it is blocked. */
export function localBackend(ls: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): SaveBackend | null {
  try {
    if (!ls) return null;
    const probe = `${LS_PREFIX}probe`;
    ls.setItem(probe, '1');
    ls.removeItem(probe);
  } catch {
    return null;
  }
  const enc = (v: Stored) => (v.z === 'gzip' ? `gz:${bytesToBase64(v.data)}` : `tx:${v.text}`);
  const dec = (s: string | null): Stored | null => {
    if (!s) return null;
    if (s.startsWith('gz:')) return { z: 'gzip', data: base64ToBytes(s.slice(3)) };
    if (s.startsWith('tx:')) return { z: 'none', text: s.slice(3) };
    return null;
  };
  const k = (key: string) => LS_PREFIX + key.replace(/\//g, '.');
  return {
    where: 'localstorage',
    async get(key) {
      return dec(ls.getItem(k(key)));
    },
    async put(key, v) {
      ls.setItem(k(key), enc(v));
    },
    async commit(key, staged, v) {
      // One write: on failure the slot keeps its previous save (localStorage never half-writes a value).
      ls.setItem(k(key), enc(v));
      ls.removeItem(k(staged));
    },
    async remove(key) {
      ls.removeItem(k(key));
    },
  };
}

/** Memory only: what is kept lasts until the page closes. */
export function memoryBackend(): SaveBackend {
  const m = new Map<string, Stored>();
  return {
    where: 'memory',
    async get(key) {
      return m.get(key) ?? null;
    },
    async put(key, v) {
      m.set(key, v);
    },
    async commit(key, staged, v) {
      m.set(key, v);
      m.delete(staged);
    },
    async remove(key) {
      m.delete(key);
    },
  };
}

let shared: Promise<SaveBackend> | null = null;
/** The page's backend: IndexedDB, else localStorage, else memory (found once). */
export function defaultBackend(): Promise<SaveBackend> {
  shared ??= (async () => (await idbBackend()) ?? localBackend() ?? memoryBackend())();
  return shared;
}

// ---------------------------------------------------------------- errors

/** Plain words for a storage failure. */
export function storageProblem(e: unknown): Exclude<WriteResult, { ok: true }> {
  const name = e instanceof DOMException || e instanceof Error ? e.name : '';
  const code = e instanceof DOMException ? e.code : 0;
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014)
    return {
      ok: false,
      kind: 'quota',
      message:
        "Not saved: the browser's storage for this page is full. Delete an old save (Load game) or free some space, then try again. Your previous save is unchanged.",
    };
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'NotAllowedError')
    return {
      ok: false,
      kind: 'blocked',
      message: 'Not saved: this browser does not let this page keep data (a private window or a privacy setting). Export the save to a file to keep it.',
    };
  const why = e instanceof Error && e.message ? ` (${e.message})` : '';
  return { ok: false, kind: 'failed', message: `Not saved: storing the game failed${why}. Your previous save is unchanged.` };
}

// ---------------------------------------------------------------- the store

export interface SaveStore {
  readonly game: string;
  readonly scope: SaveScope;
  /** Where saves are kept (known once the store is ready). */
  where(): Promise<SaveWhere>;
  /** Every slot, the quicksave first. */
  list(): Promise<SlotInfo[]>;
  read(slot: string): Promise<SlotInfo>;
  /** Write a save into a slot (safely: see the file's note). */
  write(slot: string, save: GameSave): Promise<WriteResult>;
  /** Empty a slot (only ever on the player's word: Delete, confirmed). */
  remove(slot: string): Promise<WriteResult>;
  /** A save's text as a file holds it (plain JSON), or null for an empty or unreadable slot. */
  exportText(slot: string): Promise<string | null>;
}

export const ALL_SLOTS: readonly string[] = [QUICK_SLOT, ...MANUAL_SLOT_IDS];

/** The slots of one game (`game`: the project's id). */
export function openSaveStore(o: { game: string; scope: SaveScope; backend?: Promise<SaveBackend> | SaveBackend }): SaveStore {
  const backend = Promise.resolve(o.backend ?? defaultBackend());
  const keyOf = (slot: string) => `${o.scope}/${o.game}/${slot}`;
  // One write at a time; per slot, a write waiting behind another is replaced by a newer one (no quicksave pile-up).
  let chain: Promise<unknown> = Promise.resolve();
  const waiting = new Map<string, { save: GameSave; resolve: ((r: WriteResult) => void)[] }>();

  const read = async (slot: string): Promise<SlotInfo> => {
    let stored: Stored | null;
    try {
      stored = await (await backend).get(keyOf(slot));
    } catch (e) {
      return { slot, state: 'corrupt', message: storageProblem(e).message.replace(/^Not saved: /, 'Cannot read the save: ') };
    }
    if (!stored) return { slot, state: 'empty' };
    const text = await unpack(stored);
    if (text === null) return { slot, state: 'corrupt', message: 'The save is damaged, or packed in a way this browser cannot unpack.' };
    const c = decodeSave(text, o.game);
    if (c.ok) return { slot, state: 'ok', save: c.save, savedAt: c.save.savedAt, label: c.save.label, notes: c.notes };
    return { slot, state: c.problem, message: c.message, label: c.label, savedAt: c.savedAt };
  };

  const writeNow = async (slot: string, save: GameSave): Promise<WriteResult> => {
    let b: SaveBackend;
    try {
      b = await backend;
    } catch (e) {
      return storageProblem(e);
    }
    const key = keyOf(slot);
    const staged = `${key}~new`;
    let text: string;
    try {
      text = encodeSave({ ...save, slot, game: { ...save.game, id: o.game } });
    } catch (e) {
      return { ok: false, kind: 'failed', message: `Not saved: the game could not be written down${e instanceof Error ? ` (${e.message})` : ''}.` };
    }
    const value = await pack(text);
    try {
      // 1. Write the new save beside the slot.
      await b.put(staged, value);
      // 2. Read it back and check it is whole and loadable.
      const back = await unpack(await b.get(staged));
      const check = decodeSave(back, o.game);
      if (!check.ok) {
        await b.remove(staged).catch(() => {});
        return { ok: false, kind: 'failed', message: 'Not saved: the save did not read back correctly. Your previous save is unchanged.' };
      }
      // 3. Switch: the slot takes the new save and the copy beside it goes, in one step.
      await b.commit(key, staged, value);
      return { ok: true };
    } catch (e) {
      await b.remove(staged).catch(() => {});
      return storageProblem(e);
    }
  };

  return {
    game: o.game,
    scope: o.scope,
    where: async () => (await backend).where,
    list: () => Promise.all(ALL_SLOTS.map(read)),
    read: (slot) => read(slot),
    write(slot, save) {
      if (!isSlotId(slot)) return Promise.resolve({ ok: false, kind: 'failed', message: `Not saved: there is no slot "${slot}".` });
      return new Promise<WriteResult>((resolve) => {
        const w = waiting.get(slot);
        if (w) {
          // A newer save for the same slot replaces the one still waiting (both callers hear how it went).
          w.save = save;
          w.resolve.push(resolve);
          return;
        }
        const entry = { save, resolve: [resolve] };
        waiting.set(slot, entry);
        chain = chain
          .catch(() => {})
          .then(async () => {
            waiting.delete(slot);
            const r = await writeNow(slot, entry.save);
            for (const f of entry.resolve) f(r);
          });
      });
    },
    remove(slot) {
      const run = chain
        .catch(() => {})
        .then(async (): Promise<WriteResult> => {
          try {
            await (await backend).remove(keyOf(slot));
            return { ok: true };
          } catch (e) {
            return storageProblem(e);
          }
        });
      chain = run;
      return run;
    },
    async exportText(slot) {
      const info = await read(slot);
      return info.state === 'ok' && info.save ? encodeSave(info.save) : null;
    },
  };
}

/** A save file's name: "My Game - Slot 2 - 2026-12-12 14-03.sfmsave". */
export function saveFileName(title: string, slotLabel: string, savedAt: number): string {
  const d = new Date(savedAt || Date.now());
  const p = (n: number) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
  const safe = (s: string) =>
    s
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Game';
  return `${safe(title)} - ${slotLabel} - ${when}.sfmsave`;
}
