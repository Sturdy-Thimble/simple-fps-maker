/**
 * ENV (owner, 2026-12-13, sections 5, 7 and 8): water, harmful liquids and pits on generated maps.
 *
 * Runs once the walls are built and before anything is placed (populate places its things round what is made here),
 * only when the map asks for liquids or pits (absent: never called, the map as before). Its own random stream.
 *
 * What it makes, area by area, chosen by the place, the theme and the mode:
 * - Water of three depths: shallow (2 steps: wade straight in and out), waist-deep (4: still wading) and deep (10: swim,
 *   with breath). Pools whose edges shelve from shallow to deep, flooded rooms and corridors (shallow, so the way on
 *   stays walkable), underground pools in caves, reservoirs and ponds in big yards, drainage channels.
 * - Harmful liquids that really hurt (Cell.hazard and its texture): lava, acid and slime pools and channels a step below
 *   the floor, and toxic waste (green water that burns, the acid hazard). Lava glows and flickers like fire.
 * - Pits: stepped pits (rings stepping down two at a time, so never a trap), dry or with water or a hazard on the bottom
 *   ring only; trenches across rooms with stepped sides.
 * - The walking lanes through a room stay at the floor's height: across a channel, a trench or a pit they are the bridge.
 *
 * Never on a doorway, stairs, a lift, a window, a secret, a thing, the start or the exit area, or beside stairs, lifts
 * and doors. Every body is checked with the game's own space: every cell that was reachable (and led back) still is,
 * without crossing deep water or a hazard (so enemies that do not swim still get everywhere), and every liquid or pit cell
 * can be left again. A body that fails is left out.
 *
 * Mode rules: horde keeps its gates (they are lanes) and its middle free of hazards and deep water; deathmatch gets a
 * few small bodies, none in a start area; team maps make bodies on the kept half and the same on the mirrored half.
 */
import type { Rng } from '../../music/rng';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import { HAZARDS } from '../powers';
import { OPEN, type Cell, type Floor, type HazardKind, type Level, type WaterColor } from '../types';
import type { Built } from './geometry';
import type { Area, Plan } from './plan';
import type { StoreyPart } from './storeys';
import type { GenMode, SizeId } from './rules';
import type { SettingId, ThemeProfile } from './themes';
import type { PlaceKind } from './places';
import type { EnvReport, LiquidKind } from './envgen';

export interface LiquidsInput {
  built: Built;
  plan: Plan;
  mode: GenMode;
  theme: ThemeProfile;
  place: PlaceKind | null;
  setting: SettingId;
  size: SizeId;
  /** How much liquid (absent: none). */
  liquids?: 'some' | 'lots';
  /** Liquids the creator named (a description's "lava", "flooded"); absent: the theme's and the place's own. */
  kinds?: LiquidKind[];
  /** How many pits, trenches and shafts (absent: none). */
  pits?: 'some' | 'lots';
  /** Deathmatch, team and horde: the players it is made for (absent: as the size suits). */
  players?: number;
  rng: Rng;
}

export interface LiquidsResult {
  built: Built;
  report: Pick<EnvReport, 'liquids' | 'pits' | 'bridges' | 'notes'>;
}

/** Water depths (height steps; a wall is 8). Shallow and waist-deep are waded (WADE_DEPTH 4), deep is swum. */
export const SHALLOW = 2;
export const WAIST = 4;
export const DEEP = 10;
/** A harmful pool lies this far below the floor round it (it reads as a pool; its bridge stands proud of it). */
const HAZARD_DROP = 1;
/** A pit's rings step down this much each (MAX_STEP_UP: one can always climb back out). */
const PIT_STEP = 2;

/** Bodies of liquid by size (deathmatch: fewer and smaller), and how many pits. */
const BODIES: Record<string, number> = { small: 2, medium: 3, large: 5, huge: 7, massive: 9 };
const PITS: Record<string, number> = { small: 1, medium: 2, large: 3, huge: 4, massive: 5 };

