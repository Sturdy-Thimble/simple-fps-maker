/**
 * ENV (owner, 2026-12-13: "Complete Map, Campaign, Horde & Multiplayer Generator Overhaul"): the shared words of the
 * environment passes, so each pass (liquids.ts, underground.ts, the structures) and the Generate window agree on them.
 *
 * Every option here is optional. Absent (or 'off'): the map is made exactly as before (same walls, things and seed):
 * saved projects, map codes, campaigns and the tests' pinned maps keep what they had. The passes draw from their own
 * random streams (envRng), never from the map's, so turning one on never moves a wall the others made.
 */
import { hashString, Rng } from '../../music/rng';

/** How much of something: none, some, or a lot. */
export type Amount = 'off' | 'some' | 'lots';
export const AMOUNT_IDS: readonly Amount[] = ['off', 'some', 'lots'];

/**
 * Liquids a map can have. water: wading water (shallow and medium); deep: deep water to swim in; lava, acid and slime:
 * the floor hazards (they hurt); toxic: toxic waste (green water that burns, the acid hazard).
 */
export type LiquidKind = 'water' | 'deep' | 'lava' | 'acid' | 'slime' | 'toxic';
export const LIQUID_KINDS: readonly LiquidKind[] = ['water', 'deep', 'lava', 'acid', 'slime', 'toxic'];

/** Levels under the map: none, one basement level, or a basement and a deeper level under it. */
export type UndergroundId = 'off' | 'basement' | 'deep';
export const UNDERGROUND_IDS: readonly UndergroundId[] = ['off', 'basement', 'deep'];

/** What the levels under the map are (auto: what suits the theme and the place). */
export type UndergroundKind = 'auto' | 'sewer' | 'tunnels' | 'lab' | 'bunker' | 'parking' | 'mine' | 'caves';
export const UNDERGROUND_KINDS: readonly UndergroundKind[] = ['auto', 'sewer', 'tunnels', 'lab', 'bunker', 'parking', 'mine', 'caves'];

export const AMOUNT_INFO: Record<Amount, { name: string; hint: string }> = {
  off: { name: 'Off', hint: 'None (the map as before).' },
  some: { name: 'Some', hint: 'Where the place calls for it.' },
  lots: { name: 'Lots', hint: 'A big part of the map.' },
};
export const LIQUID_INFO: Record<LiquidKind, { name: string; hint: string }> = {
  water: { name: 'Water', hint: 'Shallow and waist-deep water to wade through: pools, flooded rooms and corridors.' },
  deep: { name: 'Deep water', hint: 'Water deep enough to swim in: reservoirs, flooded pits, underground pools.' },
  lava: { name: 'Lava', hint: 'Burning lava pools and channels, with ways round or over them.' },
  acid: { name: 'Acid', hint: 'Acid pools and chemical spills that burn.' },
  slime: { name: 'Slime', hint: 'Dangerous slime in drains, pits and sewers.' },
  toxic: { name: 'Toxic waste', hint: 'Green toxic water that burns, in pits and drainage.' },
};
export const UNDERGROUND_INFO: Record<UndergroundId, { name: string; hint: string }> = {
  off: { name: 'Off', hint: 'Nothing under the map (as before).' },
  basement: { name: 'Basement', hint: 'One level under the map, reached by stairs: tunnels, a sewer, a bunker, a car park.' },
  deep: { name: 'Deep', hint: 'A basement level and a deeper one under it, each reached by stairs.' },
};
export const UNDERGROUND_KIND_INFO: Record<UndergroundKind, { name: string; hint: string }> = {
  auto: { name: 'Auto', hint: 'What suits the theme and the place.' },
  sewer: { name: 'Sewer', hint: 'Sewer tunnels with water and slime channels.' },
  tunnels: { name: 'Tunnels', hint: 'Maintenance and service tunnels.' },
  lab: { name: 'Laboratory', hint: 'An underground research facility.' },
  bunker: { name: 'Bunker', hint: 'A military bunker.' },
  parking: { name: 'Car park', hint: 'An underground car park and plant rooms.' },
  mine: { name: 'Mine', hint: 'Mine workings and shafts.' },
  caves: { name: 'Caves', hint: 'A natural cave system.' },
};

