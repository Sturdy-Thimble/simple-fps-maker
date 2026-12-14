/**
 * BLD (owner, 2026-12-12): the floors of a Single building are "almost totally empty with no progression scheme or
 * character to them". This gives each floor above the ground what it is for, once wings.ts has built them and populate
 * has placed the fights and supplies:
 *
 * - The building's identity (its place: an office tower, an apartment block, a research site, a hospital, a hotel; any
 *   other place from its own room list) decides what each floor is: open-plan offices, then meeting rooms, servers and
 *   the executive floor at the top; flats up every landing and the plant room on top; laboratories, containment,
 *   records and the director's level. The floor is named for it ("Floor 3: Laboratories").
 * - Each room up there becomes one of that floor's rooms: the room style's own walls, floor, ceiling and light (so the
 *   floors look different, not five copies) and its own furniture (furnishRoom, the editor's room styles).
 * - Purposeful, not piled up (owner: "don't let more variety mean more spawned objects"): furniture comes out of a
 *   budget the frame-rate check allows, shared by room size; nothing stands on a landing, in a doorway, on the way
 *   between a room's ways in, or on a cell that already holds something; a room keeps its middle piece and corners
 *   before its edge pieces. Each floor gets one story detail from its place (papers on a desk, belongings, specimen
 *   jars), not a scatter.
 * - Progression: a key found in a wing with floors above is taken up them (the top floor on an exploring map, half way
 *   up on a straightforward one), to the room furthest from the stairs, so climbing is how the way on opens. Its room
 *   gets a guard from that floor's own fight when it has none (moved, never added: the supplies stay balanced). The
 *   map check still proves every key, door and thing reachable before the map is kept.
 */
import { decorationProps } from '../../assets/builtin';
import type { Rng } from '../../music/rng';
import { placeThing, wallSides } from '../ops';
import { bodyReaches, furnishLayout, getRoomPreset, solidRadius } from '../presets';
import { OPEN, SKY, type Floor, type Thing } from '../types';
import type { Built } from './geometry';
import { badFoeCell, START_NEAR } from './enemyCheck';
import { placeKindById } from './places';
import type { Area, Plan } from './plan';
import { roomDoorTexture } from './roomDoors';
import { insideOf, type StoreyPart } from './storeys';

/** What a floor of a building is for: its name and the room styles its rooms take (the first for its biggest). */
export interface FloorRole {
  name: string;
  rooms: readonly string[];
}

/** A building's floors above the ground: the floors in turn (the last repeats), and its top floor. */
interface Identity {
  floors: readonly FloorRole[];
  top: FloorRole;
}

const RESEARCH: Identity = {
  floors: [
    { name: 'Laboratories', rooms: ['lab', 'lab', 'office', 'server'] },
    { name: 'Containment', rooms: ['quarantine', 'corrupted_lab', 'storage', 'lab'] },
    { name: 'Records and servers', rooms: ['server', 'office', 'storage'] },
  ],
  top: { name: "Director's level", rooms: ['command', 'office', 'reactor'] },
};

const HOSPITAL: Identity = {
  floors: [
    { name: 'Wards', rooms: ['ward', 'clinic', 'bathroom', 'storage'] },
    { name: 'Surgery', rooms: ['operating', 'clinic', 'storage'] },
  ],
  top: { name: 'Quarantine', rooms: ['quarantine', 'morgue', 'lab'] },
};

const INDUSTRIAL: Identity = {
  floors: [
    { name: 'Workshops', rooms: ['maintenance', 'storage', 'engine', 'locker_room'] },
    { name: 'Plant floor', rooms: ['factory', 'generator', 'maintenance'] },
    { name: 'Offices and stores', rooms: ['office', 'racked_store', 'storage'] },
  ],
  top: { name: 'Control room', rooms: ['control', 'generator', 'office'] },
};

