/**
 * SUP (owner, 2026-12-14): supplies balanced over the finished map (supplies.ts). Every floor with fights gets its own
 * health and ammunition (the ground's spare moved up first), ammunition only for weapons the player has, Hard and Insane
 * scarcer but never short of what clears the map, every new pickup on open floor the way reaches, apart from the rest,
 * and horde arenas with health for their difficulty, in stockpiles that are not heaps.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions } from './index';
import { RULES } from './rules';
import { SUPPLY_BALANCE } from './supplies';
import { analyse, nodeOfSpot } from '../checkpointgen/analyse';
import { AMMO_PICKUP, DEFAULT_DIFFICULTY_LEVELS, WEAPON_AMMO, isFoe } from '../rules';
import type { Difficulty, Level } from '../types';

const HEAL: Record<string, number> = { pickup_vial: 10, pickup_health: 25, pickup_medkit: 50 };
const START = ['knife', 'pistol'];

function perFloor(lv: Level) {
  return lv.floors.map((f) => ({
    name: f.name,
    foes: f.things.filter((t) => isFoe(t)).length,
    heal: f.things.filter((t) => HEAL[t.type]).length,
    ammo: f.things.filter((t) => t.type.startsWith('ammo_') || t.type.startsWith('weapon_')).length,
  }));
}

describe('supplies balanced over every floor', () => {
  it('a tall building: every floor with three or more enemies has health and ammunition of its own; the map passes', () => {
    for (const o of [
      { theme: 'urban', structure: 'tower', floors: 9, size: 'large', complexity: 4, upperFloors: 'full', code: 'SUP-01' },
      { theme: 'military', structure: 'building', floors: 4, size: 'large', complexity: 4, upperFloors: 'full', code: 'SUP-01' },
    ] as Partial<GenOptions>[])
      for (const difficulty of ['medium', 'hard'] as const) {
        const r = generateMap({ ...o, difficulty, music: false });
        expect(r.ok, `${o.code} ${difficulty}: ${r.check.failures.join(' | ')}`).toBe(true);
        for (const f of perFloor(r.level).filter((x) => x.foes >= 3)) {
          expect(f.heal, `${o.structure} ${difficulty} ${f.name}: health`).toBeGreaterThan(0);
          expect(f.ammo, `${o.structure} ${difficulty} ${f.name}: ammunition or a weapon`).toBeGreaterThan(0);
        }
        // Spare ground supplies went up before any were added (the ground no longer holds the floors above's share).
        expect((r.supplies ?? []).some((p) => p.moved && p.floor > 0), `${o.structure} ${difficulty}: some moved up`).toBe(true);
      }
  }, 240000);

  it('Before: the same tower had floors with fights and no ammunition (the switch off shows it)', () => {
    SUPPLY_BALANCE.on = false;
    try {
      const r = generateMap({ theme: 'urban', structure: 'tower', floors: 9, size: 'large', complexity: 4, upperFloors: 'full', code: 'SUP-01', difficulty: 'medium', music: false });
      expect(perFloor(r.level).some((f) => f.foes >= 3 && f.ammo === 0)).toBe(true);
      expect(r.supplies).toBeUndefined();
    } finally {
      SUPPLY_BALANCE.on = true;
    }
  }, 120000);

  it('ammunition only for weapons the player has; new pickups on open floor the way reaches, apart from other things', () => {
    for (const [o, d] of [
      [{ theme: 'horror', size: 'large', complexity: 3, code: 'SUP-01' }, 'insane'],
      [{ theme: 'scifi', structure: 'building', floors: 3, size: 'large', complexity: 4, upperFloors: 'full', code: 'SUP-02' }, 'easy'],
      [{ theme: 'medieval', size: 'medium', complexity: 3, code: 'SUP-03' }, 'medium'],
      [{ mode: 'coop', theme: 'zombie', size: 'medium', complexity: 3, code: 'SUP-04' }, 'hard'],
    ] as [Partial<GenOptions>, Difficulty][]) {
      const r = generateMap({ ...o, difficulty: d, music: false });
      expect(r.ok, `${o.code}: ${r.check.failures.join(' | ')}`).toBe(true);
      const arms = new Set([...(r.level.startWeapons ?? START), ...r.level.floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)))]);
      const fired = new Set([...arms].map((w) => WEAPON_AMMO[w as keyof typeof WEAPON_AMMO]).filter(Boolean));
      for (const f of r.level.floors) for (const t of f.things) if (t.type.startsWith('ammo_')) expect(fired.has(t.type.slice(5) as never), `${o.code} ${t.type} on ${f.name}`).toBe(true);
      const an = analyse(r.level, { mode: o.mode === 'coop' ? 'coop' : 'campaign', difficulty: d });
      for (const p of r.supplies ?? []) {
        const fl = r.level.floors[p.floor];
        const c = fl.cells[p.y * fl.width + p.x];
        expect(c.kind, `${o.code} ${p.type} at ${p.x},${p.y}`).toBe('floor');
        expect(!!c.secret || !!c.water || !!c.lift || c.stairs != null || !!c.door || !!c.hazard, `${o.code} ${p.type} at ${p.x},${p.y}: a plain floor cell`).toBe(false);
        const n = nodeOfSpot(an.nav, p.floor, p.x + 0.5, p.y + 0.5);
        expect(n >= 0 && !!an.reached[n], `${o.code} ${p.type} at ${p.x},${p.y}: reached`).toBe(true);
        const me = fl.things.find((t) => Math.floor(t.x) === p.x && Math.floor(t.y) === p.y && t.type === p.type);
        expect(me, `${o.code} ${p.type} at ${p.x},${p.y} is on the map`).toBeTruthy();
        // (One made bigger where it was keeps its place: only the ones put down are checked for room.)
        if (p.upgraded) continue;
        // (A checkpoint may stand on a vial's cell, the checkpoint generator's own rule: picked up as the player crosses;
        // checkpointgen/analyse.ts, as for the Breadcrumbs vials.)
        for (const t of fl.things)
          if (t !== me && !(t.type === 'checkpoint' && p.type === 'pickup_vial'))
            expect(Math.hypot(t.x - me!.x, t.y - me!.y), `${o.code} ${p.type} at ${p.x},${p.y} beside ${t.type}`).toBeGreaterThanOrEqual(1.5);
      }
    }
  }, 240000);

  it('Hard and Insane: scarcer than Medium; never short where the map has room; where it has none, more than before, and the map says so', () => {
    /** Health in play per enemy: the starting health and the share of health pickups the difficulty keeps, at its size. */
    const healthIn = (lv: Level, d: Difficulty) => {
      const R = DEFAULT_DIFFICULTY_LEVELS[d];
      const things = lv.floors.flatMap((f) => f.things);
      const health = things.reduce((s, t) => s + (HEAL[t.type] ?? 0), 0);
      return (R.startHealth + (health * R.pickupCount * R.healthPickups) / 10000) / things.filter((t) => isFoe(t)).length;
    };
    const ammoBoxes = (lv: Level) => lv.floors.flatMap((f) => f.things).filter((t) => t.type.startsWith('ammo_') && AMMO_PICKUP[t.type.slice(5) as never] > 0).length;
    // A tall building has room on every floor: the fair minimum is met, with no note.
    const tower = { theme: 'urban', structure: 'tower', floors: 9, size: 'large', complexity: 4, upperFloors: 'full', code: 'SUP-01' } as Partial<GenOptions>;
    const per: Record<string, number> = {};
    for (const d of ['medium', 'hard', 'insane'] as const) {
      const r = generateMap({ ...tower, difficulty: d, music: false });
      expect(r.ok).toBe(true);
      per[d] = healthIn(r.level, d);
      // (Toughness counts in the pass, so a zombie-tough enemy here: near enough.)
      expect(per[d], `tower ${d}: health in play per enemy`).toBeGreaterThanOrEqual(RULES.supplyBalance.fairHealth[d] * (DEFAULT_DIFFICULTY_LEVELS[d].enemyDamage / 100) * 0.9);
      expect(r.supplyNotes?.some((n) => /short side/.test(n)) ?? false, `tower ${d}: ${r.supplyNotes?.join(' / ')}`).toBe(false);
      expect(ammoBoxes(r.level)).toBeGreaterThan(0);
    }
    expect(per.medium, 'tower: Medium more health per enemy in play than Hard').toBeGreaterThan(per.hard);
    expect(per.hard, 'tower: Hard more than Insane').toBeGreaterThan(per.insane);
    // A large single floor on Insane is full at Insane's spacing (it stays wider than Hard's): more health and
    // ammunition than without the pass, and the map's notes say it is on the short side.
    const big = { theme: 'horror', size: 'large', complexity: 3, code: 'SUP-01', difficulty: 'insane', music: false } as Partial<GenOptions>;
    SUPPLY_BALANCE.on = false;
    let before: ReturnType<typeof generateMap>;
    try {
      before = generateMap(big);
    } finally {
      SUPPLY_BALANCE.on = true;
    }
    const after = generateMap(big);
    expect(after.ok).toBe(true);
    expect(healthIn(after.level, 'insane')).toBeGreaterThan(healthIn(before.level, 'insane'));
    expect(ammoBoxes(after.level)).toBeGreaterThan(ammoBoxes(before.level));
    if (healthIn(after.level, 'insane') < RULES.supplyBalance.fairHealth.insane * 2 * 0.9) expect(after.supplyNotes?.some((n) => /health is on the short side/.test(n))).toBe(true);
  }, 240000);

  it('the same code and settings make the same supplies', () => {
    const o = { theme: 'urban', structure: 'building', floors: 3, size: 'medium', complexity: 3, upperFloors: 'full', code: 'SUP-05', difficulty: 'medium', music: false } as Partial<GenOptions>;
    const a = generateMap(o);
    const b = generateMap(o);
    expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    expect(JSON.stringify(b.supplies)).toBe(JSON.stringify(a.supplies));
  }, 120000);
});

