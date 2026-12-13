/**
 * ARSENAL (owner 2026-12-12, master prompt Parts 3 and 19): dual-wielding.
 *
 * Picking up a second copy of a weapon that can be dual-wielded offers the player a choice: hold the two together, or
 * keep them separate (the second copy then only gives its ammunition, as before). The choice is the player's, never
 * made for them, and can be changed later (the Dual-wield key, B, or the weapon wheel). Which weapons can be held two
 * at a time comes only from the weapon's metadata (`WeaponDef.dual`; `dualOf` gives the defaults by kind of weapon).
 *
 * With two guns: one in each hand (the left one the mirror of the right one's picture), firing in turn (left, right,
 * left…) at the weapon's `dual.cadence` while fire is held, each gun with its own magazine, wait between shots,
 * animation and kick; aiming zooms the camera instead of raising the sights; a reload takes both guns down out of view,
 * fills both from the shared ammunition and brings them back. This file keeps that state and the pure rules; game.ts
 * calls it from its weapon, aim and drawing code (small hooks marked ARSENAL).
 */
import { getPackWeapon } from '../assets/weaponPacks';
import { feelKindOf } from '../project/feel';
import { dualDefault, type DualMeta } from '../project/weaponMeta';
import { isMelee } from '../project/rules';
import type { WeaponId } from '../project/types';
import { AIM_LIMITS, DUAL_AIM, type AimSettings } from '../project/aiming';
import type { OverlayItem } from './renderer';
import { feelSourceOf, type WeaponDef } from './weapons';

export type { DualMeta };

/** The left or right hand. */
export type Side = 'L' | 'R';
/** The other hand. */
export const otherSide = (s: Side): Side => (s === 'L' ? 'R' : 'L');

/**
 * A weapon's dual-wielding metadata (COMBAT, src/project/weaponMeta.ts): `def.dual`, which every weapon has (its kind's
 * as it comes: pistols, revolvers, SMGs, shotguns, assault rifles and their energy versions; never a weapon already drawn
 * as a pair; in a running game it follows the creator's shots per second). A def made without it (older code paths)
 * gets the same default from its kind. `cadence`: seconds from one hand's shot to the other's.
 */
export function dualOf(def: WeaponDef): DualMeta {
  const d = def.dual ?? dualDefault(feelKindOf(feelSourceOf(def, getPackWeapon(def.id) ?? undefined)), getPackWeapon(def.id)?.tags, def.rate);
  return { allowed: !!d.allowed, cadence: Math.max(MIN_CADENCE, d.cadence || 0) };
}

/** The fewest seconds between the two hands' shots: one game step (never both in the same step). */
export const MIN_CADENCE = 1 / 60;

/**
 * The game can fire this weapon from two hands: a gun that shoots on the trigger with a magazine. A bow's draw, a
 * minigun's spin-up, a thrown weapon, a melee swing or an explosive charge (thrown, laid, or set off with the aim control:
 * EXPLOSIVES, src/runtime/explosives.ts) has no second hand to do it with, whatever the metadata says.
 */
export function dualCapable(def: WeaponDef): boolean {
  const drawn = def.projectile?.kind === 'arrow' || (!!def.archery && def.archery.draw > 0);
  return def.magazine > 0 && !isMelee(def.id) && !def.thrown && !def.spinUp && !drawn && !def.heavy && !def.explosive;
}

/** This weapon can be dual-wielded: its metadata allows it and the game can fire it from two hands. */
export function canDual(def: WeaponDef | undefined): boolean {
  return !!def && dualCapable(def) && dualOf(def).allowed;
}

/** What a save, a checkpoint and the next map keep of dual-wielding (QuickSave.dual, PlayerCarry.dual). */
export interface DualSave {
  /** Weapons the player carries two of. */
  twins: WeaponId[];
  /** Of those, the ones the player chose to hold two at a time. */
  on: WeaponId[];
  /** The left gun's magazine of each (the right gun's is the game's own magazine). */
  left: Partial<Record<WeaponId, number>>;
}

/** A firing animation running (as Game.anim). */
export interface HandAnim {
  frames: readonly [string, number][];
  i: number;
  t: number;
}

/** Seconds the choice offered on picking up a second copy stays on screen (not choosing keeps them separate). */
export const OFFER_TIME = 9;
/** Zoom while aiming with two guns, as it comes (Game settings → Aiming: src/project/aiming.ts), and its limits. */
export const DUAL_ZOOM = DUAL_AIM.zoom;
export const DUAL_ZOOM_SPEED = DUAL_AIM.speed;
export const DUAL_ZOOM_LIMITS = { zoom: AIM_LIMITS.dualZoom, speed: AIM_LIMITS.speed } as const;