/** Hand-made identities for the buildings people know (the rest come from their place's own rooms). */
const IDENTITIES: Readonly<Record<string, Identity>> = {
  office_tower: {
    floors: [
      { name: 'Open-plan offices', rooms: ['office', 'office', 'cafeteria', 'bathroom'] },
      { name: 'Meeting rooms', rooms: ['office', 'security', 'storage', 'office'] },
      { name: 'IT and servers', rooms: ['server', 'office', 'storage'] },
    ],
    top: { name: 'Executive floor', rooms: ['command', 'office', 'server'] },
  },
  apartment_block: {
    floors: [
      { name: 'Flats', rooms: ['apartment', 'apartment', 'bathroom', 'storage'] },
      { name: 'Flats', rooms: ['apartment', 'bathroom', 'apartment', 'locker_room'] },
    ],
    top: { name: 'Top flats and plant room', rooms: ['apartment', 'maintenance', 'generator'] },
  },
  // BD (owner, 2026-12-12: "add hotel style ones too at 4-5 floors"): a working hotel. Floors of guest rooms behind their
  // doors, housekeeping's linen room on the second, and the suites with the bar and restaurant at the top.
  hotel: {
    floors: [
      { name: 'Guest rooms', rooms: ['guest_room', 'guest_room', 'bathroom', 'guest_room'] },
      { name: 'Guest rooms and housekeeping', rooms: ['guest_room', 'housekeeping', 'guest_room', 'bathroom'] },
      { name: 'Guest rooms', rooms: ['guest_room', 'guest_room', 'storage', 'guest_room'] },
    ],
    top: { name: 'Suites, bar and restaurant', rooms: ['hotel_bar', 'suite', 'restaurant', 'suite'] },
  },
  hospital: HOSPITAL,
  city_hospital: HOSPITAL,
  dark_hospital: {
    floors: [
      { name: 'Abandoned wards', rooms: ['abandoned_hospital', 'ward', 'bathroom', 'storage'] },
      { name: 'Surgery', rooms: ['operating', 'morgue', 'abandoned_hospital'] },
    ],
    top: { name: 'Isolation', rooms: ['quarantine', 'asylum', 'morgue'] },
  },
  factory: INDUSTRIAL,
  foundry: INDUSTRIAL,
  power_plant: INDUSTRIAL,
  chemical_plant: INDUSTRIAL,
  refinery: INDUSTRIAL,
  water_treatment: INDUSTRIAL,
  research_site: RESEARCH,
  research_station: RESEARCH,
  research_colony: RESEARCH,
  research_park: RESEARCH,
  lab: RESEARCH,
};

/**
 * BD: the ground floor of a building made as a structure takes the style its upper floors use for the same room (a
 * working hotel's guest rooms, not the haunted Hotel room). Only structure maps: every other map keeps its rooms.
 */
const GROUND_STYLE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  hotel: { hotel_room: 'guest_room' },
};

/**
 * ENV (owner, 2026-12-13: "Skyscrapers: ground-floor lobbies, offices, conference rooms, maintenance floors, security
 * rooms, server rooms, upper-floor combat areas, rooftop access"): a skyscraper's floors above the lobby, in turn. Every
 * fourth floor is a plant floor (towerRoleOf) and the top is the executive floor with the roof terrace.
 */
const SKYSCRAPER: Identity = {
  floors: [
    { name: 'Open-plan offices', rooms: ['office', 'office', 'cafeteria', 'bathroom'] },
    { name: 'Conference floor', rooms: ['office', 'library', 'cafeteria', 'bathroom'] },
    { name: 'Security floor', rooms: ['security', 'office', 'locker_room', 'storage'] },
    { name: 'Open-plan offices', rooms: ['office', 'office', 'storage', 'bathroom'] },
    { name: 'IT and servers', rooms: ['server', 'office', 'storage', 'control'] },
    { name: 'Trading floor', rooms: ['office', 'office', 'cafeteria', 'security'] },
  ],
  top: { name: 'Executive floor and roof', rooms: ['command', 'office', 'observation_deck'] },
};
/** A skyscraper's plant floor (lifts' machinery, water tanks, ducts): every fourth floor. */
const PLANT: FloorRole = { name: 'Maintenance and plant', rooms: ['maintenance', 'generator', 'storage', 'control'] };
/** A skyscraper's identity: its place's own when it is a tall one people know (a hotel, a hospital, a lab), else offices. */
export function towerIdentityOf(placeId: string | undefined): Identity {
  const own = placeId ? IDENTITIES[placeId] : undefined;
  return own && placeId !== 'office_tower' ? own : SKYSCRAPER;
}
/** The role of floor k of a skyscraper `count` floors tall: plant every fourth floor, the identity's floors in turn between. */
export function towerRoleOf(id: Identity, k: number, count: number): FloorRole {
  if (k === count - 1) return id.top;
  if (k % 4 === 0) return PLANT;
  const n = k - 1 - Math.floor(k / 4);
  return id.floors[n % id.floors.length];
}

/** The room style a building's ground-floor room takes (its place's own style when there is no swap). */
export function groundStyleOf(placeId: string | undefined, style: string): string {
  return (placeId && GROUND_STYLE[placeId]?.[style]) || style;
}

