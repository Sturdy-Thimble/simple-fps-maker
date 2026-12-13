/**
 * STRUCT (owner, 2026-12-12: "a prominent setting of Single Building / Town / City"): what a generated map is built as.
 * - Single building: one building (an indoor complex) with 1 to 5 real floors, every one reached by stairs and checked
 *   with the game's own space (storeys.ts). Its rooms follow the place picked for the theme (a hospital, an office).
 * - Town: separate buildings among streets, alleys and yards; some of them of two floors or more.
 * - City: bigger: blocks of buildings between streets that cross (intersections), sidewalks along the buildings,
 *   buildings of 2 to 5 floors and of varied footprints.
 * - Skyscraper (ENV, owner 2026-12-13: "giant skyscrapers"): one tall building of 6 to 12 floors, stairwells on every
 *   floor, each floor with its own purpose (lobby, offices, meeting rooms, plant, security, servers, the executive floor
 *   and a roof terrace open to the sky): the Single building's way of building floors, taken higher.
 * Absent ("Auto"): the map is made exactly as before (the setting decides).
 *
 * The existing generator does the building: a structure only steers its setting, how much of the ground is built on,
 * how big the buildings are and how many floors go on them (storeys.ts: StoreyTarget).
 */
import { OPEN, SKY, type Floor, type Level } from '../types';
import type { SettingId } from './themes';
import type { SizeId } from './rules';
import type { Plan } from './plan';
import type { StoreyPart } from './storeys';

export type StructureId = 'building' | 'tower' | 'town' | 'city';
export const STRUCTURE_IDS: readonly StructureId[] = ['building', 'tower', 'town', 'city'];
export type BuildingDensity = 'few' | 'some' | 'many';
export const DENSITY_IDS: readonly BuildingDensity[] = ['few', 'some', 'many'];

export const STRUCTURE_INFO: Record<StructureId | 'auto', { name: string; hint: string }> = {
  auto: { name: 'Auto', hint: 'As the setting below decides (the generator as before).' },
  building: { name: 'Single building', hint: 'One building, 1 to 5 floors joined by stairs. Its rooms fit the place: a hospital, an office, a lab.' },
  tower: {
    name: 'Skyscraper',
    hint: 'One tall building, 6 to 12 floors joined by stairwells: a lobby, offices, meeting rooms, plant, security and server floors, the executive floor and a roof terrace.',
  },
  town: { name: 'Town', hint: 'Separate buildings with streets, alleys and yards between them; some have floors above.' },
  city: { name: 'City', hint: 'Blocks of buildings of 2 to 5 floors between crossing streets with sidewalks. Large or Huge.' },
};
export const DENSITY_INFO: Record<BuildingDensity, { name: string; hint: string }> = {
  few: { name: 'Few', hint: 'More open ground: squares, yards and parks.' },
  some: { name: 'Some', hint: 'A mix of buildings and open ground.' },
  many: { name: 'Many', hint: 'Built up: buildings almost everywhere, narrow ways between.' },
};

/** The most floors a structure's buildings get when none is asked (Single building: 3, Skyscraper: 8, Town: 3, City: 5). */
export const DEFAULT_FLOORS: Record<StructureId, number> = { building: 3, tower: 8, town: 3, city: 5 };
export const MAX_FLOORS = 5;
/** ENV: a Skyscraper's floors (the ground counted). */
export const MIN_TOWER_FLOORS = 6;
export const MAX_TOWER_FLOORS = 12;
/**
 * ENV: a Skyscraper's floor plan is a tower's footprint, a size smaller than the map size asked (its floors make up the
 * size: twelve Medium floors are more to explore than one Huge one); never under Medium (a Small plan has no room for
 * stairwells). Its enemies and supplies follow the size asked.
 */
export const TOWER_FOOTPRINT: Record<SizeId, SizeId> = { small: 'medium', medium: 'medium', large: 'medium', huge: 'medium', massive: 'large' };
/** ENV: the variations a Skyscraper gets (each is many floors, every one checked); the best is kept. */
export const TOWER_TRIES = 3;
/** The floors a structure can be asked for: [fewest, most]. */
export function floorRange(s: StructureId): [number, number] {
  return s === 'tower' ? [MIN_TOWER_FLOORS, MAX_TOWER_FLOORS] : [s === 'building' ? 1 : 2, MAX_FLOORS];
}

export const isStructure = (v: unknown): v is StructureId => (STRUCTURE_IDS as readonly unknown[]).includes(v);
export const isDensity = (v: unknown): v is BuildingDensity => (DENSITY_IDS as readonly unknown[]).includes(v);
export function cleanFloors(v: unknown, s: StructureId): number {
  const n = Math.round(Number(v));
  const [lo, hi] = floorRange(s);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : DEFAULT_FLOORS[s];
}

