// STRUCT (owner, 2026-12-12): "a prominent setting of Single Building / Town / City": a Single building of 1 to 5 real
// floors joined by stairs, towns of separate buildings among streets and yards, larger cities of blocks between crossing
// streets with sidewalks and buildings of 2 to 5 floors. Auto (none): every map exactly as before.
import { describe, expect, test } from 'vitest';
import { generateMap, normalizeOptions } from './index';
import { ROAD, SIDEWALK, cleanFloors, structureSize } from './structure';
import type { GenResult } from './index';

const T = 240_000;
const floorsOf = (r: GenResult) => r.level.floors.length;

/**
 * Every floor above the ground is reached by stairs from the floor below, in the same building. (A building's wing
 * parts are rooms reached across their floor from its stairs, not each by stairs of its own: building.test.ts walks
 * every floor of them with the game's own rules.)
 */
function stacked(r: GenResult): string[] {
  const bad: string[] = [];
  for (const p of r.storeys ?? []) {
    if (p.kind === 'gallery' || p.kind === 'roof' || p.kind === 'bridge' || p.kind === 'wing') continue;
    if (!p.flight?.length) bad.push(`floor ${p.floor + 1} over area ${p.area} has no stairs`);
    if (p.floor > 1 && !(r.storeys ?? []).some((q) => q.area === p.area && q.floor === p.floor - 1))
      bad.push(`floor ${p.floor + 1} over area ${p.area} stands on nothing`);
  }
  return bad;
}

describe('STRUCT: options', () => {
  test('a structure sets the setting, a city is Large at least and on a grid; invalid values are dropped', () => {
    expect(normalizeOptions({ structure: 'building', setting: 'caves' })).toMatchObject({
      structure: 'building',
      setting: 'indoor',
      floors: 3,
      buildings: 'some',
    });
    expect(normalizeOptions({ structure: 'town', size: 'small' })).toMatchObject({ setting: 'town', size: 'medium' });
    expect(normalizeOptions({ structure: 'city', size: 'medium' })).toMatchObject({ setting: 'town', size: 'large', layout: 'grid', floors: 5 });
    expect(normalizeOptions({ structure: 'city', size: 'huge', layout: 'ring' })).toMatchObject({ size: 'huge', layout: 'ring' });
    const none = normalizeOptions({ structure: 'auto', floors: 4, buildings: 'many', setting: 'caves' });
    expect(none.structure).toBeUndefined();
    expect(none.floors).toBeUndefined();
    expect(none.setting).toBe('caves');
    expect(normalizeOptions({ structure: 'castle' as never }).structure).toBeUndefined();
    expect(cleanFloors(9, 'building')).toBe(5);
    expect(cleanFloors(1, 'city')).toBe(2);
    expect(cleanFloors('x', 'town')).toBe(3);
    expect(structureSize(undefined, 'small')).toBe('small');
  });

  test(
    'Auto leaves every map exactly as before (the same level, whatever floors or buildings say)',
    () => {
      for (const o of [
        { theme: 'horror', setting: 'town' as const, size: 'medium' as const, code: 'AUTO-1' },
        { theme: 'scifi', setting: 'indoor' as const, size: 'large' as const, code: 'AUTO-2', complexity: 4 },
        { theme: 'military', mode: 'deathmatch' as const, size: 'medium' as const, code: 'AUTO-3' },
      ]) {
        const plain = JSON.stringify(generateMap({ ...o, music: false }).level);
        expect(JSON.stringify(generateMap({ ...o, music: false, structure: 'auto', floors: 5, buildings: 'many' }).level)).toBe(plain);
      }
    },
    T,
  );
});

describe('STRUCT: Single building', () => {
  test.each([1, 2, 3, 4, 5])(
    '%i floor(s): the building has them, every floor above is reached by stairs, and the map can be finished',
    (n) => {
      for (const [size, code] of [
        ['medium', `BLD-M${n}`],
        ['large', `BLD-L${n}`],
      ] as const) {
        const r = generateMap({ theme: 'horror', structure: 'building', floors: n, size, code, music: false });
        expect(r.ok, `${size} ${code}`).toBe(true);
        expect(floorsOf(r), `${size} ${code}`).toBe(n);
        expect(r.structure).toMatchObject({ kind: 'building', asked: n, tallest: n, floors: n });
        expect(stacked(r)).toEqual([]);
        if (n === 1) expect(r.storeys ?? []).toEqual([]);
      }
    },
    T,
  );

  test(
    'its rooms follow the place picked for the theme (a hospital, an office): an indoor place',
    () => {
      const r = generateMap({ theme: 'horror', structure: 'building', floors: 3, size: 'medium', code: 'BLD-PLACE', music: false });
      expect(r.options.setting).toBe('indoor');
      expect(r.summary.line.length).toBeGreaterThan(0);
    },
    T,
  );
});

describe('STRUCT: Town and City', () => {
  test(
    'a town: separate buildings among streets and yards, some of them with floors above',
    () => {
      for (const code of ['TWN-1', 'TWN-2', 'TWN-3']) {
        const r = generateMap({ theme: 'military', structure: 'town', size: 'medium', code, music: false });
        const s = r.structure!;
        expect(r.ok, code).toBe(true);
        expect(s.buildings, code).toBeGreaterThanOrEqual(4);
        expect(s.outdoor, code).toBeGreaterThanOrEqual(2);
        expect(s.multiFloor, code).toBeGreaterThanOrEqual(1);
        expect(s.tallest, code).toBe(3);
        expect(stacked(r)).toEqual([]);
      }
    },
    T,
  );

  test(
    'more buildings asked: more of the ground is built on',
    () => {
      const count = (buildings: 'few' | 'many') =>
        ['D1', 'D2', 'D3', 'D4'].reduce(
          (n, c) => n + generateMap({ theme: 'horror', structure: 'town', buildings, size: 'large', code: `TWN-${c}`, music: false }).structure!.outdoor,
          0,
        );
      expect(count('few')).toBeGreaterThan(count('many'));
    },
    T,
  );

  test(
    'a city: larger, blocks between crossing streets, sidewalks, buildings of 2 to 5 floors',
    () => {
      for (const code of ['CTY-1', 'CTY-2']) {
        const r = generateMap({ theme: 'scifi', structure: 'city', size: 'medium', code, music: false });
        const s = r.structure!;
        expect(r.ok, code).toBe(true);
        expect(r.options.size).toBe('large');
        expect(s.buildings, code).toBeGreaterThanOrEqual(8);
        expect(s.intersections, code).toBeGreaterThanOrEqual(1);
        expect(s.multiFloor, code).toBeGreaterThanOrEqual(3);
        expect(s.tallest, code).toBe(5);
        const heights = new Set<number>();
        for (const p of r.storeys ?? []) heights.add(p.area);
        const tall = [...heights].map((a) => 1 + Math.max(...(r.storeys ?? []).filter((p) => p.area === a).map((p) => p.floor)));
        expect(Math.min(...tall), code).toBeGreaterThanOrEqual(2);
        const ground = r.level.floors[0].cells;
        expect(ground.filter((c) => c.floor === SIDEWALK).length, code).toBeGreaterThan(20);
        expect(ground.filter((c) => c.floor === ROAD).length, code).toBeGreaterThan(20);
        expect(stacked(r)).toEqual([]);
      }
    },
    T,
  );
});
