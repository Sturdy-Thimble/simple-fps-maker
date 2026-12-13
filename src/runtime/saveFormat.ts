/**
 * SV (owner, 2026-12-12): the saved-game format: quicksave and manual slots, in the editor's Playtest and in exported
 * games. Pure (no DOM, no storage): src/player/saveSlots.ts stores what this makes.
 *
 * A save is one JSON document:
 *   format   'sfm-game-save' (anything else is not a save)
 *   version  SAVE_VERSION; an older one is brought up to date by MIGRATIONS, a newer one is refused (never guessed at)
 *   app      the app version that wrote it
 *   game     the project's id and title: a save only ever loads into the game it was made in
 *   slot     'quick' or 'slot-1' … 'slot-6'
 *   savedAt  when (ms since 1970)
 *   label    what the slot list shows (map, mission, mode, difficulty, health, play time), so the list needs no project
 *   run      where in the game: what is played (campaign, episode, every map), the map's place and id, the difficulty,
 *            what the player brought into the map (Restart level starts with it), the journal, side episodes and the
 *            checkpoint behaviour the player chose
 *   state    the game itself on that map: Game.snapshot() (QuickSave), everything that changes while playing a map
 *
 * Unknown fields are kept as they are, in the save and in its state: other features add their own (a second weapon in
 * the other hand, deployed charges) without a new version, and an older game simply ignores them.
 *
 * Compact: the map seen so far is packed as bits; the checkpoint's own copy of the game leaves the map seen out (a
 * checkpoint keeps what was discovered since anyway); an enemy's current target is left out (it finds it again).
 */
import type { CarryRules, PlanPos, SideKey } from '../project/campaign';
import { HEALTH_CAP } from '../project/health';
import { DIFFICULTIES } from '../project/rules';
import type { CheckpointRespawn, Difficulty } from '../project/types';
import type { PlayerCarry, QuickSave } from './game';
import { EYE_HEIGHT } from './player';

export const SAVE_FORMAT = 'sfm-game-save';
/** The current format. Raise it only with a migration from the one before (MIGRATIONS). */
export const SAVE_VERSION = 1;
/** The quicksave's own slot: F5 writes only here, so it never overwrites a manual save. */
export const QUICK_SLOT = 'quick';
/** How many manual slots the Save game and Load game lists show. */
export const MANUAL_SLOTS = 6;
export const manualSlot = (n: number): string => `slot-${n}`;
export const MANUAL_SLOT_IDS: readonly string[] = Array.from({ length: MANUAL_SLOTS }, (_, i) => manualSlot(i + 1));
export const isSlotId = (s: unknown): s is string => s === QUICK_SLOT || (typeof s === 'string' && MANUAL_SLOT_IDS.includes(s));
/** "Quicksave", "Slot 3". */
export const slotName = (slot: string): string => (slot === QUICK_SLOT ? 'Quicksave' : `Slot ${slot.replace(/^slot-/, '')}`);

/** Where in the game a save was made: what the game shell needs to put the player back there. */
export interface SaveRun {
  /** What is played (campaign.ts targetKey): 'maps', 'campaign:<id>', 'episode:<id>', 'map:<id>'. Empty: not known. */
  target: string;
  /** The map's place in what is played when saved (the map's id wins if the maps were reordered since). */
  pos: PlanPos;
  /** The map's id (the same as state.level). */
  level: string;
  difficulty: Difficulty;
  /** What the player brought into this map: Restart level starts with it. */
  carry: PlayerCarry | null;
  keep: CarryRules | null;
  /** Documents read so far (the journal), in the order read. */
  journal: string[];
  /** Side episodes a story "go to" added to what is played. */
  side?: SideKey[];
  /** The checkpoint behaviour chosen in the pause menu (missing: the game's own). */
  respawn?: CheckpointRespawn;
}

/** What the slot list shows. */
export interface SaveLabel {
  map: string;
  /** The episode or campaign (null: none). */
  mission: string | null;
  /** "Campaign", "Episode", "Every map", "One map", "Playtest". */
  mode: string;
  /** The difficulty's name as the game calls it. */
  difficulty: string;
  health: number;
  armor: number;
  /** Seconds played on this map. */
  playTime: number;
  /** The checkpoint reached then (missing: none). */
  checkpoint?: number;
}

