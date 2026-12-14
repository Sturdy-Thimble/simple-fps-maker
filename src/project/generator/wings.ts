/**
 * BLD (owner, 2026-12-12): "the upper floor are useless not interconnected and almost totally empty with no progression
 * scheme or character to them". The floors of a Single building, made as whole floors rather than a box over each room.
 *
 * The structure is decided before anything is placed on it:
 * 1. The building's wings: the ground floor's rooms of one zone, joined by their open (unlocked) links, are a wing.
 *    A wing's floors above stay in that zone, so no floor above ever walks round a locked door below.
 * 2. Its stairwells: one per wing, or two in a wing of five rooms or more (a second way up, so the floors loop). Each
 *    is the storey builder's own stairwell (storeys.ts makeStorey / makeLevel), stacked floor on floor.
 * 3. Its floors: every other room of the wing gets a floor over it too (a "wing" part, no stairs of its own), joined to
 *    the rest of its floor through a doorway over the ground floor's own way between the two rooms: a doorway in a
 *    shared wall, or a corridor over the corridor below. The walls go up as they stand below, so the building reads as
 *    one building; higher floors step in now and then (not every room goes all the way up), so no two floors are the
 *    same, and some rooms join twice (a loop) on one floor but not on another.
 * 4. Every room and every way added is checked with the game's own space before it is kept (storeys.ts verify): the
 *    ground keeps its floors, headroom and reach; every cell of the floor is reached from the start and leads back;
 *    nothing up there steps or drops anywhere but its own rooms. One that fails is left out (with a note), never kept.
 *
 * What goes on those floors (what each floor is for, its rooms' furniture, the fight, the key) is building.ts.
 * Tall rooms (halls of 16 steps and more) and the boss room keep their height: the building has its halls.
 */
import { createFloor, EMPTY_CELL } from '../defaults';
import { doorAxis, placeDoor } from '../ops';
import { buildSpace, cellSpan, reachableSpans } from '../space';
import { FLOOR_SPACING, OPEN, SKY, type Cell, type Floor, type KeyColor } from '../types';
import type { Area } from './plan';
import { roomDoorTexture } from './roomDoors';
import {
  baseOf,
  cellOfArea,
  designsFor,
  floorName,
  insideOf,
  makeLevel,
  makeStorey,
  ownOf,
  roomy,
  STOREY_SWITCH,
  UPPER_ROOM,
  verify,
  type Base,
  type Design,
  type StoreyInput,
  type StoreyPart,
  type StoreyResult,
} from './storeys';
import type { StoreyTarget } from './structure';

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const N8: readonly [number, number][] = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** A room's height: its tallest ceiling inside (halls of 16 and more keep their height). */
const TALL = 16;
/** UPF: a hall this tall is the building's landmark and keeps its height (full floors). */
const LANDMARK = 21;
/** A wing this big gets a second stairwell. */
const SECOND_STAIRS = 5;
/** How likely a room of the wing goes on up to the next floor (floor 3 and up; floor 2 always). */
const GOES_UP = 0.8;
/** ENV: a Skyscraper's rooms go up nearly always (a tower stays a tower; now and then a floor steps in). */
const TOWER_GOES_UP = 0.94;
/** How likely a second way between two rooms on one floor is made (a loop). */
const LOOP = 0.55;
/** A wing of one room gets a floor above only when it has this many cells to stand on (else it is a box up a stair). */
const LONE_ROOM = 40;

/** For tests: a list to trace what the floor builder decided (null in the app). */
export const WINGS_DEBUG: { trace: string[] | null } = { trace: null };

/** One open way between two rooms of a wing on the ground: the cells it takes (doorways and corridor). */
interface Join {
  a: number;
  b: number;
  cells: number[];
}

/**
 * The floors of a Single building (target: the floors asked for). Null when the building has no room a stairwell fits
 * in (the caller then builds as before).
 */
