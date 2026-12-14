/**
 * SUP (owner, 2026-12-14): supplies balanced over a finished campaign or co-op map, every floor of it.
 *
 * The map's supplies come from populate's budget, area by area on the ground: the fights on a floor above count in the
 * room below, so a tall building's ammunition and health lay mostly on its ground floor, and the floors above had one
 * pickup each at most. This pass walks the way through the finished map (the solver's route, the one the checkpoints
 * and the power-ups use), counts what a player picks up on the way and what each fight costs, and tops up where it falls
 * short, by the difficulty's own numbers (RULES.supplyBalance):
 *
 * 1. Every floor carries its own fights: a floor's enemies need their ammunition and health on that floor (on a floor
 *    other than the start's, `floorShare` of it: the rest is carried up or down). What the ground has to spare is moved
 *    up first (the room under the floor first), so the supplies follow the fights rather than piling up; only the rest
 *    is added.
 * 2. No long stretch without a chance to heal or restock: along the way, no more than `healEvery` enemies between two
 *    health pickups, nor `restockEvery` enemy health between two ammunition pickups (or weapons).
 * 3. Health after the big fights, within reach of where they end (Insane: only after the boss).
 * 4. Easy and Medium: health by every progress point of the way (where its checkpoints go) that has none near.
 * 5. A floor with many enemies and no weapon gets one: a weapon the player has been given by then (never a new kind,
 *    never one ahead of its place), so the map's own, themed weapons only.
 * 6. Never too little ammunition to clear the map in play: the start ammunition, what enemies leave, and the pickups
 *    the difficulty keeps at its pickup size, at least `fairAmmo` of the enemies' health at the difficulty's toughness.
 * 7. Never too little health to come through: the starting health and the health in play, at least `fairHealth` per
 *    enemy (by toughness) times the difficulty's enemy damage. Where no spot is left, health on the way is made bigger
 *    (a pack a medkit, a vial a pack): the count and the spacing stay as they are.
 *
 * Easy and Medium also top up the start floor to its fights' needs (rule 1); Hard and Insane keep the populate pass's
 * scarcer ground there (`groundTopUp`), with rules 2 to 7 only, in fewer, bigger pickups, and never closer together
 * than the next easier difficulty's own gap (so they stay further apart). The floors above are supplied on every
 * difficulty. Rules 6 and 7, when no spot by a fight is left, take the biggest hole in the floor's cover by the way.
 *
 * Ammunition is always for a weapon the player holds by then (start weapons and the weapons lying before that point).
 * Supplies in secrets never count as needed (they stay rewards). Every pickup stands on open floor the way through
 * reaches, clear of walls, doors, hazards, water, lifts, stairs, openings, secrets, ambush areas and other objects,
 * kept apart by the difficulty's supply gap (wider on Hard and Insane). Nothing is ever added past the map's things
 * budget, nor ammunition past `ceiling` of the supplies check's ceiling. The same code always gives the same result
 * (no random draws): placed with ids from the map's seed.
 */
import { hashString } from '../../music/rng';
import { analyse, BAD, nodeOfSpot, type AnalyseOptions, type Analysis, type AreaHint } from '../checkpointgen/analyse';
import type { PlayableReuse } from '../playable';
import {
  AMMO_PICKUP,
  CLASSIC_ENEMY_DEFAULTS,
  DEFAULT_DIFFICULTY_LEVELS,
  DEFAULT_PLAYER,
  WEAPON_AMMO,
  WEAPON_PICKUP_AMMO,
  builtInEnemyHealth,
  isBossThing,
  isFoe,
} from '../rules';
import { getCreature } from '../../assets/library';
import type { AmmoType, Difficulty, Floor, Level, Thing, ThingType } from '../types';
import { RULES, ammoShareFor, suppliesFor, type GenMode } from './rules';
import { roundDamage } from './populate';

/** Off: maps are made as before this pass (SFM_SUPPLIES=0 for tests that compare). */
export const SUPPLY_BALANCE = { on: !(typeof process !== 'undefined' && process.env?.SFM_SUPPLIES === '0') };
/** For tests: why a supply was not placed (null in the app). */
export const SUPPLY_DEBUG: { trace: string[] | null } = { trace: null };

export interface SupplyBalanceOptions {
  mode: GenMode;
  difficulty: Difficulty;
  /** The map's seed text: the new pickups' ids come from it. */
  seed: string;
  story?: AnalyseOptions['story'];
  hint?: AreaHint;
  reuse?: PlayableReuse;
  /** The most objects the map may have. */
  budget?: number;
  /** The weapons the player starts with. */
  startArms: readonly string[];
  /**
   * Floors above the ground: the cells a supply may stand on (a part's own cells, away from its landing), by floor
   * index; absent (or null) for a floor: none there. The ground (floor 0): anywhere the rules allow.
   */
  upperCells?: (ReadonlySet<number> | null)[];
  /** How far along the plan a cell is (its area's depth): a weapon up there is one lying on the ground no further on. */
  depthAt?: (floor: number, cell: number) => number;
  /** Populate's totals so far: the ammunition's damage and the enemies' health (for the check's ceiling). */
  ammoDamage: number;
  enemyHealth: number;
}

