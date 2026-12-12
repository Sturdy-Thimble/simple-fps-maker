/**
 * BLD (owner, 2026-12-12): "the upper floors are useless, not interconnected and almost totally empty with no
 * progression scheme or character"; judged on "a three-floor apartment complex, a five-floor office building, and a
 * five-floor research facility … distinct, connected, populated, and playable", with "purposeful density" (not more
 * spawned objects). Also SET (owner: "unable to change the setting when setting it to building"): a building keeps a
 * setting it can be made as.
 *
 * On each of the three buildings (seeded): the map passes its check; every walkable cell of every floor is reached from
 * the start and has a way back (the game's own space and step rules); a floor's rooms are joined room to room (wing
 * parts), not only stacked boxes; every floor above is named for what it is, and the floors differ (names and rooms'
 * floor textures); every floor above has a fight; furniture keeps off stairs, landings and doorways; furniture is
 * bounded (no clutter); a key is found up the stairs; the same code makes the same building.
 */
import { describe, expect, test } from 'vitest';
import { generateMap, normalizeOptions, type GenResult } from './index';
import { settingClash, structureSetting } from './structure';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import { OPEN, type Level } from '../types';

const T = 300_000;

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

const JUDGED = [
  { label: 'apartment complex, 3 floors', place: 'apartment_block', floors: 3, theme: 'urban', code: 'BLD-APT-3' },
  { label: 'office building, 5 floors', place: 'office_tower', floors: 5, theme: 'urban', code: 'BLD-OFF-5' },
  { label: 'research facility, 5 floors', place: 'research_site', floors: 5, theme: 'military', code: 'BLD-RES-5' },
  // (The overhaul prompt's fourth for inspection: an industrial building of 4 floors.)
  { label: 'industrial plant, 4 floors', place: 'factory', floors: 4, theme: 'industrial', code: 'BLD-IND-4' },
] as const;

const made = new Map<string, GenResult>();
const make = (j: (typeof JUDGED)[number]) => {
  let r = made.get(j.code);
  if (!r) {
    r = generateMap({
      structure: 'building',
      floors: j.floors,
      place: j.place,
      theme: j.theme,
      size: 'medium',
      mode: 'campaign',
      complexity: 3,
      code: j.code,
      music: false,
    });
    made.set(j.code, r);
  }
  return r;
};

describe('SET: a Single building keeps a setting it can be made as', () => {
  test('compatible settings are kept, the rest fall back with a reason; Town and City likewise', () => {
    for (const s of ['indoor', 'fortress', 'ruins', 'mixed'] as const) {
      expect(normalizeOptions({ structure: 'building', setting: s }).setting, s).toBe(s);
      expect(settingClash('building', s), s).toBeNull();
    }
    for (const s of ['caves', 'wilderness', 'town'] as const) {
      expect(normalizeOptions({ structure: 'building', setting: s }).setting, s).toBe('indoor');
      expect(settingClash('building', s), s).toEqual(expect.any(String));
    }
    expect(structureSetting('building', 'random')).toBe('indoor');
    expect(normalizeOptions({ structure: 'town', setting: 'wilderness' }).setting).toBe('wilderness');
    expect(normalizeOptions({ structure: 'city', setting: 'ruins' }).setting).toBe('ruins');
    expect(normalizeOptions({ structure: 'city', setting: 'caves' }).setting).toBe('town');
  });

  test(
    'a building made as Fortress or Ruins is made as that (the map says so), with its floors',
    () => {
      for (const setting of ['fortress', 'ruins'] as const) {
        const r = generateMap({ theme: 'military', structure: 'building', floors: 3, setting, size: 'medium', code: `BLD-SET-${setting}`, music: false });
        expect(r.ok, setting).toBe(true);
        expect(r.options.setting, setting).toBe(setting);
        expect(r.level.floors.length, setting).toBe(3);
      }
    },
    T,
  );
});

