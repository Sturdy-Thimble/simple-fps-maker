/**
 * ARSENAL (owner 2026-12-12, master prompt Part 9): the weapon wheel. Hold its button (X on the keyboard, RB on a
 * controller, the weapon button held on a touch screen) and the weapons the player carries show in a ring: each with
 * its picture, name and ammunition, the dual configurations (two of one weapon) as their own entries, melee weapons and
 * explosives too. The mouse, a stick or a finger points at one; letting go takes it out; letting go without pointing at
 * a new one keeps the weapon in hand. No shooting or melee while it is open. The game goes on (a player's option can
 * slow it or stop it while the wheel is open, never online or in a multiplayer game).
 *
 * This file has the pure parts: the entries, and which entry a direction points at. game.ts keeps the wheel's state and
 * the player's screen draws it (src/player/WeaponWheel.tsx).
 */
import type { WeaponId } from '../project/types';

/** What kind of weapon an entry is (its colour and icon on the wheel). */
export type WheelKind = 'gun' | 'melee' | 'explosive' | 'thrown';
/** ready: can be taken out; empty: no ammunition left for it; locked: carried but not allowed now (the reason in `note`). */
export type WheelState = 'ready' | 'empty' | 'locked';

/** One weapon (or two of one: `dual`) on the wheel. */
export interface WheelEntry {
  /** "pistol", or "pistol+2" for two pistols. */
  id: string;
  weapon: WeaponId;
  dual: boolean;
  name: string;
  slot: number;
  kind: WheelKind;
  /** Rounds ready to fire (both magazines for two guns; with Reloading off all the ammunition), null for a melee weapon. */
  ammo: number | null;
  /** Spare ammunition, null when none applies. */
  spare: number | null;
  state: WheelState;
  note?: string;
}

/** The wheel as the screen draws it. `pick`: the entry pointed at (the one in hand until the player points elsewhere). */
export interface WheelView {
  entries: WheelEntry[];
  pick: string;
  current: string;
}

/** An entry's id. */
export const wheelId = (w: WeaponId, dual: boolean): string => (dual ? `${w}+2` : w);
/** The weapon and configuration an entry id stands for. */
export function fromWheelId(id: string): { weapon: WeaponId; dual: boolean } {
  return id.endsWith('+2') ? { weapon: id.slice(0, -2) as WeaponId, dual: true } : { weapon: id as WeaponId, dual: false };
}

/** Pixels the mouse (or a finger) must move from where it was when the wheel opened before it points at an entry. */
export const WHEEL_DEAD = 24;
/** How far the pointer can wander (the ring's reach): further movement only turns it. */
export const WHEEL_REACH = 140;
/** A stick must be pushed this far (0 … 1) to point. */
export const WHEEL_STICK = 0.5;
/** Seconds a controller's or the touch screen's weapon button must be held to open the wheel (a tap is next weapon, as before). */
export const WHEEL_HOLD = 0.22;

/**
 * The entry a direction points at: `dx` right, `dy` down (screen directions). Entries go round clockwise from the top,
 * the first at 12 o'clock, each in an equal slice. Null when there are none.
 */
export function entryAt(entries: readonly WheelEntry[], dx: number, dy: number): WheelEntry | null {
  const n = entries.length;
  if (!n) return null;
  let a = Math.atan2(dx, -dy);
  if (a < 0) a += Math.PI * 2;
  const i = Math.round(a / ((Math.PI * 2) / n)) % n;
  return entries[i];
}

/** Where entry `i` of `n` sits on the wheel: its direction (x right, y down) as a unit vector. */
export function entryDirection(i: number, n: number): { x: number; y: number } {
  const a = (i / Math.max(1, n)) * Math.PI * 2;
  return { x: Math.sin(a), y: -Math.cos(a) };
}