export interface PlacedSupply {
  type: ThingType;
  floor: number;
  x: number;
  y: number;
  /** Why there, in plain words. */
  why: string;
  /** Moved up from the ground (not added). */
  moved?: boolean;
  /** Made bigger where it was (not added, not moved): a health pack a medkit, a vial a health pack. */
  upgraded?: boolean;
}

export interface SupplyBalanceResult {
  level: Level;
  placed: PlacedSupply[];
  notes: string[];
  /** What was added (not moved): ammunition damage, health points, weapons. */
  ammoDamage: number;
  health: number;
  weapons: number;
}

/** Cells a supply never stands on (the checkpoint analysis' own reasons). */
const MASK =
  BAD.wall | BAD.door | BAD.hazard | BAD.water | BAD.lift | BAD.secret | BAD.teleporter | BAD.thing | BAD.ambush | BAD.exit | BAD.stacked | BAD.stair | BAD.opening;
const SUPPLY = /^(ammo_|pickup_|weapon_|power_)/;
const KEEP_CLEAR = /^(key_|switch|button|exit|teleport|artifact|document|terminal|computer|npc)/;
const HEAL: Record<string, number> = { pickup_vial: 10, pickup_health: 25, pickup_medkit: 50, pickup_armor: 20 };
/** An enemy's health as made (a classic enemy's or a library creature's; 60 when unknown). */
const healthOf = (id: string): number =>
  (CLASSIC_ENEMY_DEFAULTS as Record<string, { health: number } | undefined>)[id]?.health ?? getCreature(id)?.stats.health ?? 60;
/** How tough an enemy is against one as tough as a zombie (60 health): the boss counts up to four. */
const toughness = (hp: number, boss: boolean) => Math.max(0.75, Math.min(boss ? 4 : 2, Math.sqrt(hp / 60)));

interface Cand {
  floor: number;
  i: number;
  x: number;
  y: number;
  at: number;
  off: number;
}
interface Foe {
  floor: number;
  x: number;
  y: number;
  hp: number;
  heal: number;
  at: number;
  off: number;
  boss: boolean;
}
interface Fight {
  floor: number;
  foes: Foe[];
  from: number;
  to: number;
  off: number;
  hp: number;
  heal: number;
  boss: boolean;
}
interface Stock {
  floor: number;
  x: number;
  y: number;
  at: number;
  off: number;
  heal: number;
  ammo: number;
  weapon: string | null;
  /** Counted as needed: not in a secret, on the way or near it. */
  sure: boolean;
  thing: Thing | null;
}

