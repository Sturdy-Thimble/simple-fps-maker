/**
 * ENV (owner, 2026-12-13, section 4): levels under a generated map (basements, sewers, tunnels, bunkers, car parks,
 * labs, mines, caves), reached by real stairs from the map above.
 *
 * Runs once a map has been made and passed its checks, only when the map asks for it (absent: never called, the map as
 * before). Its own random stream.
 *
 * How a level is made (reuse, not a second generator):
 * - The generator itself makes a small map of the kind (a sewer is a water-treatment works' sewers in the caves setting,
 *   a car park a parking garage, a lab the outbreak lab…) in the parent's theme: its walls, rooms, fights and supplies,
 *   all checked by its own map check. Its start, exit, checkpoints and keys are taken out (its locked doors open by
 *   hand), so nothing down there changes how the map above is finished.
 * - Its heights are set so its main floor is at 0, its ceilings are kept low (a basement, at most HEAD over its floor,
 *   never lower than a neighbour's floor plus a player's height, so every step and drop still works) and any sky becomes
 *   a ceiling; then it is laid under the map at a depth where nothing of it reaches the floors above.
 * - It is joined by the editor's own stairs (stairs.ts buildStairs, as the generator's stairwells): two cells wide,
 *   from a floor down there up to a room above, the opening cut over the top stairs and walled round on the floor above
 *   (open only on the side the stairs land on). The stairs under the rest of the room run below its floor.
 *   The stairwell comes up in level floor (0 to 2 over the floor above's level), clear of things, doors, the start,
 *   the exit and keys, where its walls cut nothing off (cutsOff); under openings in the floor above (pits) the level
 *   is solid.
 * - Checked with the game's own space: everything reachable on the floors above still is (at the same heights) and
 *   nothing new is (no walking out over the level), no part of the level opens into the floors above except the
 *   stairwell, and every walkable cell of it is reached from the start and leads back (cells that do not are walled
 *   up with what stood on them). A level that fails is tried elsewhere, then left out with a plain note: the map is
 *   then exactly the map above.
 * - Things: a map with levels under it may have up to the next size's frame-rate budget (as a building of several
 *   floors, index.ts); over it the level's decorations go first, else the level is left out with a note.
 *
 * Deathmatch, team and horde maps get no levels under them (a note says so): their starts, entries and team halves are
 * balanced on the arena itself, and a level under one would give one side a way round that the balance never saw.
 */