export interface GameSave {
  format: typeof SAVE_FORMAT;
  version: number;
  app: string;
  game: { id: string; title: string };
  slot: string;
  savedAt: number;
  label: SaveLabel;
  run: SaveRun;
  state: QuickSave;
}

/** Why a save cannot be loaded. */
export type SaveProblem = 'corrupt' | 'invalid' | 'newer' | 'other-game';

export type SaveCheck =
  | { ok: true; save: GameSave; migrated: boolean; notes: string[] }
  | { ok: false; problem: SaveProblem; message: string; label?: Partial<SaveLabel>; savedAt?: number; title?: string };

// ---------------------------------------------------------------- text

const TYPED: Record<string, { from(a: ArrayLike<number>): ArrayLike<number> }> = {
  Uint8Array,
  Int8Array,
  Uint8ClampedArray,
  Uint16Array,
  Int16Array,
  Uint32Array,
  Int32Array,
  Float32Array,
  Float64Array,
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function bytesToBase64(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
}
export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      ((B64.indexOf(clean[i + 2] ?? 'A') & 63) << 6) |
      (B64.indexOf(clean[i + 3] ?? 'A') & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** A Uint8Array of only 0s and 1s (the map seen so far) as bits. */
function packBits(a: Uint8Array): string | null {
  const bits = new Uint8Array(Math.ceil(a.length / 8));
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (v > 1) return null;
    if (v) bits[i >> 3] |= 1 << (i & 7);
  }
  return bytesToBase64(bits);
}
function unpackBits(b64: string, n: number): Uint8Array {
  const bits = base64ToBytes(b64);
  const out = new Uint8Array(Math.max(0, Math.min(n, bits.length * 8)));
  for (let i = 0; i < out.length; i++) out[i] = (bits[i >> 3] >> (i & 7)) & 1;
  return out;
}

/** JSON of a save: typed arrays (packed), Maps, Sets and endless numbers kept, which JSON alone loses. */
function replacer(_k: string, v: unknown): unknown {
  if (typeof v === 'number' && !Number.isFinite(v)) return { $kept: 'number', v: String(v) };
  if (v instanceof Uint8Array) {
    const bits = packBits(v);
    return bits !== null ? { $kept: 'Uint8Array', bits, n: v.length } : { $kept: 'Uint8Array', b64: bytesToBase64(v) };
  }
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return { $kept: v.constructor.name, v: Array.from(v as unknown as ArrayLike<number>) };
  if (v instanceof Map) return { $kept: 'Map', v: [...v] };
  if (v instanceof Set) return { $kept: 'Set', v: [...v] };
  return v;
}
function reviver(_k: string, v: unknown): unknown {
  if (!v || typeof v !== 'object' || !('$kept' in v)) return v;
  const o = v as { $kept: string; v?: unknown; bits?: unknown; n?: unknown; b64?: unknown };
  if (o.$kept === 'number') return Number(o.v);
  if (o.$kept === 'Map') return Array.isArray(o.v) ? new Map(o.v as [unknown, unknown][]) : new Map();
  if (o.$kept === 'Set') return Array.isArray(o.v) ? new Set(o.v) : new Set();
  if (o.$kept === 'Uint8Array' && typeof o.bits === 'string') return unpackBits(o.bits, typeof o.n === 'number' ? o.n : 0);
  if (o.$kept === 'Uint8Array' && typeof o.b64 === 'string') return base64ToBytes(o.b64);
  const T = TYPED[o.$kept];
  return T && Array.isArray(o.v) ? T.from(o.v as number[]) : v;
}

/** The game's state as stored: the parts that only make sense in memory left out (see the file's note). */
function storedState(state: QuickSave): QuickSave {
  const noFoe = <T extends object>(e: T): T => {
    if (!('foe' in e)) return e;
    const { foe: _f, foeCheck: _c, ...rest } = e as T & { foe?: unknown; foeCheck?: unknown };
    return rest as T;
  };
  const out: QuickSave = { ...state, enemies: state.enemies.map(noFoe) };
  if (state.hiddenEnemies) out.hiddenEnemies = state.hiddenEnemies.map(noFoe);
  const cp = state.checkpoint;
  if (cp?.save) out.checkpoint = { ...cp, save: { ...storedState(cp.save), seen: [] } };
  return out;
}

/** A save as text (what is stored, and what Export save writes to a file). */
export function encodeSave(save: GameSave): string {
  return JSON.stringify({ ...save, state: storedState(save.state) }, replacer);
}

// ---------------------------------------------------------------- reading

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * Bringing an older save up to date: MIGRATIONS[n] turns a version n save into version n + 1. Version 0 is a bare
 * quick save as the game kept it before saves were stored (Game.snapshot() as text, e.g. the copy kept over a page
 * reload): it becomes a save of that map, with what is played worked out again when it is loaded.
 */
export const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  0: (raw) => {
    const state = raw as unknown as QuickSave;
    return {
      format: SAVE_FORMAT,
      version: 1,
      app: '',
      game: { id: '', title: '' },
      slot: QUICK_SLOT,
      savedAt: 0,
      label: { map: '', mission: null, mode: '', difficulty: '', health: state.health, armor: state.armor, playTime: state.playTime },
      run: { target: '', pos: { episode: -1, level: -1 }, level: state.level, difficulty: 'medium', carry: null, keep: null, journal: [] },
      state,
    };
  },
};