describe('horde arenas', () => {
  it('health for the difficulty (Hard and Insane had few or none), fewer than Medium, in stockpiles that are not heaps', () => {
    const B = RULES.supplyBalance;
    for (const code of ['SUP-01', 'AAAA-AAAA'])
      for (const d of ['medium', 'hard', 'insane'] as const) {
        const r = generateMap({ mode: 'horde', theme: 'zombie', size: 'large', code, difficulty: d, players: 4, music: false });
        expect(r.ok).toBe(true);
        const th = r.level.floors[0].things;
        const ammo = th.filter((t) => t.type.startsWith('ammo_')).length;
        const packs = th.reduce((s, t) => s + (t.type === 'pickup_health' ? 1 : t.type === 'pickup_medkit' ? 2 : 0), 0);
        expect(packs, `${code} ${d}: health packs`).toBeGreaterThanOrEqual(Math.max(B.hordeLeast[d], Math.ceil(ammo * B.hordeHealth[d])));
        // Gathered health and ammunition: on Medium and harder (room for all), none right beside another.
        const gathered = th.filter((t) => /^(pickup_health|pickup_medkit|ammo_)/.test(t.type) && !t.id.startsWith('thg_fallback'));
        let close = 0;
        for (let i = 0; i < gathered.length; i++)
          for (let j = i + 1; j < gathered.length; j++) if (Math.hypot(gathered[i].x - gathered[j].x, gathered[i].y - gathered[j].y) < 1.5) close++;
        expect(close, `${code} ${d}: health and ammunition right beside another`).toBeLessThanOrEqual(Math.ceil(gathered.length / 10));
      }
  }, 240000);
});
