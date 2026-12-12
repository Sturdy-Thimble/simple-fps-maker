/**
 * FL (owner 2026-12-12: "enemies are also able to shoot through floor"). A storey's floor lies right on the ceiling of
 * the room below it (in the space model, two spans that only touch: every floor of a generated building is built so).
 * Nothing solid lies between the two, so sight lines, bullets, fireballs, rockets, grenades and blasts, all tested
 * point by point, went straight through it.
 *
 * In the real game (headless.ts: the game's own Game class, no screen): enemies above and below the player, straight
 * and diagonally, with such a floor between them do not see, shoot or hurt them, and neither do the player's own shots
 * or blasts; while through an opening (a stairwell's top), over a gallery's edge and on the same floor they still do.
 */
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_CELL, createLevel, defaultSettings } from '../project/defaults';
import { generateMap, type GenOptions } from '../project/generator';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing, placeWindow, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { buildSpace, standHeight } from '../project/space';
import { emptyLevelStory } from '../project/story';
import { isEnemy } from '../project/things';
import { floorHazard } from '../project/powers';
import { FLOOR_SPACING, OPEN, SKY, type Floor, type Level } from '../project/types';
import type { Game } from './game';
import { UNIT } from './enemies';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const W = 24;
const H = 12;

type Kind = 'soldier' | 'gunner' | 'demon' | 'alien' | 'zombie';
/** [kind, x, y, floor index]: placed at the middle of cell (x, y), speed 0 (it stays there). */
type Placed = readonly [Kind, number, number, number];

const cells = (f: Floor, x0: number, x1: number, y0: number, y1: number) => {
  const out: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * f.width + x);
  return out;
};

/**
 * Two storeys as the generator builds them: the ground floor's ceiling at FLOOR_SPACING, the upper floor lying on it.
 * `hole`: an opening in the upper floor (a stairwell's top) over x 10..13, y 4..7. `gallery`: east of x 14 the ground
 * floor is a tall hall (ceiling FLOOR_SPACING + 8) with nothing built above it, which the upper floor (a mezzanine)
 * overlooks from its edge at x 13. `balcony`: east of x 14 the ground floor is an open-air yard, and the upper floor
 * has a balcony over it at x 14..15 (open to the sky). `window`: on the upper floor a wall across x 12 with a large
 * window at y 4..6.
 */
function storeys(o: {
  hole?: boolean;
  gallery?: boolean;
  balcony?: boolean;
  window?: boolean;
  enemies: readonly Placed[];
  start: readonly [number, number, number];
  yaw?: number;
}): Level {
  let level = createLevel('floors', W, H);
  level = addFloor(level, 'top').level;
  const [f0, f1] = level.floors;
  expect(f1.elevation).toBe(FLOOR_SPACING);
  level = editFloor(level, f0.id, (f) => createRoom(f, { x: 0, y: 0, w: W, h: H }, { ...tex, ceilingHeight: FLOOR_SPACING }));
  level = editFloor(level, f1.id, (f) => createRoom(f, { x: 0, y: 0, w: W, h: H }, { ...tex, ceilingHeight: 8 }));
  if (o.hole) level = editFloor(level, f1.id, (f) => updateCells(f, cells(f, 10, 13, 4, 7), (c) => ({ ...c, floor: OPEN })));
  if (o.gallery) {
    level = editFloor(level, f0.id, (f) => updateCells(f, cells(f, 14, W - 2, 1, H - 2), (c) => ({ ...c, ceilingHeight: FLOOR_SPACING + 8 })));
    level = editFloor(level, f1.id, (f) => updateCells(f, cells(f, 14, W - 1, 0, H - 1), () => EMPTY_CELL));
  }
  if (o.balcony) {
    level = editFloor(level, f0.id, (f) => updateCells(f, cells(f, 14, W - 2, 1, H - 2), (c) => ({ ...c, ceiling: SKY })));
    level = editFloor(level, f1.id, (f) => updateCells(f, cells(f, 14, 15, 1, H - 2), (c) => ({ ...c, ceiling: SKY })));
    level = editFloor(level, f1.id, (f) => updateCells(f, cells(f, 16, W - 1, 0, H - 1), () => EMPTY_CELL));
  }
  if (o.window) {
    level = editFloor(level, f1.id, (f) => updateCells(f, cells(f, 12, 12, 1, H - 2), (c) => ({ ...c, kind: 'wall' })));
    for (const y of [4, 5, 6])
      level = editFloor(level, f1.id, (f) => {
        const w = placeWindow(f, { x: 12, y }, 'large');
        if (typeof w === 'string') throw new Error(w);
        return w;
      });
  }
  o.enemies.forEach(([kind, x, y, fl], i) => {
    level = editFloor(level, level.floors[fl].id, (f) => placeThing(f, `enemy_${kind}`, { x, y }, 0, `e${i}`, { speed: 0, aggression: 100 }));
  });
  const [sx, sy, sf] = o.start;
  return setMapPlayerStart(level, level.floors[sf].id, { x: sx, y: sy }, o.yaw ?? 0);
}

