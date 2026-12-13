/**
 * BD (owner, 2026-12-12: "the rooms are populated with stuff you would find in those rooms"): room layouts. A room of a
 * style holds what such a room holds, the most telling piece first, placed as it would stand (a bed against a wall
 * with its chest of drawers and lamp beside it, a chair at its desk), off the ways in and never cutting off any place
 * in the room. Used by generated buildings; the editor's room styles keep furnishRoom as before.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_DECORATIONS } from '../assets/builtin';
import { getProp } from '../assets/library';
import { createLevel } from './defaults';
import { createRoom, updateCells } from './ops';
import { ROOM_LAYOUTS, ROOM_PRESETS, furnishLayout, furnishRoom, getRoomPreset, hangsOnWall, solidRadius, bodyReaches } from './presets';
import type { Floor, Thing } from './types';

const LOOK = { wall: 'wall_plaster', floor: 'floor_carpet', ceiling: 'ceil_plaster' };
/** A room (inside x 3..10, y 3..8) with a doorway in its south wall at (6, 9), opening onto a corridor below. */
function room(): Floor {
  const base = createLevel('layout', 20, 16).floors[0];
  let f = createRoom({ ...base, things: [] }, { x: 2, y: 2, w: 10, h: 8 }, LOOK);
  f = createRoom(f, { x: 4, y: 9, w: 5, h: 5 }, LOOK);
  f = updateCells(f, [9 * f.width + 6], (c) => ({ ...c, kind: 'floor', floor: LOOK.floor, ceiling: LOOK.ceiling, floorHeight: 0, ceilingHeight: 8 }));
  return f;
}
const cellOf = (f: Floor, t: Thing) => Math.floor(t.y) * f.width + Math.floor(t.x);
const decos = new Set(BUILTIN_DECORATIONS.map((d) => d.id));

/** Open cells of the room's inside reached from the doorway, walking round solid pieces. */
function reached(f: Floor): Set<number> {
  const W = f.width;
  const solid = new Set(f.things.filter((t) => solidRadius(t) > 0).map((t) => cellOf(f, t)));
  const seen = new Set<number>([9 * W + 6]);
  const q = [9 * W + 6];
  for (let h = 0; h < q.length; h++)
    for (const m of [q[h] + 1, q[h] - 1, q[h] + W, q[h] - W]) {
      const x = m % W;
      const y = Math.floor(m / W);
      if (seen.has(m) || solid.has(m) || x < 3 || x > 10 || y < 3 || y > 8 || f.cells[m].kind !== 'floor') continue;
      seen.add(m);
      q.push(m);
    }
  return seen;
}