/** Balance a finished campaign or co-op map's supplies. Never throws: an odd map is left as it was, with a note. */
export function balanceSupplies(level: Level, o: SupplyBalanceOptions): SupplyBalanceResult {
  const none = (note?: string): SupplyBalanceResult => ({ level, placed: [], notes: note ? [note] : [], ammoDamage: 0, health: 0, weapons: 0 });
  if (o.mode !== 'campaign' && o.mode !== 'coop') return none();
  const sup = suppliesFor(o.mode, o.difficulty);
  if (!sup) return none();
  let an: Analysis;
  try {
    an = analyse(level, { mode: o.mode, story: o.story, difficulty: o.difficulty, hint: o.hint, reuse: o.reuse, from: o.reuse });
  } catch {
    return none('Supplies were not balanced: the way through could not be worked out.');
  }
  if (!an.ok || an.route.length < 2) return none(`Supplies were not balanced: ${an.why || 'there is no way through'}`);
  const B = RULES.supplyBalance;
  const d = o.difficulty;
  const coop = o.mode === 'coop' ? RULES.coop.supplies : 1;
  const W = level.width;
  const floors = level.floors.map((f) => ({ ...f, things: [...f.things] }));
  const nodeOf = (f: number, x: number, y: number) => nodeOfSpot(an.nav, f, x, y);
  // Each node's nearest step of the way and how far off it, however far (the analysis' own stops at 12 steps: a floor
  // above off the way, or a long side branch, would be left out).
  const N = an.nav.n;
  const atOf = new Int32Array(N).fill(-1);
  const offOf = new Int32Array(N).fill(-1);
  {
    const q: number[] = [];
    an.route.forEach((st, k) => {
      if (atOf[st.node] < 0) {
        atOf[st.node] = k;
        offOf[st.node] = 0;
        q.push(st.node);
      }
    });
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      for (let e = an.nav.outStart[a]; e < an.nav.outStart[a + 1]; e++) {
        const b = an.nav.outTo[e];
        if (atOf[b] >= 0) continue;
        atOf[b] = atOf[a];
        offOf[b] = offOf[a] + 1;
        q.push(b);
      }
    }
  }
  const reached = (n: number) => n >= 0 && !!an.reached[n] && atOf[n] >= 0;
  const notes: string[] = [];
  const placed: PlacedSupply[] = [];

  // ---------------------------------------------------------------- what the map holds
  // The weapons the player can have, and each ammunition's damage per round (the strongest weapon that fires it).
  const weaponsOn = floors.flatMap((f) => f.things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)));
  const dmg = new Map<AmmoType, number>();
  for (const w of new Set([...o.startArms, ...weaponsOn])) {
    const a = WEAPON_AMMO[w as keyof typeof WEAPON_AMMO];
    if (a) dmg.set(a, Math.max(dmg.get(a) ?? 0, roundDamage(w)));
  }
  const ammoValue = (a: AmmoType) => AMMO_PICKUP[a] * (dmg.get(a) ?? 0);
  const foes: Foe[] = [];
  const stocks: Stock[] = [];
  floors.forEach((fl, f) =>
    fl.things.forEach((t) => {
      const n = nodeOf(f, t.x, t.y);
      if (!reached(n)) return;
      const at = atOf[n];
      const off = offOf[n];
      if (isFoe(t)) {
        const boss = isBossThing(t);
        const hp = healthOf(t.type.slice(6));
        foes.push({ floor: f, x: t.x, y: t.y, hp, heal: B.health[d] * coop * toughness(hp, boss), at, off, boss });
        return;
      }
      if (!SUPPLY.test(t.type)) return;
      const secret = !!fl.cells[Math.floor(t.y) * W + Math.floor(t.x)]?.secret;
      const weapon = t.type.startsWith('weapon_') ? t.type.slice(7) : null;
      const wa = weapon ? WEAPON_AMMO[weapon as keyof typeof WEAPON_AMMO] : null;
      const ammo = t.type.startsWith('ammo_') ? ammoValue(t.type.slice(5) as AmmoType) : wa ? (WEAPON_PICKUP_AMMO[weapon as keyof typeof WEAPON_PICKUP_AMMO] ?? 0) * (dmg.get(wa) ?? 0) : 0;
      stocks.push({ floor: f, x: t.x, y: t.y, at, off, heal: HEAL[t.type] ?? 0, ammo, weapon, sure: !secret, thing: t });
    }),
  );
  if (SUPPLY_DEBUG.trace)
    floors.forEach((fl, f) => {
      const all = fl.things.filter((t) => isFoe(t));
      const ok = all.filter((t) => reached(nodeOf(f, t.x, t.y)));
      SUPPLY_DEBUG.trace!.push(`floor ${f} ${fl.name}: foes ${all.length} reached ${ok.length} upperCells ${f === 0 ? 'any' : (o.upperCells?.[f]?.size ?? 'none')} nodes ${all.map((t) => nodeOf(f, t.x, t.y)).join(',')}`);
    });
  if (!foes.length) return none();
  // The weapons the player holds at a step of the way: the start's and those lying on the way before it.
  const heldAt = (step: number): AmmoType[] => {
    const out = new Set<AmmoType>();
    for (const w of o.startArms) {
      const a = WEAPON_AMMO[w as keyof typeof WEAPON_AMMO];
      if (a && dmg.get(a)) out.add(a);
    }
    for (const s of stocks)
      if (s.weapon && s.sure && s.at <= step) {
        const a = WEAPON_AMMO[s.weapon as keyof typeof WEAPON_AMMO];
        if (a && dmg.get(a)) out.add(a);
      }
    return [...out];
  };

  // The fights: enemies on one floor, near one another along the way (within 10 steps, as the power-ups group them).
  foes.sort((a, b) => a.floor - b.floor || a.at - b.at || a.off - b.off);
  const fights: Fight[] = [];
  for (const e of foes) {
    const last = fights[fights.length - 1];
    if (last && last.floor === e.floor && e.at - last.to <= 10) {
      last.foes.push(e);
      last.to = Math.max(last.to, e.at);
      last.off = Math.min(last.off, e.off);
      last.hp += e.hp;
      last.heal += e.heal;
      last.boss ||= e.boss;
    } else fights.push({ floor: e.floor, foes: [e], from: e.at, to: e.at, off: e.off, hp: e.hp, heal: e.heal, boss: e.boss });
  }
  const share = ammoShareFor(o.mode, d) * coop * B.ammo;

  // ---------------------------------------------------------------- where a supply may go
  const startFloor = an.route[0].floor;
  const cands: Cand[] = [];
  floors.forEach((fl, f) => {
    const bad = an.bad[f];
    const allowed = f === 0 ? null : (o.upperCells?.[f] ?? undefined);
    if (!bad || allowed === undefined) return;
    for (let y = 1; y < fl.height - 1; y++)
      for (let x = 1; x < fl.width - 1; x++) {
        const i = y * W + x;
        if (bad[i] & MASK || (allowed && !allowed.has(i))) continue;
        const n = nodeOf(f, x + 0.5, y + 0.5);
        if (!reached(n) || an.unsafe[n] || (o.mode === 'coop' && an.coopUnsafe[n])) continue;
        cands.push({ floor: f, i, x, y, at: atOf[n], off: offOf[n] });
      }
  });
  const byFloor = new Map<number, Cand[]>();
  for (const c of cands) byFloor.set(c.floor, [...(byFloor.get(c.floor) ?? []), c]);
  /** Clear of every object (1.5 cells), enemies (2.5), keys, exits and the like (2.5), starts (2). */
  const clear = (f: number, x: number, y: number) => {
    for (const t of floors[f].things) {
      const dd = Math.hypot(t.x - x, t.y - y);
      if (dd < 1.5) return false;
      if (dd < 2.5 && (t.type.startsWith('enemy_') || KEEP_CLEAR.test(t.type))) return false;
      if (dd < 2 && (t.type === 'player_start' || t.type.startsWith('start_'))) return false;
    }
    return true;
  };
  /** Apart from the other supplies on its floor by the gap. */
  const apart = (f: number, x: number, y: number, gap: number) =>
    floors[f].things.every((t) => !SUPPLY.test(t.type) || Math.hypot(t.x - x - 0.5, t.y - y - 0.5) >= gap);
  // (The difficulty's gap first, then closer, then a little further from the fight: never closer than 3 cells; Hard
  // and Insane never closer than the next easier difficulty's own gap, so they stay further apart than it.)
  const easier = d === 'insane' ? 'hard' : d === 'hard' ? 'medium' : null;
  const least = Math.max(3, easier ? (suppliesFor(o.mode, easier)?.gap ?? 3) : 0);
  const tiers: [number, number][] = [
    [sup.gap, 18],
    [Math.max(least, sup.gap * 0.6), 18],
    [Math.max(least, sup.gap * 0.35), 26],
  ];

  // Room left: the things budget, and the ammunition under the check's ceiling.
  let room = o.budget === undefined ? Infinity : Math.max(0, o.budget - floors.reduce((s, f) => s + f.things.length, 0) - 2);
  const scale = ammoShareFor(o.mode, d) / RULES.ammoShare;
  let ammoRoom = o.enemyHealth > 0 ? Math.max(0, RULES.ammoRange[1] * scale * coop * o.enemyHealth * B.ceiling - o.ammoDamage) : 0;
  const added = { ammo: 0, heal: 0, weapons: 0 };
  let serial = 0;
  const used = new Set(floors.flatMap((f) => f.things.map((t) => t.id)));
  const newId = () => {
    let id = '';
    for (let n = 0; !id || used.has(id); n++) id = `thg_${hashString(`${o.seed}|supply|${serial}|${n}`).toString(36).padStart(7, '0').slice(0, 10)}`;
    serial++;
    used.add(id);
    return id;
  };

  /** The best free spot on a floor for a fight's supplies: before it (on the approach) or after it. */
  const spotFor = (f: number, fight: Fight | null, when: 'before' | 'after', near?: { x: number; y: number; r: number }): Cand | null => {
    const list = byFloor.get(f) ?? [];
    for (const [gap, far] of tiers) {
      let best: Cand | null = null;
      let bestV = -Infinity;
      for (const c of list) {
        const cx = c.x + 0.5;
        const cy = c.y + 0.5;
        let v = 0;
        if (fight) {
          const dE = Math.min(...fight.foes.map((e) => Math.hypot(e.x - cx, e.y - cy)));
          if (dE < 3 || dE > far) continue;
          const before = c.at < fight.from || (c.at <= fight.from && c.off < fight.off);
          const after = c.at >= fight.to - 2 && c.at <= fight.to + 15;
          if (when === 'after' && !after) continue;
          v = -Math.abs(dE - (when === 'after' ? 4 : 6)) / 6 + (when === 'before' && before ? 0.8 : 0) - 0.06 * Math.max(0, c.off - 3);
        }
        if (near) {
          const dn = Math.hypot(near.x - cx, near.y - cy);
          if (dn > near.r || dn < 1.5) continue;
          v -= dn / near.r;
        }
        // (No random draw: the cell index breaks ties, so the same map always gets the same spots.)
        v -= c.i * 1e-9;
        if (v <= bestV || !apart(f, c.x, c.y, gap) || !clear(f, cx, cy)) continue;
        bestV = v;
        best = c;
      }
      if (best) return best;
    }
    return null;
  };

  /**
   * The fair minimums' last resort (rules 6 and 7), when no spot by a fight is left: the biggest hole in the floor's
   * supplies, by the way through (at most 6 cells off it), at the same spacing tiers, 3 cells or more from any enemy.
   */
  const holeFor = (f: number): Cand | null => {
    const list = byFloor.get(f) ?? [];
    const near0 = floors[f].things.filter((t) => SUPPLY.test(t.type));
    const foesHere = foes.filter((e) => e.floor === f);
    for (const [gap] of tiers) {
      let best: Cand | null = null;
      let bestV = -Infinity;
      for (const c of list) {
        if (c.off > 6) continue;
        const cx = c.x + 0.5;
        const cy = c.y + 0.5;
        let dn = Infinity;
        for (const t of near0) dn = Math.min(dn, Math.hypot(t.x - cx, t.y - cy));
        if (dn < gap || foesHere.some((e) => Math.hypot(e.x - cx, e.y - cy) < 3)) continue;
        const v = Math.min(dn, 30) - 0.3 * Math.max(0, c.off - 2) - c.i * 1e-9;
        if (v <= bestV || !clear(f, cx, cy)) continue;
        bestV = v;
        best = c;
      }
      if (best) return best;
    }
    return null;
  };

  /** Put a supply on a spot (added, or moved from where it was), counted as a stock from now on. */
  const put = (type: ThingType, c: Cand, why: string, from?: { floor: number; thing: Thing }): Stock | null => {
    let t: Thing;
    if (from) {
      floors[from.floor].things = floors[from.floor].things.filter((x) => x.id !== from.thing.id);
      t = { ...from.thing, x: c.x + 0.5, y: c.y + 0.5 };
      const k = stocks.findIndex((s) => s.thing?.id === from.thing.id);
      if (k >= 0) stocks.splice(k, 1);
    } else {
      if (room <= 0) return null;
      room--;
      t = { id: newId(), type, x: c.x + 0.5, y: c.y + 0.5, angle: 0, props: {} };
    }
    floors[c.floor].things.push(t);
    const weapon = type.startsWith('weapon_') ? type.slice(7) : null;
    const wa = weapon ? WEAPON_AMMO[weapon as keyof typeof WEAPON_AMMO] : null;
    const ammo = type.startsWith('ammo_') ? ammoValue(type.slice(5) as AmmoType) : wa ? (WEAPON_PICKUP_AMMO[weapon as keyof typeof WEAPON_PICKUP_AMMO] ?? 0) * (dmg.get(wa) ?? 0) : 0;
    const s: Stock = { floor: c.floor, x: t.x, y: t.y, at: c.at, off: c.off, heal: HEAL[type] ?? 0, ammo, weapon, sure: true, thing: t };
    stocks.push(s);
    if (!from) {
      if (type.startsWith('ammo_')) {
        added.ammo += ammo;
        ammoRoom -= ammo;
      } else if (weapon) added.weapons++;
      else added.heal += HEAL[type] ?? 0;
    }
    placed.push({ type, floor: c.floor, x: c.x, y: c.y, why, ...(from ? { moved: true } : {}) });
    return s;
  };

  /** The health pickup for what is still needed (a medkit for much on Easy and Medium, a vial for a little). */
  // (Hard and Insane: fewer, bigger ones, Insane a medkit for more than a pack; a vial only for a little on Easy and Medium.)
  const healthKind = (need: number): ThingType =>
    (d === 'insane' ? need > 25 : need >= 45) ? 'pickup_medkit' : need <= 12 && (d === 'easy' || d === 'medium') ? 'pickup_vial' : 'pickup_health';
  let turn = 0;
  /** The ammunition for what is still needed: for a weapon held by then, the biggest box that does not overshoot much. */
  const ammoKind = (need: number, step: number): ThingType | null => {
    const held = heldAt(step)
      .map((a) => ({ a, v: ammoValue(a) }))
      .filter((k) => k.v > 0 && k.v <= ammoRoom)
      .sort((p, q) => p.v - q.v || p.a.localeCompare(q.a));
    if (!held.length) return null;
    const fit = held.filter((k) => k.v <= Math.max(need * 1.3, held[0].v));
    return `ammo_${fit[turn++ % fit.length].a}` as ThingType;
  };

  // The ground's spare supplies, by area: what its own fights do not need (the area under a floor above gives first).
  const owner0 = o.hint?.owner;
  const spare = new Map<number, { heal: number; ammo: number }>();
  if (owner0)
    for (const s of stocks) {
      if (s.floor !== 0 || !s.sure) continue;
      const a = owner0[Math.floor(s.y) * W + Math.floor(s.x)];
      if (a < 0) continue;
      const e = spare.get(a) ?? { heal: 0, ammo: 0 };
      e.heal += s.heal;
      e.ammo += s.ammo;
      spare.set(a, e);
    }
  if (owner0)
    for (const e of foes) {
      if (e.floor !== 0) continue;
      const a = owner0[Math.floor(e.y) * W + Math.floor(e.x)];
      const s = spare.get(a);
      if (s) {
        s.heal -= e.heal;
        s.ammo -= e.hp * share;
      }
    }
  /** A ground supply that can go up to spot c: health or ammunition the player holds by then, from an area with that much to spare. */
  const donor = (c: Cand, kind: 'heal' | 'ammo', step: number): { floor: number; thing: Thing } | null => {
    if (!owner0 || c.floor === 0) return null;
    const held = new Set(heldAt(step));
    const under = owner0[c.i];
    let best: Stock | null = null;
    let bestD = Infinity;
    for (const s of stocks) {
      if (s.floor !== 0 || !s.sure || !s.thing || s.weapon) continue;
      const v = kind === 'heal' ? s.heal : s.ammo;
      if (v <= 0 || (kind === 'heal' ? !/^pickup_(health|medkit)$/.test(s.thing.type) : !held.has(s.thing.type.slice(5) as AmmoType))) continue;
      const a = owner0[Math.floor(s.y) * W + Math.floor(s.x)];
      const left = spare.get(a);
      if (!left || (kind === 'heal' ? left.heal : left.ammo) < v) continue;
      const dd = (a === under ? 0 : 1000) + Math.hypot(s.x - c.x, s.y - c.y);
      if (dd < bestD) {
        bestD = dd;
        best = s;
      }
    }
    if (!best?.thing) return null;
    const left = spare.get(owner0[Math.floor(best.y) * W + Math.floor(best.x)])!;
    if (kind === 'heal') left.heal -= best.heal;
    else left.ammo -= best.ammo;
    return { floor: 0, thing: best.thing };
  };

  /** One health or ammunition supply for a fight: moved up from the ground's spare ones, else added. */
  const supply = (fight: Fight, kind: 'heal' | 'ammo', need: number, why: string, when: 'before' | 'after' = 'before', move = true, anywhere = false): number => {
    const byFight = spotFor(fight.floor, fight, when);
    const c = byFight ?? (anywhere ? holeFor(fight.floor) : null);
    if (!c) return 0;
    const from = move ? donor(c, kind, fight.from) : null;
    if (from) return put(from.thing.type as ThingType, c, `${why} (moved up)`, from) ? (kind === 'heal' ? (HEAL[from.thing.type] ?? 0) : ammoValue(from.thing.type.slice(5) as AmmoType)) : 0;
    // (Ammunition by a hole in the cover: for the weapons held by the time the player gets there.)
    const type = kind === 'heal' ? healthKind(need) : ammoKind(need, byFight ? fight.from : Math.min(fight.from, c.at));
    if (!type) return 0;
    const s = put(type, c, why);
    return s ? (kind === 'heal' ? s.heal : s.ammo) : 0;
  };
  const near = (s: Stock, fight: Fight, r: number) => s.floor === fight.floor && s.sure && fight.foes.some((e) => Math.hypot(e.x - s.x, e.y - s.y) <= r);

  // ---------------------------------------------------------------- 1. every floor carries its own fights
  const floorIds = [...new Set(fights.map((g) => g.floor))];
  for (const f of floorIds) {
    if (f !== 0 && !o.upperCells?.[f]) continue;
    if (f === startFloor && !B.groundTopUp[d]) continue;
    const mine = fights.filter((g) => g.floor === f).sort((p, q) => q.hp - p.hp || p.from - q.from);
    const part = f === startFloor ? 1 : B.floorShare;
    for (const kind of ['heal', 'ammo'] as const) {
      const need = part * mine.reduce((s, g) => s + (kind === 'heal' ? g.heal : g.hp * share), 0);
      let have = stocks.filter((s) => s.floor === f && s.sure).reduce((s, x) => s + (kind === 'heal' ? x.heal : x.ammo), 0);
      // (The fights' own needs, biggest first, then round again: at most three more each.)
      for (let pass = 0; pass < 3 && have < need - 1e-6; pass++) {
        let any = false;
        for (const g of mine) {
          if (have >= need - 1e-6) break;
          const own = (kind === 'heal' ? g.heal : g.hp * share) * part;
          const local = stocks.filter((s) => near(s, g, 14)).reduce((s, x) => s + (kind === 'heal' ? x.heal : x.ammo), 0);
          if (pass === 0 && local >= own) continue;
          if (kind === 'ammo' && ammoRoom <= 0) break;
          const got = supply(g, kind, Math.min(need - have, Math.max(own - local, 1)), kind === 'heal' ? 'health for the fights on this floor' : 'ammunition for the fights on this floor');
          SUPPLY_DEBUG.trace?.push(`floor ${f} ${kind} pass ${pass} fight@${g.from} n${g.foes.length} need ${Math.round(need)} have ${Math.round(have)} own ${Math.round(own)} local ${Math.round(local)} got ${Math.round(got)} cands ${(byFloor.get(f) ?? []).length} room ${room} ammoRoom ${Math.round(ammoRoom)}`);
          if (got > 0) {
            have += got;
            any = true;
          }
        }
        if (!any) break;
      }
      if (have < need * 0.75 && need > 0 && mine.reduce((n, g) => n + g.foes.length, 0) >= 3)
        notes.push(`${floors[f].name}: ${kind === 'heal' ? 'health' : 'ammunition'} for its fights is short (no more safe, well spaced spots).`);
    }
  }

  // ---------------------------------------------------------------- 2. no long stretch without a chance to heal or restock
  {
    const order = [...fights].sort((p, q) => p.from - q.from || p.floor - q.floor);
    let sinceHeal = 0;
    let sinceAmmo = 0;
    let lastStep = -1;
    for (const g of order) {
      const between = (s: Stock) => s.sure && s.at > lastStep && s.at <= g.to && (s.floor === g.floor || s.off <= 12);
      if (stocks.some((s) => between(s) && s.heal >= 10)) sinceHeal = 0;
      if (stocks.some((s) => between(s) && s.ammo > 0)) sinceAmmo = 0;
      if (sinceHeal + g.foes.length > B.healEvery[d] && sinceHeal > 0 && supply(g, 'heal', g.heal, 'a chance to heal before this fight') > 0) sinceHeal = 0;
      if (sinceAmmo + g.hp > B.restockEvery[d] && sinceAmmo > 0 && ammoRoom > 0 && supply(g, 'ammo', g.hp * share, 'a chance to restock before this fight') > 0) sinceAmmo = 0;
      sinceHeal += g.foes.length;
      sinceAmmo += g.hp;
      lastStep = Math.max(lastStep, g.to);
    }
  }

  // ---------------------------------------------------------------- 3. health after the big fights
  for (const g of fights) {
    if (!(g.boss || g.foes.length >= B.bigFight[d])) continue;
    if (g.floor !== 0 && !o.upperCells?.[g.floor]) continue;
    const after = stocks.some((s) => s.floor === g.floor && s.sure && s.heal >= 10 && s.at >= g.to - 2 && s.at <= g.to + 15 && near(s, g, 16));
    if (!after) supply(g, 'heal', g.heal / 2, g.boss ? 'health after the boss' : 'health after a big fight', 'after');
  }

  // ---------------------------------------------------------------- 4. health by the progress points (Easy and Medium)
  // (Where the way's checkpoints go: a key taken, a locked door passed, a switch pulled, a story step, the boss in sight.
  // Read from the way itself, not from the checkpoints, so the Checkpoints option moves nothing else: CKQA.)
  if (B.checkpointHealth[d])
    for (const m of an.milestones) {
      const step = an.route[m.index];
      if (!step || (step.floor !== 0 && !o.upperCells?.[step.floor])) continue;
      const x = step.x + 0.5;
      const y = step.y + 0.5;
      if (stocks.some((s) => s.floor === step.floor && s.heal >= 10 && Math.hypot(s.x - x, s.y - y) <= 6)) continue;
      const c = spotFor(step.floor, null, 'before', { x, y, r: 6 });
      if (c) put(d === 'easy' ? 'pickup_health' : 'pickup_vial', c, `health by a progress point (${m.label})`);
    }

  // ---------------------------------------------------------------- 5. a weapon on a floor with many enemies and none
  const strongest = new Map<string, number>();
  for (const w of weaponsOn) strongest.set(w, roundDamage(w) * (WEAPON_AMMO[w as keyof typeof WEAPON_AMMO] ? 1 : 0.2));
  for (const f of floorIds) {
    if (f === startFloor || (f !== 0 && !o.upperCells?.[f])) continue;
    const mine = fights.filter((g) => g.floor === f);
    if (mine.reduce((s, g) => s + g.foes.length, 0) < B.floorWeapon[d]) continue;
    if (stocks.some((s) => s.floor === f && s.weapon && s.sure)) continue;
    const big = [...mine].sort((p, q) => q.hp - p.hp || p.from - q.from)[0];
    const c = spotFor(f, big, 'before');
    if (!c) continue;
    // One the player has been given by then: lying on the ground (no secret) no further along the plan than here.
    const here = o.depthAt?.(f, c.i) ?? Infinity;
    const given = stocks
      .filter((s) => s.weapon && s.sure && s.floor === 0 && s.thing && (o.depthAt ? o.depthAt(0, Math.floor(s.y) * W + Math.floor(s.x)) <= here : s.at <= c.at))
      .map((s) => s.weapon!)
      .sort((p, q) => (strongest.get(q) ?? 0) - (strongest.get(p) ?? 0) || p.localeCompare(q))[0];
    if (given) put(`weapon_${given}` as ThingType, c, 'a weapon for the fights on this floor');
  }

  // ---------------------------------------------------------------- 6. never too little ammunition to clear the map
  // (In play: the difficulty keeps a share of the pickups and sizes them; its enemies are tougher or softer. The game's
  // own built-in difficulty numbers: a creator's own are read only when the game is played.)
  {
    const R = DEFAULT_DIFFICULTY_LEVELS[d];
    const inPlay = ((R.pickupCount ?? 100) / 100) * ((R.ammoPickups ?? 100) / 100);
    const startRounds = new Map<AmmoType, number>();
    for (const w of o.startArms) {
      const a = WEAPON_AMMO[w as keyof typeof WEAPON_AMMO];
      if (!a) continue;
      const n = Math.max(DEFAULT_PLAYER.startAmmo[a] ?? 0, (WEAPON_PICKUP_AMMO[w as keyof typeof WEAPON_PICKUP_AMMO] ?? 0) * 2);
      startRounds.set(a, Math.max(startRounds.get(a) ?? 0, (n * (R.startAmmo ?? 100)) / 100));
    }
    const start = [...startRounds].reduce((sum, [a, n]) => sum + n * (dmg.get(a) ?? 0), 0);
    // (Enemies with no drop of their own leave a small pack for the difficulty's share of them, half an ammunition
    // pickup at its size, for a weapon in hand: counted at the least of the kinds held by then. Those with a drop of
    // their own always leave one, more than that: not counted, so this stays a floor.)
    const drops = foes.reduce((sum, e) => {
      const v = heldAt(e.at).map((a) => (AMMO_PICKUP[a] ?? 0) / 2 * (dmg.get(a) ?? 0));
      return sum + (v.length ? Math.min(...v) : 0);
    }, 0) * ((R.enemyAmmoDrops ?? 0) / 100) * ((R.ammoPickups ?? 100) / 100);
    const playAmmo = () => start + drops + stocks.filter((s) => s.sure).reduce((sum, s) => sum + (s.weapon ? s.ammo : s.ammo * inPlay), 0);
    const want = (B.fairAmmo[d] * foes.reduce((sum, e) => sum + e.hp, 0) * builtInEnemyHealth(d)) / 100;
    // (The fights by how much they ask, biggest first, round and round, each on its own floor.)
    const order = fights.filter((g) => g.floor === 0 || !!o.upperCells?.[g.floor]).sort((p, q) => q.hp - p.hp || p.from - q.from);
    for (let pass = 0; pass < 4 && playAmmo() < want && ammoRoom > 0 && room > 0; pass++) {
      let any = false;
      for (const g of order) {
        if (playAmmo() >= want || ammoRoom <= 0 || room <= 0) break;
        if (supply(g, 'ammo', (want - playAmmo()) / inPlay, 'enough ammunition to clear the map', 'before', false, pass > 0) > 0) any = true;
      }
      if (!any && pass > 0) break;
    }
    if (playAmmo() < want * 0.95) notes.push('The ammunition is on the short side for this difficulty: no more room under the supplies limits.');
  }

  // ---------------------------------------------------------------- 7. never too little health to come through
  {
    const R = DEFAULT_DIFFICULTY_LEVELS[d];
    const inPlay = ((R.pickupCount ?? 100) / 100) * ((R.healthPickups ?? 100) / 100);
    const playHealth = () => (R.startHealth ?? 100) + stocks.filter((s) => s.sure).reduce((sum, s) => sum + s.heal * inPlay, 0);
    const want = (B.fairHealth[d] * coop * foes.reduce((sum, e) => sum + toughness(e.hp, e.boss), 0) * (R.enemyDamage ?? 100)) / 100;
    const order = fights.filter((g) => g.floor === 0 || !!o.upperCells?.[g.floor]).sort((p, q) => q.heal - p.heal || p.from - q.from);
    for (let pass = 0; pass < 4 && playHealth() < want && room > 0; pass++) {
      let any = false;
      for (const g of order) {
        if (playHealth() >= want || room <= 0) break;
        if (supply(g, 'heal', (want - playHealth()) / inPlay, 'enough health to come through', 'before', false, pass > 0) > 0) any = true;
      }
      if (!any && pass > 0) break;
    }
    // (No spot left at the difficulty's spacing: health already on the way is made bigger, a pack a medkit and a vial a
    // pack, the earliest first; the count and the spacing stay as they are.)
    const bigger: Record<string, ThingType> = { pickup_health: 'pickup_medkit', pickup_vial: 'pickup_health' };
    for (const s of [...stocks].sort((p, q) => p.at - q.at || p.floor - q.floor || p.x - q.x || p.y - q.y)) {
      if (playHealth() >= want) break;
      const t = s.thing;
      const to = t && bigger[t.type];
      if (!t || !to || !s.sure || s.at < 0) continue;
      const k = floors[s.floor].things.findIndex((x) => x.id === t.id);
      if (k < 0) continue;
      const up = { ...t, type: to };
      floors[s.floor].things[k] = up;
      const gain = (HEAL[to] ?? 0) - s.heal;
      s.heal = HEAL[to] ?? 0;
      s.thing = up;
      added.heal += gain;
      placed.push({ type: to, floor: s.floor, x: Math.floor(t.x), y: Math.floor(t.y), why: 'enough health to come through (made bigger)', upgraded: true });
    }
    if (playHealth() < want * 0.95) notes.push('The health is on the short side for this difficulty: no more safe, well spaced spots.');
  }

  if (!placed.length) return { ...none(), notes };
  const moved = placed.filter((p) => p.moved).length;
  if (moved) notes.unshift(`${moved} suppl${moved === 1 ? 'y was' : 'ies were'} moved up from the ground floor to the floors whose fights need ${moved === 1 ? 'it' : 'them'}.`);
  return { level: { ...level, floors }, placed, notes, ammoDamage: added.ammo, health: added.heal, weapons: added.weapons };
}