/** A save's version: 0 for a bare quick save, else its own (NaN: not a save at all). */
function versionOf(raw: Record<string, unknown>): number {
  if (raw.format === SAVE_FORMAT) return num(raw.version) ? Math.floor(raw.version) : NaN;
  return typeof raw.level === 'string' && isObj(raw.player) ? 0 : NaN;
}

/** The state's own lists that may be missing (an older or partly written save): what each is when missing. */
const STATE_DEFAULTS: Partial<Record<keyof QuickSave, () => unknown>> = {
  time: () => 0,
  playTime: () => 0,
  mags: () => ({}),
  keys: () => [],
  backpack: () => 1,
  powers: () => [],
  kills: () => 0,
  itemsTaken: () => 0,
  secrets: () => [],
  seen: () => [],
  mapRevealed: () => false,
  ambient: () => null,
  hidden: () => [],
  lifts: () => [],
  barrels: () => [],
  usables: () => [],
  read: () => [],
  collected: () => [],
};

/**
 * Check a save's state, filling in what may safely be missing (STATE_DEFAULTS) and holding health to the cap. The
 * reason it cannot be loaded, or null. Unknown fields are left as they are.
 */
export function checkState(s: Record<string, unknown>, notes: string[]): string | null {
  if (typeof s.level !== 'string' || !s.level) return 'it names no map';
  const p = s.player;
  if (!isObj(p) || !num(p.x) || !num(p.y) || !num(p.z) || !num(p.yaw)) return 'the player has no place';
  for (const k of ['vz', 'pitch'] as const) if (!num(p[k])) p[k] = 0;
  if (typeof p.onGround !== 'boolean') p.onGround = true;
  if (!num(p.eyeZ)) p.eyeZ = (p.z as number) + EYE_HEIGHT;
  const hp = s.health;
  if (!num(hp)) return 'it has no health';
  if (!num(s.armor)) s.armor = 0;
  if (hp > HEALTH_CAP) {
    notes.push(`Health ${Math.round(hp)} was more than the most there can be (${HEALTH_CAP}): loaded as ${HEALTH_CAP}.`);
    s.health = HEALTH_CAP;
  }
  // Saves are made only while the player is alive.
  if (hp < 1) s.health = 1;
  if (!strs(s.owned)) return 'its weapons cannot be read';
  if (typeof s.weapon !== 'string') return 'its weapon in hand cannot be read';
  if (!isObj(s.reserve)) return 'its ammunition cannot be read';
  if (!Array.isArray(s.enemies) || !s.enemies.every((e) => isObj(e) && typeof e.id === 'string')) return 'its enemies cannot be read';
  if (!Array.isArray(s.pickups) || !s.pickups.every((e) => isObj(e) && typeof e.id === 'string')) return 'its items cannot be read';
  if (!Array.isArray(s.doors) || !s.doors.every(isObj)) return 'its doors cannot be read';
  if (!Array.isArray(s.switches) || !s.switches.every((e) => isObj(e) && typeof e.id === 'string')) return 'its switches cannot be read';
  const st = s.story;
  if (!isObj(st) || !strs(st.fired) || !strs(st.inside)) return 'its story progress cannot be read';
  if (!num(st.time)) st.time = 0;
  if (typeof st.allKilled !== 'boolean') st.allKilled = false;
  for (const [k, make] of Object.entries(STATE_DEFAULTS)) {
    const v = s[k];
    const want = make!();
    const okType = Array.isArray(want)
      ? Array.isArray(v)
      : want === null
        ? v === null || num(v)
        : typeof v === typeof want && (typeof v !== 'number' || num(v));
    if (!okType) s[k] = want;
  }
  if (!(s.seen as unknown[]).every((x) => x instanceof Uint8Array)) s.seen = [];
  // ARSENAL: weapons carried twice, the dual choice and the left guns' magazines (optional; older saves: none carried
  // twice). The game checks each weapon itself when it loads them; here only what cannot be read is left out.
  if (s.dual !== undefined && s.dual !== null) {
    const d = s.dual;
    if (!isObj(d) || !strs(d.twins)) {
      notes.push('The weapons carried twice could not be read: loaded with none carried twice.');
      delete s.dual;
    } else {
      if (!strs(d.on)) d.on = [];
      if (!isObj(d.left)) d.left = {};
    }
  }
  // EX: explosive charges laid on a floor or stuck to a wall (optional; older saves: none). Only whole ones are kept.
  if (s.charges !== undefined) {
    const kept = Array.isArray(s.charges)
      ? s.charges.filter(
          (c) =>
            isObj(c) &&
            typeof c.w === 'string' &&
            num(c.x) &&
            num(c.y) &&
            num(c.z) &&
            num(c.owner) &&
            typeof c.rest === 'boolean' &&
            ['arm', 'fuse', 'boost'].every((k) => c[k] === undefined || num(c[k])),
        )
      : [];
    if (!Array.isArray(s.charges) || kept.length !== s.charges.length) notes.push('Some explosive charges in the save could not be read and were left out.');
    s.charges = kept;
  }
  return null;
}

