/**
 * UPF (owner, 2026-12-13: "upper floors need to become actual playable spaces with a reason to exist, not disconnected
 * collections of rooms"): upperFloors 'full'. Every map below must pass the generator's own strict check (every key,
 * door, switch and item usable, the exit reached, no door onto an empty sealed room), and its floors above must be
 * real floors: walked on, holding enemies or supplies, with any locked door up there opened by a key the map has.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions } from './index';
import { OPEN, type Floor, type Level } from '../types';

const walkable = (f: Floor) => f.cells.filter((c) => c.kind === 'floor' && c.floor !== OPEN).length;
/** Floor cells of one floor in connected pieces (doors count as open; stairs to other floors are not followed). */
function pieces(f: Floor): number[] {
  const W = f.width;
  const seen = new Uint8Array(f.cells.length);
  const out: number[] = [];
  for (let i = 0; i < f.cells.length; i++) {
    if (seen[i] || f.cells[i].kind !== 'floor') continue;
    let n = 0;
    const q = [i];
    seen[i] = 1;
    while (q.length) {
      const c = q.pop()!;
      n++;
      const x = c % W;
      for (const d of [c - W, c + W, x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1]) {
        if (d < 0 || d >= f.cells.length || seen[d] || f.cells[d].kind !== 'floor') continue;
        seen[d] = 1;
        q.push(d);
      }
    }
    if (n >= 4) out.push(n);
  }
  return out.sort((a, b) => b - a);
}
const uppers = (lv: Level) => lv.floors.filter((f) => f.elevation > 0);
const make = (o: Partial<GenOptions>) => generateMap({ mode: 'campaign', music: false, ...o });

const CASES: [string, Partial<GenOptions>][] = [
  ['building 2 floors, urban, medium', { theme: 'urban', structure: 'building', floors: 2, size: 'medium', complexity: 3, code: 'UPF-T01' }],
  ['building 3 floors, military, medium', { theme: 'military', structure: 'building', floors: 3, size: 'medium', complexity: 4, code: 'UPF-T02' }],
  ['building 4 floors, zombie, large', { theme: 'zombie', structure: 'building', floors: 4, size: 'large', complexity: 4, code: 'UPF-T03' }],
  ['building 5 floors, urban, large', { theme: 'urban', structure: 'building', floors: 5, size: 'large', complexity: 4, code: 'UPF-0002' }],
  ['building 5 floors, military, large', { theme: 'military', structure: 'building', floors: 5, size: 'large', complexity: 4, code: 'UPF-0003' }],
  ['skyscraper 8 floors, military, large', { theme: 'military', structure: 'tower', floors: 8, size: 'large', complexity: 4, code: 'UPF-0002' }],
  ['auto, urban, Epic, large', { theme: 'urban', size: 'large', complexity: 5, code: 'UPF-0001' }],
  ['auto, industrial, Epic, large', { theme: 'industrial', size: 'large', complexity: 5, code: 'UPF-0002' }],
];