/** Room styles that exist (an identity never names one the editor does not have). */
const real = (ids: readonly string[]) => ids.filter((id) => !!getRoomPreset(id));

/** A building's identity: its own, else from its place's rooms, else from the styles its ground floor already has. */
export function identityOf(placeId: string | undefined, groundStyles: readonly string[]): Identity {
  const own = placeId ? IDENTITIES[placeId] : undefined;
  if (own) return own;
  const place = placeKindById(placeId);
  if (place) {
    const core = place.rooms.core ?? [];
    const small = place.rooms.small ?? [];
    const deep = place.rooms.deep ?? [];
    return {
      floors: [
        { name: 'Upper floor', rooms: real(core).length ? core : groundStyles },
        { name: 'Upper floor', rooms: real([...small, ...core]).length ? [...small, ...core] : groundStyles },
      ],
      top: { name: 'Top floor', rooms: real(deep).length ? deep : groundStyles },
    };
  }
  return { floors: [{ name: 'Upper floor', rooms: groundStyles }], top: { name: 'Top floor', rooms: groundStyles } };
}

/** The role of floor k (1 is the first above the ground) of a building `count` floors tall. */
export function roleOf(id: Identity, k: number, count: number): FloorRole {
  if (k === count - 1 && count > 2) return id.top;
  return id.floors[Math.min(k - 1, id.floors.length - 1)];
}

export interface BuildingInput {
  plan: Plan;
  built: Built;
  ground: Floor;
  upper: Floor[];
  parts: readonly StoreyPart[];
  placeId?: string;
  rng: Rng;
  /** Things the frame-rate check still allows (furniture and story details come out of it). */
  budget: number;
  /** Straightforward maps keep keys half way up; others take them to the top. */
  straightforward: boolean;
  /** Take keys up the stairs (a Single building; towns and cities keep theirs where they are). */
  keys: boolean;
  /** UPF: each key carried up goes to a floor of its own drawn from the upper half (not always the top), by the code. */
  vary?: boolean;
  /** UPF: a room up there behind a door gets something in it (Whole floors, and every Massive building). */
  fill?: boolean;
  /** ENV: a Skyscraper: its floors' roles (towerRoleOf) and a roof terrace open to the sky on the top floor. */
  tower?: boolean;
}

export interface BuildingResult {
  ground: Floor;
  upper: Floor[];
  /** Furniture and story details placed upstairs. */
  placed: number;
  /** Keys taken up a floor or more. */
  keysUp: number;
  /** What each floor above is (its role's name), bottom to top. */
  roles: string[];
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
/** The most furniture one room gets (its middle piece and corners first). */
const ROOM_CAP = 7;

/** For tests: a list to trace the fill step's choices (null in the app). */
export const BUILDING_DEBUG: { trace: string[] | null } = { trace: null };

export function shapeBuilding(i: BuildingInput): BuildingResult {
  const { plan, built, rng } = i;
  const W = i.ground.width;
  const count = i.upper.length + 1;
  const groundStyles = [...new Set(plan.areas.filter((a) => a.kind === 'room').map((a) => built.looks[a.id]?.preset))].filter(
    (x): x is string => !!x && !!getRoomPreset(x),
  );
  const id = i.tower ? towerIdentityOf(i.placeId) : identityOf(i.placeId, groundStyles);
  const upper = i.upper.slice();
  let ground = i.ground;
  const roles: string[] = [];
  let left = Math.max(0, i.budget);
  let placed = 0;
  const thingAt = (f: Floor) => new Set(f.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));

