/**
 * SV (owner, 2026-12-12): the most health a player can ever have, everywhere: health packs, medkits, vials and health
 * stations fill up to it, Mega health and the Health bonus stop at it (their "Up to" can be no higher), Berserk heals
 * to it at most, a difficulty's starting health can be no higher, and a game loaded from a save, brought from the
 * previous map, revived or refilled never goes over it. Multiplayer fighters and bots too. Armor is not changed.
 *
 * One shared number: the game (src/runtime/game.ts, mph-sim.ts), the game rules (rules.ts LIMITS.startHealth), the
 * power-up fields (powers.ts) and the saves (src/runtime/saveFormat.ts) all read it from here.
 */
export const HEALTH_CAP = 133;

/** `n` no higher than the cap (lower values, and 0 or less for a dead player, are kept as they are). */
export function capHealth(n: number): number {
  return n > HEALTH_CAP ? HEALTH_CAP : n;
}