/** Players a deathmatch, team or horde map is made for (the most the game plays at once). */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 16;

export const isAmount = (v: unknown): v is Amount => (AMOUNT_IDS as readonly unknown[]).includes(v);
export const isLiquidKind = (v: unknown): v is LiquidKind => (LIQUID_KINDS as readonly unknown[]).includes(v);
export const isUnderground = (v: unknown): v is UndergroundId => (UNDERGROUND_IDS as readonly unknown[]).includes(v);
export const isUndergroundKind = (v: unknown): v is UndergroundKind => (UNDERGROUND_KINDS as readonly unknown[]).includes(v);

/** An amount that is on ('some' or 'lots'), else undefined (so 'off' and anything unknown leave the map as before). */
export const cleanAmount = (v: unknown): Exclude<Amount, 'off'> | undefined => (v === 'some' || v === 'lots' ? v : undefined);
/** Known liquid kinds, each once, in the fixed order; none: undefined. */
export function cleanLiquidKinds(v: unknown): LiquidKind[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const kinds = LIQUID_KINDS.filter((k) => v.includes(k));
  return kinds.length ? kinds : undefined;
}
/** 'basement' or 'deep', else undefined. */
export const cleanUnderground = (v: unknown): Exclude<UndergroundId, 'off'> | undefined => (v === 'basement' || v === 'deep' ? v : undefined);
/** A whole number of players, 2 to 16, else undefined. */
export function cleanPlayers(v: unknown): number | undefined {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, n)) : undefined;
}

/**
 * The random stream of one environment pass: from the map's code, its seed text and the pass's name, never from the
 * map's own stream (so the walls, things and every other pass stay where they were).
 */
export const envRng = (seedText: string, pass: string): Rng => new Rng(hashString(`env|${pass}|${seedText}`));

/** What the environment passes made, for the summary, the Generate window and the tests. */
export interface EnvReport {
  /** Liquid bodies by kind: how many (pools, channels, flooded rooms) and how many cells they cover. */
  liquids: { kind: LiquidKind; bodies: number; cells: number }[];
  /** Pits, trenches and shafts made, and the bridges and walkways that cross them. */
  pits: number;
  bridges: number;
  /** Levels made under the map, each with what it is and how many walkable cells it has. */
  underground: { name: string; kind: Exclude<UndergroundKind, 'auto'>; cells: number }[];
  /** Plain notes: what was asked but could not be made, and why. */
  notes: string[];
}
export const emptyEnvReport = (): EnvReport => ({ liquids: [], pits: 0, bridges: 0, underground: [], notes: [] });

/** "Liquids: water ×3 (41 cells), lava ×1 · 2 pits, 3 bridges · Under the map: Basement: Sewer tunnels" (empty: nothing made). */
export function envLine(r: EnvReport | undefined): string {
  if (!r) return '';
  const parts: string[] = [];
  const wet = r.liquids.filter((l) => l.bodies > 0);
  if (wet.length) parts.push(`Liquids: ${wet.map((l) => `${LIQUID_INFO[l.kind].name.toLowerCase()} ×${l.bodies}`).join(', ')}`);
  if (r.pits) parts.push(`${r.pits} pit${r.pits === 1 ? '' : 's'}${r.bridges ? `, ${r.bridges} bridge${r.bridges === 1 ? '' : 's'}` : ''}`);
  else if (r.bridges) parts.push(`${r.bridges} bridge${r.bridges === 1 ? '' : 's'}`);
  if (r.underground.length) parts.push(`Under the map: ${r.underground.map((u) => u.name).join('; ')}`);
  return parts.join(' · ');
}
