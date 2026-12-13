/**
 * ENV (owner 2026-12-13, levels under a map): a sunken floor (a pool, a pit) on a storey with another storey under it
 * dips into that storey's height band. The mesh painted its sides with the lower storey's cells (a basement's brick
 * round a pool in the ground floor above it). A floor dug down below its own storey paints its own sides now, as the
 * same pool does on a map with nothing under it; everything else is painted as before.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { addFloor } from '../project/maps';
import { buildSpace } from '../project/space';
import type { Cell, Level } from '../project/types';
import { MeshBuilder, UNIT, buildMapMesh } from './mesh';

const TEX = ['wall_ground', 'wall_base', 'floor_a', 'ceil_a', 'default'];

class Faces extends MeshBuilder {
  list: { x: number; z: number; y0: number; y1: number; tex: string }[] = [];
  face(x: number, z: number, dx: number, dz: number, y0: number, y1: number, layer: number, light: number, outdoor = 0, scale = 1, fx = 0): void {
    this.list.push({ x, z, y0, y1, tex: TEX[layer] ?? 'other' });
    super.face(x, z, dx, dz, y0, y1, layer, light, outdoor, scale, fx);
  }
}

const room = (wall: string, fh: number, ch: number): Cell =>
  ({ kind: 'floor', wall, floor: 'floor_a', ceiling: 'ceil_a', floorHeight: fh, ceilingHeight: ch, light: 80, door: null }) as Cell;
const solid = (wall: string): Cell =>
  ({ kind: 'wall', wall, floor: 'floor_a', ceiling: 'ceil_a', floorHeight: 0, ceilingHeight: 8, light: 80, door: null }) as Cell;

/** A 7x7 map: a ground room (x/y 1..5) with a pool 3 deep at (3, 3); `under`: a basement room under all of it. */
function map(under: boolean): Level {
  let level = createLevel('m', 7, 7);
  if (under) level = addFloor(level, 'bottom').level;
  const g = level.floors.length - 1;
  const fill = (f: number, inside: (x: number, y: number) => Cell, edge: Cell) => {
    const fl = level.floors[f];
    const cells = fl.cells.map((_, i) => {
      const x = i % 7;
      const y = (i - x) / 7;
      return x === 0 || y === 0 || x === 6 || y === 6 ? edge : inside(x, y);
    });
    level = { ...level, floors: level.floors.map((q, k) => (k === f ? { ...q, cells } : q)) };
  };
  fill(g, (x, y) => (x === 3 && y === 3 ? room('wall_ground', -3, 8) : room('wall_ground', 0, 8)), solid('wall_ground'));
  // The basement (elevation -10): its ceiling 7 over its floor, under the pool's bottom (-3).
  if (under) fill(0, () => room('wall_base', 0, 7), solid('wall_base'));
  return level;
}

function poolSides(level: Level) {
  const out = new Faces(256);
  buildMapMesh(buildSpace(level), (t) => (TEX.includes(t) ? TEX.indexOf(t) : TEX.length - 1), out);
  // The pool's sides: faces in its cell below the ground floor's level.
  return out.list.filter((q) => q.x === 3 && q.z === 3 && q.y1 <= 0 + 1e-6 && q.y0 < 0);
}

describe('mesh: a sunken floor over a storey below paints its own sides', () => {
  it('a pool in the ground floor: its sides are the ground floor walls, with or without a basement under it', () => {
    const alone = poolSides(map(false));
    expect(alone.length).toBe(4);
    expect(new Set(alone.map((q) => q.tex))).toEqual(new Set(['wall_ground']));
    const over = poolSides(map(true));
    expect(over.length).toBe(4);
    expect(new Set(over.map((q) => q.tex))).toEqual(new Set(['wall_ground']));
    for (const q of over) expect(q.y0).toBeCloseTo(-3 * UNIT);
  });

  it('the basement itself still paints its own walls', () => {
    const level = map(true);
    const out = new Faces(256);
    buildMapMesh(buildSpace(level), (t) => (TEX.includes(t) ? TEX.indexOf(t) : TEX.length - 1), out);
    const low = out.list.filter((q) => q.y1 <= -3 * UNIT + 1e-6);
    expect(low.length).toBeGreaterThan(0);
    expect(new Set(low.map((q) => q.tex))).toEqual(new Set(['wall_base']));
  });
});