/** Places that call for water (flooding, drains, pools). */
const WET = new Set([
  'water_treatment',
  'river_delta',
  'swamp',
  'river_valley',
  'naval_yard',
  'harbour_town',
  'subway_station',
  'dungeon',
  'catacombs',
  'mine',
  'mining_outpost',
  'shelter_vault',
  'fallout_zone',
  'tomb',
  'buried_city',
  'jungle_valley',
  'nesting_grounds',
  'ship',
  'excavation',
  'terraform_plant',
  'quarantine_zone',
  'collapsed_city',
  'parking_garage',
  'command_bunker',
  'necropolis',
  'temple_complex',
  'cave_tribe',
  'mountain_hold',
  'asylum',
  'dark_hospital',
  'research_station',
  'arctic',
  'canyon_lands',
  'power_plant',
  'refinery',
  'chemical_plant',
]);
/** Places with lava. */
const LAVA = new Set([
  'volcanic_valley',
  'hell_foundry',
  'demon_fortress',
  'infernal_temple',
  'foundry',
  'mountain_hold',
  'otherworld_arena',
  'corrupted_base',
  'dungeon',
  'citadel',
  'cave_tribe',
]);
/** Places with acid and toxic waste. */
const ACID = new Set([
  'chemical_plant',
  'refinery',
  'power_plant',
  'factory',
  'lab',
  'research_site',
  'research_station',
  'research_colony',
  'terraform_plant',
  'fallout_zone',
  'scrap_fortress',
  'ai_core',
  'quarantine_zone',
  'mining_outpost',
  'alien_world',
  'corrupted_base',
  'water_treatment',
  'shelter_vault',
  'wasteland_outpost',
  'weapons_depot',
  'construction_site',
  'rail_yard',
  'warehouse_district',
  'starship',
  'space_station',
]);
/** Places with slime. */
const SLIME = new Set([
  'catacombs',
  'dungeon',
  'asylum',
  'dark_hospital',
  'swamp',
  'alien_world',
  'water_treatment',
  'subway_station',
  'fallen_abbey',
  'necropolis',
  'tomb',
  'excavation',
  'quarantine_zone',
]);
/** Ordinary buildings and streets: water only, unless the creator names a hazard. */
const CLEAN = new Set([
  'office_tower',
  'hotel',
  'apartment_block',
  'city_hospital',
  'hospital',
  'school',
  'government_building',
  'downtown',
  'mall',
  'suburb',
  'airport',
  'train_station',
  'haunted_house',
  'monastery',
  'cathedral',
  'palace',
  'village',
  'ranch',
  'frontier_town',
  'hunting_lodge',
  'ranger_station',
  'forest_trail',
  'rooftops',
  'prison',
  'settlement',
  'farmstead',
  'transit_hub',
  'walled_town',
  'harbour_town',
  'ghost_town',
  'rail_station',
  'mining_town',
  'fort',
  'mountain_pass',
  'river_valley',
  'arctic',
  'arctic_station',
  'military_prison',
  'training_camp',
  'border_post',
]);

const HAZARD_TEX: Record<HazardKind, string> = Object.fromEntries(HAZARDS.map((h) => [h.id, h.texture])) as Record<HazardKind, string>;

