/**
 * BLD (owner, 2026-12-12): "the upper floors are useless, not interconnected and almost totally empty with no
 * progression scheme or character"; judged on "a three-floor apartment complex, a five-floor office building, and a
 * five-floor research facility … distinct, connected, populated, and playable", with "purposeful density" (not more
 * spawned objects). Also SET (owner: "unable to change the setting when setting it to building"): a building keeps a
 * setting it can be made as.
 *
 * On each of the three buildings (seeded): the map passes its check; every walkable cell of every floor is reached from
 * the start and has a way back (the game's own space and step rules); a floor's rooms are joined room to room (wing
 * parts), not only stacked boxes; every floor above is named for what it is, and the floors differ (names and rooms'
 * floor textures); every floor above has a fight; furniture keeps off stairs, landings and doorways; furniture is
 * bounded (no clutter); a key is found up the stairs; the same code makes the same building.
 */
import { describe, expect, test } from 'vitest';
import { generateMap, normalizeOptions, type GenResult } from './index';
import { settingClash, structureSetting } from './structure';
import { buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, type Space } from '../space';
import { doorAxis } from '../ops';
import { OPEN, type Level } from '../types';

const T = 300_000;

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Spans from which the player can walk to `target`. */
function back(space: Space, target: number): Uint8Array {
  const seen = new Uint8Array(space.spanCount);
  seen[target] = 1;
  const stack = [target];
  while (stack.length) {
    const t = stack.pop()!;
    const c = space.column[t];
    const x = c % space.width;
    const y = (c - x) / space.width;
    for (const [dx, dy] of N4) {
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

/** Cells of the floors above that the player cannot reach from the start, or cannot walk back from (empty: none). */
function unreached(level: Level): string[] {
  const space = buildSpace(level);
  const st = level.floors[0].things.find((t) => t.type === 'player_start')!;
  const s0 = cellSpan(space, 0, Math.floor(st.x), Math.floor(st.y));
  const fwd = reachableSpans(space, s0);
  const home = back(space, s0);
  const out: string[] = [];
  level.floors.forEach((fl, f) => {
    if (f === 0) return;
    fl.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || c.floor === OPEN) return;
      const x = i % fl.width;
      const y = (i - x) / fl.width;
      const s = cellSpan(space, f, x, y);
      if (s < 0 || !fwd[s]) out.push(`${fl.name} (${x}, ${y}) not reached`);
      else if (!home[s]) out.push(`${fl.name} (${x}, ${y}) no way back`);
    });
  });
  return out;
}

const JUDGED = [
  { label: 'apartment complex, 3 floors', place: 'apartment_block', floors: 3, theme: 'urban', code: 'BLD-APT-3' },
  { label: 'office building, 5 floors', place: 'office_tower', floors: 5, theme: 'urban', code: 'BLD-OFF-5' },
  { label: 'research facility, 5 floors', place: 'research_site', floors: 5, theme: 'military', code: 'BLD-RES-5' },
  // (The overhaul prompt's fourth for inspection: an industrial building of 4 floors.)
  { label: 'industrial plant, 4 floors', place: 'factory', floors: 4, theme: 'industrial', code: 'BLD-IND-4' },
  // (BD, owner 2026-12-12: "to that list of buildings add hotel style ones too at 4-5 floors".)
  { label: 'hotel, 4 floors', place: 'hotel', floors: 4, theme: 'urban', code: 'BLD-HOT-4' },
  { label: 'hotel, 5 floors', place: 'hotel', floors: 5, theme: 'urban', code: 'BLD-HOT-5' },
] as const;

const made = new Map<string, GenResult>();
const make = (j: (typeof JUDGED)[number]) => {
  let r = made.get(j.code);
  if (!r) {
    r = generateMap({
      structure: 'building',
      floors: j.floors,
      place: j.place,
      theme: j.theme,
      size: 'medium',
      mode: 'campaign',
      complexity: 3,
      code: j.code,
      music: false,
    });
    made.set(j.code, r);
  }
  return r;
};

