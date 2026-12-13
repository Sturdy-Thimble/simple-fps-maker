/**
 * ENV (owner, 2026-12-13): water, harmful liquids and pits (liquids.ts) on real generated maps, every mode.
 */
import { describe, expect, it } from 'vitest';
import { buildOnce, DEFAULT_CONTEXT, generateMap, normalizeOptions, type GenOptions, type GenResult } from './index';
import { buildSpace, cellSpan, reachableSpans } from '../space';
import { floorHazard } from '../powers';
import { WADE_DEPTH, type Cell, type Level } from '../types';
import { reachBack, liquidPalette } from './liquids';
import { themeById } from './catalog';
import { placeKindById } from './places';

const cache = new Map<string, GenResult>();
const gen = (o: Partial<GenOptions>): GenResult => {
  const k = JSON.stringify(o);
  let r = cache.get(k);
  if (!r) cache.set(k, (r = generateMap({ music: false, ...o })));
  return r;
};
const hurts = (c: Cell) => !!floorHazard(c) || !!c.water?.hazard;
const ground = (r: GenResult) => r.level.floors.find((f) => f.elevation === 0) ?? r.level.floors[0];
const groundIndex = (lv: Level) =>
  Math.max(
    0,
    lv.floors.findIndex((f) => f.elevation === 0),
  );
const liquidCells = (r: GenResult) => ground(r).cells.filter((c) => c.kind === 'floor' && (c.water || hurts(c)));

/** Every floor cell reachable from the start leads back to it; none is cut off by deep water or a hazard (dry reach). */
function safety(r: GenResult, startTypes = ['player_start', 'start_dm', 'start_red', 'start_coop']) {
  const lv = r.level;
  const g = groundIndex(lv);
  const f0 = lv.floors[g];
  const W = lv.width;
  const start = lv.floors.flatMap((f, fi) => f.things.filter((t) => startTypes.includes(t.type)).map((t) => ({ t, fi })))[0];
  expect(start, 'a start').toBeTruthy();
  const s = buildSpace(lv);
  const st = cellSpan(s, start.fi, Math.floor(start.t.x), Math.floor(start.t.y));
  const all = reachableSpans(s, st);
  const back = reachBack(s, st);
  const blocked = new Uint8Array(s.spanCount);
  for (let k = 0; k < s.spanCount; k++) {
    if (!Number.isNaN(s.swimTop[k])) blocked[k] = 1;
    const c = lv.floors[s.floorOf[k]]?.cells[s.column[k]];
    if (c && c.kind === 'floor' && hurts(c)) blocked[k] = 1;
  }
  const dry = reachableSpans(s, st, blocked);
  let traps = 0;
  let cut = 0;
  for (let k = 0; k < W * lv.height; k++) {
    const c = f0.cells[k];
    if (c.kind !== 'floor') continue;
    const sp = cellSpan(s, g, k % W, Math.floor(k / W));
    if (sp < 0 || !all[sp]) continue;
    if (!back[sp]) traps++;
    const wet = !!c.water || hurts(c);
    if (!wet && !dry[sp]) cut++;
  }
  return { traps, cut };
}