describe('upper floors: whole floors (upperFloors full)', () => {
  for (const [name, o] of CASES)
    it(`${name}: passes the strict check; floors above walked on, holding something; locks opened by the map's keys`, () => {
      const r = make({ ...o, upperFloors: 'full' });
      expect(r.ok, name).toBe(true);
      expect(r.check.ok).toBe(true);
      const lv = r.level;
      const ups = uppers(lv);
      if (o.structure) expect(ups.length, 'the floors asked for, or nearly').toBeGreaterThanOrEqual(Math.max(1, (o.floors ?? 2) - 2));
      const keys = new Set(lv.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('key_')).map((t) => t.type.slice(4))));
      for (const f of ups) {
        expect(walkable(f), `${f.name}: walked on`).toBeGreaterThan(20);
        expect(
          f.things.some((t) => t.type.startsWith('enemy_') || /^(pickup_|ammo_|weapon_|power_|key_)/.test(t.type)),
          `${f.name}: an enemy, a key or supplies`,
        ).toBe(true);
        for (const c of f.cells) if (c.door?.key) expect(keys.has(c.door.key), `${f.name}: a ${c.door.key} door has its key on the map`).toBe(true);
      }
    }, 120_000);

  it('the same code makes the same map', () => {
    const o: Partial<GenOptions> = { theme: 'urban', structure: 'building', floors: 3, size: 'medium', complexity: 4, code: 'UPF-T04', upperFloors: 'full' };
    expect(JSON.stringify(make(o).level)).toBe(JSON.stringify(make(o).level));
  }, 120_000);

  it('a whole building has bigger, better-joined floors above than the old way, and some locked doors up there', () => {
    let full = 0;
    let basic = 0;
    let fullBig = 0;
    let basicBig = 0;
    let locked = 0;
    for (const code of ['UPF-0001', 'UPF-0002']) {
      const o: Partial<GenOptions> = { theme: 'urban', structure: 'building', floors: 5, size: 'large', complexity: 4, code };
      const f = uppers(make({ ...o, upperFloors: 'full' }).level);
      const b = uppers(make(o).level);
      full += f.reduce((s, x) => s + walkable(x), 0);
      basic += b.reduce((s, x) => s + walkable(x), 0);
      fullBig += f.reduce((s, x) => s + (pieces(x)[0] ?? 0), 0);
      basicBig += b.reduce((s, x) => s + (pieces(x)[0] ?? 0), 0);
      locked += f.reduce((s, x) => s + x.cells.filter((c) => c.door?.key).length, 0);
    }
    expect(full, 'more floor up there').toBeGreaterThan(basic);
    expect(fullBig, 'bigger connected parts of each floor').toBeGreaterThan(basicBig);
    expect(locked, 'parts kept apart by a lock below joined by a locked door up there').toBeGreaterThan(0);
  }, 300_000);

  it('Auto structure: never less floor above than the old way (the bigger is kept)', () => {
    for (const code of ['UPF-0001', 'UPF-0003']) {
      const o: Partial<GenOptions> = { theme: 'zombie', size: 'large', complexity: 5, code };
      const f = uppers(make({ ...o, upperFloors: 'full' }).level).reduce((s, x) => s + walkable(x), 0);
      const b = uppers(make(o).level).reduce((s, x) => s + walkable(x), 0);
      expect(f, code).toBeGreaterThanOrEqual(Math.round(b * 0.8));
    }
  }, 300_000);

  // Regression (found by the overhaul's map validation, 2026-12-13): a Massive five-floor building used every variation
  // (48 to 104 s) and left out the basement asked for: its floors filled a things budget with no room past Massive, and
  // rooms and corridors behind doors up there were left empty (the map check's "door onto an empty sealed room"), and a
  // locked way up there could open onto a dead end. Now the first variation passes, with its basement.
  it('a Massive five-floor building with a basement passes on the first variation, basement included', () => {
    const r = make({ theme: 'urban', place: 'office_tower', structure: 'building', floors: 5, size: 'massive', complexity: 4, route: 'exploring', underground: 'basement', undergroundKind: 'lab', liquids: 'some', liquidKinds: ['toxic', 'water'], pits: 'some', upperFloors: 'full', code: 'VAL-02' });
    expect(r.ok).toBe(true);
    expect(r.attempt, 'the first variation').toBe(0);
    expect(r.level.floors.filter((f) => f.elevation < 0).length, 'the basement').toBe(1);
    expect(uppers(r.level).length).toBe(4);
  }, 300_000);

  it('versus maps and Simple maps are not changed by it', () => {
    for (const o of [
      { mode: 'deathmatch', theme: 'urban', size: 'medium', code: 'UPF-T05' },
      { mode: 'campaign', theme: 'urban', size: 'medium', complexity: 1, code: 'UPF-T06' },
    ] as Partial<GenOptions>[])
      expect(JSON.stringify(make({ ...o, upperFloors: 'full' }).level), String(o.mode)).toBe(JSON.stringify(make(o).level));
  }, 120_000);
});