/**
 * SUP: a horde arena's health, before its supplies are gathered at the supply points (arena/supplies.ts deals them
 * out): at least `hordeHealth` health packs for every ammunition pickup and never fewer than `hordeLeast` (worth
 * counted in packs: a medkit two, a vial under half). New packs start on the supply points; the gathering moves them.
 */
export function hordeHealth(f: Floor, d: Difficulty, seed: string, points: readonly { x: number; y: number }[]): { floor: Floor; added: number } {
  if (!SUPPLY_BALANCE.on || !points.length) return { floor: f, added: 0 };
  const B = RULES.supplyBalance;
  const ammo = f.things.filter((t) => t.type.startsWith('ammo_')).length;
  const packs = f.things.reduce((s, t) => s + (t.type === 'pickup_health' ? 1 : t.type === 'pickup_medkit' ? 2 : t.type === 'pickup_vial' ? 0.4 : 0), 0);
  const want = Math.max(B.hordeLeast[d], Math.ceil(ammo * B.hordeHealth[d]));
  const n = Math.max(0, Math.ceil(want - packs));
  if (!n) return { floor: f, added: 0 };
  const used = new Set(f.things.map((t) => t.id));
  const things = [...f.things];
  for (let k = 0; k < n; k++) {
    let id = '';
    for (let m = 0; !id || used.has(id); m++) id = `thg_${hashString(`${seed}|horde-health|${k}|${m}`).toString(36).padStart(7, '0').slice(0, 10)}`;
    used.add(id);
    const p = points[k % points.length];
    things.push({ id, type: 'pickup_health', x: p.x + 0.5, y: p.y + 0.5, angle: 0, props: {} });
  }
  return { floor: { ...f, things }, added: n };
}