/** The setting a structure builds with. */
export const STRUCTURE_SETTING: Record<StructureId, SettingId> = { building: 'indoor', tower: 'indoor', town: 'town', city: 'town' };

/**
 * STRUCT (owner, 2026-12-12: "unable to change the setting when setting it to building"): the settings each structure
 * can be made in, so the creator's setting stays theirs. The first is what Random gets (STRUCTURE_SETTING). The rest are
 * left out because they cannot be that structure: a Single building in a town is a Town; caves and the wilds have no
 * rooms to stack floors on; an arena is for deathmatch.
 */
export const STRUCTURE_SETTINGS: Record<StructureId, readonly SettingId[]> = {
  building: ['indoor', 'fortress', 'ruins', 'mixed'],
  tower: ['indoor', 'ruins', 'mixed'],
  town: ['town', 'mixed', 'wilderness', 'fortress', 'ruins'],
  city: ['town', 'mixed', 'ruins'],
};

/** The setting a structure is made in: the one asked for when the structure can be made there, else its own. */
export function structureSetting(s: StructureId, asked: SettingId | 'random' | undefined): SettingId {
  return asked && asked !== 'random' && STRUCTURE_SETTINGS[s].includes(asked) ? asked : STRUCTURE_SETTING[s];
}

/** Why a setting cannot be chosen with a structure (for the Generate window), or null when it can. */
export function settingClash(s: StructureId, setting: SettingId): string | null {
  if (STRUCTURE_SETTINGS[s].includes(setting)) return null;
  if (s === 'tower' && setting === 'fortress') return 'A skyscraper is a modern tower: Indoor, Ruins or Mixed.';
  if (s === 'building' || s === 'tower') return setting === 'town' ? 'A town of buildings is the Town structure.' : setting === 'arena' ? 'Arenas are for deathmatch maps.' : 'No rooms to stack floors on there.';
  return setting === 'indoor' ? 'One indoor building is the Single building structure.' : setting === 'arena' ? 'Arenas are for deathmatch maps.' : 'No streets or buildings there.';
}

/** The sizes a structure cannot be made at (a city is Large at least, a town Medium), with why. */
export function sizeClash(s: StructureId | null, size: SizeId): string | null {
  if (s === 'city' && (size === 'small' || size === 'medium')) return 'A city is Large or Huge.';
  if (s === 'town' && size === 'small') return 'A town is Medium or bigger.';
  if (s === 'tower' && size === 'small') return 'A skyscraper is Medium or bigger.';
  return null;
}

/** The smallest map size a structure is made at (a city is large: QA, "City: larger"). */
export function structureSize(s: StructureId | undefined, size: SizeId): SizeId {
  if (s === 'city') return size === 'huge' ? 'huge' : 'large';
  if ((s === 'town' || s === 'tower') && size === 'small') return 'medium';
  return size;
}

/** What the storeys get asked for (storeys.ts). */
export interface StoreyTarget {
  /** The most floors a building gets (the ground counted). */
  floors: number;
  /** Share of the rooms that can hold one that get floors above. */
  share: number;
  /** Every building tries for `floors` (Single building); else heights are drawn from 2 to `floors`, the first one tallest. */
  exact: boolean;
  /** City: the lower buildings lean taller (a town's lean lower). */
  taller: boolean;
  /** ENV: a Skyscraper: its rooms keep going up floor after floor (a tower, not a stepped block). */
  tower?: boolean;
  /**
   * UPF (owner, 2026-12-13): the floors above as whole, connected places: rooms side by side open into each other up
   * there too, and parts of a floor kept apart by a locked door below are joined up there by a door that the same key
   * opens (wings.ts). Absent: the floors are made as before.
   */
  full?: boolean;
}

export function storeyTarget(s: StructureId, floors: number, density: BuildingDensity): StoreyTarget {
  if (s === 'building') return { floors, share: 1, exact: true, taller: false };
  if (s === 'tower') return { floors, share: 1, exact: true, taller: false, tower: true };
  const share = s === 'town' ? { few: 0.3, some: 0.45, many: 0.6 }[density] : { few: 0.55, some: 0.7, many: 0.85 }[density];
  return { floors, share, exact: false, taller: s === 'city' };
}

/** Town: the chance that a plot is a building (rooms) rather than open ground. */
export const TOWN_ROOMS: Record<BuildingDensity, number> = { few: 0.35, some: 0.5, many: 0.65 };
/** City: the share of block plots left open as squares and parks. */
export const CITY_PARKS: Record<BuildingDensity, number> = { few: 0.3, some: 0.12, many: 0 };
/** Town and city: buildings fill more of their plots (bigger footprints, room for a stairwell). */
export const BUILT_UP = 0.35;

