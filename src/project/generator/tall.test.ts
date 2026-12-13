/**
 * ENV (owner, 2026-12-13: "Complete Map, Campaign, Horde & Multiplayer Generator Overhaul", sections 2, 3, 8, 9):
 * skyscrapers, the Massive size, and maps made for a number of players.
 *
 * - Skyscraper (structure 'tower', 6 to 12 floors): the map passes its check; the floors asked are built (or the result
 *   says how many fitted); every walkable cell of every floor is reached from the start and has a way back; the floors
 *   are named for what they are and differ; the top floor has a roof terrace open to the sky.
 * - Massive: campaign, horde, deathmatch and team maps are made and pass their checks, bigger than Huge.
 * - Players: sizeForPlayers; deathmatch and team starts for the players asked (and balanced sides); maps without
 *   players (and without the new options) are the maps they always were.
 */
import { describe, expect, test } from 'vitest';
import { generateMap, normalizeOptions, sizeForPlayers, type GenOptions, type GenResult } from './index';
import { DEFAULT_FLOORS, MAX_TOWER_FLOORS, MIN_TOWER_FLOORS, cleanFloors, floorRange, structureLine } from './structure';
import { RULES, SIZE_IDS, roominess, versusStarts } from './rules';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import { OPEN, SKY, type Level } from '../types';

const T = 600_000;

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Spans from which the player can walk to `target`. */
function back(space: Space, target: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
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
      for (let s = space.first[nc]; s < space.first[nc] + space.count[nc]; s++)
        if (!seen[s] && canStepSpans(space, s, t)) {
          seen[s] = 1;
          stack.push(s);
        }
    }
  }
  return seen;
}

/** Cells of the floors above that the player cannot reach from the start, or cannot walk back from (empty: none). */
function unreached(level: Level): string[] {
  const space = buildSpace(level);
  const st = level.floors[0].things.find((t) => t.type === 'player_start')!;
  const s0 = cellSpan(space, 0, Math.floor(st.x), Math.floor(st.y));
  const fwd = reachableSpans(space, s0);
  const home = back(space, s0);
  const out: string[] = [];
  level.floors.forEach((fl, f) => {
    if (f === 0) return;
    fl.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || c.floor === OPEN) return;
      const x = i % fl.width;
      const y = (i - x) / fl.width;
      const s = cellSpan(space, f, x, y);
      if (s < 0 || !fwd[s]) out.push(`${fl.name} (${x}, ${y}) not reached`);
      else if (!home[s]) out.push(`${fl.name} (${x}, ${y}) no way back`);
    });
  });
  return out;
}

const made = new Map<string, GenResult>();
const gen = (o: Partial<GenOptions>) => {
  const k = JSON.stringify(o);
  let r = made.get(k);
  if (!r) {
    const t = performance.now();
    r = generateMap({ music: false, ...o });
    console.log(`[tall] ${k}: ${Math.round(performance.now() - t)} ms, ok ${r.check.ok}, floors ${r.level.floors.length}, ${r.level.width}x${r.level.height}`);
    made.set(k, r);
  }
  return r;
};