interface Inside {
  player: { x: number; y: number; z: number; yaw: number; pitch: number; eyeZ: number };
  enemies: { id: string; x: number; y: number; z: number; health: number; seesPlayer: boolean; mode: string; def: { height: number } }[];
  rockets: unknown[];
  health: number;
}
const inside = (g: Game) => g as unknown as Inside;

function play(level: Level): Game {
  const g = headlessGame(level, { settings: defaultSettings('floors', level.id) });
  g.simulate({}, 0.1);
  expect(inside(g).enemies.length, 'every enemy is in the game').toBeGreaterThan(0);
  return g;
}

/** Wake every enemy and let them have `seconds` at the player; how much the player was hurt, and who saw them. */
function fight(g: Game, seconds: number): { hurt: number; saw: string[] } {
  const before = inside(g).health;
  g.wakeAll();
  const saw = new Set<string>();
  for (let t = 0; t < seconds; t += 0.25) {
    g.simulate({}, 0.25);
    for (const e of inside(g).enemies) if (e.seesPlayer) saw.add(e.id);
  }
  return { hurt: before - inside(g).health, saw: [...saw] };
}

/** Face the middle of an enemy (yaw and pitch) from the player's eye. */
function faceEnemy(g: Game, id: string, at = 0.5): void {
  const { player: p, enemies } = inside(g);
  const e = enemies.find((q) => q.id === id)!;
  p.yaw = Math.atan2(e.y - p.y, e.x - p.x);
  p.pitch = Math.atan2((e.z + e.def.height * at - p.eyeZ) * UNIT, Math.hypot(e.x - p.x, e.y - p.y));
}

const healthOf = (g: Game, id: string) => inside(g).enemies.find((e) => e.id === id)!.health;