/** The zoom (times closer) and its seconds while aiming with two guns: the creator's (Game settings → Aiming), else as it comes. */
export function dualZoomOf(aim: AimSettings): { zoom: number; speed: number } {
  const z = typeof aim.dualZoom === 'number' && Number.isFinite(aim.dualZoom) ? aim.dualZoom : DUAL_ZOOM;
  const s = typeof aim.dualSpeed === 'number' && Number.isFinite(aim.dualSpeed) ? aim.dualSpeed : DUAL_ZOOM_SPEED;
  return {
    zoom: Math.max(DUAL_ZOOM_LIMITS.zoom[0], Math.min(DUAL_ZOOM_LIMITS.zoom[1], z)),
    speed: Math.max(DUAL_ZOOM_LIMITS.speed[0], Math.min(DUAL_ZOOM_LIMITS.speed[1], s)),
  };
}

/** The player's dual-wielding: what they carry and chose, and the two hands' state while holding two guns. */
export class DualWield {
  /** Weapons the player carries two of (at most two of any weapon). */
  twins = new Set<WeaponId>();
  /** The player's choice: weapons held two at a time when taken out (kept until they change it). */
  on = new Set<WeaponId>();
  /** The left gun's magazine of each weapon carried twice. */
  left: Partial<Record<WeaponId, number>> = {};
  /**
   * Second guns just picked up and not yet held: the first time one is taken out with its pair, it is loaded from the
   * spare ammunition as it comes up (a copy's pickup ammunition goes to the spare ammunition, as it always did).
   */
  fresh = new Set<WeaponId>();
  /** The gun that fires next. */
  next: Side = 'R';
  /** Game time when each gun of each weapon can fire again (its own wait between shots, kept while it is put away). */
  readyAt = new Map<string, number>();
  /** Each gun's firing animation. */
  anim: Record<Side, HandAnim | null> = { L: null, R: null };
  /** Game time of each gun's last shot (its kick on screen). */
  shotAt: Record<Side, number> = { L: -9, R: -9 };
  /** The choice offered on picking up a second copy, until a game time (null: none). */
  offer: { w: WeaponId; until: number } | null = null;
  /** A change of the player's choice for the weapon in hand, made when it has been lowered (it comes back up the new way). */
  pending: { w: WeaponId; on: boolean } | null = null;
  /** Aiming with two guns: the camera's zoom, 0 (none) to 1 (fully in). */
  zoomT = 0;
  /** The gun firing now: fire() takes the round from its magazine (null: one weapon, as always). */
  side: Side | null = null;
  /** The hand being drawn now (game.ts's weapon picture, once for each hand). */
  drawing: Side | null = null;
  /** The pictures drawn last frame, right then left (tests). */
  frames: [string | null, string | null] = [null, null];

  /** When this gun of `w` can fire again (game time). */
  readyOf(w: WeaponId, side: Side): number {
    return this.readyAt.get(`${w}:${side}`) ?? 0;
  }
  setReady(w: WeaponId, side: Side, at: number): void {
    this.readyAt.set(`${w}:${side}`, at);
  }

  /** Rounds in the left gun of `w` (0 when it has none). */
  leftOf(w: WeaponId): number {
    return this.left[w] ?? 0;
  }

  /** The hands' state starts again (a weapon switched to, a restart, a death): both ready, no animation, the right gun first. */
  resetHands(): void {
    this.next = 'R';
    this.anim = { L: null, R: null };
    this.shotAt = { L: -9, R: -9 };
    this.side = null;
    this.drawing = null;
  }

  /** Back to nothing carried twice (a fresh start). */
  clear(): void {
    this.twins.clear();
    this.on.clear();
    this.left = {};
    this.fresh.clear();
    this.offer = null;
    this.pending = null;
    this.zoomT = 0;
    this.readyAt.clear();
    this.resetHands();
  }

  /** What to keep (undefined when nothing is carried twice: older saves and games without it stay as they were). */
  save(): DualSave | undefined {
    if (!this.twins.size) return undefined;
    const left: Partial<Record<WeaponId, number>> = {};
    for (const w of this.twins) left[w] = this.leftOf(w);
    return { twins: [...this.twins], on: [...this.on].filter((w) => this.twins.has(w)), left };
  }