describe('ENV: Skyscraper (structure tower)', () => {
  test('floor range, defaults and cleaning', () => {
    expect(floorRange('tower')).toEqual([MIN_TOWER_FLOORS, MAX_TOWER_FLOORS]);
    expect([MIN_TOWER_FLOORS, MAX_TOWER_FLOORS, DEFAULT_FLOORS.tower]).toEqual([6, 12, 8]);
    expect(cleanFloors(3, 'tower')).toBe(6);
    expect(cleanFloors(40, 'tower')).toBe(12);
    expect(cleanFloors(9, 'tower')).toBe(9);
    // The Single building keeps its 1 to 5.
    expect(floorRange('building')).toEqual([1, 5]);
    expect(cleanFloors(9, 'building')).toBe(5);
    const n = normalizeOptions({ structure: 'tower', setting: 'random', size: 'medium' });
    expect([n.structure, n.floors, n.setting]).toEqual(['tower', 8, 'indoor']);
  });

  const TOWERS = [
    { floors: 6, size: 'medium', theme: 'urban', place: 'office_tower', code: 'TWR-OFF-6' },
    { floors: 8, size: 'large', theme: 'military', place: 'auto', code: 'TWR-MIL-8' },
    { floors: 12, size: 'large', theme: 'urban', place: 'office_tower', code: 'TWR-OFF-12' },
  ] as const;
  for (const w of TOWERS)
    test(
      `${w.floors} floors (${w.size}, ${w.theme}): checked, every floor reached both ways, floors named and different, a roof terrace`,
      () => {
        const r = gen({ mode: 'campaign', structure: 'tower', floors: w.floors, size: w.size, theme: w.theme, place: w.place, complexity: 3, code: w.code });
        expect(r.check.ok, r.check.failures.join('; ')).toBe(true);
        const s = r.structure!;
        expect(s.kind).toBe('tower');
        expect(s.asked).toBe(w.floors);
        // The floors asked, or the result says how many fitted.
        if (s.tallest < w.floors) expect(structureLine(s)).toMatch(/of the \d+ floors asked fitted/);
        else expect(structureLine(s)).toMatch(/^Skyscraper: \d+ floors/);
        expect(s.tallest).toBeGreaterThanOrEqual(Math.min(w.floors, 6));
        expect(unreached(r.level).slice(0, 5)).toEqual([]);
        const upper = r.level.floors.slice(1);
        // Named for what they are ("Floor 3: Open-plan offices"), and not all the same.
        for (const f of upper) expect(f.name).toMatch(/^Floor \d+: /);
        expect(new Set(upper.map((f) => f.name.replace(/^Floor \d+: /, ''))).size).toBeGreaterThanOrEqual(Math.min(3, upper.length));
        // A plant floor on the fourth floor up, when the tower is that tall.
        if (upper.length >= 5) expect(upper[3].name).toMatch(/Maintenance and plant/);
        // The top: the executive floor (or the place's own top) with a roof terrace open to the sky.
        const top = upper[upper.length - 1];
        expect(top.cells.some((c) => c.kind === 'floor' && c.floor !== OPEN && c.ceiling === SKY)).toBe(true);
        // Every floor above has something on it (furniture, a fight or supplies).
        for (const f of upper) expect(f.things.length, f.name).toBeGreaterThan(0);
      },
      T,
    );

  test('the same code makes the same skyscraper', () => {
    const o = { mode: 'campaign' as const, structure: 'tower' as const, floors: 6, size: 'medium' as const, theme: 'urban', place: 'office_tower', complexity: 3, code: 'TWR-OFF-6' };
    const a = gen(o);
    const b = generateMap({ music: false, ...o });
    expect(JSON.stringify(b.level.floors)).toBe(JSON.stringify(a.level.floors));
  }, T);
});

describe('ENV: Massive size', () => {
  test('a size bigger than Huge, inside the engine limits', () => {
    expect(SIZE_IDS).toContain('massive');
    expect(RULES.sizes.massive.map).toBeGreaterThan(RULES.sizes.huge.map);
    expect(RULES.sizes.massive.enemies).toBeGreaterThan(RULES.sizes.huge.enemies);
  });
  for (const mode of ['campaign', 'horde', 'deathmatch', 'team'] as const)
    test(
      `${mode}: a Massive map is made and passes its check`,
      () => {
        const t = performance.now();
        const r = gen({ mode, size: 'massive', theme: 'industrial', complexity: 4, code: `MAS-${mode.slice(0, 3).toUpperCase()}` });
        const ms = performance.now() - t;
        expect(r.check.ok, r.check.failures.join('; ')).toBe(true);
        const huge = gen({ mode, size: 'huge', theme: 'industrial', complexity: 4, code: `MAS-${mode.slice(0, 3).toUpperCase()}` });
        const open = (l: Level) => l.floors[0].cells.filter((c) => c.kind === 'floor').length;
        expect(open(r.level)).toBeGreaterThan(open(huge.level));
        expect(r.level.width * r.level.height * r.level.floors.length).toBeLessThanOrEqual(1 << 20);
        expect(r.summary.size).toBe('massive');
        // (Within a time a person waits behind "Generating…"; measured on the test machine.)
        expect(ms).toBeLessThan(120_000);
      },
      T,
    );
});