describe('FL: enemies on another storey, a floor between (FL-1)', () => {
  // The player upstairs; soldiers, a gunner, a fire demon and an alien below: right under them and off to the side.
  const below: Placed[] = [
    ['soldier', 6, 5, 0],
    ['gunner', 9, 7, 0],
    ['demon', 3, 8, 0],
    ['alien', 12, 3, 0],
    ['soldier', 15, 9, 0],
  ];

  it('below the player: none sees them, none hurts them', () => {
    const g = play(storeys({ enemies: below, start: [6, 5, 1] }));
    expect(inside(g).player.z).toBe(FLOOR_SPACING);
    const { hurt, saw } = fight(g, 10);
    expect(saw, 'enemies that saw the player through the floor').toEqual([]);
    expect(hurt, 'damage taken through the floor').toBe(0);
  });

  it('above the player: none sees them, none hurts them', () => {
    const above = below.map(([k, x, y]) => [k, x, y, 1] as const);
    const g = play(storeys({ enemies: above, start: [6, 5, 0] }));
    expect(inside(g).player.z).toBe(0);
    const { hurt, saw } = fight(g, 10);
    expect(saw).toEqual([]);
    expect(hurt).toBe(0);
  });

  it('the same enemies on the same floor do see and hurt the player (the control)', () => {
    const level = storeys({ enemies: below.map(([k, x, y]) => [k, x, y, 1] as const), start: [6, 5, 1] });
    const { hurt, saw } = fight(play(level), 10);
    expect(saw.length).toBeGreaterThan(0);
    expect(hurt).toBeGreaterThan(0);
  });

  it('the sight line itself: blocked through the floor, straight down and slanting, both ways', () => {
    const g = play(storeys({ enemies: [['zombie', 2, 2, 0]], start: [6, 5, 1] }));
    const up = FLOOR_SPACING;
    for (const [dx, dy] of [
      [0, 0],
      [0.3, 0.2],
      [3, 1],
      [-6, 4],
    ])
      for (const [a, b] of [
        [5, up + 5],
        [up + 5, 5],
        [9.9, up + 0.1],
      ]) {
        expect(g.lineClear(6.5, 5.5, a, 6.5 + dx, 5.5 + dy, b), `(${dx}, ${dy}) from ${a} to ${b}`).toBe(false);
      }
    // Along one floor it is clear, as before.
    expect(g.lineClear(6.5, 5.5, up + 5, 12.5, 8.5, up + 3)).toBe(true);
    expect(g.lineClear(6.5, 5.5, 5, 12.5, 8.5, 3)).toBe(true);
  });
});

describe("FL: the player's own shots and blasts through a floor (FL-1)", () => {
  // A zombie below, three cells off; the player upstairs aims at it through the floor.
  const level = () => storeys({ enemies: [['zombie', 9, 5, 0]], start: [6, 5, 1] });

  for (const weapon of ['pistol', 'shotgun', 'minigun', 'plasma', 'shortbow'] as const)
    it(`${weapon}: does not hurt the zombie through the floor`, () => {
      const g = play(level());
      g.giveWeapon(weapon);
      g.simulate({ weapon }, 0.6);
      const full = healthOf(g, 'e0');
      faceEnemy(g, 'e0');
      g.simulate({ fire: true }, 1.5);
      g.simulate({}, 1);
      expect(healthOf(g, 'e0'), `${weapon} through the floor`).toBe(full);
    });

  for (const weapon of ['rocket', 'grenade'] as const)
    it(`${weapon}: its blast on the floor above does not reach the zombie below, nor does it fall through`, () => {
      const g = play(level());
      g.giveWeapon(weapon);
      g.simulate({ weapon }, 0.6);
      const full = healthOf(g, 'e0');
      // At the zombie's feet: through the floor it would land right on it.
      faceEnemy(g, 'e0', 0);
      g.simulate({ fire: true }, 0.05);
      g.simulate({}, 4);
      expect(inside(g).rockets).toEqual([]);
      expect(healthOf(g, 'e0'), `${weapon} through the floor`).toBe(full);
      expect(inside(g).player.z).toBe(FLOOR_SPACING);
    });
});