import { hashString, type Rng } from '../../music/rng';
import { DEFAULT_TEXTURES, EMPTY_CELL } from '../defaults';
import { SPAN_ROOF, buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import { buildStairs } from '../stairs';
import { MAX_TOTAL_CELLS, MIN_ELEVATION, MIN_HEIGHT, OPEN, PLAYER_HEIGHT, SKY, type Cell, type CellPos, type Floor, type Level, type Thing, type WeaponId } from '../types';
import { WEAPON_AMMO } from '../rules';
import { RULES, thingBudget } from './rules';
import type { GenContext, GenOptions, GenResult } from './index';
import type { EnvReport, UndergroundKind } from './envgen';

export interface UndergroundInput {
  result: GenResult;
  options: GenOptions;
  ctx: GenContext;
  generate: (raw: Partial<GenOptions>, ctx: GenContext) => GenResult;
  rng: Rng;
}

export interface UndergroundResult {
  result: GenResult;
  report: Pick<EnvReport, 'underground' | 'notes'>;
}

type Kind = Exclude<UndergroundKind, 'auto'>;

/** What each kind of level is made as: its name, the place kind and setting the generator makes it from. */
export const UNDERGROUND_MAKE: Record<Kind, { name: string; place?: string; setting: 'indoor' | 'caves'; wet?: boolean }> = {
  sewer: { name: 'Sewer tunnels', place: 'water_treatment', setting: 'caves', wet: true },
  tunnels: { name: 'Service tunnels', place: 'subway_station', setting: 'caves' },
  lab: { name: 'Laboratory', place: 'lab', setting: 'indoor' },
  bunker: { name: 'Bunker', place: 'command_bunker', setting: 'indoor' },
  parking: { name: 'Car park', place: 'parking_garage', setting: 'indoor' },
  mine: { name: 'Mine workings', place: 'mine', setting: 'caves' },
  caves: { name: 'Caves', setting: 'caves', wet: true },
};

/** Levels that suit a theme (Auto), the first level's choices and the deeper level's. */
const BY_THEME: Readonly<Record<string, { first: readonly Kind[]; deep: readonly Kind[] }>> = {
  military: { first: ['bunker', 'tunnels'], deep: ['bunker', 'lab'] },
  scifi: { first: ['lab', 'tunnels'], deep: ['lab', 'caves'] },
  zombie: { first: ['sewer', 'lab', 'parking'], deep: ['lab', 'sewer'] },
  horror: { first: ['sewer', 'caves', 'tunnels'], deep: ['caves', 'sewer'] },
  industrial: { first: ['tunnels', 'sewer', 'mine'], deep: ['mine', 'caves'] },
  urban: { first: ['parking', 'sewer', 'tunnels'], deep: ['tunnels', 'lab', 'sewer'] },
  postapoc: { first: ['bunker', 'sewer'], deep: ['bunker', 'caves'] },
  western: { first: ['mine', 'caves'], deep: ['mine', 'caves'] },
};
const FALLBACK = { first: ['caves', 'tunnels'] as Kind[], deep: ['caves', 'mine'] as Kind[] };
/** Places that are buildings people park under (an office tower, a hotel…): a car park first. */
const PARKED = /tower|apartment|hotel|hospital|mall|office|block|plaza|station|clinic|corporate|bank|casino/;

/** The most a basement's ceiling stands over its floor (height steps): low, as basements are. */
const HEAD = 10;
/** A level is kept when at least this share of the level that was made is walkable and joined up. */
const MIN_SHARE = 0.6;
/** Ground places tried for a level's stairwell, and floors down there tried for each. */
const SPOTS = 30;
const ENTRIES = 40;
/** Thing types that belong to the map above, never to a level under it. */
const DROP =
  /^(player_start|start_coop|start_dm|start_red|start_blue|horde_spawn|exit|checkpoint|key_red|key_blue|key_yellow|mp_hill|mp_point|flag_red|flag_blue|npc|document|artifact|computer)$/;
const START_TYPES = /^(player_start|start_coop|start_dm|start_red|start_blue|exit|checkpoint|key_red|key_blue|key_yellow|teleport_dest|teleporter)$/;

const N4: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Tests: why levels were not joined (each failed try, in plain words). */
export const UNDERGROUND_DEBUG: { log: ((why: string) => void) | null } = { log: null };
const why = (w: string) => {
  UNDERGROUND_DEBUG.log?.(w);
  return null;
};

export function addUnderground(i: UndergroundInput): UndergroundResult {
  const o = i.options;
  const res = i.result;
  const notes: string[] = [];
  const out: EnvReport['underground'] = [];
  const want = o.underground === 'deep' ? 2 : o.underground === 'basement' ? 1 : 0;
  if (!want || !res.ok) return { result: res, report: { underground: out, notes } };
  if (o.mode !== 'campaign' && o.mode !== 'coop') {
    notes.push(
      'Levels under the map are made for campaign and co-op maps: deathmatch, team and horde arenas keep their balanced starts and entries on one level.',
    );
    return { result: res, report: { underground: out, notes } };
  }
  const theme = res.resolved.theme;
  const kinds = pickKinds(o.undergroundKind, theme, res.resolved.place, want, i.rng.fork('kinds'));
  let level = res.level;
  let added = 0;
  for (let k = 0; k < want; k++) {
    const kind = kinds[k];
    const made = UNDERGROUND_MAKE[kind];
    // The level stands over the one made before it (the map's ground floor for the first).
    const top = groundIndexOf(level) - added;
    if ((level.floors.length + 1) * level.width * level.height > MAX_TOTAL_CELLS) {
      notes.push(`No ${k ? 'deeper level' : 'basement'}: the map is already as big as a map can be.`);
      break;
    }
    const joined = makeLevel(i, level, top, kind, k, i.rng.fork(`level${k}`));
    if (!joined) {
      notes.push(`${k ? 'The deeper level' : 'The basement'} (${made.name.toLowerCase()}) could not be joined safely to the map above, so it was left out.`);
      break;
    }
    // The frame-rate budget: a map with levels under it is a bigger place, so it may have up to the next size's
    // things (as a building of several floors); over that, the level's decorations go first, else the level does.
    // (Massive has no next size: the step a size above it would be, as from Huge to Massive, ×1.35; a Massive building's
    // own floors stop at ×1.25, so a basement asked for still has room.)
    const nextBudget = o.size === 'massive' ? Math.round(thingBudget('massive', o.mode, o.enemyDensity) * 1.35) : thingBudget(nextSize(o.size), o.mode, o.enemyDensity);
    const fitted = fitThings(joined.level, top, Math.max(countThings(res.level), nextBudget));
    if (!fitted) {
      notes.push(`${k ? 'The deeper level' : 'The basement'} (${made.name.toLowerCase()}) was left out: the map has as many things as it can draw smoothly.`);
      break;
    }
    level = fitted;
    added++;
    out.push({ name: joined.floorName, kind, cells: joined.cells });
  }
  if (!added) return { result: res, report: { underground: out, notes } };
  level = ammoForTheMap(level, added, i.ctx);
  // The floors above moved up the list by the levels added under them: floor numbers in the result follow.
  const shift = (f: number) => f + added;
  const words =
    added === 1
      ? `a basement (${UNDERGROUND_MAKE[out[0].kind].name})`
      : `${added} levels underground (${out.map((u) => UNDERGROUND_MAKE[u.kind].name).join(', ')})`;
  const line = `${res.summary.line}, ${words}`;
  return {
    result: {
      ...res,
      level: { ...level, description: line },
      summary: { ...res.summary, line },
      ...(res.storeys ? { storeys: res.storeys.map((p) => ({ ...p, floor: shift(p.floor) })) } : {}),
      ...(res.powerups ? { powerups: res.powerups.map((p) => ({ ...p, floor: shift(p.floor) })) } : {}),
      ...(res.supplies ? { supplies: res.supplies.map((p) => ({ ...p, floor: shift(p.floor) })) } : {}),
    },
    report: { underground: out, notes },
  };
}

/**
 * SUP-14 (owner, 2026-12-14: ammunition only for the player's weapons): a level under the map is made as a map of its
 * own, with its own start weapons (a themed loadout from its own kit), and its supplies follow them; under the map the
 * player keeps the map's start weapons, so a box for a weapon that is neither a start weapon nor on the map anywhere
 * becomes one for the map's last start weapon that fires (the same place, id and count of boxes).
 */
function ammoForTheMap(level: Level, under: number, ctx: GenContext): Level {
  const start = (level.startWeapons ?? ctx.startArms) as string[];
  const arms = new Set([...start, ...level.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)))]);
  const fired = new Set([...arms].map((w) => WEAPON_AMMO[w as WeaponId]).filter((a): a is NonNullable<typeof a> => !!a));
  const to = start.map((w) => WEAPON_AMMO[w as WeaponId]).filter(Boolean).at(-1) ?? [...fired][0];
  const orphan = (t: Thing) => t.type.startsWith('ammo_') && t.type !== 'ammo_all' && t.type !== 'ammo_pack' && !fired.has(t.type.slice(5) as never);
  if (!to || !level.floors.slice(0, under).some((f) => f.things.some(orphan))) return level;
  return { ...level, floors: level.floors.map((f, fi) => (fi < under && f.things.some(orphan) ? { ...f, things: f.things.map((t) => (orphan(t) ? { ...t, type: `ammo_${to}` } : t)) } : f)) };
}

const SIZES = Object.keys(RULES.sizes) as (keyof typeof RULES.sizes)[];
const nextSize = (size: keyof typeof RULES.sizes) => SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(size)) + 1)];
const countThings = (level: Level) => level.floors.reduce((n, f) => n + f.things.length, 0);