describe('room layouts', () => {
  it('name only room styles and pictures that exist; pieces that hang on a wall only in corners', () => {
    for (const [id, list] of Object.entries(ROOM_LAYOUTS)) {
      expect(getRoomPreset(id), id).toBeTruthy();
      for (const p of list)
        for (const art of [p.art, ...(p.beside ?? []), ...(p.front ? [p.front] : [])]) {
          expect(decos.has(art) || !!getProp(art), `${id}: ${art}`).toBe(true);
          if (hangsOnWall(art)) expect(p.at === 'corner' && art === p.art, `${id}: ${art} hangs on a wall`).toBe(true);
        }
    }
  });

  it('the new hotel styles are room styles of their own (the haunted Hotel room is kept as it was)', () => {
    for (const id of ['guest_room', 'suite', 'housekeeping', 'hotel_bar']) {
      expect(ROOM_PRESETS.find((p) => p.id === id)?.group, id).toBe('Modern');
      expect(ROOM_LAYOUTS[id], id).toBeTruthy();
    }
    const haunted = getRoomPreset('hotel_room')!;
    expect([haunted.group, haunted.corners, haunted.edge, haunted.middle]).toEqual([
      'Medical and horror',
      ['deco_lamp', 'dresser', 'curtain_torn'],
      ['armchair', 'tv_crt', 'luggage_pile', 'suitcase'],
      'bed_double',
    ]);
  });

  it('a guest room: the bed first, against the wall away from the door, facing in, its chest of drawers and lamp beside it', () => {
    const f = room();
    const { floor, placed } = furnishLayout(f, { x: 2, y: 2, w: 10, h: 8 }, 'guest_room');
    expect(placed.map((t) => t.props.art).slice(0, 3)).toEqual(['bed_double', 'dresser', 'deco_lamp']);
    const bed = placed[0];
    // The wall furthest from the doorway (the north wall, y 3), facing south into the room.
    expect([Math.floor(bed.y), bed.angle]).toEqual([3, 90]);
    for (const t of placed.slice(1, 3)) {
      expect(Math.floor(t.y), String(t.props.art)).toBe(3);
      expect(Math.abs(Math.floor(t.x) - Math.floor(bed.x)), String(t.props.art)).toBe(1);
    }
    expect(placed.map((t) => t.props.art)).toEqual(expect.arrayContaining(['wardrobe', 'tv_flat']));
    expect(floor.things.length).toBe(placed.length);
  });

  it('an office: desks with a chair at each; a flat: a bed, a kitchen run and a table; a bathroom: what a bathroom has', () => {
    const at = (fl: Floor, x: number, y: number) => fl.things.find((t) => Math.floor(t.x) === x && Math.floor(t.y) === y)?.props.art;
    const office = furnishLayout(room(), { x: 2, y: 2, w: 10, h: 8 }, 'office');
    const desks = office.placed.filter((t) => t.props.art === 'deco_desk');
    expect(desks.length).toBeGreaterThanOrEqual(2);
    for (const d of desks) {
      const x = Math.floor(d.x);
      const y = Math.floor(d.y);
      expect([at(office.floor, x + 1, y), at(office.floor, x - 1, y), at(office.floor, x, y + 1), at(office.floor, x, y - 1)], `desk at ${x},${y}`).toContain(
        'deco_chair',
      );
    }
    expect(office.placed.map((t) => t.props.art)).toEqual(expect.arrayContaining(['deco_cabinet', 'copier']));
    const flat = furnishLayout(room(), { x: 2, y: 2, w: 10, h: 8 }, 'apartment').placed.map((t) => t.props.art);
    expect(flat).toEqual(expect.arrayContaining(['bed_double', 'stove', 'fridge', 'sink_kitchen', 'dining_table', 'sofa']));
    const bath = furnishLayout(room(), { x: 2, y: 2, w: 10, h: 8 }, 'bathroom').placed.map((t) => t.props.art);
    expect(bath).toEqual(expect.arrayContaining(['toilet', 'sink_kitchen', 'bathtub', 'shower']));
  });

  it('every layout, in rooms of many sizes: off the ways, within its cap, and every place in the room still reached', () => {
    for (const id of Object.keys(ROOM_LAYOUTS))
      for (const [w, h] of [
        [10, 8],
        [6, 6],
        [5, 7],
        [12, 5],
      ]) {
        // (The doorway in the middle of the south wall, a corridor room below it.)
        const dx = 2 + Math.floor(w / 2);
        const empty = { ...room(), cells: createLevel('x', 20, 16).floors[0].cells };
        const f = createRoom(createRoom(empty, { x: 2, y: 2, w, h }, LOOK), { x: dx - 2, y: 1 + h, w: 5, h: 5 }, LOOK);
        const doorway = (1 + h) * f.width + dx;
        const g = updateCells(f, [doorway], (c) => ({ ...c, kind: 'floor', floor: LOOK.floor, ceiling: LOOK.ceiling, floorHeight: 0, ceilingHeight: 8 }));
        const avoid = new Set([doorway - f.width, doorway - f.width + 1]);
        const { floor, placed } = furnishLayout(g, { x: 2, y: 2, w, h }, id, { avoid, cap: 6 });
        expect(placed.length, `${id} ${w}×${h}`).toBeLessThanOrEqual(6);
        for (const t of placed) {
          expect(avoid.has(cellOf(floor, t)), `${id} ${w}×${h}: ${String(t.props.art)} on a way`).toBe(false);
          const r = solidRadius(t);
          for (const n of avoid) expect(bodyReaches(t.x, t.y, r, { x: n % floor.width, y: Math.floor(n / floor.width) }), `${id}: reaches a way`).toBe(false);
        }
        // Every open cell of the room is reached from the doorway (nothing solid cuts a pocket off).
        const W = floor.width;
        const solid = new Set(floor.things.filter((t) => solidRadius(t) > 0).map((t) => cellOf(floor, t)));
        const seen = new Set<number>([doorway]);
        const q = [doorway];
        for (let k = 0; k < q.length; k++)
          for (const m of [q[k] + 1, q[k] - 1, q[k] + W, q[k] - W]) {
            const x = m % W;
            const y = Math.floor(m / W);
            if (seen.has(m) || solid.has(m) || x < 3 || x > w || y < 3 || y > h || floor.cells[m].kind !== 'floor') continue;
            seen.add(m);
            q.push(m);
          }
        for (let y = 3; y <= h; y++)
          for (let x = 3; x <= w; x++) if (!solid.has(y * W + x)) expect(seen.has(y * W + x), `${id} ${w}×${h}: (${x}, ${y}) cut off`).toBe(true);
      }
  });

  it('the same room gets the same furniture (nothing random), and the editor room styles stay as they were', () => {
    const a = furnishLayout(room(), { x: 2, y: 2, w: 10, h: 8 }, 'suite');
    const b = furnishLayout(room(), { x: 2, y: 2, w: 10, h: 8 }, 'suite');
    expect(a.placed.map((t) => [t.props.art, t.x, t.y, t.angle])).toEqual(b.placed.map((t) => [t.props.art, t.x, t.y, t.angle]));
    expect(reached(a.floor).size).toBeGreaterThan(20);
    // furnishRoom (the editor's room styles) is not the layout: the guest room's editor style keeps its corners and edge.
    const ed = furnishRoom(room(), { x: 2, y: 2, w: 10, h: 8 }, 'guest_room').things.map((t) => t.props.art);
    expect(ed).toContain('bed_single');
    expect(ed[0]).toBe('deco_lamp');
  });

  it('a style without a layout: its furnishRoom pieces, the middle piece and corners first', () => {
    const id = ROOM_PRESETS.find((p) => !ROOM_LAYOUTS[p.id] && p.middle && p.group === 'Industrial')!.id;
    const { placed } = furnishLayout(room(), { x: 2, y: 2, w: 10, h: 8 }, id);
    expect(placed.length).toBeGreaterThan(0);
    expect(placed[0].props.art).toBe(getRoomPreset(id)!.middle);
  });
});