describe('FL: positive controls: openings, gallery edges and windows still let shots through (FL-1)', () => {
  it('through an opening (a stairwell top): the soldier below sees and hurts the player at its edge', () => {
    const g = play(storeys({ hole: true, enemies: [['soldier', 13, 5, 0]], start: [9, 5, 1] }));
    const { hurt, saw } = fight(g, 10);
    expect(saw).toEqual(['e0']);
    expect(hurt).toBeGreaterThan(0);
  });

  it("through an opening: the player's pistol hits the zombie below", () => {
    const g = play(storeys({ hole: true, enemies: [['zombie', 13, 5, 0]], start: [9, 5, 1] }));
    const full = healthOf(g, 'e0');
    faceEnemy(g, 'e0');
    g.simulate({ fire: true }, 1.5);
    expect(healthOf(g, 'e0')).toBeLessThan(full);
  });

  it('through an opening: aim assist helps with the zombie below; through the floor it does not', () => {
    const open = play(storeys({ hole: true, enemies: [['zombie', 13, 5, 0]], start: [9, 5, 1] }));
    faceEnemy(open, 'e0');
    expect(open.assistTarget()?.id).toBe('e0');
    const shut = play(storeys({ enemies: [['zombie', 13, 5, 0]], start: [9, 5, 1] }));
    faceEnemy(shut, 'e0');
    expect(shut.assistTarget()).toBeNull();
  });

  it('over a gallery edge: the soldier in the tall hall sees and hurts the player on the mezzanine; one under it does not see them', () => {
    const hall = play(storeys({ gallery: true, enemies: [['soldier', 18, 5, 0]], start: [13, 5, 1] }));
    const seen = fight(hall, 10);
    expect(seen.saw).toEqual(['e0']);
    expect(seen.hurt).toBeGreaterThan(0);
    const under = play(storeys({ gallery: true, enemies: [['soldier', 8, 5, 0]], start: [13, 5, 1] }));
    const hidden = fight(under, 10);
    expect(hidden.saw).toEqual([]);
    expect(hidden.hurt).toBe(0);
  });

  it('from a balcony: the soldier in the yard below sees and hurts the player; one under the balcony does not see them', () => {
    const yard = fight(play(storeys({ balcony: true, enemies: [['soldier', 19, 5, 0]], start: [15, 5, 1] })), 10);
    expect(yard.saw).toEqual(['e0']);
    expect(yard.hurt).toBeGreaterThan(0);
    const under = fight(play(storeys({ balcony: true, enemies: [['soldier', 14, 5, 0]], start: [15, 5, 1] })), 10);
    expect(under.saw).toEqual([]);
    expect(under.hurt).toBe(0);
  });

  it("from a balcony: the player's pistol hits the zombie in the yard below", () => {
    const g = play(storeys({ balcony: true, enemies: [['zombie', 19, 5, 0]], start: [15, 5, 1] }));
    const full = healthOf(g, 'e0');
    faceEnemy(g, 'e0');
    g.simulate({ fire: true }, 1.5);
    expect(healthOf(g, 'e0')).toBeLessThan(full);
  });

  it('through a window on the upper floor: the soldier behind it sees and hurts the player; with the window walled up it does not', () => {
    const open = fight(play(storeys({ window: true, enemies: [['soldier', 16, 5, 1]], start: [8, 5, 1] })), 10);
    expect(open.saw).toEqual(['e0']);
    expect(open.hurt).toBeGreaterThan(0);
    const walled = fight(play(storeys({ window: true, enemies: [['soldier', 16, 9, 1]], start: [8, 9, 1] })), 10);
    expect(walled.saw).toEqual([]);
    expect(walled.hurt).toBe(0);
  });

  it("over a gallery edge: the player's rocket blast in the hall below hurts the zombie there", () => {
    const g = play(storeys({ gallery: true, enemies: [['zombie', 18, 5, 0]], start: [13, 5, 1] }));
    g.giveWeapon('rocket');
    g.simulate({ weapon: 'rocket' }, 0.6);
    const full = healthOf(g, 'e0');
    faceEnemy(g, 'e0', 0.2);
    g.simulate({ fire: true }, 0.05);
    g.simulate({}, 3);
    expect(healthOf(g, 'e0')).toBeLessThan(full);
  });
});