/** The level on floor `f` with decorations taken out (the last placed first) until the map has `budget` things; null if it cannot. */
function fitThings(level: Level, f: number, budget: number): Level | null {
  let over = countThings(level) - budget;
  if (over <= 0) return level;
  const things = level.floors[f].things.slice();
  for (let k = things.length - 1; k >= 0 && over > 0; k--)
    if (things[k].type === 'decoration') {
      things.splice(k, 1);
      over--;
    }
  if (over > 0) return null;
  return { ...level, floors: level.floors.map((x, fi) => (fi === f ? { ...x, things } : x)) };
}

/** The kinds of the levels to make, first the basement, then the deeper one. */
export function pickKinds(asked: UndergroundKind | undefined, theme: string, place: string | undefined, count: number, rng: Rng): Kind[] {
  const table = BY_THEME[theme] ?? FALLBACK;
  const first: Kind = asked && asked !== 'auto' ? asked : place && PARKED.test(place) ? 'parking' : rng.pick(table.first);
  if (count < 2) return [first];
  const deeper = table.deep.filter((d) => d !== first);
  return [first, rng.pick(deeper.length ? deeper : table.deep)];
}

/** The map's ground floor: the one at elevation 0 (the first floor when none is). */
function groundIndexOf(level: Level): number {
  const g = level.floors.findIndex((f) => f.elevation === 0);
  return g >= 0 ? g : 0;
}

interface Sub {
  floor: Floor;
  /** Walkable cells to start the stairs from (index in the sub floor). */
  entries: number[];
  /** Walkable cells of the level as made. */
  walk: number;
  /** Integral image of the walkable cells, (w + 1) * (h + 1). */
  sum: Int32Array;
  maxCeil: number;
  name: string;
}

/** One level under `top`: made, laid under it and joined to it, or null. */
function makeLevel(i: UndergroundInput, level: Level, top: number, kind: Kind, k: number, rng: Rng): { level: Level; floorName: string; cells: number } | null {
  const o = i.options;
  const made = UNDERGROUND_MAKE[kind];
  const sizes = Object.keys(RULES.sizes) as (keyof typeof RULES.sizes)[];
  // A level smaller than the map above (a Small map gets a Small one): it has to fit under it.
  const pIdx = Math.max(0, sizes.indexOf(o.size));
  const subSize = sizes[Math.max(0, Math.min(pIdx - 1, 1))];
  for (let t = 0; t < 4; t++) {
    const complexity = t < 2 ? 2 : 1;
    const code = `UG${k}${t}-${(hashString(`${o.code}|ug|${kind}|${k}|${t}`) >>> 0).toString(36).toUpperCase().slice(0, 5)}`;
    let r: GenResult;
    try {
      r = i.generate(
        {
          mode: o.mode === 'coop' ? 'coop' : 'campaign',
          theme: i.result.resolved.theme,
          setting: made.setting,
          ...(made.place ? { place: made.place } : {}),
          size: subSize,
          complexity,
          difficulty: o.difficulty,
          weapons: o.weapons,
          boss: false,
          music: false,
          notes: false,
          checkpoints: 'off',
          route: 'straightforward',
          maze: false,
          mixIn: null,
          ...(o.enemyDensity ? { enemyDensity: o.enemyDensity } : {}),
          ...(o.armsEra ? { armsEra: o.armsEra, ...(o.armsTheme ? { armsTheme: o.armsTheme } : {}), ...(o.armsEraStrict ? { armsEraStrict: true } : {}) } : {}),
          ...(o.armsTierCap ? { armsTierCap: o.armsTierCap } : {}),
          ...(made.wet ? { liquids: 'some' as const } : {}),
          code,
        },
        { ...i.ctx, avoid: undefined },
      );
    } catch {
      continue;
    }
    if (!r.ok || r.level.floors.length !== 1) {
      why(`sub: ok ${r.ok} floors ${r.level.floors.length}`);
      continue;
    }
    const sub = prepare(r.level.floors[0]);
    if (!sub) continue;
    sub.name = k ? `Basement ${k + 1}: ${made.name}` : `Basement: ${made.name}`;
    const joined = join(level, top, sub, k, rng.fork(`join${t}`));
    if (joined) return { ...joined, floorName: sub.name };
  }
  return null;
}

/** The made level made ready to go under a map: heights, low ceilings, no sky, only its own fights and supplies. */
function prepare(f0: Floor): Sub | null {
  const w = f0.width;
  const h = f0.height;
  // Its main floor at 0: the most common floor height (water and pits stay lower, raised parts higher).
  const tally = new Map<number, number>();
  for (const c of f0.cells) if (c.kind === 'floor' && !c.water) tally.set(c.floorHeight, (tally.get(c.floorHeight) ?? 0) + 1);
  if (!tally.size) return null;
  const main = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const lift = (v: number) => Math.max(MIN_HEIGHT, v - main);
  const ceilTex = mostCommon(f0.cells.filter((c) => c.kind === 'floor' && c.ceiling !== SKY).map((c) => c.ceiling)) ?? DEFAULT_TEXTURES.ceiling;
  const cells: Cell[] = f0.cells.map((c) => {
    if (c.kind !== 'floor') return c;
    const fh = lift(c.floorHeight);
    const ch = c.ceiling === SKY ? fh + Math.min(HEAD, Math.max(PLAYER_HEIGHT + 2, c.ceilingHeight - c.floorHeight)) : lift(c.ceilingHeight);
    // (Spread over the cell, so its fields keep their order: a save and load gives the same text back.)
    return {
      ...c,
      // Its locked doors open by hand (its keys are taken out: a key down there must never open a door up here).
      door: c.door ? { ...c.door, key: null } : c.door,
      floorHeight: fh,
      ceilingHeight: ch,
      ceiling: c.ceiling === SKY ? ceilTex : c.ceiling,
      ...(c.lift ? { lift: { ...c.lift, to: lift(c.lift.to) } } : {}),
    } as Cell;
  });
  // Low ceilings, never so low that a step or a drop to or from a neighbour loses a player's room.
  const capped = cells.map((c, idx) => {
    if (c.kind !== 'floor') return c;
    const x = idx % w;
    const y = (idx - x) / w;
    let need = c.floorHeight + PLAYER_HEIGHT;
    if (c.lift) need = Math.max(need, c.lift.to + PLAYER_HEIGHT);
    for (const [dx, dy] of N4) {
      if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
      const n = cells[(y + dy) * w + x + dx];
      if (n.kind === 'floor') need = Math.max(need, n.floorHeight + PLAYER_HEIGHT, n.lift ? n.lift.to + PLAYER_HEIGHT : -Infinity);
    }
    const low = Math.max(need, c.floorHeight + Math.min(HEAD, c.ceilingHeight - c.floorHeight));
    const ch = Math.min(c.ceilingHeight, low);
    return ch === c.ceilingHeight ? c : { ...c, ceilingHeight: ch };
  });
  const keyed = new Set(['key_red', 'key_blue', 'key_yellow']);
  const things = f0.things.filter(
    (t) => !DROP.test(t.type) && !keyed.has(t.type) && !(t.type === 'switch' || t.type === 'button' ? t.props.exit === true : false),
  );
  const walkable = (c: Cell) => c.kind === 'floor' && !c.window && !c.lift && c.floor !== OPEN;
  const sum = new Int32Array((w + 1) * (h + 1));
  let walk = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = walkable(capped[y * w + x]) ? 1 : 0;
      walk += v;
      sum[(y + 1) * (w + 1) + x + 1] = v + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
    }
  const entries: number[] = [];
  let maxCeil = -Infinity;
  for (let idx = 0; idx < capped.length; idx++) {
    const c = capped[idx];
    if (c.kind === 'floor') maxCeil = Math.max(maxCeil, c.ceilingHeight);
    if (walkable(c) && !c.door && !c.water && c.stairs === undefined && !c.hazard && !c.secret) entries.push(idx);
  }
  if (!entries.length || !Number.isFinite(maxCeil)) return null;
  return { floor: { ...f0, cells: capped, things }, entries, walk, sum, maxCeil, name: '' };
}