export function buildWings(i: StoreyInput, target: StoreyTarget): StoreyResult | null {
  const { plan, built, rng } = i;
  if (!STOREY_SWITCH.on || (i.mode !== 'campaign' && i.mode !== 'coop') || plan.mirrored) return null;
  const W = built.floor.width;
  const H = built.floor.height;
  const startCell = cellOfArea(built, plan.start, built.floor);
  if (startCell < 0 || target.floors < 2) return null;
  const shell = { ...i.level, width: W, height: H };
  const ground0 = built.floor;
  const tr = i.trace ?? WINGS_DEBUG.trace ?? undefined;

  // The cells round every doorway: a stairwell keeps off them.
  // (Every doorway, not only the openings' own: a way's far end is a doorway too.)
  const doors = new Set<number>();
  const doorway = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) doors.add((y + dy) * W + x + dx);
  };
  for (const o of built.openings) doorway(o.at.x, o.at.y);

  const tallOf = (a: Area) => {
    const r = insideOf(a);
    let t = 0;
    for (let y = r.y0; y <= r.y1; y++)
      for (let x = r.x0; x <= r.x1; x++) if (built.owner[y * W + x] === a.id) t = Math.max(t, ground0.cells[y * W + x].ceilingHeight);
    return t;
  };
  const level0 = (a: Area) => a.kind === 'room' && a.floorHeight === 0 && a.role !== 'boss' && !built.balconies.has(a.id) && built.looks[a.id]?.ceiling !== SKY;
  // UPF: a whole building keeps its landmark halls (every hall of LANDMARK steps and more, else its biggest hall) at
  // their height; its other tall rooms take floors above like any room, so a floor is not cut in pieces round them.
  const halls = target.full ? plan.areas.filter((a) => level0(a) && tallOf(a) >= TALL) : [];
  const landmarks = new Set(
    (halls.some((a) => tallOf(a) >= LANDMARK) ? halls.filter((a) => tallOf(a) >= LANDMARK) : [...halls].sort((p, q) => q.rect.w * q.rect.h - p.rect.w * p.rect.h || p.id - q.id).slice(0, 1)).map((a) => a.id),
  );
  const rooms = plan.areas.filter((a) => level0(a) && (tallOf(a) < TALL || (target.full && !landmarks.has(a.id))));
  const ok = new Set(rooms.map((a) => a.id));
  if (tr) {
    const all = plan.areas.filter((a) => a.kind === 'room');
    const why = (a: Area) =>
      a.floorHeight !== 0 ? `height ${a.floorHeight}` : a.role === 'boss' ? 'boss' : built.balconies.has(a.id) ? 'balcony' : built.looks[a.id]?.ceiling === SKY ? 'sky' : tallOf(a) >= TALL ? `tall ${tallOf(a)}` : '';
    const counts = new Map<string, number>();
    for (const a of all) {
      const w = why(a).replace(/-?\d+/, (m) => (Math.abs(+m) <= 2 ? '±2' : Math.abs(+m) <= 4 ? '±4' : m));
      if (w) counts.set(w, (counts.get(w) ?? 0) + 1);
    }
    tr.push(`rooms ${all.length}, kept ${rooms.length}; left out: ${[...counts].map(([k, v]) => `${k} ×${v}`).join(', ')}; yards ${plan.areas.filter((a) => a.kind !== 'room').length}`);
  }
  for (const a of plan.areas)
    if (a.kind === 'room')
      for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++)
        for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) {
          const n = y * W + x;
          const r = insideOf(a);
          const edge = x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1;
          if (edge && ground0.cells[n].kind === 'floor') doorway(x, y);
        }
  const inside = (a: Area, k: number) => {
    const r = insideOf(a);
    const x = k % W;
    const y = (k - x) / W;
    return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && built.owner[k] === a.id;
  };

  /**
   * UPF: the doorway between rooms a and b when b lies right of or below a with only wall between their insides (one to
   * three cells of it, all wall on the ground): two cells wide, in the middle of the stretch they share (kept off the
   * corners). Null when they do not sit so.
   */
  const sideBySide = (a: Area, b: Area): number[] | null => {
    const ra = insideOf(a);
    const rb = insideOf(b);
    const wallAll = (list: number[]) => list.every((n) => ground0.cells[n].kind === 'wall' && !doors.has(n));
    const pick = (lo: number, hi: number) => (hi < lo ? -1 : lo + Math.floor((hi - lo) / 2));
    if (rb.x0 > ra.x1 && rb.x0 - ra.x1 - 1 >= 1 && rb.x0 - ra.x1 - 1 <= 3) {
      const y = pick(Math.max(ra.y0, rb.y0) + 1, Math.min(ra.y1, rb.y1) - 2);
      if (y < 0) return null;
      const out: number[] = [];
      for (let x = ra.x1 + 1; x < rb.x0; x++) out.push(y * W + x, (y + 1) * W + x);
      return out.every((n) => !inside(a, n) && !inside(b, n)) && wallAll(out) && inside(a, y * W + ra.x1) && inside(b, y * W + rb.x0) && inside(a, (y + 1) * W + ra.x1) && inside(b, (y + 1) * W + rb.x0) ? out : null;
    }
    if (rb.y0 > ra.y1 && rb.y0 - ra.y1 - 1 >= 1 && rb.y0 - ra.y1 - 1 <= 3) {
      const x = pick(Math.max(ra.x0, rb.x0) + 1, Math.min(ra.x1, rb.x1) - 2);
      if (x < 0) return null;
      const out: number[] = [];
      for (let y = ra.y1 + 1; y < rb.y0; y++) out.push(y * W + x, y * W + x + 1);
      return out.every((n) => !inside(a, n) && !inside(b, n)) && wallAll(out) && inside(a, ra.y1 * W + x) && inside(b, rb.y0 * W + x) && inside(a, ra.y1 * W + x + 1) && inside(b, rb.y0 * W + x + 1) ? out : null;
    }
    return null;
  };

  // 1. The ways between rooms of one zone (no gate, no shortcut): the floors above follow them.
  const joins: Join[] = [];
  /** UPF: the gates between rooms (a locked door below): joined up there only through a door the same key opens. */
  const gates: (Join & { key: KeyColor; texture: string })[] = [];
  plan.links.forEach((l, li) => {
    if (!ok.has(l.a) || !ok.has(l.b)) return;
    const gate = l.kind === 'gate' && !!l.key && !!target.full;
    if (l.kind !== 'open' && !gate) return;
    const A = plan.areas[l.a];
    const B = plan.areas[l.b];
    if (A.zone !== B.zone && !gate) return;
    if (!built.openings.some((o) => o.link === li)) return;
    // The way as it stands on the ground (an opening records its doorway, not always the corridor): the shortest walk
    // from room A to room B over cells that are no room's inside, then the corridor's width round it.
    const walk = (k: number) => {
      const c = ground0.cells[k];
      // (A corridor's floor may sit a step or two up from the rooms'.)
      return c.kind === 'floor' && c.stairs === undefined && !c.lift && !c.water && Math.abs(c.floorHeight) <= 2;
    };
    const free = (k: number) => walk(k) && (built.owner[k] < 0 || !plan.areas[built.owner[k]] || !inside(plan.areas[built.owner[k]], k));
    const prev = new Map<number, number>();
    const queue: number[] = [];
    for (let y = A.rect.y + 1; y < A.rect.y + A.rect.h - 1; y++)
      for (let x = A.rect.x + 1; x < A.rect.x + A.rect.w - 1; x++) {
        const n = y * W + x;
        if (inside(A, n)) {
          prev.set(n, -1);
          queue.push(n);
        }
      }
    let end = -1;
    for (let q = 0; q < queue.length && end < 0; q++) {
      const n = queue[q];
      const x = n % W;
      const y = (n - x) / W;
      for (const [dx, dy] of N4) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const m = yy * W + xx;
        if (prev.has(m)) continue;
        if (inside(B, m)) {
          end = n;
          break;
        }
        if (!free(m) || inside(A, m)) continue;
        prev.set(m, n);
        queue.push(m);
      }
    }
    if (end < 0 || inside(A, end)) return;
    const line: number[] = [];
    for (let n = end; n >= 0 && !inside(A, n); n = prev.get(n) ?? -1) line.push(n);
    // (UPF: a whole floor follows a longer corridor too, so rooms a long way apart below are one floor up there.)
    if (line.length > (target.full ? 60 : 30)) return;
    const path = new Set(line);
    for (const n of line) {
      const x = n % W;
      const y = (n - x) / W;
      for (const [dx, dy] of N4) {
        const m = (y + dy) * W + x + dx;
        if (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H && free(m) && built.owner[m] < 0 && !inside(A, m) && !inside(B, m)) path.add(m);
      }
    }
    const cells = [...path];
    // (It must reach into both rooms.)
    const touches = (X: Area) => cells.some((k) => N4.some(([dx, dy]) => inside(X, k + dy * W + dx)));
    if (!cells.length || cells.length > (target.full ? 120 : 40) || !touches(A) || !touches(B)) return;
    if (gate) {
      const o = built.openings.find((x) => x.link === li && x.door === 'key');
      const texture = (o && ground0.cells[o.at.y * W + o.at.x].door?.texture) || 'door_metal';
      gates.push({ a: l.a, b: l.b, cells, key: l.key!, texture });
    }
    else joins.push({ a: l.a, b: l.b, cells });
  });
  // UPF: rooms of one zone side by side (only their walls between them) open into each other on the floors above too,
  // through a doorway two cells wide in the middle of the wall they share; so a floor is one place with more than one
  // way round it, not rooms reached one by one along the ways below.
  if (target.full) {
    const joined = new Set(joins.map((j) => `${Math.min(j.a, j.b)}:${Math.max(j.a, j.b)}`));
    for (const A of rooms)
      for (const B of rooms) {
        if (A.id >= B.id || A.zone !== B.zone || joined.has(`${A.id}:${B.id}`)) continue;
        const cells = sideBySide(A, B) ?? sideBySide(B, A);
        if (!cells) continue;
        joins.push({ a: A.id, b: B.id, cells });
        joined.add(`${A.id}:${B.id}`);
      }
  }

  // 2. The wings: rooms joined by those ways (each its own zone).
  const wingOf = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (wingOf.get(r) !== undefined && wingOf.get(r) !== r) r = wingOf.get(r)!;
    return r;
  };
  for (const a of rooms) wingOf.set(a.id, a.id);
  for (const j of joins) wingOf.set(find(j.a), find(j.b));
  const wings = new Map<number, Area[]>();
  for (const a of rooms) {
    const w = find(a.id);
    wings.set(w, [...(wings.get(w) ?? []), a]);
  }
  const order = [...wings.values()].sort((p, q) => q.length - p.length || p[0].id - q[0].id);
  tr?.push(`wings: ${order.map((w) => w.map((a) => a.id).join('+')).join(' | ')}; ways ${joins.length}`);

  const stack: Floor[] = [ground0];
  const parts: StoreyPart[] = [];
  const notes: string[] = [];
  const lane = built.lane.slice();
  let base: Base | null = null;
  /** Parts by floor and room. */
  const at = new Map<string, number>();
  const key = (k: number, a: number) => `${k}:${a}`;
  /** Doorway and corridor cells made on each floor (kept clear of furniture). */
  const ways: number[][] = [[]];
  /** BD: the ways made on each floor (where their doors go). */
  const joinsAt: Join[][] = [[]];
  const floorFor = (k: number) => {
    while (stack.length <= k) stack.push(createFloor(W, H, stack.length * FLOOR_SPACING, floorName(stack.length)));
    while (ways.length <= k) ways.push([]);
    while (joinsAt.length <= k) joinsAt.push([]);
  };

  const lookCell = (a: Area): Cell => {
    const look = built.looks[a.id];
    return {
      ...EMPTY_CELL,
      kind: 'floor',
      wall: look.wall,
      floor: look.floor,
      ceiling: look.ceiling,
      floorHeight: 0,
      ceilingHeight: UPPER_ROOM,
      light: look.light,
      door: null,
    };
  };
  const wallOf = (a: Area): Cell => ({ ...EMPTY_CELL, kind: 'wall', wall: built.looks[a.id].wall });

  /** A floor over room a on floor k (a "wing" part): its inside floored, its walls carried up. */
  const plate = (floors: Floor[], k: number, a: Area): Floor[] => {
    const deck = lookCell(a);
    const wall = wallOf(a);
    const up = floors[k].cells.slice();
    const below = k === 1 ? floors[0].cells.slice() : floors[k - 1].cells;
    for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++)
      for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) {
        const n = y * W + x;
        if (inside(a, n)) {
          up[n] = deck;
          const g = below[n];
          if (k === 1 && g.kind === 'floor' && g.ceilingHeight > FLOOR_SPACING) below[n] = { ...g, ceilingHeight: FLOOR_SPACING };
        } else if (up[n].kind === 'empty') up[n] = wall;
      }
    return floors.map((f, m) => (m === k ? { ...f, cells: up } : m === 0 && k === 1 ? { ...f, cells: below } : f));
  };

  /** The way j on floor k: its cells floored (the corridor's own look), walled along where nothing stands. */
  const connect = (floors: Floor[], k: number, j: Join): Floor[] => {
    const up = floors[k].cells.slice();
    const below = k === 1 ? floors[0].cells.slice() : floors[k - 1].cells;
    const mine = new Set(j.cells);
    const A = plan.areas[j.a];
    for (const n of j.cells) {
      const g = ground0.cells[n];
      up[n] = {
        ...EMPTY_CELL,
        kind: 'floor',
        wall: g.wall,
        floor: g.floor === OPEN ? built.looks[A.id].floor : g.floor,
        ceiling: g.ceiling === SKY ? built.looks[A.id].ceiling : g.ceiling,
        floorHeight: 0,
        ceilingHeight: UPPER_ROOM,
        light: g.light,
        door: null,
      };
      const b = below[n];
      if (k === 1 && b.kind === 'floor' && b.ceilingHeight > FLOOR_SPACING) below[n] = { ...b, ceilingHeight: FLOOR_SPACING };
    }
    for (const n of j.cells) {
      const x = n % W;
      const y = (n - x) / W;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const m = yy * W + xx;
          if (!mine.has(m) && up[m].kind === 'empty')
            up[m] = { ...EMPTY_CELL, kind: 'wall', wall: ground0.cells[m].kind === 'wall' ? ground0.cells[m].wall : ground0.cells[n].wall };
        }
    }
    return floors.map((f, m) => (m === k ? { ...f, cells: up } : m === 0 && k === 1 ? { ...f, cells: below } : f));
  };

  /** The cells of room a's part on floor k where things may go (its floor, not a stairwell). */
  const cellsOf = (f: Floor, a: Area) => {
    const out: number[] = [];
    const r = insideOf(a);
    for (let y = r.y0; y <= r.y1; y++)
      for (let x = r.x0; x <= r.x1; x++) {
        const n = y * W + x;
        const c = f.cells[n];
        if (inside(a, n) && c.kind === 'floor' && c.floor !== OPEN) out.push(n);
      }
    return out;
  };

  /** UPF: way g on floor k with a door the gate's key opens, in its doorway into room a or b; null when none fits. */
  let lockWhy = '';
  const lockWay = (floors: Floor[], k: number, g: Join & { key: KeyColor; texture: string }): Floor[] | null => {
    lockWhy = '';
    const off = new Set<number>(parts.flatMap((p) => (p.floor === k ? p.keep : p.floor === k + 1 ? (p.flight ?? []) : [])));
    for (const X of [plan.areas[g.a], plan.areas[g.b]]) {
      const r = insideOf(X);
      const onWall = (n: number) => {
        const x = n % W;
        const y = (n - x) / W;
        return x >= X.rect.x && x < X.rect.x + X.rect.w && y >= X.rect.y && y < X.rect.y + X.rect.h && (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1);
      };
      const entry = g.cells.filter((n) => onWall(n) && N4.some(([dx, dy]) => inside(X, n + dy * W + dx)));
      if (!entry.length) {
        lockWhy += ` ${X.id}:no entry`;
        continue;
      }
      // (A doorway one cell wide is walked through towards the room's inside.)
      const one = entry.length === 1;
      const row = one ? inside(X, entry[0] - W) || inside(X, entry[0] + W) : entry.every((n) => Math.floor(n / W) === Math.floor(entry[0] / W));
      const col = one ? !row : entry.every((n) => n % W === entry[0] % W);
      if (!row && !col) {
        lockWhy += ` ${X.id}:not a line (${entry.length})`;
        continue;
      }
      const line = [...entry].sort((p, q) => p - q);
      const d = line[Math.floor((line.length - 1) / 2)];
      const walls = line.filter((n) => n !== d);
      if ([d, ...walls].some((n) => off.has(n) || N8.some(([dx, dy]) => off.has(n + dy * W + dx)))) {
        lockWhy += ` ${X.id}:by stairs`;
        continue;
      }
      const cells = floors[k].cells.slice();
      const dc = cells[d];
      if (dc.kind !== 'floor' || dc.floor === OPEN || dc.stairs !== undefined || dc.door) {
        lockWhy += ` ${X.id}:cell ${dc.kind}`;
        continue;
      }
      const across = row ? [d - W, d + W] : [d - 1, d + 1];
      if (across.some((n) => cells[n]?.kind !== 'floor' || cells[n].floor === OPEN || cells[n].stairs !== undefined || cells[n].floorHeight !== dc.floorHeight)) {
        lockWhy += ` ${X.id}:across ${across.map((n) => `${cells[n]?.kind}${cells[n]?.floor === OPEN ? '/open' : ''}@${cells[n]?.floorHeight}`).join(',')}`;
        continue;
      }
      for (const n of walls) cells[n] = wallOf(X);
      const fl = placeDoor({ ...floors[k], cells }, { x: d % W, y: Math.floor(d / W) }, { key: g.key, texture: g.texture });
      if (fl.cells[d].door?.key !== g.key || doorAxis(fl, { x: d % W, y: Math.floor(d / W) }) !== (row ? 'y' : 'x')) {
        lockWhy += ` ${X.id}:door ${fl.cells[d].door ? 'axis' : 'refused'}`;
        continue;
      }
      // (The way must lead somewhere: from the door's far side, over this floor's level floor and never back through the
      // door, the walk reaches the other room's inside; else it would be a locked door onto a dead end.)
      const Y = X.id === g.a ? plan.areas[g.b] : plan.areas[g.a];
      const far = across.find((n) => !inside(X, n));
      if (far === undefined) {
        lockWhy += ` ${X.id}:no far side`;
        continue;
      }
      const seen = new Set<number>([d, far]);
      const q = [far];
      let reached = false;
      for (let h = 0; h < q.length && !reached && h < 4000; h++) {
        const n = q[h];
        if (inside(Y, n)) reached = true;
        const x = n % W;
        const y = (n - x) / W;
        for (const [dx, dy] of N4) {
          const m = (y + dy) * W + x + dx;
          const c = fl.cells[m];
          if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || seen.has(m) || !c || c.kind !== 'floor' || c.floor === OPEN || c.door) continue;
          if (Math.abs(c.floorHeight - fl.cells[n].floorHeight) > 2) continue;
          seen.add(m);
          q.push(m);
        }
      }
      if (!reached) {
        lockWhy += ` ${X.id}:leads nowhere`;
        continue;
      }
      return floors.map((f, m) => (m === k ? fl : f));
    }
    return null;
  };

  for (const wing of order) {
    // 3. Its first stairwell(s): the roomiest room a flight fits in, and in a big wing a second one as far from it as
    // can be. A wing of one room (no floor to cross) goes up one floor at most, and only when it is roomy.
    const lone = wing.length === 1;
    if (lone && cellsOf(stack[0], wing[0]).length < LONE_ROOM) {
      tr?.push(`wing ${wing[0].id}: one small room, no floors above`);
      continue;
    }
    const top = lone ? Math.min(2, target.floors) : target.floors;
    const designOf = new Map<number, Design>();
    for (const a of [...wing].sort((p, q) => roomy(q) - roomy(p))) {
      const d = designsFor(a, stack[0], built, rng, doors).find((x) => x.kind === 'upper');
      if (d) designOf.set(a.id, { ...d, split: -1 });
    }
    const can = wing.filter((a) => designOf.has(a.id)).sort((p, q) => roomy(q) - roomy(p));
    if (!can.length) {
      tr?.push(`wing ${wing[0].id}: no room for a stairwell`);
      continue;
    }
    const inWing = new Set(wing.map((a) => a.id));
    const hops = (from: number) => {
      const d = new Map<number, number>([[from, 0]]);
      const q = [from];
      while (q.length) {
        const x = q.shift()!;
        for (const j of joins)
          for (const [p, o] of [
            [j.a, j.b],
            [j.b, j.a],
          ])
            if (p === x && !d.has(o) && inWing.has(o)) {
              d.set(o, d.get(x)! + 1);
              q.push(o);
            }
      }
      return d;
    };
    const firsts = [can[0]];
    if (wing.length >= SECOND_STAIRS && can.length > 1) {
      const d = hops(can[0].id);
      const far = can.slice(1).sort((p, q) => (d.get(q.id) ?? 0) - (d.get(p.id) ?? 0))[0];
      if ((d.get(far.id) ?? 0) >= 2) firsts.push(far);
    }

    // 4. Floor by floor: the stairs up to it first (floor 2: from the ground; higher: from a room of the floor below,
    // away from where the last stairs came up, so each floor is crossed to find the way on), then the wing's other
    // rooms off them along the ways below, then a loop or two.
    /** Rooms the stairs came up into on the floor below (the next flight starts elsewhere when it can). */
    let arrived: number[] = [];
    const lastDesign = new Map<number, Design>();
    for (let k = 1; k < top; k++) {
      floorFor(k);
      const came: number[] = [];
      if (k === 1) {
        for (const c of firsts) {
          const m = makeStorey(shell, stack[0], stack[1], c, designOf.get(c.id)!, built, rng);
          if (!m) continue;
          base ??= baseOf(shell, [stack[0]], startCell);
          const after = [m.ground, m.upper, ...stack.slice(2)];
          const v: Base | string = verify(shell, base, after, 1, ownOf([c], W), m.stairs, 0, built, startCell);
          if (typeof v === 'string') {
            notes.push(`The stairs up from room ${c.id} were left out: ${v}.`);
            continue;
          }
          stack.splice(0, stack.length, ...after);
          base = v;
          at.set(key(1, c.id), parts.length);
          parts.push(m.part);
          for (const n of m.foot) lane[n] = 1;
          lastDesign.set(c.id, designOf.get(c.id)!);
          came.push(c.id);
        }
      } else if (base) {
        // (As many flights as came up to the floor below; each from the room farthest from where one arrived.)
        const avoid = new Set<number>();
        for (const n of ways[k - 1]) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) avoid.add(n + dy * W + dx);
        const from = wing.filter((a) => at.has(key(k - 1, a.id)));
        const dist = new Map<number, number>();
        for (const a of from) dist.set(a.id, Math.min(...arrived.map((x) => hops(x).get(a.id) ?? 0), 99));
        const tries = from.sort((p, q) => (dist.get(q.id) ?? 0) - (dist.get(p.id) ?? 0) || roomy(q) - roomy(p));
        for (const c of tries) {
          if (came.length >= Math.max(1, arrived.length)) break;
          if (came.some((x) => (hops(x).get(c.id) ?? 99) < 2) && tries.length > 2) continue;
          const pi = at.get(key(k - 1, c.id))!;
          const lm = makeLevel(shell, stack, k, c, arrived.includes(c.id) ? (lastDesign.get(c.id) ?? null) : null, parts[pi], built, rng, null, avoid);
          const v: Base | string = lm ? verify(shell, base, lm.floors, k, ownOf([c], W), lm.stairs, k - 1, built, startCell) : 'no room for its stairs';
          if (typeof v === 'string' || !lm) continue;
          stack.splice(0, stack.length, ...lm.floors);
          base = v;
          parts[pi] = lm.below;
          at.set(key(k, c.id), parts.length);
          parts.push(lm.part);
          lastDesign.set(c.id, lm.design);
          came.push(c.id);
        }
        if (!came.length) notes.push(`No room of wing ${wing[0].id} on floor ${k} had space for stairs up to floor ${k + 1}.`);
      }
      if (!came.length || !base) break;
      arrived = came;
      // The other rooms, outwards from the stairs along the ways below (each joined to one already up here). Floor 2
      // over every room it can; higher, now and then a room stops (the building steps in).
      const done = new Set<number>(came);
      const used = new Set<Join>();
      /** This wing's ways on this floor (another wing's are not its own: a step into them is a leak). */
      const mineWays: number[] = [];
      let grew = true;
      while (grew) {
        grew = false;
        const next = joins
          .filter((j) => done.has(j.a) !== done.has(j.b) && inWing.has(j.a))
          .map((j) => ({ j, r: rng.next() }))
          .sort((p, q) => p.r - q.r)
          .map((x) => x.j);
        for (const j of next) {
          const to = done.has(j.a) ? j.b : j.a;
          if (done.has(to)) continue;
          const A = plan.areas[to];
          if (k > 1 && (!at.has(key(k - 1, to)) || !rng.chance(target.tower ? TOWER_GOES_UP : GOES_UP))) continue;
          const after = connect(at.has(key(k, to)) ? stack : plate(stack, k, A), k, j);
          // (Its own: the wing's rooms and the ways up here, so a step through an earlier doorway is no leak.)
          const v: Base | string = verify(shell, base, after, k, ownOf(wing, W, [...mineWays, ...j.cells]), new Set(), -1, built, startCell);
          if (typeof v === 'string') {
            notes.push(`Floor ${k + 1} over room ${to} was left out: ${v}.`);
            continue;
          }
          stack.splice(0, stack.length, ...after);
          base = v;
          if (!at.has(key(k, to))) {
            at.set(key(k, to), parts.length);
            parts.push({ floor: k, area: to, over: null, kind: 'wing', cells: [], keep: [], z: k * FLOOR_SPACING });
          }
          ways[k].push(...j.cells);
          joinsAt[k].push(j);
          mineWays.push(...j.cells);
          used.add(j);
          done.add(to);
          grew = true;
        }
      }
      // The stair rooms join the rest of their floor too (a room the stairs came up into, met from both sides), and a
      // second way between two rooms already up here now and then (a loop on this floor).
      for (const j of joins) {
        if (used.has(j) || !done.has(j.a) || !done.has(j.b) || !inWing.has(j.a)) continue;
        const both = came.includes(j.a) && came.includes(j.b);
        if (!both && !rng.chance(LOOP)) continue;
        const after = connect(stack, k, j);
        const v: Base | string = verify(shell, base, after, k, ownOf(wing, W, [...mineWays, ...j.cells]), new Set(), -1, built, startCell);
        if (typeof v === 'string') continue;
        stack.splice(0, stack.length, ...after);
        base = v;
        ways[k].push(...j.cells);
        joinsAt[k].push(j);
        mineWays.push(...j.cells);
        used.add(j);
      }
    }
  }
  // UPF: parts of a floor kept apart by a locked door below are joined up there too, through a door locked with the
  // same key (in the doorway into one of the two rooms, a wall either side), so a floor is one place and no lock is
  // walked round: when that door cannot be placed, the way is not made.
  let gateDoors = 0;
  if (tr && target.full) {
    const gl = plan.links.filter((l) => l.kind === 'gate');
    tr.push(`gates ${gl.length}: both rooms kept ${gl.filter((l) => ok.has(l.a) && ok.has(l.b)).length}, ways found ${gates.length}; ${gates.map((g) => `${g.a}-${g.b} floors ${[1, 2, 3, 4, 5, 6, 7].filter((k) => at.has(key(k, g.a)) && at.has(key(k, g.b))).join('/') || 'none'} (${[1, 2, 3, 4].filter((k) => at.has(key(k, g.a))).length}/${[1, 2, 3, 4].filter((k) => at.has(key(k, g.b))).length})`).join(', ')}`);
    tr.push(`gate rooms: ${gl.map((l) => `${l.a}(${plan.areas[l.a].kind}${ok.has(l.a) ? '' : ' out'})-${l.b}(${plan.areas[l.b].kind}${ok.has(l.b) ? '' : ' out'})`).join(', ')}`);
  }
  if (target.full && base)
    for (const g of gates)
      for (let k = 1; k < stack.length; k++) {
        if (!at.has(key(k, g.a)) || !at.has(key(k, g.b)) || !base) continue;
        const locked = lockWay(connect(stack, k, g), k, g);
        if (!locked) {
          notes.push(`The locked way between rooms ${g.a} and ${g.b} on floor ${k + 1}: no doorway for its door (${lockWhy.trim()}).`);
          continue;
        }
        // (Its own: the two wings and their own ways up here, so a step into any third part is a leak and the way is
        // left out: a third wing is behind a lock of its own.)
        const both = [...(wings.get(find(g.a)) ?? []), ...(wings.get(find(g.b)) ?? [])];
        const ids = new Set(both.map((a) => a.id));
        const theirs = (joinsAt[k] ?? []).filter((j) => ids.has(j.a) || ids.has(j.b)).flatMap((j) => j.cells);
        const v: Base | string = verify(shell, base, locked, k, ownOf(both, W, [...theirs, ...g.cells]), new Set(), -1, built, startCell);
        if (typeof v === 'string') {
          notes.push(`The locked way between rooms ${g.a} and ${g.b} on floor ${k + 1} was left out: ${v}.`);
          continue;
        }
        stack.splice(0, stack.length, ...locked);
        base = v;
        ways[k].push(...g.cells);
        joinsAt[k].push(g);
        gateDoors++;
      }
  if (gateDoors) tr?.push(`locked ways up there: ${gateDoors}`);

  if (!parts.length || !base) {
    if (tr) tr.push(...notes.slice(0, 200));
    return null;
  }

  // 4b. BD (owner, 2026-12-12: "these buildings and other rooms have doors you can open and explore"): where a way on a
  // floor above comes into a room, a plain door in the doorway: one per way, in the room no stairs come up into or go
  // up from first (the smaller first), else in the stair room's doorway when it is clear of the landing and the stairs;
  // and a second at the way's other end when the way is a corridor and that room is no stair room. A wall either side,
  // as a door needs (a wider doorway is narrowed to one cell there). Never on stairs, a landing or the stairwell. Doors
  // count as open for every reach check; a floor's doors are kept only when every place the player could walk to before
  // is still reached.
  const doorsAt = new Map<StoreyPart, number[]>();
  for (let k = 1; k < stack.length; k++) {
    const here = parts.filter((p) => p.floor === k);
    const partOf = new Map(here.map((p) => [p.area, p]));
    const stairRooms = new Set(parts.filter((p) => (p.floor === k || p.floor === k + 1) && p.flight?.length).map((p) => p.area));
    // (Never on a landing, nor on the stairs up from this floor.)
    const off = new Set<number>(parts.flatMap((p) => (p.floor === k ? p.keep : p.floor === k + 1 ? (p.flight ?? []) : [])));
    const cells = stack[k].cells.slice();
    const made: { part: StoreyPart; cell: number }[] = [];
    const narrowed: number[] = [];
    for (const j of joinsAt[k] ?? []) {
      // (UPF: a locked way up there has its door already.)
      if ('key' in j) continue;
      const others = new Set((joinsAt[k] ?? []).filter((o) => o !== j).flatMap((o) => o.cells));
      // (A room the stairs come up into or go up from is the floor's hall: its doorways get a door only when the other
      // room cannot have it, and never beside its landing or stairs.)
      const rooms = [plan.areas[j.a], plan.areas[j.b]]
        .filter((X) => partOf.has(X.id))
        .sort((p, q) => Number(stairRooms.has(p.id)) - Number(stairRooms.has(q.id)) || p.rect.w * p.rect.h - q.rect.w * q.rect.h || p.id - q.id);
      let first = -1;
      for (const X of rooms) {
        // (A second door at the way's other end only into a room that is no hall, and a corridor's length away.)
        if (first >= 0 && (stairRooms.has(X.id) || j.cells.length < 3)) break;
        const r = insideOf(X);
        const onWall = (n: number) => {
          const x = n % W;
          const y = (n - x) / W;
          return x >= X.rect.x && x < X.rect.x + X.rect.w && y >= X.rect.y && y < X.rect.y + X.rect.h && (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1);
        };
        const entry = j.cells.filter((n) => onWall(n) && N4.some(([dx, dy]) => inside(X, n + dy * W + dx)));
        if (!entry.length) continue;
        // (One wall line: a row (the door is walked through north-south) or a column.)
        const row = entry.every((n) => Math.floor(n / W) === Math.floor(entry[0] / W));
        const col = entry.every((n) => n % W === entry[0] % W);
        if (!row && !col) continue;
        const line = [...entry].sort((p, q) => p - q);
        const d = line[Math.floor((line.length - 1) / 2)];
        const walls = line.filter((n) => n !== d);
        const byStairs = [d, ...walls].some((n) => N8.some(([dx, dy]) => off.has(n + dy * W + dx)));
        if (off.has(d) || byStairs || walls.some((n) => off.has(n) || others.has(n) || made.some((m) => m.cell === n))) continue;
        if (first >= 0 && Math.abs((first % W) - (d % W)) + Math.abs(Math.floor(first / W) - Math.floor(d / W)) < 3) continue;
        const dc = cells[d];
        if (dc.kind !== 'floor' || dc.floor === OPEN || dc.stairs !== undefined || dc.door) continue;
        // (Walked through: open floor on both sides of it, level, no stairs and no opening.)
        const across = row ? [d - W, d + W] : [d - 1, d + 1];
        if (across.some((n) => cells[n]?.kind !== 'floor' || cells[n].floor === OPEN || cells[n].stairs !== undefined || cells[n].floorHeight !== dc.floorHeight))
          continue;
        const trial = cells.slice();
        for (const n of walls) trial[n] = wallOf(X);
        const fl = placeDoor({ ...stack[k], cells: trial }, { x: d % W, y: Math.floor(d / W) }, {
          key: null,
          texture: roomDoorTexture(built.looks[X.id]?.preset, built.zoneLooks[built.lookOf[X.id]]?.kit.doors.plain ?? 'door_metal'),
        });
        if (!fl.cells[d].door || doorAxis(fl, { x: d % W, y: Math.floor(d / W) }) !== (row ? 'y' : 'x')) continue;
        for (let n = 0; n < cells.length; n++) cells[n] = fl.cells[n];
        narrowed.push(...walls);
        made.push({ part: partOf.get(X.id)!, cell: d });
        if (first >= 0) break;
        first = d;
      }
    }
    if (!made.length) continue;
    const after = stack.map((f, m) => (m === k ? { ...f, cells } : f));
    // (Every place the player could walk to before is still reached, but the cells closed up beside the doors.)
    const s1 = buildSpace({ ...shell, floors: after });
    const sx = startCell % W;
    const st = cellSpan(s1, 0, sx, (startCell - sx) / W);
    const fwd = st < 0 ? new Uint8Array(s1.spanCount) : reachableSpans(s1, st);
    const gone = new Set(narrowed);
    let lost = '';
    for (let f = 0; f < after.length && !lost; f++)
      for (let n = 0; n < W * H && !lost; n++) {
        if (f === k && gone.has(n)) continue;
        const c = base.floors[f]?.cells[n];
        if (!c || c.kind !== 'floor' || (f > 0 && c.floor === OPEN)) continue;
        const p0 = cellSpan(base.space, f, n % W, Math.floor(n / W));
        if (p0 < 0 || !base.reach[p0]) continue;
        const p1 = cellSpan(s1, f, n % W, Math.floor(n / W));
        if (p1 < 0 || !fwd[p1]) lost = `(${n % W}, ${Math.floor(n / W)}) on floor ${f + 1} could no longer be reached`;
      }
    if (lost) {
      notes.push(`The doors on floor ${k + 1} were left out: ${lost}.`);
      continue;
    }
    stack.splice(0, stack.length, ...after);
    base = { floors: after, space: s1, reach: fwd };
    for (const m of made) doorsAt.set(m.part, [...(doorsAt.get(m.part) ?? []), m.cell]);
  }
  for (const [p, list] of doorsAt) p.doors = list;
  if (tr) tr.push(...notes.slice(0, 200));

  // 5. Each part's cells (its floor as it stands now) and what to keep clear: its landing, and the cells inside its
  // doorways (the way through a room stays open).
  for (const p of parts) {
    const f = stack[p.floor];
    const a = plan.areas[p.area];
    const way = new Set(ways[p.floor] ?? []);
    const byDoor = cellsOf(f, a).filter((n) => N4.some(([dx, dy]) => way.has(n + dy * W + dx)));
    const keep = [...p.keep, ...byDoor.filter((n) => !p.keep.includes(n))];
    const keepSet = new Set(keep);
    p.cells = p.kind === 'wing' ? cellsOf(f, a).filter((n) => !keepSet.has(n)) : p.cells.filter((n) => !keepSet.has(n));
    p.keep = keep;
  }
  const tallest = Math.max(1, ...parts.map((p) => p.floor + 1));
  tr?.push(`floors ${tallest}; parts ${parts.length}; stairwells ${parts.filter((p) => p.flight?.length).length}`);
  return { ground: stack[0], upper: stack.slice(1), parts, space: base.space, notes, lane };
}