describe('SET: a Single building keeps a setting it can be made as', () => {
  test('compatible settings are kept, the rest fall back with a reason; Town and City likewise', () => {
    for (const s of ['indoor', 'fortress', 'ruins', 'mixed'] as const) {
      expect(normalizeOptions({ structure: 'building', setting: s }).setting, s).toBe(s);
      expect(settingClash('building', s), s).toBeNull();
    }
    for (const s of ['caves', 'wilderness', 'town'] as const) {
      expect(normalizeOptions({ structure: 'building', setting: s }).setting, s).toBe('indoor');
      expect(settingClash('building', s), s).toEqual(expect.any(String));
    }
    expect(structureSetting('building', 'random')).toBe('indoor');
    expect(normalizeOptions({ structure: 'town', setting: 'wilderness' }).setting).toBe('wilderness');
    expect(normalizeOptions({ structure: 'city', setting: 'ruins' }).setting).toBe('ruins');
    expect(normalizeOptions({ structure: 'city', setting: 'caves' }).setting).toBe('town');
  });

  test(
    'a building made as Fortress or Ruins is made as that (the map says so), with its floors',
    () => {
      for (const setting of ['fortress', 'ruins'] as const) {
        const r = generateMap({ theme: 'military', structure: 'building', floors: 3, setting, size: 'medium', code: `BLD-SET-${setting}`, music: false });
        expect(r.ok, setting).toBe(true);
        expect(r.options.setting, setting).toBe(setting);
        expect(r.level.floors.length, setting).toBe(3);
      }
    },
    T,
  );
});

describe('BLD: the three judged buildings (and an industrial one, and the hotels)', () => {
  test.each(JUDGED)(
    '$label: playable, every floor reached and left, its rooms joined room to room',
    (j) => {
      const r = make(j);
      expect(r.ok).toBe(true);
      expect(r.level.floors.length).toBe(j.floors);
      expect(unreached(r.level)).toEqual([]);
      const parts = r.storeys ?? [];
      // Room to room on the same floor: wing parts (joined by the floor's own corridors), on every floor above.
      for (let k = 1; k < j.floors; k++) expect(parts.filter((p) => p.floor === k).length, `floor ${k + 1}`).toBeGreaterThanOrEqual(1);
      expect(parts.filter((p) => p.kind === 'wing').length).toBeGreaterThanOrEqual(2);
    },
    T,
  );

  test.each(JUDGED)(
    '$label: every floor above is named for what it is, has its own look, a fight, and furniture off its ways',
    (j) => {
      const r = make(j);
      const ups = r.level.floors.slice(1);
      const names = ups.map((f) => f.name);
      for (const [k, n] of names.entries()) expect(n, `floor ${k + 2}`).toMatch(new RegExp(`^Floor ${k + 2}: \\S`));
      // The top floor of a tall building is its own place.
      if (j.floors > 3) expect(new Set(names.map((n) => n.replace(/^Floor \d+: /, ''))).size).toBeGreaterThanOrEqual(3);
      const W = r.level.floors[0].width;
      const parts = r.storeys ?? [];
      ups.forEach((f, n) => {
        const k = n + 1;
        expect(f.things.filter((t) => t.type.startsWith('enemy_')).length, `${f.name}: a fight`).toBeGreaterThanOrEqual(1);
        // A floor sign where the stairs come up: its number and what it is.
        const sign = f.things.find((t) => t.type === 'sign' && t.props.template === 'floor');
        expect(String(sign?.props.text ?? ''), `${f.name}: a floor sign`).toMatch(new RegExp(`^FLOOR ${k + 1}\\n\\S`));
        const furniture = f.things.filter((t) => t.type === 'decoration');
        expect(furniture.length, `${f.name}: furnished`).toBeGreaterThanOrEqual(3);
        // Purposeful, not piled up: at most one piece for every 4 walkable cells of the floor.
        const walk = f.cells.filter((c) => c.kind === 'floor' && c.floor !== OPEN).length;
        expect(furniture.length, `${f.name}: not cluttered`).toBeLessThanOrEqual(Math.ceil(walk / 4));
        // Nothing stands on a flight (its stairs) on this floor.
        const stairs = new Set(parts.filter((p) => p.floor === k).flatMap((p) => p.flight ?? []));
        const on = f.things.filter((t) => stairs.has(Math.floor(t.y) * W + Math.floor(t.x)));
        expect(
          on.map((t) => `${t.type} (${Math.floor(t.x)}, ${Math.floor(t.y)})`),
          `${f.name}: stairs clear`,
        ).toEqual([]);
      });
      // Floors look different: the rooms' floor textures are not the same on every floor.
      const looks = ups.map((f) => [...new Set(f.cells.filter((c) => c.kind === 'floor' && c.floor !== OPEN).map((c) => c.floor))].sort().join(','));
      expect(new Set(looks).size).toBeGreaterThanOrEqual(Math.min(2, ups.length));
    },
    T,
  );

  test(
    'progression goes up: a key is found on a floor above in each judged building that has keys',
    () => {
      let keyed = 0;
      for (const j of JUDGED) {
        const r = make(j);
        const keys = r.level.floors.map((f) => f.things.filter((t) => t.type.startsWith('key_')).length);
        if (keys.every((n) => n === 0)) continue;
        keyed++;
        expect(
          keys.slice(1).some((n) => n > 0),
          `${j.label}: keys ${keys.join('/')}`,
        ).toBe(true);
      }
      expect(keyed).toBeGreaterThanOrEqual(2);
    },
    T,
  );

  test(
    'the buildings differ from each other (floor names), and the same code makes the same building',
    () => {
      // (One of each place: the two hotels are the same hotel's floors, 4 or 5 of them.)
      const places = JUDGED.filter((j, n) => JUDGED.findIndex((k) => k.place === j.place) === n);
      const names = places.map((j) =>
        make(j)
          .level.floors.slice(1, 3)
          .map((f) => f.name)
          .join('|'),
      );
      expect(new Set(names).size).toBe(places.length);
      expect(places.length).toBe(5);
      for (const j of [JUDGED[0], JUDGED[JUDGED.length - 1]]) {
        const again = generateMap({
          structure: 'building',
          floors: j.floors,
          place: j.place,
          theme: j.theme,
          size: 'medium',
          mode: 'campaign',
          complexity: 3,
          code: j.code,
          music: false,
        });
        expect(JSON.stringify(again.level), j.label).toBe(JSON.stringify(make(j).level));
      }
    },
    T,
  );
});