function mostCommon(list: readonly string[]): string | undefined {
  const m = new Map<string, number>();
  for (const s of list) m.set(s, (m.get(s) ?? 0) + 1);
  let best: string | undefined;
  let n = 0;
  for (const [k, v] of m)
    if (v > n) {
      best = k;
      n = v;
    }
  return best;
}

/** The lowest open height of each column of a map (Infinity where nothing is open). */
function lowestOpen(space: Space): Float64Array {
  const out = new Float64Array(space.width * space.height).fill(Infinity);
  for (let c = 0; c < out.length; c++) if (space.count[c]) out[c] = space.bottom[space.first[c]];
  return out;
}

/** How many stairs the opening over a stairwell runs over (past the top one): one more on a raised landing. */
const openingOf = (h0: number) => (h0 > 0 ? 4 : 3);

interface Spot {
  /** The top stair's first lane (where the stairs land, under the floor above). */
  at: CellPos;
  /** The way the stairs climb (towards where they land), and across their two lanes. */
  d: readonly [number, number];
  p: readonly [number, number];
  /** The floor height there (0 to 2: the stairs climb to the floor above's level, then up to it). */
  h0: number;
  score: number;
}

/** Places on floor `top` a stairwell can come up in: level open floor with room round it, away from the way's markers. */
function spots(level: Level, top: number, rng: Rng): Spot[] {
  const f = level.floors[top];
  const W = f.width;
  const H = f.height;
  const cell = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? f.cells[y * W + x] : null);
  const thingAt = new Set<number>();
  const marks: CellPos[] = [];
  for (const t of f.things) {
    thingAt.add(Math.floor(t.y) * W + Math.floor(t.x));
    if (START_TYPES.test(t.type)) marks.push({ x: Math.floor(t.x), y: Math.floor(t.y) });
  }
  const near = new Uint8Array(W * H);
  const mark = (x: number, y: number, r: number) => {
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) if (xx >= 0 && yy >= 0 && xx < W && yy < H) near[yy * W + xx] = 1;
  };
  for (const m of marks) mark(m.x, m.y, 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = f.cells[y * W + x];
      if (c.kind === 'floor' && (c.door || c.stairs !== undefined || c.lift || c.floor === OPEN)) mark(x, y, c.door ? 1 : 2);
    }
  const level0 = (c: Cell | null) =>
    !!c && c.kind === 'floor' && !c.door && !c.window && !c.lift && !c.water && c.stairs === undefined && !c.hazard && !c.secret && c.floor !== OPEN;
  const out: Spot[] = [];
  for (const d of N4) {
    const p: readonly [number, number] = d[0] !== 0 ? [0, 1] : [1, 0];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const at = (k: number, lane: number) => ({ x: x - k * d[0] + lane * p[0], y: y - k * d[1] + lane * p[1] });
        const here = cell(x, y);
        if (!level0(here) || here!.floorHeight < 0 || here!.floorHeight > 2) continue;
        const h0 = here!.floorHeight;
        let ok = true;
        let walls = 0;
        // Where the stairs land (k 0), the top stairs under the opening (k 1 to 3) and the way off them (k -1): level
        // floor, and a step at most off the landing.
        const L = openingOf(h0);
        for (let k = -1; k <= L && ok; k++)
          for (let lane = 0; lane <= 1 && ok; lane++) {
            const q = at(k, lane);
            const c = cell(q.x, q.y);
            if (!level0(c) || (k >= 0 ? c!.floorHeight !== h0 : Math.abs(c!.floorHeight - h0) > 2)) ok = false;
            else if (near[q.y * W + q.x]) ok = false;
          }
        if (!ok) continue;
        // Walls round the opening (its sides and its far end): wall already, or open floor that can be walled.
        const rails: CellPos[] = [];
        for (let k = 1; k <= L; k++) rails.push(at(k, -1), at(k, 2));
        rails.push(at(L + 1, -1), at(L + 1, 0), at(L + 1, 1), at(L + 1, 2));
        for (const q of rails) {
          const c = cell(q.x, q.y);
          if (!c) {
            ok = false;
            break;
          }
          if (c.kind === 'wall') walls++;
          else if (
            c.kind !== 'floor' ||
            c.door ||
            c.window ||
            c.lift ||
            c.stairs !== undefined ||
            c.floor === OPEN ||
            c.floorHeight < h0 ||
            near[q.y * W + q.x]
          ) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        // Nothing standing on it, round it or just off it.
        for (let k = -1; k <= L + 1 && ok; k++)
          for (let lane = -1; lane <= 2 && ok; lane++) {
            const q = at(k, lane);
            if (q.x >= 0 && q.y >= 0 && q.x < W && q.y < H && thingAt.has(q.y * W + q.x)) ok = false;
          }
        if (!ok) continue;
        out.push({ at: { x, y }, d, p, h0, score: walls + (h0 === 0 ? 1 : 0) + rng.next() * 2 });
      }
  }
  out.sort((a, b) => b.score - a.score);
  if (!out.length) {
    let f0 = 0;
    let fl = 0;
    let nr = 0;
    for (let k = 0; k < W * H; k++) {
      const c = f.cells[k];
      if (c.kind === 'floor') fl++;
      if (level0(c) && c.floorHeight === 0) f0++;
      if (level0(c) && c.floorHeight === 0 && !near[k]) nr++;
    }
    why(`spots: floor ${fl} level0@0 ${f0} notnear ${nr} things ${f.things.length}`);
  }
  return out.slice(0, SPOTS * 3);
}

