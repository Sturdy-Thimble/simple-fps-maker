/**
 * ENV (owner, 2026-12-13, section 4): levels under a generated map, reached by stairs (underground.ts).
 *
 * Checked with the game's own space (space.ts) and the real game (headless.ts): absent, the map is exactly as before;
 * a basement (and with 'deep' a second level under it) is a floor below the map, sorted under it, joined by stairs
 * both ways to the player's start; every walkable cell down there is reached and leads back; the floors above lose
 * nothing; fights and supplies are down there; it survives a save and load; the player walks down and back up.
 */
import { describe, expect, it } from 'vitest';
import { createProject, defaultSettings } from '../defaults';
import { normalizeProject, serializeProject } from '../normalize';
import { headlessGame } from '../playable/headless';
import { setMapPlayerStart } from '../maps';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import type { Level, WeaponId } from '../types';
import { WEAPON_AMMO } from '../rules';
import { DEFAULT_CONTEXT, generateMap, type GenOptions, type GenResult } from './index';
import { addGenerated } from './project';
import { addUnderground } from './underground';
import { Rng } from '../../music/rng';

const gen = (o: Partial<GenOptions>): GenResult => generateMap({ mode: 'campaign', music: false, ...o });

/** Every span the player can walk from to `target` (the reverse of reachableSpans). */
function leadsTo(space: Space, target: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  seen[target] = 1;
  const stack = [target];
  while (stack.length) {
    const t = stack.pop()!;
    const c = space.column[t];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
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

function startOf(level: Level): { f: number; x: number; y: number } {
  for (let f = 0; f < level.floors.length; f++)
    for (const t of level.floors[f].things) if (t.type === 'player_start' || t.type === 'start_coop') return { f, x: Math.floor(t.x), y: Math.floor(t.y) };
  throw new Error('no start');
}

/** The basement floors (elevation below 0). */
const basements = (level: Level) => level.floors.filter((f) => f.elevation < 0);

/** For each basement: its walkable cells, how many are reached from the start and lead back. */
function joined(level: Level): { floor: string; walk: number; both: number }[] {
  const space = buildSpace(level);
  const s = startOf(level);
  const start = cellSpan(space, s.f, s.x, s.y);
  expect(start).toBeGreaterThanOrEqual(0);
  const reach = reachableSpans(space, start);
  const back = leadsTo(space, start);
  const out: { floor: string; walk: number; both: number }[] = [];
  level.floors.forEach((f, fi) => {
    if (f.elevation >= 0) return;
    let walk = 0;
    let both = 0;
    for (let y = 0; y < f.height; y++)
      for (let x = 0; x < f.width; x++) {
        const c = f.cells[y * f.width + x];
        if (c.kind !== 'floor' || c.window) continue;
        walk++;
        const sp = cellSpan(space, fi, x, y);
        if (sp >= 0 && reach[sp] && back[sp]) both++;
      }
    out.push({ floor: f.name, walk, both });
  });
  return out;
}

const BASE: Partial<GenOptions> = { theme: 'urban', size: 'medium', complexity: 3, code: 'UNDR-0001' };

describe('ENV underground: levels under a generated map', () => {
  it('absent (or for a mode that has none): the map exactly as before', () => {
    const plain = gen(BASE);
    expect(JSON.stringify(gen({ ...BASE, undergroundKind: 'auto' }).level)).toBe(JSON.stringify(plain.level));
    // The pass itself leaves a result alone when no levels are asked, and for horde/deathmatch/team says why.
    const o = { ...plain.options, underground: undefined };
    expect(addUnderground({ result: plain, options: o, ctx: {} as never, generate: gen as never, rng: new Rng(1) }).result).toBe(plain);
    const horde = gen({ ...BASE, mode: 'horde', underground: 'basement' });
    expect(basements(horde.level)).toHaveLength(0);
    expect(horde.environment?.underground ?? []).toEqual([]);
    expect(horde.environment?.notes.join(' ')).toMatch(/campaign and co-op/);
  });

  it('basement: one floor under the map, joined by stairs both ways, with fights and supplies; the map above unharmed', () => {
    const plain = gen(BASE);
    const r = gen({ ...BASE, underground: 'basement' });
    expect(r.ok).toBe(true);
    const under = basements(r.level);
    expect(under, JSON.stringify(r.environment?.notes)).toHaveLength(1);
    const els = r.level.floors.map((f) => f.elevation);
    expect([...els].sort((a, b) => a - b)).toEqual(els);
    expect(under[0].name).toMatch(/^Basement: /);
    expect(r.environment?.underground).toHaveLength(1);
    expect(r.environment!.underground[0].name).toBe(under[0].name);
    expect(r.summary.line).toContain('a basement (');
    expect(r.level.description).toBe(r.summary.line);
    for (const j of joined(r.level)) expect(j.both, j.floor).toBe(j.walk);
    expect(under[0].things.some((t) => t.type.startsWith('enemy_'))).toBe(true);
    expect(under[0].things.some((t) => /^(ammo_|pickup_|weapon_)/.test(t.type))).toBe(true);
    expect(under[0].things.some((t) => /^(player_start|start_|exit|checkpoint|key_)/.test(t.type))).toBe(false);
    // The map above: the same map (same things, same cells but the stairwell's few), at the same place in the list.
    const g0 = plain.level.floors[0];
    const g1 = r.level.floors[1];
    expect(g1.elevation).toBe(0);
    expect(JSON.stringify(g1.things)).toBe(JSON.stringify(g0.things));
    let changed = 0;
    for (let k = 0; k < g0.cells.length; k++) if (JSON.stringify(g0.cells[k]) !== JSON.stringify(g1.cells[k])) changed++;
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThanOrEqual(20);
  }, 120_000);

  it('deep: two levels under the map, the second under the first, both joined', () => {
    const r = gen({ theme: 'military', size: 'large', complexity: 4, code: 'UNDR-0002', underground: 'deep' });
    expect(r.ok).toBe(true);
    const under = basements(r.level);
    expect(under, JSON.stringify(r.environment?.notes)).toHaveLength(2);
    expect(r.level.floors[0].elevation).toBeLessThan(r.level.floors[1].elevation);
    expect(r.level.floors[1].elevation).toBeLessThan(0);
    expect(r.level.floors[0].name).toMatch(/^Basement 2: /);
    expect(r.environment?.underground.map((u) => u.name)).toEqual([r.level.floors[1].name, r.level.floors[0].name]);
    for (const j of joined(r.level)) expect(j.both, j.floor).toBe(j.walk);
    for (const f of under) expect(f.things.some((t) => t.type.startsWith('enemy_'))).toBe(true);
  }, 300_000);

  it('a building (several storeys) and a co-op map get one too; the storeys keep their floor numbers', () => {
    const b = gen({ theme: 'urban', size: 'large', complexity: 3, structure: 'building', floors: 3, code: 'UNDR-0001', underground: 'basement' });
    expect(b.ok).toBe(true);
    expect(basements(b.level), JSON.stringify(b.environment?.notes)).toHaveLength(1);
    for (const j of joined(b.level)) expect(j.both, j.floor).toBe(j.walk);
    for (const p of b.storeys ?? []) expect(b.level.floors[p.floor].elevation).toBeGreaterThanOrEqual(0);
    const c = gen({ theme: 'industrial', size: 'medium', complexity: 3, mode: 'coop', code: 'UNDR-0001', underground: 'basement', undergroundKind: 'sewer' });
    expect(c.ok).toBe(true);
    const under = basements(c.level);
    expect(under, JSON.stringify(c.environment?.notes)).toHaveLength(1);
    expect(under[0].name).toBe('Basement: Sewer tunnels');
    expect(under[0].things.some((t) => /^start_/.test(t.type))).toBe(false);
    for (const j of joined(c.level)) expect(j.both, j.floor).toBe(j.walk);
  }, 300_000);

  it('the same code and options give the same map; a save and load keeps the levels', () => {
    const o = { ...BASE, underground: 'basement' as const };
    const a = gen(o);
    expect(JSON.stringify(gen(o).level)).toBe(JSON.stringify(a.level));
    const { project, levelId } = addGenerated(createProject('Test'), a);
    const back = normalizeProject(JSON.parse(serializeProject(project))).project.levels.find((l) => l.id === levelId)!;
    expect(back.floors.map((f) => [f.name, f.elevation])).toEqual(a.level.floors.map((f) => [f.name, f.elevation]));
    expect(JSON.stringify(back.floors[0].cells)).toBe(JSON.stringify(a.level.floors[0].cells));
  }, 120_000);

  it('in the game: the player walks up the stairs from the basement and back down, and its enemies are in the game', () => {
    const r = gen({ ...BASE, underground: 'basement' });
    const level: Level = { ...r.level, floors: r.level.floors.map((f) => ({ ...f, things: f.things.filter((t) => !t.type.startsWith('enemy_')) })) };
    const [b, g] = level.floors;
    const W = b.width;
    // The stairs joining them: the newest staircase down there (the highest stairs number).
    let mark = 0;
    for (const c of b.cells) if (c.kind === 'floor' && c.stairs !== undefined) mark = Math.max(mark, c.stairs);
    const run: { x: number; y: number; h: number }[] = [];
    b.cells.forEach((c, i) => {
      if (c.kind === 'floor' && c.stairs === mark) run.push({ x: i % W, y: Math.floor(i / W), h: c.floorHeight });
    });
    expect(run.length).toBeGreaterThanOrEqual(8);
    const lowH = Math.min(...run.map((q) => q.h));
    const highH = Math.max(...run.map((q) => q.h));
    expect(b.elevation + highH).toBeGreaterThanOrEqual(0);
    const mid = (list: typeof run) => ({ x: list.reduce((n, q) => n + q.x, 0) / list.length, y: list.reduce((n, q) => n + q.y, 0) / list.length });
    const lo = mid(run.filter((q) => q.h === lowH));
    const hi = mid(run.filter((q) => q.h === highH));
    const dir = { x: Math.sign(Math.round(hi.x - lo.x)), y: Math.sign(Math.round(hi.y - lo.y)) };
    expect(Math.abs(dir.x) + Math.abs(dir.y)).toBe(1);
    const yaw = Math.atan2(dir.y, dir.x);
    type Inside = { player: { x: number; y: number; z: number; yaw: number }; enemies: { z: number }[] };
    const walk = (f: number, x: number, y: number, face: number) => {
      const g0 = headlessGame(setMapPlayerStart(level, level.floors[f].id, { x, y }), { settings: defaultSettings('ug', level.id) });
      g0.simulate({}, 0.05);
      const p = (g0 as unknown as Inside).player;
      p.yaw = face;
      const z0 = p.z;
      for (let t = 0; t < 6; t += 0.1) g0.simulate({ forward: 1 }, 0.1);
      return { z0, z: p.z };
    };
    // Up: from the floor the stairs start on, one cell before the lowest stair, up them and out onto the floor above.
    const start = run
      .filter((q) => q.h === lowH)
      .map((q) => ({ x: q.x - dir.x, y: q.y - dir.y }))
      .find((q) => b.cells[q.y * W + q.x].kind === 'floor')!;
    expect(start).toBeDefined();
    const up = walk(0, start.x, start.y, yaw);
    expect(up.z0).toBeLessThan(0);
    expect(up.z).toBeGreaterThanOrEqual(0);
    // Down: from the floor above just past the top of the stairs, back down them into the basement.
    const top = run.filter((q) => q.h === highH).map((q) => ({ x: q.x + dir.x, y: q.y + dir.y }))[0];
    expect(g.cells[top.y * W + top.x].kind).toBe('floor');
    const down = walk(1, top.x, top.y, yaw + Math.PI);
    expect(down.z0).toBeGreaterThanOrEqual(0);
    expect(down.z).toBeLessThan(0);
    // The basement's enemies are in the game, down there.
    const game = headlessGame(r.level, { settings: defaultSettings('ug', r.level.id) });
    game.simulate({}, 0.1);
    expect((game as unknown as Inside).enemies.some((e) => e.z < 0)).toBe(true);
  }, 120_000);
  // Regression (found by the overhaul's map validation, 2026-12-13): a basement cut at the map's edge walled its open
  // floor there but kept an acid pool's hazard on the wall; loading dropped it, so the map saved was not the map made.
  it('save and load keep a map with a basement exactly as made (no wall keeps a hazard or stairs)', () => {
    const r = generateMap({ mode: 'campaign', music: false, theme: 'urban', structure: 'tower', floors: 7, size: 'large', complexity: 4, upperFloors: 'full', underground: 'basement', code: 'VAL-02' });
    expect(r.ok).toBe(true);
    expect(r.level.floors.some((f) => f.elevation < 0)).toBe(true);
    for (const f of r.level.floors) for (const c of f.cells) if (c.kind !== 'floor') expect(c.hazard === undefined && c.stairs === undefined && c.water === undefined).toBe(true);
    const proj = createProject('Basement', r.level);
    const back = normalizeProject(JSON.parse(JSON.stringify(proj)));
    expect(back.repairs).toEqual([]);
    expect(JSON.stringify(back.project.levels[0])).toBe(JSON.stringify(proj.levels[0]));
  }, 120_000);
  // Regression SUP-13 (found by the supplies round's map validation, 2026-12-14): the same edge walling kept a secret
  // passage's flag on the wall (column 0 of a lab basement on Easy); loading drops it on anything but floor.
  it('save and load keep a basement whose edge cut a secret passage (no wall keeps a secret or window flag)', () => {
    const r = generateMap({ mode: 'campaign', music: false, theme: 'scifi', structure: 'building', floors: 3, size: 'large', complexity: 4, upperFloors: 'full', underground: 'basement', undergroundKind: 'lab', code: 'VAL-01', difficulty: 'easy' });
    expect(r.ok).toBe(true);
    expect(r.level.floors.some((f) => f.elevation < 0)).toBe(true);
    for (const f of r.level.floors) for (const c of f.cells) if (c.kind !== 'floor') expect(c.secret === undefined && c.window === undefined).toBe(true);
    const proj = createProject('Basement', r.level);
    const back = normalizeProject(JSON.parse(JSON.stringify(proj)));
    expect(back.repairs).toEqual([]);
    expect(JSON.stringify(back.project.levels[0])).toBe(JSON.stringify(proj.levels[0]));
  }, 300_000);
  // Regression SUP-14 (found by the supplies round's map validation, 2026-12-14): the level under the map is made with
  // its own start weapons, and kept their ammunition (heavy rounds) under a map where no weapon fires them.
  it('every ammunition box under the map is for a weapon the player can have; the supplies list follows the floors', () => {
    const r = generateMap({ mode: 'campaign', music: false, theme: 'urban', structure: 'tower', floors: 7, size: 'large', complexity: 4, upperFloors: 'full', underground: 'basement', code: 'VAL-02', difficulty: 'medium' });
    expect(r.ok).toBe(true);
    const lv = r.level;
    const arms = new Set([...(lv.startWeapons ?? DEFAULT_CONTEXT.startArms), ...lv.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)))]);
    const fired = new Set([...arms].map((w) => WEAPON_AMMO[w as WeaponId]).filter(Boolean));
    const boxes = lv.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('ammo_') && t.type !== 'ammo_all' && t.type !== 'ammo_pack'));
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.filter((t) => !fired.has(t.type.slice(5) as never)).map((t) => t.type)).toEqual([]);
    for (const p of r.supplies ?? []) expect(lv.floors[p.floor].things.some((t) => t.type === p.type && Math.floor(t.x) === p.x && Math.floor(t.y) === p.y)).toBe(true);
  }, 300_000);
});