type BodyKind = 'pool' | 'hazard' | 'flood' | 'channel' | 'pit' | 'trench' | 'hole';
interface Body {
  kind: BodyKind;
  /** The floor of the stack it is on (0: the ground; a collapsed floor is on a floor above). Absent: the ground. */
  floor?: number;
  /** What it is reported as: a liquid kind, or null for a dry pit. */
  liquid: LiquidKind | null;
  pit: boolean;
  /** Cell index → its new cell. */
  edits: Map<number, Cell>;
  /** Cells left standing across it (the lanes): bridges. */
  bridges: number;
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const N8: readonly [number, number][] = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** The liquids a map may use: those named, else the place's and the theme's. */
export function liquidPalette(
  theme: ThemeProfile,
  place: PlaceKind | null,
  kinds: readonly LiquidKind[] | undefined,
  amount: 'some' | 'lots' | undefined,
  setting: SettingId,
): LiquidKind[] {
  if (kinds?.length) return [...kinds];
  const out: LiquidKind[] = ['water'];
  const id = place?.id ?? '';
  const wet = WET.has(id) || setting === 'caves' || setting === 'wilderness';
  if (wet || amount === 'lots' || setting === 'mixed') out.push('deep');
  if (CLEAN.has(id)) return out;
  // A place known for its hazards gets those (a foundry's lava, a chemical plant's acid); any other place the theme's.
  const named = [LAVA.has(id) && 'lava', ACID.has(id) && 'acid', SLIME.has(id) && 'slime'].filter((h): h is HazardKind => !!h);
  const hz: HazardKind[] = named.length ? named : [...theme.hazards];
  for (const h of hz) out.push(h);
  if (hz.includes('acid') && (ACID.has(id) || ['industrial', 'postapoc', 'scifi', 'zombie', 'military'].includes(theme.id))) out.push('toxic');
  return out;
}

export function liquidsPass(i: LiquidsInput): LiquidsResult {
  const { built, plan, rng } = i;
  const ground = built.floor;
  const W = ground.width;
  const H = ground.height;
  const notes: string[] = [];
  const versus = i.mode === 'deathmatch' || i.mode === 'team';
  const horde = i.mode === 'horde';
  const mirrored = plan.mirrored;
  const half = Math.floor(W / 2);
  const palette = liquidPalette(i.theme, i.place, i.kinds, i.liquids, i.setting);
  const waterColor = (a: Area | null): WaterColor => {
    const look = a ? built.zoneLooks[built.lookOf[a.id]] : null;
    const colors = look?.kit.theme.water.length ? look.kit.theme.water : i.theme.water.length ? i.theme.water : (['clear'] as WaterColor[]);
    return colors[0] === 'blood' && colors.length > 1 && !i.kinds?.length ? colors[1] : colors[0];
  };

  // Cells nothing may touch: doors, windows, lifts, stairs, secrets, things, and the cells beside stairs, lifts and doors.
  const thingAt = new Set(ground.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
  const fixed = new Uint8Array(W * H);
  const near = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) {
    const c = ground.cells[k];
    if (c.kind !== 'floor') continue;
    if (c.door || c.window || c.lift || c.stairs !== undefined || c.secret || c.water || (c.hazard && c.hazard !== 'none') || thingAt.has(k)) fixed[k] = 1;
    if (c.door || c.lift || c.stairs !== undefined || c.window) {
      const x = k % W;
      const y = (k - x) / W;
      for (const [dx, dy] of N8) if (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H) near[(y + dy) * W + x + dx] = 1;
    }
  }
  // A storey's stairs foot and flight on the ground (and on any floor: flights are listed on the floor below the part).
  for (const p of built.storeys ?? []) if (p.floor === 1) for (const c of p.flight ?? []) near[c] = 1;

  /** Can cell k of area a take a liquid or a pit? `lane`: lanes too (shallow flooding only). */
  const free = (k: number, a: Area | null, lane = false) => {
    const c = ground.cells[k];
    if (!c || c.kind !== 'floor' || fixed[k] || near[k]) return false;
    if (a && c.floorHeight !== a.floorHeight) return false;
    if (!lane && built.lane[k]) return false;
    if (a && built.owner[k] !== a.id) return false;
    if (mirrored && k % W >= half - 1) return false;
    return true;
  };
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;

  // The areas that can hold a body.
  const roleOk = (a: Area) => a.role !== 'start' && a.role !== 'exit' && !(versus && a.role === 'base');
  const kept = (a: Area) => !mirrored || a.rect.x + a.rect.w <= half - 1;
  const areas = plan.areas.filter((a) => roleOk(a) && kept(a));
  const cellsOf = new Map<number, number[]>();
  for (let k = 0; k < W * H; k++) {
    const o = built.owner[k];
    if (o < 0) continue;
    let list = cellsOf.get(o);
    if (!list) cellsOf.set(o, (list = []));
    list.push(k);
  }

  const bodies: Body[] = [];
  const taken = new Uint8Array(W * H);
  /** A cell is taken by a body or lies beside one (bodies keep a dry cell between them). */
  const clash = (k: number) => {
    const x = k % W;
    const y = (k - x) / W;
    if (taken[k]) return true;
    for (const [dx, dy] of N8) if (inside(x + dx, y + dy) && taken[(y + dy) * W + x + dx]) return true;
    return false;
  };
  const claim = (b0: Body): boolean => {
    const b = settle(b0);
    if (b.edits.size < 4) return false;
    for (const k of b.edits.keys()) taken[k] = 1;
    bodies.push(b);
    return true;
  };
  /**
   * Trim a body so no step it makes is too tall to climb: a cell is kept only while every neighbour one could climb to
   * before (two steps up or less) can still be climbed to from it (two steps, or out of water: its depth). Repeated until
   * nothing changes (trimming an edge can leave an inner cell by the old floor).
   */
  function settle(b: Body): Body {
    const edits = new Map(b.edits);
    const up = (c: Cell) => (c.water && c.water.depth > 2 ? c.water.depth : 2);
    for (let changed = true; changed;) {
      changed = false;
      for (const [k, c] of edits) {
        const x = k % W;
        const y = (k - x) / W;
        const was = ground.cells[k].floorHeight;
        for (const [dx, dy] of N4) {
          if (!inside(x + dx, y + dy)) continue;
          const n = (y + dy) * W + x + dx;
          const o = ground.cells[n];
          if (o.kind !== 'floor' || o.floorHeight - was > 2) continue;
          const nh = (edits.get(n) ?? o).floorHeight;
          if (nh - c.floorHeight > up(c)) {
            edits.delete(k);
            changed = true;
            break;
          }
        }
      }
    }
    return edits.size === b.edits.size ? b : { ...b, edits };
  }

  // How many: by size and amount; deathmatch fewer; players make an arena's share grow a little.
  const lots = i.liquids === 'lots';
  const playersBoost = i.players && (versus || horde) ? Math.max(0, Math.round((i.players - 4) / 4)) : 0;
  let liquidBudget = i.liquids ? (BODIES[i.size] ?? 7) * (lots ? 2 : 1) : 0;
  let pitBudget = i.pits ? (PITS[i.size] ?? 4) * (i.pits === 'lots' ? 2 : 1) : 0;
  if (versus) {
    liquidBudget = Math.min(liquidBudget, (lots ? 4 : 2) + playersBoost);
    pitBudget = Math.min(pitBudget, (i.pits === 'lots' ? 3 : 1) + playersBoost);
  }
  if (horde) liquidBudget = Math.min(liquidBudget, (lots ? 6 : 3) + playersBoost);
  if (mirrored) {
    liquidBudget = Math.ceil(liquidBudget / 2);
    pitBudget = Math.ceil(pitBudget / 2);
  }

  const order = shuffle(rng.fork('order'), areas);
  const pickKind = (r: Rng, a: Area): LiquidKind => {
    const hub = horde && a.role === 'hub';
    const opts: [LiquidKind, number][] = [];
    for (const k of palette) {
      if (hub && k !== 'water') continue;
      if (versus && k === 'deep') continue;
      const w = k === 'water' ? 3 : k === 'deep' ? (a.kind === 'room' ? 1 : 2.5) : k === 'toxic' ? 1 : 2;
      opts.push([k, w]);
    }
    if (!opts.length) return 'water';
    const total = opts.reduce((s, [, w]) => s + w, 0);
    let x = r.range(0, total);
    for (const [k, w] of opts) if ((x -= w) <= 0) return k;
    return opts[opts.length - 1][0];
  };

  // Named kinds come first so each one asked for gets a body when the map has room.
  const signature =
    !i.kinds?.length && i.place
      ? palette.find((k) => (k === 'lava' && LAVA.has(i.place!.id)) || (k === 'acid' && ACID.has(i.place!.id)) || (k === 'slime' && SLIME.has(i.place!.id)))
      : undefined;
  const want = new Set<LiquidKind>(i.kinds?.length ? i.kinds : signature ? [signature] : []);
  const lr = rng.fork('liquids');
  let tries = 0;
  for (const a of order) {
    if (liquidBudget <= 0 || tries++ > areas.length * 2) break;
    const mine = (cellsOf.get(a.id) ?? []).filter((k) => free(k, a) && !clash(k));
    if (mine.length < 6) continue;
    const ar = lr.fork(`a${a.id}`);
    let kind: LiquidKind = want.size ? [...want][0] : pickKind(ar, a);
    if (horde && a.role === 'hub' && kind !== 'water') kind = 'water';
    const body = makeLiquid(kind, a, ar, mine);
    if (!body || !claim(body)) continue;
    want.delete(kind);
    liquidBudget--;
  }
  // Flooding: rooms of wet places (or a lot asked) get shallow water over their floor, lanes included, and the corridors between.
  if (i.liquids && !versus && palette.includes('water')) {
    const wetPlace = WET.has(i.place?.id ?? '') || i.setting === 'caves';
    const floods = lots ? (wetPlace ? 4 : 2) : wetPlace ? 2 : i.kinds?.includes('water') ? 1 : 0;
    let made = 0;
    for (const a of order) {
      if (made >= floods) break;
      if (a.kind === 'yard' || (horde && a.role === 'hub')) continue;
      const body = makeFlood(a, lr.fork(`f${a.id}`));
      if (!body || !claim(body)) continue;
      made++;
    }
  }
  const pr = rng.fork('pits');
  tries = 0;
  for (const a of shuffle(rng.fork('pit-order'), areas)) {
    if (pitBudget <= 0 || tries++ > areas.length * 2) break;
    if (horde && a.role === 'hub') continue;
    const mine = (cellsOf.get(a.id) ?? []).filter((k) => free(k, a) && !clash(k));
    if (mine.length < 10) continue;
    const ar = pr.fork(`p${a.id}`);
    const body = ar.chance(versus ? 0.2 : 0.35) ? makeTrench(a, ar) : makePit(a, ar, mine);
    if (!body || !claim(body)) continue;
    pitBudget--;
  }

  // Collapsed floors: holes in the floors above (campaign and co-op), dropping into the room below (no fall damage).
  if (i.pits && (i.mode === 'campaign' || i.mode === 'coop') && built.storeys?.length && built.upper?.length) {
    const holes = i.pits === 'lots' ? 4 : 2;
    let made = 0;
    for (const part of shuffle(rng.fork('hole-order'), built.storeys)) {
      if (made >= holes) break;
      if (part.kind !== 'upper' && part.kind !== 'wing') continue;
      const body = makeHole(part, rng.fork(`h${part.floor}-${part.area}`));
      if (!body) continue;
      bodies.push(body);
      made++;
    }
  }

  // Check, keep what is safe.
  const ok = verifyBodies(ground, built, plan, bodies, mirrored);
  const keptBodies = bodies.filter((_, k) => ok[k]);
  const dropped = bodies.length - keptBodies.length;
  if (dropped)
    notes.push(
      `${dropped} ${dropped === 1 ? 'pool or pit was' : 'pools and pits were'} left out: ${dropped === 1 ? 'it' : 'they'} would have cut off part of the map.`,
    );
  const upper0 = built.upper ?? [];
  const stack = [ground, ...upper0].map((f) => f.cells.slice());
  const changed = new Set<number>();
  const holeCells = new Set<string>();
  for (const b of keptBodies) {
    const f = b.floor ?? 0;
    changed.add(f);
    for (const [k, c] of b.edits) {
      stack[f][k] = c;
      if (mirrored) stack[f][mirrorIndex(k, W)] = c;
      if (b.kind === 'hole') holeCells.add(`${f}:${k}`);
    }
  }
  const floor: Floor = { ...ground, cells: stack[0] };
  const upper = upper0.map((u, j) => (changed.has(j + 1) ? { ...u, cells: stack[j + 1] } : u));
  // Nothing is placed over a hole: its cells leave the floor's walkable parts.
  const storeys =
    holeCells.size && built.storeys ? built.storeys.map((p) => ({ ...p, cells: p.cells.filter((c) => !holeCells.has(`${p.floor}:${c}`)) })) : built.storeys;

  // Report.
  const byKind = new Map<LiquidKind, { kind: LiquidKind; bodies: number; cells: number }>();
  let pits = 0;
  let bridges = 0;
  const twice = mirrored ? 2 : 1;
  for (const b of keptBodies) {
    if (b.pit) pits += twice;
    bridges += b.bridges * twice;
    if (!b.liquid) continue;
    const e = byKind.get(b.liquid) ?? { kind: b.liquid, bodies: 0, cells: 0 };
    e.bodies += twice;
    e.cells += [...b.edits.values()].filter((c) => c.water || (c.hazard && c.hazard !== 'none')).length * twice;
    byKind.set(b.liquid, e);
  }
  const liquids = [...byKind.values()].filter((e) => e.cells > 0);
  for (const k of i.kinds ?? []) if (!byKind.get(k)?.cells) notes.push(`${kindName(k)}: no room for it on this map.`);
  if (i.liquids && !liquids.length && !(i.kinds ?? []).length) notes.push('Liquids: no room for any on this map.');
  if (i.pits && !pits) notes.push('Pits: no room big enough for one on this map.');

  const space = built.space ? buildSpace(shell(floor, upper)) : undefined;
  return {
    built: { ...built, floor, ...(built.upper ? { upper } : {}), ...(storeys ? { storeys } : {}), ...(space ? { space } : {}) },
    report: { liquids, pits, bridges, notes },
  };

  // ------------------------------------------------------------------ the bodies

  /** A pool (water that shelves to deep, or a harmful pool a step down), or a channel across the area. */
  function makeLiquid(kind: LiquidKind, a: Area, r: Rng, mine: number[]): Body | null {
    const inner = innerOf(mine);
    const long = Math.max(inner.w, inner.h);
    if (!versus && long >= 9 && Math.min(inner.w, inner.h) >= 5 && r.chance(a.kind === 'room' ? 0.4 : 0.3)) {
      const ch = makeChannel(kind, a, r);
      if (ch) return ch;
    }
    return makePool(kind, a, r, mine);
  }

  function innerOf(mine: number[]) {
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    for (const k of mine) {
      const x = k % W;
      const y = (k - x) / W;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /** Cells of an ellipse inside the area that are free, keep a free cell round them, and touch no other body. */
  function blob(a: Area, r: Rng, mine: number[], maxR: number): number[] {
    const set = new Set(mine);
    const inner = innerOf(mine);
    if (inner.w < 4 || inner.h < 4) return [];
    for (let t = 0; t < 6; t++) {
      const rx = Math.min(maxR, r.range(1.6, Math.max(1.7, inner.w / 2 - 0.5)));
      const ry = Math.min(maxR, r.range(1.6, Math.max(1.7, inner.h / 2 - 0.5)));
      const cx = inner.x + r.range(rx + 0.5, Math.max(rx + 0.6, inner.w - rx - 0.5));
      const cy = inner.y + r.range(ry + 0.5, Math.max(ry + 0.6, inner.h - ry - 0.5));
      const out: number[] = [];
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
        for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
          if (!inside(x, y) || ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue;
          const k = y * W + x;
          if (!set.has(k)) continue;
          // A dry, free ring round it (or the area's own wall): no liquid against a doorway or another area.
          if (
            N8.some(([dx, dy]) => {
              const n = (y + dy) * W + x + dx;
              return !inside(x + dx, y + dy) || (ground.cells[n].kind === 'floor' && built.owner[n] !== a.id) || near[n] || ground.cells[n].door;
            })
          )
            continue;
          out.push(k);
        }
      if (out.length >= 6) return out;
    }
    return [];
  }

  function makePool(kind: LiquidKind, a: Area, r: Rng, mine: number[]): Body | null {
    const maxR = versus ? 2.2 : kind === 'deep' ? 6 : a.kind === 'room' ? 3.5 : 5;
    const cells = blob(a, r, mine, maxR);
    if (cells.length < 6) return null;
    const edits = new Map<number, Cell>();
    if (kind === 'lava' || kind === 'acid' || kind === 'slime') {
      for (const k of cells) edits.set(k, hazardCell(ground.cells[k], kind, HAZARD_DROP));
      return { kind: 'hazard', liquid: kind, pit: false, edits, bridges: 0 };
    }
    // Water shelves: the edge ring shallow, the next waist-deep, the middle deep (deep pools); toxic and plain water stay wadeable.
    const ring = ringDepths(cells);
    const color = kind === 'toxic' ? 'murky' : waterColor(a);
    for (const k of cells) {
      const d = ring.get(k)!;
      const depth = kind === 'deep' ? (d <= 1 ? SHALLOW : d === 2 ? WAIST : DEEP) : kind === 'toxic' ? SHALLOW : d <= 1 ? SHALLOW : WAIST;
      edits.set(k, waterCell(ground.cells[k], depth, color, kind === 'toxic' ? 'acid' : undefined));
    }
    return { kind: 'pool', liquid: kind, pit: false, edits, bridges: 0 };
  }

  /** A channel two or three cells wide across the area (a drain, a river, a lava flow), bridged where the lanes cross it. */
  function makeChannel(kind: LiquidKind, a: Area, r: Rng): Body | null {
    const mine = (cellsOf.get(a.id) ?? []).filter((k) => free(k, a, true) && !clash(k));
    const inner = innerOf(mine);
    const across = inner.w >= inner.h; // the channel runs across the long way's middle (a vertical band in a wide area)
    const span = across ? inner.w : inner.h;
    const wide = kind === 'deep' || r.chance(0.4) ? 3 : 2;
    if (span < wide + 6) return null;
    const at = (across ? inner.x : inner.y) + r.int(3, span - wide - 3);
    const set = new Set(mine);
    const edits = new Map<number, Cell>();
    let bridges = 0;
    const color = kind === 'toxic' ? 'murky' : waterColor(a);
    const lo = across ? inner.y : inner.x;
    const hi = across ? inner.y + inner.h - 1 : inner.x + inner.w - 1;
    for (let u = lo; u <= hi; u++) {
      let laneHere = false;
      for (let v = at; v < at + wide; v++) {
        const x = across ? v : u;
        const y = across ? u : v;
        const k = y * W + x;
        if (!set.has(k)) continue;
        if (built.lane[k]) {
          laneHere = true;
          continue;
        }
        const c = ground.cells[k];
        if (kind === 'lava' || kind === 'acid' || kind === 'slime') edits.set(k, hazardCell(c, kind, HAZARD_DROP));
        else {
          const mid = wide === 3 ? v === at + 1 : true;
          const depth = kind === 'deep' ? (mid ? DEEP : WAIST) : kind === 'toxic' ? SHALLOW : WAIST;
          edits.set(k, waterCell(c, depth, color, kind === 'toxic' ? 'acid' : undefined));
        }
      }
      if (laneHere) bridges++;
    }
    if (edits.size < 6) return null;
    return { kind: 'channel', liquid: kind, pit: false, edits, bridges: Math.max(1, Math.round(bridges / 2)) };
  }

  /** Shallow water over a room's whole floor, lanes included, and over the corridors that leave it. */
  function makeFlood(a: Area, r: Rng): Body | null {
    if (built.openings.some((o) => (o.door === 'key' || o.door === 'remote' || o.door === 'secret') && (o.area === a.id || linkTouches(o, a.id)))) return null;
    const color = waterColor(a);
    const edits = new Map<number, Cell>();
    for (const k of cellsOf.get(a.id) ?? []) {
      if (!free(k, a, true) || clash(k)) continue;
      const c = ground.cells[k];
      if (c.floorHeight !== a.floorHeight) continue;
      edits.set(k, waterCell(c, SHALLOW, color));
    }
    if (edits.size < 12) return null;
    // The corridors from its doorways, flooded too now and then (a flooded corridor).
    if (r.chance(0.6))
      for (const o of built.openings) {
        if (o.area !== a.id || o.door !== 'none') continue;
        for (const p of o.corridor) {
          const k = p.y * W + p.x;
          if (built.owner[k] >= 0 || !free(k, null, true) || clash(k)) continue;
          const c = ground.cells[k];
          edits.set(k, waterCell(c, SHALLOW, color));
        }
      }
    return { kind: 'flood', liquid: 'water', pit: false, edits, bridges: 0 };
  }

  /** Does a link's opening join area `id` (either end)? */
  function linkTouches(o: { link: number }, id: number): boolean {
    const l = plan.links[o.link];
    return !!l && (l.a === id || l.b === id);
  }

  /** A stepped pit: rings stepping down two at a time to its bottom, dry or with water or a hazard on the bottom ring. */
  function makePit(a: Area, r: Rng, mine: number[]): Body | null {
    const cells = blob(a, r, mine, versus ? 2.5 : 4.5);
    if (cells.length < 6) return null;
    const ring = ringDepths(cells);
    const deepest = Math.max(...ring.values());
    if (deepest < 1) return null;
    const rings = Math.min(deepest, versus ? 2 : 4);
    const fill: LiquidKind | null = (() => {
      const wet = palette.filter((k) => k !== 'deep');
      const x = r.next();
      if (x < 0.4 || !wet.length || (horde && a.role === 'hub')) return null;
      return r.pick(wet);
    })();
    const edits = new Map<number, Cell>();
    const color = fill === 'toxic' ? 'murky' : waterColor(a);
    for (const k of cells) {
      const d = Math.min(rings, ring.get(k)!);
      const c = ground.cells[k];
      const drop = d * PIT_STEP;
      const floorHeight = c.floorHeight - drop;
      if (fill === 'water' || fill === 'toxic')
        edits.set(k, { ...c, floorHeight, water: { depth: drop, color, ...(fill === 'toxic' ? { hazard: 'acid' as HazardKind } : {}) } });
      else if (fill && d === rings) edits.set(k, hazardCell({ ...c, floorHeight }, fill, 0));
      else edits.set(k, { ...c, floorHeight });
    }
    const liquid: LiquidKind | null = fill === 'water' && rings * PIT_STEP > WAIST ? 'deep' : fill;
    return { kind: 'pit', liquid, pit: true, edits, bridges: 0 };
  }

  /** A trench across the area with stepped sides (outer cells 2 down, the middle 4), bridged where a lane crosses it. */
  function makeTrench(a: Area, r: Rng): Body | null {
    const mine = (cellsOf.get(a.id) ?? []).filter((k) => free(k, a, true) && !clash(k));
    const inner = innerOf(mine);
    const across = inner.w >= inner.h;
    const span = across ? inner.w : inner.h;
    if (span < 10 || Math.min(inner.w, inner.h) < 5) return null;
    const at = (across ? inner.x : inner.y) + r.int(3, span - 6);
    const set = new Set(mine);
    const edits = new Map<number, Cell>();
    let bridges = 0;
    const bottom: LiquidKind | null = r.chance(0.5) ? r.pick(palette.filter((k) => k !== 'deep')) : null;
    const color = bottom === 'toxic' ? 'murky' : waterColor(a);
    const lo = across ? inner.y : inner.x;
    const hi = across ? inner.y + inner.h - 1 : inner.x + inner.w - 1;
    for (let u = lo; u <= hi; u++) {
      let laneHere = false;
      for (let v = at; v < at + 3; v++) {
        const x = across ? v : u;
        const y = across ? u : v;
        const k = y * W + x;
        if (!set.has(k)) continue;
        if (built.lane[k]) {
          laneHere = true;
          continue;
        }
        const c = ground.cells[k];
        const mid = v === at + 1;
        const drop = mid ? 2 * PIT_STEP : PIT_STEP;
        const floorHeight = c.floorHeight - drop;
        if (mid && (bottom === 'water' || bottom === 'toxic'))
          edits.set(k, { ...c, floorHeight, water: { depth: 2, color, ...(bottom === 'toxic' ? { hazard: 'acid' as HazardKind } : {}) } });
        else if (mid && bottom && bottom !== 'water' && bottom !== 'toxic') edits.set(k, hazardCell({ ...c, floorHeight }, bottom, 0));
        else edits.set(k, { ...c, floorHeight });
      }
      if (laneHere) bridges++;
    }
    if (edits.size < 8) return null;
    return { kind: 'trench', liquid: bottom, pit: true, edits, bridges: Math.max(1, Math.round(bridges / 2)) };
  }

  /**
   * A collapsed section of a floor above: two to four cells of it open onto the room below (the Opening texture), away
   * from the stairs' landing, the doorways and the part's edge, over plain floor. One falls through to the room below.
   */
  function makeHole(part: StoreyPart, r: Rng): Body | null {
    const f = part.floor;
    const up = built.upper?.[f - 1];
    const below = f === 1 ? ground : built.upper?.[f - 2];
    if (!up || !below) return null;
    const own = new Set(part.cells);
    const keep = new Set([...part.keep, ...(part.doors ?? [])]);
    const things = new Set(up.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
    const ok = (k: number) => {
      const x = k % W;
      const y = (k - x) / W;
      if (!own.has(k) || keep.has(k) || things.has(k)) return false;
      const c = up.cells[k];
      const d = below.cells[k];
      if (c.kind !== 'floor' || c.door || c.stairs !== undefined || c.lift || c.water || c.window) return false;
      if (d.kind !== 'floor' || d.door || d.stairs !== undefined || d.lift || d.water || d.window || floorHazard0(d)) return false;
      // Inside the part, two cells from its edge and from anything kept clear.
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const n = (y + dy) * W + x + dx;
          if (!inside(x + dx, y + dy) || !own.has(n) || keep.has(n) || up.cells[n].stairs !== undefined) return false;
        }
      return true;
    };
    const spots = shuffle(r, part.cells.filter(ok));
    for (const k of spots) {
      const x = k % W;
      const wide = r.chance(0.5);
      const cells = [k, k + 1, ...(wide ? [k + W, k + W + 1] : [])].filter((n) => n % W >= x && n % W <= x + 1 && ok(n));
      if (cells.length < 2) continue;
      const edits = new Map<number, Cell>();
      for (const n of cells) edits.set(n, { ...up.cells[n], floor: OPEN });
      return { kind: 'hole', floor: f, liquid: null, pit: true, edits, bridges: 0 };
    }
    return null;
  }

  /** Each cell's ring: 1 at the body's edge, 2 inside that, … (by the 8 neighbours). */
  function ringDepths(cells: number[]): Map<number, number> {
    const inBody = new Set(cells);
    const d = new Map<number, number>();
    let frontier: number[] = [];
    for (const k of cells) {
      const x = k % W;
      const y = (k - x) / W;
      if (N8.some(([dx, dy]) => !inBody.has((y + dy) * W + x + dx))) {
        d.set(k, 1);
        frontier.push(k);
      }
    }
    for (let ring = 2; frontier.length; ring++) {
      const next: number[] = [];
      for (const k of frontier) {
        const x = k % W;
        const y = (k - x) / W;
        for (const [dx, dy] of N8) {
          const n = (y + dy) * W + x + dx;
          if (inBody.has(n) && !d.has(n)) {
            d.set(n, ring);
            next.push(n);
          }
        }
      }
      frontier = next;
    }
    return d;
  }
}

function shuffle<T>(r: Rng, list: readonly T[]): T[] {
  const a = list.slice();
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(r.next() * (k + 1));
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
}

const kindName = (k: LiquidKind) => ({ water: 'Water', deep: 'Deep water', lava: 'Lava', acid: 'Acid', slime: 'Slime', toxic: 'Toxic waste' })[k];

function waterCell(c: Cell, depth: number, color: WaterColor, hazard?: HazardKind): Cell {
  return { ...c, floorHeight: c.floorHeight - depth, water: { depth, color, ...(hazard ? { hazard } : {}) } };
}

const HAZARD_TEXTURE_KIND: Record<string, HazardKind> = Object.fromEntries(HAZARDS.map((h) => [h.texture, h.id]));
const floorHazard0 = (c: Cell) => (!!c.hazard && c.hazard !== 'none') || !!HAZARD_TEXTURE_KIND[c.floor];

function hazardCell(c: Cell, kind: HazardKind, drop: number): Cell {
  const glow = kind === 'lava' ? 25 : kind === 'acid' ? 10 : 4;
  return {
    ...c,
    floorHeight: c.floorHeight - drop,
    floor: HAZARD_TEX[kind],
    hazard: kind,
    light: Math.min(100, c.light + glow),
    ...(kind === 'lava' ? { lightFx: 'fire' as const } : kind === 'acid' ? { lightFx: 'pulse' as const } : {}),
  };
}

const mirrorIndex = (k: number, W: number) => {
  const x = k % W;
  return k - x + (W - 1 - x);
};

const shell = (ground: Floor, upper: readonly Floor[]): Level =>
  ({ width: ground.width, height: ground.height, floors: [ground, ...upper] }) as unknown as Level;

/**
 * Which bodies are safe. Before: the spans reachable from the start that lead back to it. After: each of those cells is
 * still reachable without stepping into deep water or a hazard and still leads back, and every cell of a body can be
 * reached and left. All bodies together first (one check); if that fails, each on its own, then the safe ones together.
 */
function verifyBodies(ground: Floor, built: Built, plan: Plan, bodies: Body[], mirrored: boolean): boolean[] {
  if (!bodies.length) return [];
  const W = ground.width;
  const upper = built.upper ?? [];
  const s0 = buildSpace(shell(ground, upper));
  const start = startCell(ground, built, plan, s0);
  if (start < 0) return bodies.map(() => false);
  const sx = start % W;
  const sy = (start - sx) / W;
  const st0 = cellSpan(s0, 0, sx, sy);
  const fwd0 = reachableSpans(s0, st0);
  const back0 = reachBack(s0, st0);
  const floors = [ground, ...upper];
  const good: [number, number][] = [];
  for (let f = 0; f < floors.length; f++)
    for (let k = 0; k < W * ground.height; k++) {
      if (floors[f].cells[k].kind !== 'floor') continue;
      const sp = cellSpan(s0, f, k % W, Math.floor(k / W));
      if (sp >= 0 && fwd0[sp] && back0[sp]) good.push([f, k]);
    }
  const twoWay = (sp: Space, a: number, b: number) => a >= 0 && b >= 0 && canStepSpans(sp, a, b) && canStepSpans(sp, b, a);
  const test = (set: Body[]): boolean => {
    const stack = floors.map((f) => f.cells);
    const bodyCells = new Set<string>();
    for (const b of set) {
      const f = b.floor ?? 0;
      if (stack[f] === floors[f].cells) stack[f] = floors[f].cells.slice();
      for (const [k, c] of b.edits) {
        stack[f][k] = c;
        bodyCells.add(`${f}:${k}`);
        if (mirrored) {
          const m = mirrorIndex(k, W);
          stack[f][m] = c;
          bodyCells.add(`${f}:${m}`);
        }
      }
    }
    const now = floors.map((f, j) => (stack[j] === f.cells ? f : { ...f, cells: stack[j] }));
    const s = buildSpace(shell(now[0], now.slice(1)));
    const st = cellSpan(s, 0, sx, sy);
    if (st < 0) return false;
    const blocked = new Uint8Array(s.spanCount);
    for (let k = 0; k < s.spanCount; k++) {
      if (!Number.isNaN(s.swimTop[k])) blocked[k] = 1;
      const f = s.floorOf[k];
      const c = stack[f] ? stack[f][s.column[k]] : null;
      if (c && c.kind === 'floor' && ((c.hazard && c.hazard !== 'none') || c.water?.hazard)) blocked[k] = 1;
    }
    // Locally: every edited ground cell and its neighbours keep the two-way steps they had.
    for (const key of bodyCells) {
      const [fs, ks] = key.split(':');
      if (fs !== '0') continue;
      const k = +ks;
      const x = k % W;
      const y = (k - x) / W;
      const a0 = cellSpan(s0, 0, x, y);
      const a1 = cellSpan(s, 0, x, y);
      if (a1 >= 0 && blocked[a1]) continue;
      for (const [dx, dy] of N4) {
        if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= ground.height) continue;
        const b0 = cellSpan(s0, 0, x + dx, y + dy);
        if (!twoWay(s0, a0, b0)) continue;
        const b1 = cellSpan(s, 0, x + dx, y + dy);
        if (b1 >= 0 && blocked[b1]) continue;
        if (!twoWay(s, a1, b1)) return false;
      }
    }
    const dry = reachableSpans(s, st, blocked);
    const all = reachableSpans(s, st);
    const back = reachBack(s, st);
    for (const [f, k] of good) {
      const sp = cellSpan(s, f, k % W, Math.floor(k / W));
      if (sp < 0) return false;
      if (bodyCells.has(`${f}:${k}`)) {
        if (!all[sp] || !back[sp]) return false;
      } else if (!dry[sp] || !back[sp]) return false;
    }
    return true;
  };
  if (test(bodies)) return bodies.map(() => true);
  const each = bodies.map((b) => test([b]));
  const safe = bodies.filter((_, k) => each[k]);
  if (safe.length && test(safe)) return each;
  // Rare: safe alone but not together. Keep them one by one while the whole stays safe.
  const out = bodies.map(() => false);
  const keep: Body[] = [];
  bodies.forEach((b, k) => {
    if (!each[k]) return;
    if (test([...keep, b])) {
      keep.push(b);
      out[k] = true;
    }
  });
  return out;
}

/** A floor cell of the start area (the one nearest its middle), else any floor cell the most of the map is reached from. */
function startCell(ground: Floor, built: Built, plan: Plan, space: Space): number {
  const W = ground.width;
  const a = plan.areas[plan.start];
  let best = -1;
  let bestD = Infinity;
  if (a) {
    const cx = a.rect.x + a.rect.w / 2;
    const cy = a.rect.y + a.rect.h / 2;
    for (let k = 0; k < W * ground.height; k++) {
      if (built.owner[k] !== a.id || ground.cells[k].kind !== 'floor' || ground.cells[k].door) continue;
      const x = k % W;
      const y = (k - x) / W;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < bestD && cellSpan(space, 0, x, y) >= 0) {
        bestD = d;
        best = k;
      }
    }
  }
  if (best >= 0) return best;
  for (let k = 0; k < W * ground.height; k++) if (ground.cells[k].kind === 'floor' && built.lane[k]) return k;
  return -1;
}

/** Every span from which the player can walk to span `goal` (the reverse of reachableSpans). */
export function reachBack(space: Space, goal: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  if (goal < 0) return seen;
  seen[goal] = 1;
  const stack = [goal];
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
