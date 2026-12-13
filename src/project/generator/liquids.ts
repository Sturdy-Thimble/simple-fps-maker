/**
 * ENV (owner, 2026-12-13, sections 5, 7 and 8): water, harmful liquids and pits on generated maps.
 *
 * Runs once the walls are built and before anything is placed (populate places its things round what is made here),
 * only when the map asks for liquids or pits (absent: never called, the map as before). Its own random stream.
 *
 * CONTRACT (filled in by the LIQ builder):
 * - In: the built ground floor (built.floor) with its owner and lane maps, the plan, the mode, the theme (its hazards and
 *   water colours), the place, the setting and size, the amounts asked and any kinds the description named.
 * - Out: the same Built with the liquid and pit cells written (and built.space rebuilt when heights changed), and a
 *   report of what was made.
 * - Never on a lane cell, a doorway, stairs, a lift, a window, the start or the exit area, or a cell that was needed to
 *   reach anything: every cell that was reachable before is reachable after (wading, swimming or by a bridge), and no
 *   pit or pool deeper than a step up can trap the player (steps out, or water to swim out).
 * - Mode-aware: campaign and co-op by the place and the theme; horde with every gate's way to the arena kept; deathmatch
 *   and team fair (nothing by a start, team maps the same on both halves).
 */
import type { Rng } from '../../music/rng';
import type { Built } from './geometry';
import type { Plan } from './plan';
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

export function liquidsPass(i: LiquidsInput): LiquidsResult {
  return { built: i.built, report: { liquids: [], pits: 0, bridges: 0, notes: [] } };
}