/**
 * Whether the stairwell at `spot` (the opening and the walls round it) would cut part of the floor off from the rest,
 * on the plan (heights aside: the game's space checks those once it is built).
 */
function cutsOff(f: Floor, spot: Spot): boolean {
  const W = f.width;
  const H = f.height;
  const [dx, dy] = spot.d;
  const [px, py] = spot.p;
  const at = (k: number, lane: number) => (spot.at.y - k * dy + lane * py) * W + spot.at.x - k * dx + lane * px;
  const gone = new Set<number>();
  for (let k = 1; k <= openingOf(spot.h0) + 1; k++) for (let lane = -1; lane <= 2; lane++) gone.add(at(k, lane));
  const from = at(-1, 0);
  const fill = (skip: ReadonlySet<number> | null) => {
    const seen = new Uint8Array(W * H);
    seen[from] = 1;
    const stack = [from];
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W;
      const y = (i - x) / W;
      for (const [ddx, ddy] of N4) {
        const nx = x + ddx;
        const ny = y + ddy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        const c = f.cells[n];
        if (seen[n] || c.kind !== 'floor' || c.window || skip?.has(n)) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    return seen;
  };
  const was = fill(null);
  const now = fill(gone);
  for (let i = 0; i < W * H; i++) if (was[i] && !now[i] && !gone.has(i)) return true;
  return false;
}

/** Lay `sub` under floor `top` and join it with stairs; null when no place works. */
function join(level: Level, top: number, sub: Sub, k: number, rng: Rng): { level: Level; cells: number } | null {
  const W = level.width;
  const H = level.height;
  const before = buildSpace(level);
  const lowest = lowestOpen(before);
  const startB = startSpan(before);
  if (startB < 0) return null;
  const reachB = reachableSpans(before, startB);
  const sw = sub.floor.width;
  const sh = sub.floor.height;
  const cands = spots(level, top, rng.fork('spots'));
  if (!cands.length) return why('no spots');
  // A few of the best places, in a shuffled order among the best (so maps differ), each with floors down there to start from.
  const pool = cands.slice(0, SPOTS * 2);
  for (let n = pool.length - 1; n > 0; n--) {
    const j = Math.floor(rng.next() * (n + 1));
    [pool[n], pool[j]] = [pool[j], pool[n]];
  }
  pool.sort((a, b) => Math.round(b.score) - Math.round(a.score));
  const share = (ox: number, oy: number) => {
    const x0 = Math.max(0, -ox);
    const y0 = Math.max(0, -oy);
    const x1 = Math.min(sw, W - ox);
    const y1 = Math.min(sh, H - oy);
    if (x1 <= x0 || y1 <= y0) return 0;
    const S = sub.sum;
    const r = sw + 1;
    return (S[y1 * r + x1] - S[y0 * r + x1] - S[y1 * r + x0] + S[y0 * r + x0]) / sub.walk;
  };
  const rise0 = sub.maxCeil;
  let tried = 0;
  for (const spot of pool) {
    if (tried >= SPOTS) break;
    if (cutsOff(level.floors[top], spot)) continue;
    tried++;
    const er = rng.fork(`e${spot.at.x},${spot.at.y},${spot.d.join('')}`);
    const picks: { e: number; score: number }[] = [];
    for (let n = 0; n < ENTRIES; n++) {
      const e = sub.entries[Math.floor(er.next() * sub.entries.length)];
      const hf = sub.floor.cells[e].floorHeight;
      const steps = Math.max(2, Math.ceil((rise0 - hf + spot.h0) / 2));
      const ex = e % sw;
      const ey = (e - ex) / sw;
      const fx = spot.at.x - steps * spot.d[0];
      const fy = spot.at.y - steps * spot.d[1];
      const ox = fx - ex;
      const oy = fy - ey;
      const sh0 = share(ox, oy);
      if (sh0 < MIN_SHARE) continue;
      // Stairs through the level's own rooms cut them up: better through its walls.
      let over = 0;
      for (let s = 0; s < steps; s++)
        for (let lane = 0; lane <= 1; lane++) {
          const sx = fx + (s + 1) * spot.d[0] + lane * spot.p[0] - ox;
          const sy = fy + (s + 1) * spot.d[1] + lane * spot.p[1] - oy;
          if (sx >= 0 && sy >= 0 && sx < sw && sy < sh && sub.floor.cells[sy * sw + sx].kind === 'floor') over++;
        }
      picks.push({ e, score: over * 3 + (1 - sh0) * 20 + er.next() });
    }
    picks.sort((a, b) => a.score - b.score);
    for (const pick of picks.slice(0, 3)) {
      const made = place(level, top, sub, spot, pick.e, lowest, before, reachB, startB, k);
      if (made) return made;
    }
  }
  return null;
}

/** The span the player starts in (the map's player start, else its first start of any kind). */
function startSpan(space: Space): number {
  const level = space.level;
  let found: { f: number; t: Thing } | null = null;
  level.floors.forEach((f, fi) => {
    for (const t of f.things) if (!found && t.type === 'player_start') found = { f: fi, t };
  });
  if (!found)
    level.floors.forEach((f, fi) => {
      for (const t of f.things) if (!found && /^start_/.test(t.type)) found = { f: fi, t };
    });
  if (!found) return -1;
  const { f, t } = found as { f: number; t: Thing };
  return cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
}

/** Spans from which the player can walk to `target` (the reverse of reachableSpans). */
function leadsTo(space: Space, target: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  if (target < 0) return seen;
  seen[target] = 1;
  const stack = [target];
  while (stack.length) {
    const t = stack.pop()!;
    const c = space.column[t];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      const s0 = space.first[nc];
      for (let s = s0; s < s0 + space.count[nc]; s++) {
        if (seen[s] || !canStepSpans(space, s, t)) continue;
        seen[s] = 1;
        stack.push(s);
      }
    }
  }
  return seen;
}