  // 1. Each floor: its role, its rooms' styles and furniture.
  const roomCells = (a: Area, f: Floor) => {
    const r = insideOf(a);
    const out: number[] = [];
    for (let y = r.y0; y <= r.y1; y++)
      for (let x = r.x0; x <= r.x1; x++) {
        const n = y * W + x;
        if (built.owner[n] === a.id && f.cells[n].kind === 'floor' && f.cells[n].floor !== OPEN) out.push(n);
      }
    return out;
  };
  const allCells =
    upper.reduce((s, f, n) => s + i.parts.filter((p) => p.floor === n + 1).reduce((t, p) => t + roomCells(plan.areas[p.area], f).length, 0), 0) || 1;
  for (let k = 1; k < count; k++) {
    const role = i.tower ? towerRoleOf(id, k, count) : roleOf(id, k, count);
    const styles = real(role.rooms).length ? real(role.rooms) : groundStyles;
    roles.push(role.name);
    let f = upper[k - 1];
    f = { ...f, name: `Floor ${k + 1}: ${role.name}`.slice(0, 40) };
    const here = i.parts.filter((p) => p.floor === k).sort((p, q) => roomCells(plan.areas[q.area], f).length - roomCells(plan.areas[p.area], f).length);
    // (The biggest room takes the role's first style; the rest in turn from a shuffled start, so floors differ.)
    const offset = styles.length > 1 ? rng.int(0, styles.length - 1) : 0;
    // ENV: a skyscraper's top floor: its biggest room no stairs come up into is a roof terrace open to the sky (the
    // stairs' own room when there is no other), so the climb ends outside on the roof.
    const roof = i.tower && k === count - 1 ? (here.find((p) => !p.flight?.length) ?? here[0]) : undefined;
    here.forEach((p, n) => {
      const style = p === roof && getRoomPreset('rooftop') ? 'rooftop' : n === 0 ? styles[0] : styles[(n + offset) % styles.length];
      const ps = getRoomPreset(style);
      if (!ps || !style) return;
      const a = plan.areas[p.area];
      const r = insideOf(a);
      // Its look: the style's walls, floor, ceiling and light (blended with the map's light, so a dark map stays dark).
      const cells = f.cells.slice();
      for (let y = a.rect.y; y < a.rect.y + a.rect.h; y++)
        for (let x = a.rect.x; x < a.rect.x + a.rect.w; x++) {
          const m = y * W + x;
          const c = cells[m];
          const inRoom = x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && built.owner[m] === a.id;
          if (c.kind === 'wall') cells[m] = { ...c, wall: ps.wall };
          else if (inRoom && c.kind === 'floor')
            cells[m] = {
              ...c,
              floor: c.floor === OPEN ? OPEN : ps.floor,
              ceiling: p === roof ? SKY : ps.ceiling,
              wall: ps.wall,
              light: Math.round((c.light + ps.light) / 2),
            };
        }
      // BD: its doors (wings.ts put them in its walls) look like what the room is now: a hotel door, an office door…
      for (const d of p.doors ?? []) {
        const c = cells[d];
        if (c?.door && !c.door.key && !c.door.remote)
          cells[d] = { ...c, door: { ...c.door, texture: roomDoorTexture(style, built.zoneLooks[built.lookOf[a.id]]?.kit.doors.plain ?? c.door.texture) } };
      }
      f = { ...f, cells };
      // Its furniture, kept off its ways: the landing and doorways, and the walk between them.
      const mine = roomCells(a, f);
      const mineSet = new Set(mine);
      const doors = new Set<number>(p.keep);
      for (const n of mine) {
        const x = n % W;
        const y = (n - x) / W;
        for (const [dx, dy] of N4) {
          const m = (y + dy) * W + x + dx;
          const c = f.cells[m];
          // (A doorway in its wall, or the edge of the stairwell.)
          if (
            !mineSet.has(m) &&
            c &&
            c.kind === 'floor' &&
            (c.floor === OPEN || built.owner[m] !== a.id || x + dx < r.x0 || x + dx > r.x1 || y + dy < r.y0 || y + dy > r.y1)
          )
            doors.add(n);
        }
      }
      const lane = walkBetween([...doors], mineSet, W);
      for (const n of doors) lane.add(n);
      const share = Math.round((left * mine.length) / allCells) + (n === 0 ? 1 : 0);
      const cap = Math.min(ROOM_CAP, Math.max(mine.length >= 12 ? 1 : 0, share));
      if (cap <= 0 || left <= 0) return;
      const taken = thingAt(f);
      // (BD: by the style's layout, the most telling piece first: a bed with its chest of drawers and lamp before the
      // wardrobe, desks and chairs before the copier; a style with no layout its middle piece and corners first.)
      const added = furnishLayout(f, a.rect, style, { avoid: lane, cap: Math.min(cap, left) }).placed;
      const ok = (t: Thing) => {
        const n = Math.floor(t.y) * W + Math.floor(t.x);
        if (!mineSet.has(n) || lane.has(n) || taken.has(n)) return false;
        const rad = solidRadius(t);
        return rad <= 0 || ![...lane].some((m) => bodyReaches(t.x, t.y, rad, { x: m % W, y: Math.floor(m / W) }));
      };
      // (The most telling pieces first: what the room is; then the rest.)
      const keep = added.filter(ok).slice(0, Math.min(cap, left));
      const keepIds = new Set(keep.map((t) => t.id));
      f = { ...f, things: [...f.things, ...added.filter((t) => keepIds.has(t.id))] };
      placed += keep.length;
      left -= keep.length;
    });
    // ENV: a skyscraper spreads its enemies and supplies over many floors, so a room may get none: one with nothing in it
    // (furniture aside) gets a health vial, a reason to look in (the map check's "a door onto an empty room").
    if (i.tower)
      for (const p of here) {
        const mine = roomCells(plan.areas[p.area], f);
        const mineSet = new Set(mine);
        if (!mine.length || f.things.some((t) => t.type !== 'decoration' && mineSet.has(Math.floor(t.y) * W + Math.floor(t.x)))) continue;
        const taken = thingAt(f);
        const keep = new Set<number>([...p.keep, ...(p.flight ?? []), ...(p.doors ?? [])]);
        const spot = mine.find((n) => !taken.has(n) && !keep.has(n) && N4.every(([dx, dy]) => mineSet.has(n + dy * W + dx)));
        if (spot !== undefined) f = placeThing(f, 'pickup_vial', { x: spot % W, y: Math.floor(spot / W) });
      }
    // A floor sign where the stairs come up (Part 11, readability: the player knows where they are): "FLOOR 3" over
    // what the floor is, on a wall beside the first landing, never on a cell that holds something.
    const landing = here.find((p) => p.flight?.length && p.keep.length) ?? here.find((p) => p.keep.length);
    if (landing && left > 0) {
      const taken = thingAt(f);
      // (Never on stairs or a landing: every flight and kept cell of this floor's parts and the floor above's.)
      const off = new Set<number>(i.parts.filter((p) => p.floor === k || p.floor === k + 1).flatMap((p) => [...(p.flight ?? []), ...p.keep]));
      const near = new Set<number>();
      for (const n of landing.keep) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) near.add(n + dy * W + dx);
      const spot = [...near]
        .filter(
          (n) =>
            n >= 0 &&
            n < f.cells.length &&
            !taken.has(n) &&
            !off.has(n) &&
            f.cells[n].kind === 'floor' &&
            f.cells[n].floor !== OPEN &&
            f.cells[n].stairs === undefined,
        )
        .map((n) => ({ n, sides: wallSides(f, { x: n % W, y: Math.floor(n / W) }) }))
        .find((s) => s.sides.length);
      if (spot) {
        const text = `FLOOR ${k + 1}
${role.name.toUpperCase()}`;
        const nf = placeThing(f, 'sign', { x: spot.n % W, y: Math.floor(spot.n / W) }, spot.sides[0], undefined, {
          template: 'floor',
          text,
          icon: 'none',
          size: 'medium',
        });
        if (nf.things.length > f.things.length) {
          f = nf;
          placed++;
          left--;
        }
      }
    }
    // One story detail for the floor, from its place: in a room, off its ways, on a free cell.
    const scene = placeKindById(i.placeId)?.scene ?? [];
    if (scene.length && left > 0 && here.length) {
      const p = here[rng.int(0, here.length - 1)];
      const taken = thingAt(f);
      const keepSet = new Set(p.keep);
      const spots = p.cells.filter((n) => !taken.has(n) && !keepSet.has(n));
      if (spots.length) {
        const n = spots[rng.int(0, spots.length - 1)];
        const art = scene[rng.int(0, scene.length - 1)];
        const props = decorationProps(art);
        if (!props.solid) {
          const nf = placeThing(f, 'decoration', { x: n % W, y: Math.floor(n / W) }, rng.int(0, 3) * 90, undefined, props);
          if (nf.things.length > f.things.length) {
            f = nf;
            placed++;
            left--;
          }
        }
      }
    }
    upper[k - 1] = f;
  }

  // 2. Keys up the stairs: a key in a wing with floors above goes up them, to the room furthest from the stairs.
  let keysUp = 0;
  // (UPF: its own stream, so nothing else on the floors moves.)
  const keyRng = rng.fork('key-floors');
  for (const key of i.keys ? ground.things.filter((t) => t.type.startsWith('key_')) : []) {
    const room = built.owner[Math.floor(key.y) * W + Math.floor(key.x)];
    const zone = plan.areas[room]?.zone;
    if (zone === undefined) continue;
    const ups = i.parts.filter((p) => plan.areas[p.area].zone === zone && p.cells.length);
    if (!ups.length) continue;
    const highest = Math.max(...ups.map((p) => p.floor));
    const half = Math.max(1, Math.ceil(highest / 2));
    const floorK = i.straightforward ? half : i.vary ? keyRng.int(half, highest) : highest;
    const on = ups.filter((p) => p.floor === floorK);
    if (!on.length) continue;
    const fl = upper[floorK - 1];
    const taken = thingAt(fl);
    // (Furthest from the stairs that came up to this floor: a room with none of its own first.)
    const stairs = on.flatMap((p) => (p.flight?.length ? p.keep.slice(0, 2) : []));
    const far = (n: number) => (stairs.length ? Math.min(...stairs.map((s) => Math.hypot((s % W) - (n % W), Math.floor(s / W) - Math.floor(n / W)))) : 0);
    let best = -1;
    let bestD = -1;
    let bestPart: StoreyPart | null = null;
    for (const p of on) {
      const keepSet = new Set(p.keep);
      for (const n of p.cells) {
        if (taken.has(n) || keepSet.has(n) || fl.cells[n].kind !== 'floor' || fl.cells[n].floor === OPEN) continue;
        const d = far(n) + (p.flight?.length ? 0 : 3);
        if (d > bestD) {
          bestD = d;
          best = n;
          bestPart = p;
        }
      }
    }
    if (best < 0 || !bestPart) continue;
    const moved = { ...key, x: (best % W) + 0.5, y: Math.floor(best / W) + 0.5 };
    ground = { ...ground, things: ground.things.filter((t) => t.id !== key.id) };
    let nf: Floor = { ...fl, things: [...fl.things, moved] };
    // A guard in its room: one of this floor's own enemies when the room has none (moved, never added).
    const roomOf = new Set(bestPart.cells);
    const isFoe = (t: Thing) => t.type.startsWith('enemy_');
    if (!nf.things.some((t) => isFoe(t) && roomOf.has(Math.floor(t.y) * W + Math.floor(t.x)))) {
      const foe = nf.things.find((t) => isFoe(t) && !roomOf.has(Math.floor(t.y) * W + Math.floor(t.x)));
      const keepSet = new Set(bestPart.keep);
      const occupied = thingAt(nf);
      // (Where an enemy may stand up here: the map check's rules, never near the start below, with headroom.)
      const start = ground.things.find((t) => t.type === 'player_start');
      const spot = foe
        ? bestPart.cells.filter((n) => {
            const c = nf.cells[n];
            const x = n % W;
            const y = Math.floor(n / W);
            if (occupied.has(n) || keepSet.has(n) || badFoeCell(c) || c.ceilingHeight - c.floorHeight < 8) return false;
            if (start && Math.hypot(x + 0.5 - start.x, y + 0.5 - start.y) < 2 * START_NEAR + 1) return false;
            if (N4.some(([dx, dy]) => nf.cells[(y + dy) * W + x + dx]?.kind === 'empty')) return false;
            return Math.hypot(x - (best % W), y - Math.floor(best / W)) >= 1.5;
          })[0]
        : undefined;
      if (foe && spot !== undefined)
        nf = { ...nf, things: nf.things.map((t) => (t.id === foe.id ? { ...t, x: (spot % W) + 0.5, y: Math.floor(spot / W) + 0.5 } : t)) };
    }
    upper[floorK - 1] = nf;
    keysUp++;
  }
  // 3. UPF (Whole floors, and every Massive building): a room behind a door holds something worth opening it for (the
  // map check's rule: a door onto an empty sealed room is a fault; furniture alone does not count). Up there: every room
  // part with a door; on the ground: every room with one way in and a door on its walls. Filled by an enemy moved in
  // from a room of that floor with two or more, else a pickup from a room with two or more, else a health vial out of
  // the frame-rate budget, else in place of one of that floor's decorations (the count unchanged).
  if (i.fill) {
    const start = ground.things.find((t) => t.type === 'player_start');
    const isFoe = (t: Thing) => t.type.startsWith('enemy_');
    const isPickup = (t: Thing) => /^(pickup_|ammo_)/.test(t.type);
    const at = (t: Thing) => Math.floor(t.y) * W + Math.floor(t.x);
    const floorAt = (j: number) => (j === 0 ? ground : upper[j - 1]);
    const setFloor = (j: number, f: Floor) => {
      if (j === 0) ground = f;
      else upper[j - 1] = f;
    };
    const fillRoom = (fk: number, f0: Floor, cells: readonly number[], keep: readonly number[], area: number, id: string): Floor | null => {
      let f = f0;
      const mine = new Set(cells);
      const why = (w: string) => {
        BUILDING_DEBUG.trace?.push(`${id}: ${w}`);
        return null;
      };
      if (f.things.some((t) => t.type !== 'decoration' && mine.has(at(t)))) return why('has something');
      const occupied = thingAt(f);
      const keepSet = new Set(keep);
      const spots = cells.filter((n) => {
        const c = f.cells[n];
        const x = n % W;
        const y = Math.floor(n / W);
        if (occupied.has(n) || keepSet.has(n) || c.kind !== 'floor' || c.floor === OPEN || c.door || c.stairs !== undefined) return false;
        return !N4.some(([dx, dy]) => f.cells[(y + dy) * W + x + dx]?.kind === 'empty');
      });
      if (!spots.length) return why(`no spot (${cells.length} cells)`);
      const groups = (pred: (t: Thing) => boolean, on: Floor = f) => {
        const m = new Map<number, Thing[]>();
        for (const t of on.things) if (pred(t)) m.set(built.owner[at(t)], [...(m.get(built.owner[at(t)]) ?? []), t]);
        return [...m.entries()].filter(([room, list]) => room !== area && room >= 0 && list.length >= 2).sort((a, b) => b[1].length - a[1].length)[0];
      };
      const crowd = groups(isFoe);
      const foeSpot = spots.find((n) => {
        const c = f.cells[n];
        if (badFoeCell(c) || c.ceilingHeight - c.floorHeight < 8) return false;
        return !start || Math.hypot((n % W) + 0.5 - start.x, Math.floor(n / W) + 0.5 - start.y) >= 2 * START_NEAR + 1;
      });
      const move = (thing: Thing, n: number) => ({ ...f, things: f.things.map((t) => (t.id === thing.id ? { ...t, x: (n % W) + 0.5, y: Math.floor(n / W) + 0.5 } : t)) });
      if (crowd && foeSpot !== undefined) return move(crowd[1][crowd[1].length - 1], foeSpot);
      const n = spots[Math.floor(spots.length / 2)];
      const spare = groups(isPickup);
      if (spare) return move(spare[1][spare[1].length - 1], n);
      // (Budget left: a health vial. Else from another floor: the ground first, then the floors above; a room with two
      // or more keeps the rest.)
      if (left > 0) {
        left--;
        placed++;
        return { ...f, things: [...f.things, { id, type: 'pickup_vial', x: (n % W) + 0.5, y: Math.floor(n / W) + 0.5, angle: 0, props: {} }] };
      }
      for (let j = 0; j < count; j++) {
        if (j === fk) continue;
        const other = floorAt(j);
        const from = other && groups(isPickup, other);
        if (!from) continue;
        const item = from[1][from[1].length - 1];
        setFloor(j, { ...other, things: other.things.filter((t) => t.id !== item.id) });
        return { ...f, things: [...f.things, { ...item, x: (n % W) + 0.5, y: Math.floor(n / W) + 0.5 }] };
      }
      const deco = left > 0 ? undefined : [...f.things].reverse().find((t) => t.type === 'decoration' && !mine.has(at(t)));
      BUILDING_DEBUG.trace?.push(`${id}: crowd ${!!crowd} foeSpot ${foeSpot} spare ${!!spare} left ${left} deco ${!!deco}`);
      if (left <= 0 && !deco) return why('nothing to give');
      const kept = deco ? f.things.filter((t) => t.id !== deco.id) : f.things;
      f = { ...f, things: [...kept, { id, type: 'pickup_vial', x: (n % W) + 0.5, y: Math.floor(n / W) + 0.5, angle: 0, props: {} }] };
      if (!deco) {
        left--;
        placed++;
      }
      return f;
    };
    BUILDING_DEBUG.trace?.push(`fill: ${i.parts.length} parts, ${i.parts.filter((p) => p.doors?.length).length} with doors, left ${left}`);
    for (const p of i.parts) {
      const f = upper[p.floor - 1];
      if (!p.doors?.length || !p.cells.length || !f) continue;
      const next = fillRoom(p.floor, f, p.cells, p.keep, p.area, `upf-vial-${p.floor}-${p.area}`);
      if (next) upper[p.floor - 1] = next;
      else if (!f.things.some((t) => t.type !== 'decoration' && p.cells.includes(at(t)))) {
        // (Nothing at all to give: the room stays an open side room; its own plain doors go, never a locked one.)
        const cells = upper[p.floor - 1].cells.slice();
        for (const d of p.doors) if (cells[d]?.door && !cells[d].door!.key && !cells[d].door!.remote) cells[d] = { ...cells[d], door: null };
        upper[p.floor - 1] = { ...upper[p.floor - 1], cells };
        BUILDING_DEBUG.trace?.push(`upf-vial-${p.floor}-${p.area}: door taken away`);
      }
    }
    for (const a of plan.areas) {
      if (a.kind !== 'room' || plan.links.filter((l) => l.a === a.id || l.b === a.id).length !== 1) continue;
      let door = false;
      for (let y = a.rect.y; y < a.rect.y + a.rect.h && !door; y++)
        for (let x = a.rect.x; x < a.rect.x + a.rect.w && !door; x++) {
          const edge = x === a.rect.x || y === a.rect.y || x === a.rect.x + a.rect.w - 1 || y === a.rect.y + a.rect.h - 1;
          if (edge && ground.cells[y * W + x]?.door) door = true;
        }
      if (!door) continue;
      const next = fillRoom(0, ground, roomCells(a, ground), [], a.id, `upf-vial-0-${a.id}`);
      if (next) ground = next;
    }
    // Last, the map check's own rule on every door (a room, a corridor, any floor): each side walked without passing a
    // door; a side of 60 cells or fewer with no stairs, opening, lift or other door and nothing in it is sealed and
    // gets something; with nothing to give, a plain door up there goes (a locked one, or one on the ground, never).
    for (let k = 0; k < count; k++) {
      const f0 = floorAt(k);
      if (!f0) continue;
      const H0 = f0.height;
      for (let dc = 0; dc < f0.cells.length; dc++) {
        const f = floorAt(k);
        const door = f.cells[dc].door;
        if (!door) continue;
        const x0 = dc % W;
        const y0 = (dc - x0) / W;
        for (const [dx, dy] of N4) {
          if (x0 + dx < 0 || y0 + dy < 0 || x0 + dx >= W || y0 + dy >= H0) continue;
          const s0 = (y0 + dy) * W + x0 + dx;
          const c0 = f.cells[s0];
          if (c0.kind !== 'floor' || c0.door) continue;
          const comp: number[] = [];
          const seen = new Set<number>([dc, s0]);
          const q = [s0];
          let open = false;
          while (q.length && !open) {
            const n = q.pop()!;
            comp.push(n);
            const c = f.cells[n];
            if (comp.length > 60 || c.stairs !== undefined || c.floor === OPEN || c.lift || f.cells[n].kind !== 'floor') open = true;
            const x = n % W;
            const y = (n - x) / W;
            for (const [ex, ey] of N4) {
              if (x + ex < 0 || y + ey < 0 || x + ex >= W || y + ey >= H0) continue;
              const m = (y + ey) * W + x + ex;
              if (seen.has(m)) continue;
              const cm = f.cells[m];
              if (cm.kind !== 'floor') continue;
              if (cm.door) {
                if (m !== dc) open = true;
                continue;
              }
              seen.add(m);
              q.push(m);
            }
          }
          if (open) continue;
          const mine = new Set(comp);
          if (f.things.some((t) => t.type !== 'decoration' && mine.has(at(t)))) continue;
          if (f.things.some((t) => /^(teleport|charger|medic_station)/.test(t.type) && mine.has(at(t)))) continue;
          const next = fillRoom(k, f, comp, [], built.owner[s0], `upf-vial-${k}-d${dc}`);
          if (next) setFloor(k, next);
          else if (k > 0 && !door.key && !door.remote) {
            const cells = f.cells.slice();
            cells[dc] = { ...cells[dc], door: null };
            setFloor(k, { ...f, cells });
            BUILDING_DEBUG.trace?.push(`door at ${x0},${y0} on floor ${k}: taken away (nothing behind it to give)`);
          }
          break;
        }
      }
    }
  }
  return { ground, upper, placed, keysUp, roles };
}

/** The cells on the shortest walks inside a room between each of its ways in (kept clear of furniture). */
function walkBetween(ends: number[], cells: ReadonlySet<number>, W: number): Set<number> {
  const out = new Set<number>();
  if (ends.length < 2) return out;
  const from = ends[0];
  const prev = new Map<number, number>([[from, -1]]);
  const q = [from];
  for (let h = 0; h < q.length; h++) {
    const n = q[h];
    const x = n % W;
    const y = (n - x) / W;
    for (const [dx, dy] of N4) {
      const m = (y + dy) * W + x + dx;
      if (!cells.has(m) || prev.has(m)) continue;
      prev.set(m, n);
      q.push(m);
    }
  }
  for (const e of ends.slice(1)) for (let n = e; n >= 0 && prev.has(n); n = prev.get(n)!) out.add(n);
  return out;
}