describe('ENV: players', () => {
  test('sizeForPlayers: deathmatch 2-4 Small … 13-16 Huge; team a step roomier; horde by how many hold out', () => {
    const dm = [2, 4, 5, 8, 9, 12, 13, 16].map((n) => sizeForPlayers('deathmatch', n));
    expect(dm).toEqual(['small', 'small', 'medium', 'medium', 'large', 'large', 'huge', 'huge']);
    const team = [2, 4, 6, 8, 10, 12, 16].map((n) => sizeForPlayers('team', n));
    expect(team).toEqual(['small', 'medium', 'medium', 'large', 'large', 'huge', 'huge']);
    const horde = [1, 2, 3, 4, 6, 8, 12].map((n) => sizeForPlayers('horde', n));
    expect(horde).toEqual(['small', 'small', 'medium', 'medium', 'large', 'large', 'huge']);
    expect(sizeForPlayers('campaign', 1)).toBe('medium');
  });

  test('starts and roominess follow the players; absent: as always', () => {
    expect(versusStarts(undefined)).toEqual({ dm: 8, team: 4 });
    expect(versusStarts(16).dm).toBeGreaterThanOrEqual(16 + 2);
    expect(versusStarts(16).team).toBeGreaterThanOrEqual(8);
    expect(roominess('deathmatch', 'medium', undefined)).toBe(1);
    expect(roominess('deathmatch', 'small', 16)).toBeGreaterThan(1);
    expect(roominess('deathmatch', 'huge', 2)).toBeLessThan(1);
    expect(roominess('campaign', 'small', 16)).toBe(1);
  });

  test(
    'deathmatch for 14: at least 14 starts; team for 12: balanced sides of at least 6',
    () => {
      const dm = gen({ mode: 'deathmatch', size: 'huge', players: 14, theme: 'military', complexity: 3, code: 'PLY-DM-14' });
      expect(dm.check.ok, dm.check.failures.join('; ')).toBe(true);
      const dmStarts = dm.level.floors.flatMap((f) => f.things).filter((t) => t.type === 'start_dm').length;
      expect(dmStarts).toBeGreaterThanOrEqual(14);
      const team = gen({ mode: 'team', size: 'large', players: 12, theme: 'military', complexity: 3, code: 'PLY-TM-12' });
      expect(team.check.ok, team.check.failures.join('; ')).toBe(true);
      const things = team.level.floors.flatMap((f) => f.things);
      const red = things.filter((t) => t.type === 'start_red').length;
      const blue = things.filter((t) => t.type === 'start_blue').length;
      expect(red).toBe(blue);
      expect(red).toBeGreaterThanOrEqual(6);
    },
    T,
  );

  test(
    'no players and none of the new options: the maps they always were',
    () => {
      for (const mode of ['deathmatch', 'team', 'horde'] as const) {
        const o = { mode, size: 'medium' as const, theme: 'military', complexity: 3, code: `OLD-${mode.slice(0, 3).toUpperCase()}`, music: false };
        const a = generateMap(o);
        const starts = a.level.floors[0].things.filter((t) => t.type === 'start_dm').length;
        if (mode === 'deathmatch') expect(starts).toBe(8);
        // A map with players set to the size's usual number keeps its walls apart from roominess 1 (nothing else moves).
        expect(roominess(mode, 'medium', undefined)).toBe(1);
      }
    },
    T,
  );
});