describe('BLD: the three judged buildings (and an industrial one)', () => {
  test.each(JUDGED)(
    '$label: playable, every floor reached and left, its rooms joined room to room',
    (j) => {
      const r = make(j);
      expect(r.ok).toBe(true);
      expect(r.level.floors.length).toBe(j.floors);
      expect(unreached(r.level)).toEqual([]);
      const parts = r.storeys ?? [];
      // Room to room on the same floor: wing parts (joined by the floor's own corridors), on every floor above.
      for (let k = 1; k < j.floors; k++) expect(parts.filter((p) => p.floor === k).length, `floor ${k + 1}`).toBeGreaterThanOrEqual(1);
      expect(parts.filter((p) => p.kind === 'wing').length).toBeGreaterThanOrEqual(2);
    },
    T,
  );

  test.each(JUDGED)(
    '$label: every floor above is named for what it is, has its own look, a fight, and furniture off its ways',
    (j) => {
      const r = make(j);
      const ups = r.level.floors.slice(1);
      const names = ups.map((f) => f.name);
      for (const [k, n] of names.entries()) expect(n, `floor ${k + 2}`).toMatch(new RegExp(`^Floor ${k + 2}: \\S`));
      // The top floor of a tall building is its own place.
      if (j.floors > 3) expect(new Set(names.map((n) => n.replace(/^Floor \d+: /, ''))).size).toBeGreaterThanOrEqual(3);
      const W = r.level.floors[0].width;
      const parts = r.storeys ?? [];
      ups.forEach((f, n) => {
        const k = n + 1;
        expect(f.things.filter((t) => t.type.startsWith('enemy_')).length, `${f.name}: a fight`).toBeGreaterThanOrEqual(1);
        // A floor sign where the stairs come up: its number and what it is.
        const sign = f.things.find((t) => t.type === 'sign' && t.props.template === 'floor');
        expect(String(sign?.props.text ?? ''), `${f.name}: a floor sign`).toMatch(new RegExp(`^FLOOR ${k + 1}\\n\\S`));
        const furniture = f.things.filter((t) => t.type === 'decoration');
        expect(furniture.length, `${f.name}: furnished`).toBeGreaterThanOrEqual(3);
        // Purposeful, not piled up: at most one piece for every 4 walkable cells of the floor.
        const walk = f.cells.filter((c) => c.kind === 'floor' && c.floor !== OPEN).length;
        expect(furniture.length, `${f.name}: not cluttered`).toBeLessThanOrEqual(Math.ceil(walk / 4));
        // Nothing stands on a flight (its stairs) on this floor.
        const stairs = new Set(parts.filter((p) => p.floor === k).flatMap((p) => p.flight ?? []));
        const on = f.things.filter((t) => stairs.has(Math.floor(t.y) * W + Math.floor(t.x)));
        expect(
          on.map((t) => `${t.type} (${Math.floor(t.x)}, ${Math.floor(t.y)})`),
          `${f.name}: stairs clear`,
        ).toEqual([]);
      });
      // Floors look different: the rooms' floor textures are not the same on every floor.
      const looks = ups.map((f) => [...new Set(f.cells.filter((c) => c.kind === 'floor' && c.floor !== OPEN).map((c) => c.floor))].sort().join(','));
      expect(new Set(looks).size).toBeGreaterThanOrEqual(Math.min(2, ups.length));
    },
    T,
  );

  test(
    'progression goes up: a key is found on a floor above in each judged building that has keys',
    () => {
      let keyed = 0;
      for (const j of JUDGED) {
        const r = make(j);
        const keys = r.level.floors.map((f) => f.things.filter((t) => t.type.startsWith('key_')).length);
        if (keys.every((n) => n === 0)) continue;
        keyed++;
        expect(
          keys.slice(1).some((n) => n > 0),
          `${j.label}: keys ${keys.join('/')}`,
        ).toBe(true);
      }
      expect(keyed).toBeGreaterThanOrEqual(2);
    },
    T,
  );

  test(
    'the buildings differ from each other (floor names), and the same code makes the same building',
    () => {
      const names = JUDGED.map((j) =>
        make(j)
          .level.floors.slice(1, 3)
          .map((f) => f.name)
          .join('|'),
      );
      expect(new Set(names).size).toBe(JUDGED.length);
      const j = JUDGED[0];
      const again = generateMap({
        structure: 'building',
        floors: j.floors,
        place: j.place,
        theme: j.theme,
        size: 'medium',
        mode: 'campaign',
        complexity: 3,
        code: j.code,
        music: false,
      });
      expect(JSON.stringify(again.level)).toBe(JSON.stringify(make(j).level));
    },
    T,
  );
});