  /** Put back what was kept (`owned`: what the player carries now; a weapon not carried is not carried twice). */
  load(s: DualSave | undefined | null, owned: ReadonlySet<WeaponId>, magazine: (w: WeaponId) => number): void {
    this.clear();
    if (!s || !Array.isArray(s.twins)) return;
    for (const w of s.twins) if (owned.has(w)) this.twins.add(w);
    for (const w of Array.isArray(s.on) ? s.on : []) if (this.twins.has(w)) this.on.add(w);
    for (const w of this.twins) {
      const n = s.left?.[w];
      this.left[w] = typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(magazine(w), Math.round(n))) : 0;
    }
  }

  /** Each hand's animation moves on (as Game.anim does). */
  stepAnims(dt: number): void {
    for (const s of ['L', 'R'] as const) {
      const a = this.anim[s];
      if (!a) continue;
      a.t += dt;
      while (this.anim[s] && a.t >= a.frames[a.i][1] - 1e-9) {
        a.t -= a.frames[a.i][1];
        a.i++;
        if (a.i >= a.frames.length) this.anim[s] = null;
      }
    }
  }

  /** The camera zoom eases in while aiming with two guns (`want`), out otherwise. */
  tickZoom(dt: number, want: boolean, aim: AimSettings): void {
    const { speed } = dualZoomOf(aim);
    const step = dt / speed;
    this.zoomT = want ? Math.min(1, this.zoomT + step) : Math.max(0, this.zoomT - step);
  }

  /** How many times closer the camera is now from aiming with two guns (1: not zoomed). */
  zoom(aim: AimSettings): number {
    if (this.zoomT <= 0) return 1;
    const t = this.zoomT;
    const e = t * t * (3 - 2 * t);
    return 1 + (dualZoomOf(aim).zoom - 1) * e;
  }

  /**
   * One gun's kick on screen after its own shot (its feel's picture kick: jump, push back, tilt), easing back over its
   * recovery time. Each gun kicks only with its own shots.
   */
  kick(side: Side, now: number, def: WeaponDef, motion: number): { dx: number; dy: number; rot: number; grow: number } {
    const u = now - this.shotAt[side];
    const r = def.feel?.recoil;
    const recover = Math.max(0.08, r?.recover ?? 0.18);
    if (u < 0 || u > recover * 3) return { dx: 0, dy: 0, rot: 0, grow: 1 };
    const p = (u < 0.03 ? u / 0.03 : Math.exp(-((u - 0.03) * 3) / recover)) * motion * ((r?.intensity ?? 100) / 100);
    const up = r ? r.kick : 8;
    const back = r ? r.back : 6;
    const roll = r ? r.roll : 3;
    return { dx: 0, dy: -Math.min(40, up) * p, rot: (-roll * p * Math.PI) / 180, grow: 1 + back * p * 0.0035 };
  }
}

/** How a reload with two guns moves them: both down out of view, loaded off screen, then back. `t`: 0 … 1 through it. */
export function dualReloadDip(t: number): number {
  const u = t < 0.25 ? t / 0.25 : t > 0.75 ? (1 - t) / 0.25 : 1;
  const e = u * u * (3 - 2 * u);
  return e * 340;
}

/** How much smaller each gun is drawn with two in hand (they share the screen). */
export const DUAL_SCALE = 0.86;
/** Pixels (of the 640 × 400 picture) kept clear between the two guns at the middle of the screen. */
export const DUAL_GAP = 34;

/**
 * The two guns on screen: `right` and `left` are each hand's picture as the one-weapon view would draw it, `anchor` the
 * weapon's resting picture (its left and right edges): the same every frame, so the guns never jump with their
 * animation. Each is drawn a little smaller from the bottom middle, moved out to its side of the screen with a gap in
 * the middle (they never overlap), and the left one mirrored: a left hand holding the mirror image of the right gun.
 */
export function placeDual(
  right: readonly OverlayItem[],
  left: readonly OverlayItem[],
  anchor: { x0: number; x1: number },
  base: { w: number; h: number },
): OverlayItem[] {
  const mid = base.w / 2;
  const width = Math.max(1, anchor.x1 - anchor.x0);
  // Big weapons are drawn smaller still, so the two fit side by side (a little may go past the edge, as the arms do).
  const k = Math.min(DUAL_SCALE, ((mid - DUAL_GAP) * 1.12) / width);
  // Moved right so the resting picture's left edge is DUAL_GAP right of the middle.
  const shift = mid + DUAL_GAP - (mid + (anchor.x0 - mid) * k);
  const place = (it: OverlayItem): OverlayItem => {
    const x = mid + (it.x - mid) * k + shift;
    const y = base.h - (base.h - it.y) * k;
    const out: OverlayItem = { ...it, x, y, w: it.w * k, h: it.h * k };
    if (it.pivot) out.pivot = [mid + (it.pivot[0] - mid) * k + shift, base.h - (base.h - it.pivot[1]) * k];
    return out;
  };
  const mirror = (it: OverlayItem): OverlayItem => {
    const out: OverlayItem = { ...it, x: base.w - it.x - it.w, flip: !it.flip };
    if (it.pivot) out.pivot = [base.w - it.pivot[0], it.pivot[1]];
    return out;
  };
  return [...right.map(place), ...left.map((it) => mirror(place(it)))];
}