describe('FL-7: a flier sinks to get under a lower ceiling ahead (a lintel, the floor above a stair down)', () => {
  // The surveillance drone hovers 6 steps up (its fly height). Found on a generated 4-floor building: one hung for good
  // against a doorway's lintel, another at the top of a stair going down under the floor above.
  const DRONE = 'enemy_robot_eye_drone';
  /** Hunt for `seconds`: the least x the drone got to below height `under`, and its height then. */
  function hunt(level: Level, seconds: number, under = Infinity): { x: number; z: number } {
    const g = play(level);
    g.wakeAll();
    let best = { x: Infinity, z: 0 };
    for (let t = 0; t < seconds; t += 0.25) {
      g.simulate({}, 0.25);
      const d = inside(g).enemies.find((e) => e.id === 'd')!;
      if (d.z < under && d.x < best.x) best = { x: d.x, z: d.z };
    }
    return best;
  }
  /** On the ground floor, a wall across x 3 with a gap at y 9..10 keeps the player (at 1, 2) out of the drone's sight. */
  const hide = (f: Floor) => updateCells(f, cells(f, 3, 3, 1, 8), (c) => ({ ...c, kind: 'wall' }));

  it('through a doorway with a lintel 8 steps up, out of a room 14 high', () => {
    let level = createLevel('lintel', W, H);
    const [f0] = level.floors;
    level = editFloor(level, f0.id, (f) => createRoom(f, { x: 0, y: 0, w: W, h: H }, { ...tex, ceilingHeight: 14 }));
    level = editFloor(level, f0.id, (f) => updateCells(f, cells(f, 12, 12, 1, H - 2), (c) => ({ ...c, kind: 'wall' })));
    level = editFloor(level, f0.id, (f) => updateCells(f, cells(f, 12, 12, 5, 5), (c) => ({ ...c, kind: 'floor', ceilingHeight: 8 })));
    level = editFloor(level, f0.id, hide);
    level = editFloor(level, f0.id, (f) => placeThing(f, DRONE, { x: 18, y: 5 }, 0, 'd', { aggression: 100 }));
    level = setMapPlayerStart(level, f0.id, { x: 1, y: 2 }, 0);
    const got = hunt(level, 20);
    expect(got.x, `the drone got through the doorway at x 12 (its least x ${got.x.toFixed(2)}, ${got.z} steps up)`).toBeLessThan(12);
  });

  it('down a stair from the floor above, under the edge of that floor', () => {
    let level = createLevel('stair', W, H);
    level = addFloor(level, 'top').level;
    const [f0, f1] = level.floors;
    level = editFloor(level, f0.id, (f) => createRoom(f, { x: 0, y: 0, w: W, h: H }, { ...tex, ceilingHeight: FLOOR_SPACING }));
    level = editFloor(level, f1.id, (f) => createRoom(f, { x: 0, y: 0, w: W, h: H }, { ...tex, ceilingHeight: 8 }));
    // A stairwell one cell wide along y 5, walled on the ground floor at y 4 and 6 from x 5 to 10: steps 2, 4, 6, 8
    // at x 7..10 under an opening in the upper floor; west of them, under the upper floor, the ground floor (8 steps of
    // headroom from the lowest step, as the generator leaves).
    level = editFloor(level, f0.id, (f) => updateCells(f, [...cells(f, 5, 10, 4, 4), ...cells(f, 5, 10, 6, 6)], (c) => ({ ...c, kind: 'wall' })));
    [2, 4, 6, 8].forEach((h, i) => {
      level = editFloor(level, f0.id, (f) => updateCells(f, cells(f, 7 + i, 7 + i, 5, 5), (c) => ({ ...c, floorHeight: h })));
    });
    level = editFloor(level, f1.id, (f) => updateCells(f, cells(f, 7, 10, 5, 5), (c) => ({ ...c, floor: OPEN })));
    level = editFloor(level, f0.id, hide);
    level = editFloor(level, f1.id, (f) => placeThing(f, DRONE, { x: 14, y: 5 }, 0, 'd', { aggression: 100 }));
    level = setMapPlayerStart(level, f0.id, { x: 1, y: 2 }, 0);
    const space = buildSpace(level);
    expect(standHeight(space, 0, 6.5, 5.5), 'the ground floor west of the stair').toBe(0);
    expect(standHeight(space, 0, 7.5, 5.5), 'the lowest step').toBe(2);
    // On the ground floor (below the upper floor's level), west of the stair: not just to the opening's edge upstairs.
    const got = hunt(level, 20, FLOOR_SPACING);
    expect(got.x, `the drone got off the stair under the upper floor (its least x down there ${got.x.toFixed(2)}, ${got.z} steps up)`).toBeLessThan(6.5);
  });
});