/**
 * BD (owner, 2026-12-12): "add hotel style ones too at 4-5 floors and make it to where when you open doors they stay
 * open and these buildings and other rooms have doors you can open and explore and the rooms are populated with stuff
 * you would find in those rooms". The hotels are a working hotel floor by floor; the buildings' rooms have doors (set
 * in a wall, never on stairs or a landing, each the door of what the room is); the rooms hold what such a room holds.
 */
describe('BD: hotels, doors to open, rooms furnished for what they are', () => {
  const hotel4 = () => make(JUDGED.find((j) => j.code === 'BLD-HOT-4')!);
  const hotel5 = () => make(JUDGED.find((j) => j.code === 'BLD-HOT-5')!);
  const arts = (f: Level['floors'][number]) => f.things.filter((t) => t.type === 'decoration').map((t) => String(t.props.art));
  const art = (f: Level['floors'][number], n: number) =>
    f.things.find((t) => t.type === 'decoration' && Math.floor(t.y) * f.width + Math.floor(t.x) === n)?.props.art;

  test(
    'a hotel of 4 and of 5 floors: guest-room floors, housekeeping, then the suites with the bar and restaurant on top',
    () => {
      expect(
        hotel4()
          .level.floors.map((f) => f.name)
          .slice(1),
      ).toEqual(['Floor 2: Guest rooms', 'Floor 3: Guest rooms and housekeeping', 'Floor 4: Suites, bar and restaurant']);
      expect(
        hotel5()
          .level.floors.map((f) => f.name)
          .slice(1),
      ).toEqual(['Floor 2: Guest rooms', 'Floor 3: Guest rooms and housekeeping', 'Floor 4: Guest rooms', 'Floor 5: Suites, bar and restaurant']);
      for (const r of [hotel4(), hotel5()]) {
        const ups = r.level.floors.slice(1);
        // Guest rooms: beds made up, each with a chest of drawers or a lamp beside it (the nightstand's place).
        for (const f of ups.filter((x) => /Guest rooms/.test(x.name))) {
          const beds = f.things.filter((t) => t.props.art === 'bed_double');
          expect(beds.length, f.name).toBeGreaterThanOrEqual(1);
          const W = f.width;
          const besideBed = beds.filter((b) => {
            const n = Math.floor(b.y) * W + Math.floor(b.x);
            return [n + 1, n - 1, n + W, n - W].some((m) => art(f, m) === 'dresser' || art(f, m) === 'deco_lamp');
          });
          expect(besideBed.length, `${f.name}: a bed with its chest of drawers or lamp beside it`).toBeGreaterThanOrEqual(1);
          expect(
            arts(f).some((a) => a === 'wardrobe' || a === 'tv_flat'),
            `${f.name}: a wardrobe or a television`,
          ).toBe(true);
        }
        // Housekeeping: linen cupboards, staff lockers, spare mattresses or the cleaning trolley.
        const hk = ups.find((x) => /housekeeping/.test(x.name))!;
        expect(
          arts(hk).some((a) => ['cabinet_steel', 'lockers', 'mattress', 'maintenance_cart'].includes(a)),
          hk.name,
        ).toBe(true);
        // The top: a bar or a restaurant (a counter, cafe tables, a dining table).
        const top = ups[ups.length - 1];
        expect(
          arts(top).some((a) => a === 'counter' || a === 'cafe_table' || a === 'dining_table'),
          top.name,
        ).toBe(true);
        // No haunted hotel room in a working hotel (its torn curtains and old television).
        expect(r.level.floors.flatMap(arts).filter((a) => a === 'curtain_torn' || a === 'tv_crt')).toEqual([]);
      }
    },
    T,
  );

  test.each(JUDGED)(
    '$label: rooms have doors to open, set in a wall, never on stairs or a landing, each the door of what the room is',
    (j) => {
      const r = make(j);
      const parts = r.storeys ?? [];
      let plain = 0;
      r.level.floors.forEach((f, k) => {
        const off = new Set(parts.flatMap((p) => (p.floor === k ? p.keep : p.floor === k + 1 ? (p.flight ?? []) : [])));
        f.cells.forEach((c, n) => {
          if (c.kind !== 'floor' || !c.door) return;
          const at = { x: n % f.width, y: Math.floor(n / f.width) };
          expect(doorAxis(f, at), `${f.name} door at (${at.x}, ${at.y}) is set in a wall`).not.toBeNull();
          expect(c.stairs, `${f.name} door at (${at.x}, ${at.y})`).toBeUndefined();
          expect(off.has(n), `${f.name} door at (${at.x}, ${at.y}) is not on a landing or stairs`).toBe(false);
          if (!c.door.key && !c.door.remote && !c.secret) plain++;
        });
      });
      expect(plain, 'doors to open on the floors').toBeGreaterThanOrEqual(5);
      // The ground floor's rooms: most ways into a room have a door.
      expect(r.level.floors[0].cells.filter((c) => c.door && !c.door.key && !c.door.remote && !c.secret).length).toBeGreaterThanOrEqual(3);
      // Doors that fit the place: wood in a hotel or a block of flats, metal in a research site or a plant.
      const textures = new Set(
        r.level.floors.flatMap((f) => f.cells.filter((c) => c.door && !c.door.key && !c.door.remote && !c.secret).map((c) => c.door!.texture)),
      );
      if (j.place === 'hotel') expect(textures.has('door_hotel'), [...textures].join(', ')).toBe(true);
      if (j.place === 'apartment_block') expect(textures.has('door_apartment'), [...textures].join(', ')).toBe(true);
      if (j.place === 'research_site' || j.place === 'factory')
        expect([...textures].filter((t) => !['door_metal', 'door_industrial', 'door_security', 'door_scifi'].includes(t))).toEqual([]);
    },
    T,
  );

  test(
    'floors above get their doors too where a way comes into a room (the 5-floor hotel: on every floor above)',
    () => {
      const r = hotel5();
      const upDoors = r.level.floors.slice(1).map((f) => f.cells.filter((c) => c.door && !c.door.key && !c.door.remote).length);
      expect(
        upDoors.every((n) => n >= 1),
        upDoors.join('/'),
      ).toBe(true);
      // Recorded on the room each opens into (the room's style chose its look).
      const parts = (r.storeys ?? []).filter((p) => p.doors?.length);
      expect(parts.length).toBeGreaterThanOrEqual(3);
      for (const p of parts) for (const d of p.doors!) expect(r.level.floors[p.floor].cells[d].door, `floor ${p.floor + 1} cell ${d}`).toBeTruthy();
      // Across the judged buildings, the floors above have doors.
      const total = JUDGED.reduce(
        (s, j) =>
          s +
          make(j)
            .level.floors.slice(1)
            .reduce((t, f) => t + f.cells.filter((c) => c.door).length, 0),
        0,
      );
      expect(total).toBeGreaterThanOrEqual(12);
    },
    T,
  );

  test(
    'rooms say what they are: an office its desks with chairs, a flat its bed and kitchen, a lab its benches, a server room its racks',
    () => {
      const find = (code: string, re: RegExp) => make(JUDGED.find((j) => j.code === code)!).level.floors.filter((f) => re.test(f.name));
      const near = (f: Level['floors'][number], a: string, b: readonly string[]) => {
        const W = f.width;
        return f.things.some((t) => {
          if (t.props.art !== a) return false;
          const n = Math.floor(t.y) * W + Math.floor(t.x);
          return [n + 1, n - 1, n + W, n - W].some((m) => b.includes(String(art(f, m))));
        });
      };
      for (const f of find('BLD-OFF-5', /Open-plan offices|Meeting rooms/))
        expect(near(f, 'deco_desk', ['deco_chair']), `${f.name}: a desk with its chair`).toBe(true);
      for (const f of find('BLD-APT-3', /Flats/)) {
        expect(arts(f), f.name).toContain('bed_double');
        expect(near(f, 'stove', ['fridge', 'sink_kitchen']), `${f.name}: a kitchen run`).toBe(true);
      }
      for (const f of find('BLD-RES-5', /Laboratories/)) expect(arts(f), f.name).toContain('lab_bench');
      for (const f of find('BLD-OFF-5', /IT and servers/)) expect(arts(f).filter((a) => a === 'deco_server_rack').length, f.name).toBeGreaterThanOrEqual(3);
    },
    T,
  );
});