/** Lay the level with the stairs at `spot` starting from its cell `e`; checked, or null. */
function place(
  level: Level,
  top: number,
  sub: Sub,
  spot: Spot,
  e: number,
  lowest: Float64Array,
  before: Space,
  reachB: Uint8Array,
  startB: number,
  k: number,
): { level: Level; cells: number } | null {
  const W = level.width;
  const H = level.height;
  const T = level.floors[top];
  const sw = sub.floor.width;
  const sh = sub.floor.height;
  const ex = e % sw;
  const ey = (e - ex) / sw;
  const hf = sub.floor.cells[e].floorHeight;
  const [dx, dy] = spot.d;
  const [px, py] = spot.p;
  // The depth: no ceiling down there reaches anything open above it, nor the floor above's own level. The stairs
  // climb from the floor they start on (hf) to the floor above in steps of 2, so a number of stairs fixes the depth;
  // the fewest stairs whose depth keeps every ceiling under what stands over it.
  const h0 = spot.h0;
  const least = Math.max(2, Math.ceil((sub.maxCeil - hf + h0) / 2));
  let steps = -1;
  let ox = 0;
  let oy = 0;
  let elev = 0;
  const runSet = new Set<number>();
  for (let s0 = least; s0 <= least + 12 && steps < 0; s0++) {
    const fx = spot.at.x - s0 * dx;
    const fy = spot.at.y - s0 * dy;
    // Every stair inside the map (both lanes), and the floor they start from.
    if (fx < 1 || fy < 1 || fx >= W - 1 || fy >= H - 1) break;
    if (fx + px >= W - 1 || fy + py >= H - 1) break;
    ox = fx - ex;
    oy = fy - ey;
    const el = T.elevation + h0 - hf - 2 * s0;
    if (el < MIN_ELEVATION) break;
    let e0 = T.elevation - sub.floor.cells[e].ceilingHeight;
    for (let sy = 0; sy < sh && el <= e0; sy++)
      for (let sx = 0; sx < sw; sx++) {
        const c = sub.floor.cells[sy * sw + sx];
        if (c.kind !== 'floor') continue;
        const x = sx + ox;
        const y = sy + oy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        e0 = Math.min(e0, Math.min(T.elevation, lowest[y * W + x]) - c.ceilingHeight);
      }
    if (el > e0) continue;
    steps = s0;
    elev = el;
  }
  if (steps < 0) return why('place:2');
  const rise = T.elevation - elev;
  const fx = spot.at.x - steps * dx;
  const fy = spot.at.y - steps * dy;
  for (let s = 0; s < steps; s++) for (let lane = 0; lane <= 1; lane++) runSet.add((fy + (s + 1) * dy + lane * py) * W + fx + (s + 1) * dx + lane * px);
  const a = { x: fx + dx, y: fy + dy };

  // 1. The level, laid out under the map.
  const cells: Cell[] = new Array(W * H).fill(EMPTY_CELL);
  for (let sy = 0; sy < sh; sy++)
    for (let sx = 0; sx < sw; sx++) {
      const x = sx + ox;
      const y = sy + oy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      cells[y * W + x] = sub.floor.cells[sy * sw + sx];
    }
  // Cut off at the map's edge: open floor there is walled.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = cells[y * W + x];
      if (c.kind !== 'floor') continue;
      if (x !== 0 && y !== 0 && x !== W - 1 && y !== H - 1) continue;
      // (A wall keeps nothing only a floor can have: a hazard or stairs left on it was dropped on load, so the map saved
      // was not the map made. SUP-13: a secret or window flag too, as normalize keeps them on floor only.)
      const { water: _w, lift: _l, hazard: _h, stairs: _s, secret: _sc, window: _wn, ...rest } = c;
      cells[y * W + x] = { ...rest, kind: 'wall', door: null } as Cell;
    }
  const entry = cells[fy * W + fx];
  if (entry.kind !== 'floor') return why('place:6');
  const solid = (c: Cell): Cell =>
    ({ ...EMPTY_CELL, kind: 'wall', wall: c.kind === 'empty' ? entry.wall : c.wall, floor: c.floor, ceiling: c.ceiling, light: c.light }) as Cell;
  // Under an opening in the floor above (a pit, a hole): solid, so nothing up there falls into the level.
  for (let idx = 0; idx < W * H; idx++) {
    const u = T.cells[idx];
    if (u.kind === 'floor' && u.floor === OPEN && cells[idx].kind === 'floor') cells[idx] = solid(cells[idx]);
  }
  // Where the stairs go, and just past their top (under the floor above's landing): solid, for the stairs to be built in.
  for (const idx of runSet) cells[idx] = solid(cells[idx]);
  for (let lane = 0; lane <= 1; lane++) {
    const idx = (spot.at.y + dy + lane * py) * W + spot.at.x + dx + lane * px;
    cells[idx] = solid(cells[idx]);
  }
  // Its things, moved with it and with ids of their own (and what refers to them).
  const used = new Set<string>();
  for (const f of level.floors) {
    used.add(f.id);
    for (const t of f.things) used.add(t.id);
  }
  const seed = `${level.id}|ug|${k}`;
  let n = 0;
  const makeId = (prefix: string) => {
    let id = '';
    do {
      const h = hashString(`${seed}#${n++}`).toString(36).padStart(7, '0');
      const g = hashString(`${seed}@${n}`).toString(36).padStart(3, '0');
      id = `${prefix}_${(h + g).slice(0, 10)}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };
  const remap = new Map<string, string>();
  for (const t of sub.floor.things) remap.set(t.id, makeId('thg'));
  const things: Thing[] = [];
  for (const t of sub.floor.things) {
    const x = t.x + ox;
    const y = t.y + oy;
    if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
    const props: Thing['props'] = {};
    for (const [key, v] of Object.entries(t.props)) props[key] = typeof v === 'string' && remap.has(v) ? remap.get(v)! : v;
    things.push({
      ...t,
      id: remap.get(t.id)!,
      x,
      y,
      props,
      ...(t.links ? { links: t.links.map((q) => ({ x: q.x + ox, y: q.y + oy })).filter((q) => q.x >= 0 && q.y >= 0 && q.x < W && q.y < H) } : {}),
    });
  }
  // Nothing stands where the stairs go, nor in what was made solid.
  const kept = things.filter((t) => !runSet.has(Math.floor(t.y) * W + Math.floor(t.x)) && cells[Math.floor(t.y) * W + Math.floor(t.x)].kind === 'floor');
  const floorB: Floor = { id: makeId('flr'), name: sub.name, elevation: elev, width: W, height: H, cells, things: kept };

  // 2. The stairs, from the level up into the floor above (the editor's own stairs: the opening cut over the top ones).
  const withB: Level = { ...level, floors: [...level.floors.slice(0, top), floorB, ...level.floors.slice(top)] };
  const kit = entry;
  const b = { x: a.x + dx * Math.max(1, steps - 1), y: a.y + dy * Math.max(1, steps - 1) };
  let built: { level: Level; plan: { cells: { x: number; y: number }[]; endHeight: number } };
  try {
    built = buildStairs(withB, top, a, b, {
      width: 2,
      stepHeight: 2,
      direction: 'up',
      floor: OPEN,
      ceiling: kit.ceiling === SKY ? DEFAULT_TEXTURES.ceiling : kit.ceiling,
      wall: kit.wall,
      step: kit.wall,
      light: kit.light,
      // Up to the floor above's level and on up to the landing's floor (0 to 2 over it), the opening cut over them.
      meet: true,
      upTo: rise + h0,
    });
  } catch {
    return why('place:7');
  }
  if (built.plan.cells.length !== steps * 2 || built.plan.endHeight !== rise + h0 || !(built.plan as { above?: boolean }).above) return why('place:8');
  let next = built.level;
  const stairCells = new Set(built.plan.cells.map((c) => c.y * W + c.x));
  // 3. The floor above: the opening walled round (its sides and far end), open where the stairs land.
  const above = next.floors[top + 1];
  const wallTex = nearestWall(above, spot.at.x, spot.at.y) ?? T.cells[spot.at.y * W + spot.at.x].wall;
  const railAt: number[] = [];
  const at = (kk: number, lane: number) => (spot.at.y - kk * dy + lane * py) * W + spot.at.x - kk * dx + lane * px;
  const L = openingOf(h0);
  for (let kk = 1; kk <= L; kk++) railAt.push(at(kk, -1), at(kk, 2));
  railAt.push(at(L + 1, -1), at(L + 1, 0), at(L + 1, 1), at(L + 1, 2));
  const opened = new Set<number>();
  for (let idx = 0; idx < W * H; idx++) if (above.cells[idx] !== T.cells[idx]) opened.add(idx);
  // The opening is just over the top stairs (no hole anywhere else in the floor above).
  const hole = new Set<number>();
  for (let kk = 1; kk <= 3; kk++) hole.add(at(kk, 0)).add(at(kk, 1));
  for (const idx of opened) if (!hole.has(idx)) return why('place:hole');
  const upCells = above.cells.slice();
  // Landing on a raised floor (h0 over the floor above's level): one more stair under the opening, for the headroom
  // from the stair under its far end.
  for (let kk = 4; kk <= L; kk++)
    for (let lane = 0; lane <= 1; lane++) {
      const idx = at(kk, lane);
      const { water: _w, lift: _l, ...c } = upCells[idx];
      upCells[idx] = { ...c, floor: OPEN } as Cell;
      opened.add(idx);
    }
  for (const idx of railAt) {
    if (opened.has(idx)) continue;
    const c = upCells[idx];
    if (c.kind === 'floor') upCells[idx] = { ...EMPTY_CELL, kind: 'wall', wall: wallTex, floor: c.floor, ceiling: c.ceiling, light: c.light } as Cell;
  }
  next = { ...next, floors: next.floors.map((f, fi) => (fi === top + 1 ? { ...f, cells: upCells } : f)) };
  const well = new Set<number>([...opened, ...railAt, at(0, 0), at(0, 1)]);
  // A wall down there under something open above that dips below the floor above's level would cut it off: left empty.
  next = clearUnder(next, top, lowest, stairCells);

  // 4. Checked with the game's own space; what down there is not reached, or does not lead back, is walled up.
  let space = buildSpace(next);
  let checked = check(next, top, space, before, reachB, startB, well);
  if (!checked) return why('place:9');
  if (checked.prune.length) {
    const pruneSet = new Set(checked.prune);
    const fB = next.floors[top];
    const keepFloor = (idx: number) => fB.cells[idx].kind === 'floor' && !pruneSet.has(idx);
    const cellsB = fB.cells.map((c, idx) => {
      if (!pruneSet.has(idx)) return c;
      const x = idx % W;
      const y = (idx - x) / W;
      let beside = false;
      for (let yy = y - 1; yy <= y + 1 && !beside; yy++)
        for (let xx = x - 1; xx <= x + 1 && !beside; xx++) if (xx >= 0 && yy >= 0 && xx < W && yy < H && keepFloor(yy * W + xx)) beside = true;
      return beside ? ({ ...EMPTY_CELL, kind: 'wall', wall: c.wall, floor: c.floor, ceiling: c.ceiling, light: c.light } as Cell) : EMPTY_CELL;
    });
    const kept0 = fB.things.filter((t) => !pruneSet.has(Math.floor(t.y) * W + Math.floor(t.x)));
    // A teleporter whose destination was walled up goes too.
    const ids = new Set(kept0.map((t) => t.id));
    const thingsB = kept0.filter((t) => t.type !== 'teleporter' || typeof t.props.to !== 'string' || ids.has(t.props.to));
    next = { ...next, floors: next.floors.map((f, fi) => (fi === top ? { ...f, cells: cellsB, things: thingsB } : f)) };
    next = clearUnder(next, top, lowest, stairCells);
    space = buildSpace(next);
    checked = check(next, top, space, before, reachB, startB, well);
    if (!checked || checked.prune.length) return why('place:10');
  }
  // Enough of it, with fights and supplies.
  const fB = next.floors[top];
  const walkable = checked.walk;
  if (walkable < sub.walk * MIN_SHARE) return why(`place:11 ${Math.round((walkable / sub.walk) * 10)}`);
  const enemies = fB.things.filter((t) => t.type.startsWith('enemy_')).length;
  const supplies = fB.things.filter((t) => /^(ammo_|pickup_|weapon_)/.test(t.type)).length;
  if (enemies < 2 || supplies < 1) return why('place:12');
  return { level: next, cells: walkable };
}

/** The wall texture nearest to (x, y) on a floor (for the walls round a stairwell's opening). */
function nearestWall(f: Floor, x: number, y: number): string | undefined {
  for (let r = 1; r <= 6; r++)
    for (let yy = y - r; yy <= y + r; yy++)
      for (let xx = x - r; xx <= x + r; xx++) {
        if (xx < 0 || yy < 0 || xx >= f.width || yy >= f.height) continue;
        const c = f.cells[yy * f.width + xx];
        if (c.kind === 'wall') return c.wall;
      }
  return undefined;
}

/**
 * The level's walls under columns whose open space dips below the floor above's own level (a sunken floor, a pool)
 * become empty: a wall cell is solid up to the next floor's level and would cut that space off. Stairs stay.
 */
function clearUnder(level: Level, top: number, lowest: Float64Array, keep: ReadonlySet<number>): Level {
  const f = level.floors[top];
  const band = level.floors[top + 1].elevation;
  let changed = false;
  const cells = f.cells.map((c, idx) => {
    if (c.kind !== 'wall' || keep.has(idx) || !(lowest[idx] < band)) return c;
    changed = true;
    return EMPTY_CELL;
  });
  return changed ? { ...level, floors: level.floors.map((x, fi) => (fi === top ? { ...x, cells } : x)) } : level;
}

/**
 * The checks for a level laid under floor `top + 1` (the floors from `top + 1` up were `top` up before): null when the
 * floors above lost anything, or the level opens into them anywhere but the stairwell; else the level's walkable cells
 * that are not reached from the start or do not lead back to it (to wall up), and how many are.
 */
function check(
  level: Level,
  top: number,
  space: Space,
  before: Space,
  reachB: Uint8Array,
  startB: number,
  well: ReadonlySet<number>,
): { prune: number[]; walk: number } | null {
  const W = level.width;
  const H = level.height;
  const nB = before.level.floors.length;
  // The player's start, on the floor it was on (one up the list now when it was at or above `top`).
  const startT = before.column[startB];
  let startFloor = -1;
  before.level.floors.forEach((f, fi) => {
    if (startFloor < 0 && f.things.some((t) => (t.type === 'player_start' || /^start_/.test(t.type)) && Math.floor(t.y) * W + Math.floor(t.x) === startT))
      startFloor = fi;
  });
  if (startFloor < 0) return why('place:13');
  const sx = startT % W;
  const sy = (startT - sx) / W;
  const startA = cellSpan(space, startFloor >= top ? startFloor + 1 : startFloor, sx, sy);
  if (startA < 0) return why('place:14');
  const reach = reachableSpans(space, startA);
  const back = leadsTo(space, startA);
  // The floors that were there: everything reached still is, at the same height (the stairwell apart).
  for (let f = 0; f < nB; f++) {
    const fa = f >= top ? f + 1 : f;
    const fl = before.level.floors[f];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        if (fl.cells[idx].kind !== 'floor' || (f === top && well.has(idx))) continue;
        const sb = cellSpan(before, f, x, y);
        if (sb < 0 || !reachB[sb]) continue;
        const sa = cellSpan(space, fa, x, y);
        if (sa < 0 || !reach[sa] || Math.abs(space.bottom[sa] - before.bottom[sb]) > 1e-6) {
          const tc = fl.cells[idx];
          const bc = level.floors[top].cells[idx];
          return why(
            `place:15 f${f} T(${tc.kind},${tc.floor === OPEN ? 'OPEN' : ''},fh${tc.floorHeight},ch${tc.ceilingHeight},w${!!tc.water},l${!!tc.lift},s${tc.stairs}) B(${bc.kind},fh${bc.floorHeight},ch${bc.ceilingHeight}) sa${sa} r${sa >= 0 ? reach[sa] : '-'} bot${sa >= 0 ? space.bottom[sa] : '-'}/${before.bottom[sb]} el${level.floors[top].elevation}`,
          );
        }
      }
  }
  // The level opens into the floors above only up its stairwell.
  const band = level.floors[top + 1].elevation;
  for (let c = 0; c < W * H; c++) {
    if (well.has(c)) continue;
    const s0 = space.first[c];
    for (let s = s0; s < s0 + space.count[c]; s++) {
      if (space.flags[s] & SPAN_ROOF) continue;
      if (space.floorOf[s] === top && space.top[s] > band + 1e-6) return why('place:16');
    }
  }
  // Nothing new is reached above (no way out over the level where nothing was built), the stairwell apart.
  for (let s = 0; s < space.spanCount; s++) {
    if (!reach[s] || (space.floorOf[s] === top && !(space.flags[s] & SPAN_ROOF))) continue;
    const c = space.column[s];
    if (well.has(c)) continue;
    let was = false;
    for (let sb = before.first[c]; sb < before.first[c] + before.count[c] && !was; sb++)
      if (reachB[sb] && Math.abs(before.bottom[sb] - space.bottom[s]) < 1e-6) was = true;
    if (!was) return why('place:17');
  }
  // The level itself: reached and leading back, or walled up.
  const f = level.floors[top];
  const prune: number[] = [];
  let walk = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const c = f.cells[idx];
      if (c.kind !== 'floor') continue;
      const s = cellSpan(space, top, x, y);
      if (c.window) {
        if (s < 0 || !reach[s]) continue;
      }
      if (s < 0 || !reach[s] || !back[s]) {
        if (!c.window) prune.push(idx);
        continue;
      }
      if (!c.window) walk++;
    }
  return { prune, walk };
}