/**
 * Read a save from its text: migrated to this version, checked, and repaired where that is safe; or why it cannot be
 * loaded. `game`: the project it must belong to (another game's save is refused). Never changes anything stored.
 */
export function decodeSave(text: string | null | undefined, game?: string): SaveCheck {
  if (!text) return { ok: false, problem: 'corrupt', message: 'The save is empty.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text, reviver);
  } catch {
    return { ok: false, problem: 'corrupt', message: 'The save is damaged and cannot be read.' };
  }
  if (!isObj(raw)) return { ok: false, problem: 'corrupt', message: 'The save is damaged and cannot be read.' };
  const shown = {
    label: isObj(raw.label) ? (raw.label as Partial<SaveLabel>) : undefined,
    savedAt: num(raw.savedAt) ? raw.savedAt : undefined,
    title: isObj(raw.game) && typeof raw.game.title === 'string' ? raw.game.title : undefined,
  };
  let v = versionOf(raw);
  if (Number.isNaN(v)) return { ok: false, problem: 'corrupt', message: 'This is not a saved game.', ...shown };
  if (v > SAVE_VERSION)
    return {
      ok: false,
      problem: 'newer',
      message: `This save was made by a newer version of the game (save format ${v}; this one reads up to ${SAVE_VERSION}). Update the game to load it.`,
      ...shown,
    };
  const migrated = v < SAVE_VERSION;
  let cur: Record<string, unknown> = raw;
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) return { ok: false, problem: 'invalid', message: `Saves of format ${v} cannot be brought up to date.`, ...shown };
    cur = step(cur);
    v++;
  }
  const g = cur.game;
  if (!isObj(g) || typeof g.id !== 'string') return { ok: false, problem: 'invalid', message: 'The save does not say which game it is from.', ...shown };
  if (game !== undefined && g.id && g.id !== game)
    return {
      ok: false,
      problem: 'other-game',
      message: `This save is from another game${typeof g.title === 'string' && g.title ? `: ${g.title}` : ''}.`,
      ...shown,
    };
  if (typeof g.title !== 'string') g.title = '';
  if (!num(cur.savedAt)) cur.savedAt = 0;
  if (typeof cur.app !== 'string') cur.app = '';
  if (typeof cur.slot !== 'string') cur.slot = QUICK_SLOT;
  const state = cur.state;
  if (!isObj(state)) return { ok: false, problem: 'invalid', message: 'The save has no game in it.', ...shown };
  const notes: string[] = [];
  const why = checkState(state, notes);
  if (why) return { ok: false, problem: 'invalid', message: `The save cannot be loaded: ${why}.`, ...shown };
  const r = isObj(cur.run) ? cur.run : {};
  const pos = isObj(r.pos) && num(r.pos.episode) && num(r.pos.level) ? { episode: r.pos.episode, level: r.pos.level } : { episode: -1, level: -1 };
  const run: SaveRun = {
    target: typeof r.target === 'string' ? r.target : '',
    pos,
    level: state.level as string,
    difficulty: DIFFICULTIES.includes(r.difficulty as Difficulty) ? (r.difficulty as Difficulty) : 'medium',
    carry: isObj(r.carry) ? (r.carry as unknown as PlayerCarry) : null,
    keep:
      isObj(r.keep) && typeof r.keep.health === 'boolean' && typeof r.keep.ammo === 'boolean' && typeof r.keep.weapons === 'boolean'
        ? { health: r.keep.health, ammo: r.keep.ammo, weapons: r.keep.weapons }
        : null,
    journal: strs(r.journal) ? r.journal.slice(0, 2000) : [],
    ...(Array.isArray(r.side) && r.side.length ? { side: r.side as SideKey[] } : {}),
    ...(r.respawn === 'persistent' || r.respawn === 'normal' ? { respawn: r.respawn } : {}),
  };
  if (run.carry && num(run.carry.health) && run.carry.health > HEALTH_CAP) run.carry = { ...run.carry, health: HEALTH_CAP };
  const l: Record<string, unknown> = isObj(cur.label) ? cur.label : {};
  const label: SaveLabel = {
    map: typeof l.map === 'string' ? l.map : '',
    mission: typeof l.mission === 'string' ? l.mission : null,
    mode: typeof l.mode === 'string' ? l.mode : '',
    difficulty: typeof l.difficulty === 'string' ? l.difficulty : '',
    health: state.health as number,
    armor: state.armor as number,
    playTime: num(l.playTime) ? l.playTime : (state.playTime as number),
    ...(num(l.checkpoint) ? { checkpoint: l.checkpoint } : {}),
  };
  const save = { ...cur, format: SAVE_FORMAT, version: SAVE_VERSION, label, run, state } as unknown as GameSave;
  return { ok: true, save, migrated, notes };
}

/** A new save of the game as it is now. */
export function makeSave(o: {
  game: { id: string; title: string };
  app: string;
  slot: string;
  run: SaveRun;
  label: Omit<SaveLabel, 'health' | 'armor' | 'playTime'>;
  state: QuickSave;
  now?: number;
}): GameSave {
  const s = o.state;
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    app: o.app,
    game: o.game,
    slot: o.slot,
    savedAt: o.now ?? Date.now(),
    label: {
      ...o.label,
      health: Math.min(HEALTH_CAP, Math.round(s.health)),
      armor: Math.round(s.armor),
      playTime: s.playTime,
      ...(s.checkpoint ? { checkpoint: s.checkpoint.n } : {}),
    },
    run: { ...o.run, level: s.level },
    state: s,
  };
}