describe('liquids and pits', () => {
  it('leave a map exactly as before when not asked (absent or off)', () => {
    const base = { mode: 'campaign' as const, theme: 'industrial', size: 'small' as const, complexity: 3, code: 'LQA1-XYZ1' };
    const a = gen(base);
    const b = generateMap({ music: false, ...base, liquids: 'off' as never, pits: 'off' as never });
    expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    expect(a.environment).toBeUndefined();
  });

  const modes: [string, Partial<GenOptions>][] = [
    ['campaign', { mode: 'campaign', theme: 'industrial', size: 'large', complexity: 3, liquids: 'some', pits: 'some', code: 'LQC1-AAB1' }],
    ['coop', { mode: 'coop', theme: 'scifi', size: 'medium', complexity: 3, liquids: 'some', pits: 'some', code: 'LQC2-AAB2' }],
    ['horde', { mode: 'horde', theme: 'hell', size: 'medium', complexity: 3, liquids: 'some', pits: 'some', code: 'LQC3-AAB3' }],
    ['deathmatch', { mode: 'deathmatch', theme: 'military', size: 'medium', complexity: 3, liquids: 'some', pits: 'some', code: 'LQC4-AAB4' }],
    ['team', { mode: 'team', theme: 'industrial', size: 'medium', complexity: 3, liquids: 'lots', pits: 'some', code: 'LQC5-AAB5' }],
  ];
  for (const [name, o] of modes)
    it(`${name}: makes liquids or pits, passes the map check, traps no one and cuts nothing off`, () => {
      const r = gen(o);
      expect(r.ok).toBe(true);
      const e = r.environment!;
      expect(e).toBeTruthy();
      expect(e.liquids.length + e.pits).toBeGreaterThan(0);
      const { traps, cut } = safety(r);
      expect(traps).toBe(0);
      expect(cut).toBe(0);
    }, 120000);

  it('fits the place: an office tower gets water only, a volcanic valley gets lava', () => {
    const office = gen({ mode: 'campaign', theme: 'urban', size: 'medium', complexity: 3, liquids: 'lots', place: 'office_tower', code: 'LQF1-OFF1' });
    expect(ground(office).cells.some((c) => c.kind === 'floor' && floorHazard(c))).toBe(false);
    expect(office.environment!.liquids.every((l) => l.kind === 'water' || l.kind === 'deep')).toBe(true);
    const pal = liquidPalette(themeById('prehistoric')!, placeKindById('volcanic_valley') ?? null, undefined, 'some', 'wilderness');
    expect(pal).toContain('lava');
    const volcano = gen({ mode: 'campaign', theme: 'prehistoric', size: 'large', complexity: 3, liquids: 'lots', place: 'volcanic_valley', code: 'LQF2-VOL2' });
    expect(ground(volcano).cells.some((c) => c.kind === 'floor' && floorHazard(c) === 'lava')).toBe(true);
    // Named in the description: lava even in an office.
    expect(liquidPalette(themeById('urban')!, placeKindById('office_tower') ?? null, ['lava'], 'some', 'indoor')).toEqual(['lava']);
  }, 180000);

  it('makes shallow and deep water that can be told apart when both are asked', () => {
    const r = gen({ mode: 'campaign', theme: 'wilderness', size: 'large', complexity: 3, liquids: 'lots', liquidKinds: ['water', 'deep'], code: 'LQW1-DEP1' });
    const water = liquidCells(r).filter((c) => c.water);
    expect(water.some((c) => c.water!.depth <= WADE_DEPTH)).toBe(true);
    expect(water.some((c) => c.water!.depth > WADE_DEPTH)).toBe(true);
    expect(safety(r)).toEqual({ traps: 0, cut: 0 });
  }, 120000);

  it('team maps: the same liquids and pits on both halves', () => {
    const r = gen(modes[4][1]);
    const f = ground(r);
    const W = f.width;
    let wet = 0;
    for (let y = 0; y < f.height; y++)
      for (let x = 0; x < Math.floor(W / 2); x++) {
        const a = f.cells[y * W + x];
        const b = f.cells[y * W + (W - 1 - x)];
        if (a.water || hurts(a)) wet++;
        expect(!!b.water, `water mirrored at ${x},${y}`).toBe(!!a.water);
        expect(floorHazard(b), `hazard mirrored at ${x},${y}`).toBe(floorHazard(a));
        if (a.kind === 'floor' && b.kind === 'floor') expect(b.floorHeight).toBe(a.floorHeight);
      }
    expect(wet).toBeGreaterThan(0);
  }, 120000);

  it('horde: every gate still reaches the player start on dry ground', () => {
    const r = gen(modes[2][1]);
    const lv = r.level;
    const s = buildSpace(lv);
    const blocked = new Uint8Array(s.spanCount);
    for (let k = 0; k < s.spanCount; k++) {
      if (!Number.isNaN(s.swimTop[k])) blocked[k] = 1;
      const c = lv.floors[s.floorOf[k]]?.cells[s.column[k]];
      if (c && c.kind === 'floor' && hurts(c)) blocked[k] = 1;
    }
    const all = lv.floors.flatMap((f, fi) => f.things.map((t) => ({ t, fi })));
    const start = all.find((x) => x.t.type === 'player_start' || x.t.type === 'start_dm')!;
    const st = cellSpan(s, start.fi, Math.floor(start.t.x), Math.floor(start.t.y));
    const gates = all.filter((x) => x.t.type === 'horde_spawn');
    expect(gates.length).toBeGreaterThan(0);
    for (const g of gates) {
      const from = cellSpan(s, g.fi, Math.floor(g.t.x), Math.floor(g.t.y));
      expect(reachableSpans(s, from, blocked)[st], `gate at ${g.t.x},${g.t.y}`).toBe(1);
    }
  }, 120000);

  it('deathmatch and team: no start on or beside a hazard or in water', () => {
    for (const o of [modes[3][1], modes[4][1]]) {
      const lv = gen(o).level;
      const f = lv.floors[groundIndex(lv)];
      const W = f.width;
      for (const t of f.things.filter((x) => x.type === 'start_dm' || x.type === 'start_red' || x.type === 'start_blue')) {
        const x = Math.floor(t.x);
        const y = Math.floor(t.y);
        expect(f.cells[y * W + x].water).toBeFalsy();
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(hurts(f.cells[(y + dy) * W + x + dx] ?? f.cells[0])).toBe(false);
      }
    }
  }, 120000);

  it('is the same map every time from the same options', () => {
    const o = {
      mode: 'campaign' as const,
      theme: 'horror',
      size: 'medium' as const,
      complexity: 3,
      liquids: 'lots' as const,
      pits: 'some' as const,
      code: 'LQD1-SAM1',
    };
    expect(JSON.stringify(generateMap({ music: false, ...o }).level)).toBe(JSON.stringify(gen(o).level));
  }, 120000);

  it('works over a spread of themes and sizes: the map check passes and nothing is trapped or cut off', () => {
    const spread: Partial<GenOptions>[] = [
      { mode: 'campaign', theme: 'fantasy', size: 'small', complexity: 2, liquids: 'some', pits: 'lots', code: 'LQS1-SPR1' },
      { mode: 'campaign', theme: 'ancient', size: 'medium', complexity: 4, liquids: 'lots', code: 'LQS2-SPR2' },
      { mode: 'campaign', theme: 'postapoc', size: 'large', complexity: 5, liquids: 'some', pits: 'some', code: 'LQS3-SPR3' },
      { mode: 'campaign', theme: 'western', size: 'medium', complexity: 3, pits: 'some', code: 'LQS4-SPR4' },
    ];
    for (const o of spread) {
      const r = gen(o);
      expect(r.ok, o.code).toBe(true);
      expect(safety(r), o.code).toEqual({ traps: 0, cut: 0 });
    }
  }, 300000);

  // Found while building (2026-12-13): lots of liquids on a huge horror map flooded a room behind a switch door and narrowed
  // the dry floor so props blocked the switch or the exit, and the build check failed where the same attempt without liquids passed.
  it('a liquid-heavy huge map still passes the build check wherever the same attempt passes without liquids', () => {
    const base: Partial<GenOptions> = { mode: 'campaign', theme: 'horror', size: 'huge', complexity: 4, code: 'LQTM-HORR', music: false };
    for (const attempt of [0, 2]) {
      const dry = buildOnce(normalizeOptions(base), DEFAULT_CONTEXT, attempt);
      const wet = buildOnce(normalizeOptions({ ...base, liquids: 'lots', pits: 'lots' }), DEFAULT_CONTEXT, attempt);
      expect(dry.check.ok, `attempt ${attempt} without liquids`).toBe(true);
      expect(wet.check.failures, `attempt ${attempt} with liquids`).toEqual([]);
      expect(wet.environment!.liquids.length, `attempt ${attempt}: liquids made`).toBeGreaterThan(0);
    }
  }, 300000);
});