/** City: is this plot a street (every third column and row, crossing at intersections)? */
export const cityStreet = (c: number, r: number, cols: number, rows: number) => (cols >= 3 && c % 3 === 1) || (rows >= 3 && r % 3 === 1);

/** City: sidewalk along the buildings, asphalt in the middle of the streets. */
export const SIDEWALK = 'floor_paving';
export const ROAD = 'floor_asphalt';

/** What a structure came out as: for the result, the generator window and the tests. */
export interface StructureReport {
  kind: StructureId;
  /** Buildings (rooms; a Single building counts its rooms). */
  buildings: number;
  /** Floors of the map (the ground counted). */
  floors: number;
  /** Floors asked for (the most). */
  asked: number;
  /** Buildings with a floor above. */
  multiFloor: number;
  /** The tallest building's floors. */
  tallest: number;
  /** Open ground: streets, alleys, yards and squares. */
  outdoor: number;
  /** City: streets meeting three or four ways. */
  intersections: number;
}

export function structureReport(kind: StructureId, asked: number, level: Level, plan: Plan, storeys: readonly StoreyPart[] | undefined): StructureReport {
  const rooms = plan.areas.filter((a) => a.kind === 'room');
  const tall = new Map<number, number>();
  for (const p of storeys ?? []) tall.set(p.area, Math.max(tall.get(p.area) ?? 1, p.floor + 1));
  const yards = plan.areas.filter((a) => a.kind === 'yard');
  const yardAt = new Set(yards.flatMap((a) => a.plots.map((p) => `${p.c},${p.r}`)));
  let intersections = 0;
  for (const k of yardAt) {
    const [c, r] = k.split(',').map(Number);
    const n = [`${c + 1},${r}`, `${c - 1},${r}`, `${c},${r + 1}`, `${c},${r - 1}`].filter((q) => yardAt.has(q)).length;
    if (n >= 3) intersections++;
  }
  return {
    kind,
    buildings: rooms.length,
    floors: level.floors.length,
    asked,
    multiFloor: tall.size,
    tallest: Math.max(1, ...tall.values()),
    outdoor: yards.length,
    intersections,
  };
}

/** One line for the generator window. */
export function structureLine(r: StructureReport): string {
  if (r.kind === 'building')
    return r.tallest >= r.asked
      ? `Single building: ${r.tallest} floor${r.tallest === 1 ? '' : 's'}, joined by stairs (${r.multiFloor} stairwell${r.multiFloor === 1 ? '' : 's'}).`
      : `Single building: ${r.tallest} of the ${r.asked} floors asked fitted (the rest had no room for their stairs). Try another code or a bigger size.`;
  if (r.kind === 'tower')
    return r.tallest >= r.asked
      ? `Skyscraper: ${r.tallest} floors, joined by stairwells (${r.multiFloor} going up), a roof terrace on top.`
      : `Skyscraper: ${r.tallest} of the ${r.asked} floors asked fitted (the rest had no room for their stairs). Try another code or a bigger size.`;
  const name = r.kind === 'town' ? 'Town' : 'City';
  return `${name}: ${r.buildings} buildings, ${r.multiFloor} with floors above (the tallest ${r.tallest} floor${r.tallest === 1 ? '' : 's'}), ${r.outdoor} streets and yards${r.kind === 'city' ? `, ${r.intersections} crossings` : ''}.`;
}

/**
 * City: its streets' ground: a sidewalk on the open-air cells next to a building or the map's edge, asphalt on the rest.
 * Looks only (the floor texture): heights, doors, water and everything placed stay as they are.
 */
export function streets(floor: Floor, owner: ArrayLike<number>, plan: Plan): Floor {
  const yard = new Set(plan.areas.filter((a) => a.kind === 'yard').map((a) => a.id));
  const W = floor.width;
  const H = floor.height;
  const street = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const c = floor.cells[y * W + x];
    return c.kind === 'floor' && c.ceiling === SKY && yard.has(owner[y * W + x]);
  };
  const cells = floor.cells.map((c, k) => {
    const x = k % W;
    const y = (k - x) / W;
    if (!street(x, y) || c.door || c.water || c.lift || c.stairs !== undefined || c.floor === OPEN) return c;
    const edge = !street(x + 1, y) || !street(x - 1, y) || !street(x, y + 1) || !street(x, y - 1);
    const want = edge ? SIDEWALK : ROAD;
    return c.floor === want ? c : { ...c, floor: want };
  });
  return { ...floor, cells };
}