describe('FL: generated buildings of 4 and 5 floors (FL-1)', () => {
  /** The map with its own enemies and story taken out, and `placed` put in (speed 0, so they stay where they are put). */
  function withEnemies(level: Level, placed: readonly Placed[], start?: readonly [number, number, number]): Level {
    let l: Level = { ...level, story: emptyLevelStory(), floors: level.floors.map((f) => ({ ...f, things: f.things.filter((t) => !isEnemy(t.type)) })) };
    placed.forEach(([kind, x, y, fl], i) => {
      l = editFloor(l, l.floors[fl].id, (f) => placeThing(f, `enemy_${kind}`, { x, y }, 0, `e${i}`, { speed: 0, aggression: 100 }));
    });
    return start ? setMapPlayerStart(l, l.floors[start[2]].id, { x: start[0], y: start[1] }, 0) : l;
  }

  const maps: Partial<GenOptions>[] = [
    ...['FLB-1', 'FLB-2', 'FLB-3', 'FLB-4'].map((code): Partial<GenOptions> => ({
      theme: 'horror',
      structure: 'building',
      floors: 4,
      size: 'medium',
      mode: 'campaign',
      code,
    })),
    // A Single building with joined rooms and enemies on every upper floor (V1.01).
    { structure: 'building', floors: 5, place: 'office_tower', theme: 'urban', size: 'medium', mode: 'campaign', complexity: 3, code: 'BLD-OFF-5' },
  ];
  for (const o of maps)
    it(`${o.code}: through a storey's floor nothing sees or hurts the player; through its stairwells and openings sight still goes`, () => {
      const code = o.code!;
      const r = generateMap({ ...o, music: false });
      expect(r.ok).toBe(true);
      const level = r.level;
      expect(level.floors.length).toBe(o.floors);
      const space = buildSpace(level);
      const { width } = space;
      // Where a storey's floor lies on the ceiling below (spans that only touch at its elevation), and where an
      // opening goes through it (one span reaching from below it to above it).
      const at = (x: number, y: number, test: (b: number, t: number) => boolean) => {
        const c = y * width + x;
        for (let k = space.first[c]; k < space.first[c] + space.count[c]; k++) if (test(space.bottom[k], space.top[k])) return true;
        return false;
      };
      const slab = (x: number, y: number, z: number) => at(x, y, (_b, t) => t === z) && at(x, y, (b) => b === z);
      const opening = (x: number, y: number, z: number) => at(x, y, (b, t) => b < z - 1e-6 && t > z + 1e-6);
      // Standing spots: floor cells whose feet are at their floor's elevation.
      const stand = (f: number, x: number, y: number) => {
        const c = level.floors[f].cells[y * width + x];
        return (
          c.kind === 'floor' &&
          c.floor !== OPEN &&
          !c.lift &&
          !c.water &&
          !floorHazard(c) &&
          standHeight(space, f, x + 0.5, y + 0.5) === level.floors[f].elevation
        );
      };

      // 1. Every sight line between standing spots one storey apart (eye to eye): where it passes the storey's floor
      //    height over solid floor, it is blocked; where it passes over an opening it may be clear.
      const g0 = headlessGame(withEnemies(level, []), { settings: defaultSettings('floors', level.id) });
      let through = 0;
      let seenThroughOpenings = 0;
      let slabPairs = 0;
      for (let f = 1; f < level.floors.length; f++) {
        const up = level.floors[f].elevation;
        for (let y = 1; y < space.height - 1; y++)
          for (let x = 1; x < width - 1; x++) {
            if (!stand(f, x, y)) continue;
            for (let dy = -6; dy <= 6; dy += 2)
              for (let dx = -6; dx <= 6; dx += 2) {
                const bx = x + dx;
                const by = y + dy;
                if (bx < 1 || by < 1 || bx >= width - 1 || by >= space.height - 1 || !stand(f - 1, bx, by)) continue;
                const lowEye = level.floors[f - 1].elevation + 5;
                // Where the line passes the floor's height (eye to eye: 5 steps above each floor).
                const k = 5 / (up + 5 - lowEye);
                const cx = x + 0.5 + (bx - x) * k;
                const cy = y + 0.5 + (by - y) * k;
                if (Math.abs(cx - Math.round(cx)) < 0.05 || Math.abs(cy - Math.round(cy)) < 0.05) continue;
                const clear =
                  g0.lineClear(x + 0.5, y + 0.5, up + 5, bx + 0.5, by + 0.5, lowEye) && g0.lineClear(bx + 0.5, by + 0.5, lowEye, x + 0.5, y + 0.5, up + 5);
                if (slab(Math.floor(cx), Math.floor(cy), up)) {
                  slabPairs++;
                  if (clear) through++;
                } else if (opening(Math.floor(cx), Math.floor(cy), up) && clear) seenThroughOpenings++;
              }
          }
      }
      // FL_STATS=file: the counts, a line a map.
      if (process.env.FL_STATS) appendFileSync(process.env.FL_STATS, `${JSON.stringify({ code, slabPairs, through, seenThroughOpenings })}\n`);
      expect(slabPairs, 'pairs with a storey floor between them').toBeGreaterThan(50);
      expect(through, `sight lines through a storey's floor (of ${slabPairs})`).toBe(0);
      expect(seenThroughOpenings, 'sight lines through stairwells and openings').toBeGreaterThan(0);

      // 2. In the game: the player on a storey, soldiers and a fire demon on the floor below under that floor (and the
      //    other way round): none sees or hurts them. Spots where the floor covers the whole box between them.
      const covered = (f: number, ax: number, ay: number, bx: number, by: number) => {
        for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++)
          for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) if (!slab(x, y, level.floors[f].elevation)) return false;
        return true;
      };
      let scenes = 0;
      for (let f = 1; f < level.floors.length && scenes < 2; f++)
        for (let y = 2; y < space.height - 2 && scenes < 2; y++)
          for (let x = 2; x < width - 2 && scenes < 2; x++) {
            if (!stand(f, x, y) || !stand(f - 1, x, y) || !covered(f, x, y, x, y)) continue;
            const near: [number, number][] = [];
            for (const [dx, dy] of [
              [2, 1],
              [-2, 2],
              [3, -1],
              [-1, -3],
            ])
              if (stand(f - 1, x + dx, y + dy) && stand(f, x + dx, y + dy) && covered(f, x, y, x + dx, y + dy)) near.push([x + dx, y + dy]);
            if (near.length < 2) continue;
            const kinds: Kind[] = ['soldier', 'gunner', 'demon'];
            const spots: [number, number][] = [[x, y], ...near.slice(0, 2)];
            for (const [pf, ef] of [
              [f, f - 1],
              [f - 1, f],
            ]) {
              const g = headlessGame(
                withEnemies(
                  level,
                  spots.map(([sx, sy], i) => [kinds[i], sx, sy, ef] as const),
                  [x, y, pf],
                ),
                { settings: defaultSettings('floors', level.id) },
              );
              g.simulate({}, 0.1);
              expect(inside(g).player.z, `${code}: the player stands on floor ${pf}`).toBe(level.floors[pf].elevation);
              const { hurt, saw } = fight(g, 8);
              expect(saw, `${code}: player on floor ${pf} at (${x}, ${y}), enemies on floor ${ef} at ${JSON.stringify(spots)}`).toEqual([]);
              expect(hurt).toBe(0);
            }
            // The control: the same enemies on the player's own floor see and hurt them.
            const same = headlessGame(
              withEnemies(
                level,
                spots.map(([sx, sy], i) => [kinds[i], sx, sy, f] as const),
                [x, y, f],
              ),
              { settings: defaultSettings('floors', level.id) },
            );
            same.simulate({}, 0.1);
            const control = fight(same, 8);
            expect(control.saw.length, `${code}: the control on floor ${f}`).toBeGreaterThan(0);
            expect(control.hurt).toBeGreaterThan(0);
            scenes++;
          }
      expect(scenes, `${code}: places for the in-game check`).toBeGreaterThan(0);
    }, 600_000);
});
