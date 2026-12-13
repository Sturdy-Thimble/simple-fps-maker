/**
 * GM (owner, 2026-12-12): Game settings → Game mode, the one place for the game's rules. Nothing here is a copy: every
 * rule is a field of the project's GameSettings that the other tabs (Difficulty, Weapons, Aiming…) and the game read
 * too. This file says what each rule is now (missing fields keep every older project playing as before), the presets
 * (each one sets real rules and nothing else), the themed starting loadouts and which close-up weapon Quick Melee swings.
 */
import { isMelee, isWeapon, weaponSettingsOf, withWeaponSettings, ALL_WEAPON_IDS } from './rules';
import type { Difficulty, GameSettings, SavingRule, WeaponId } from './types';

// ---------------------------------------------------------------- the rules as the game reads them

/** Blood and gore effects (missing: on; each player may still turn them off for themselves). */
export const goreOn = (s: Pick<GameSettings, 'gore'>): boolean => s.gore !== false;
/** Paintball Mode for everyone (missing: off; each player may still turn it on for themselves). */
export const paintballOn = (s: Pick<GameSettings, 'paintball'>): boolean => s.paintball === true;
/** Magazines and reloading (missing: on). Off: "Classic", every gun fires straight from its ammunition. */
export const reloadingOn = (s: Pick<GameSettings, 'reloading'>): boolean => s.reloading !== false;
/** Quick Melee (missing: on). */
export const quickMeleeOn = (s: Pick<GameSettings, 'quickMelee'>): boolean => s.quickMelee !== false;
/**
 * BD (owner, 2026-12-12): a door opened by hand (a player, a bot or an enemy) stays open (missing: off, as every older
 * project played; new projects store it on). Doors worked by a switch or button, and those a map's events shut, still close.
 */
export const doorsStayOpenOn = (s: Pick<GameSettings, 'doorsStayOpen'>): boolean => s.doorsStayOpen === true;

/** SV: how players keep their progress: 'both' (missing: checkpoints and saves), 'checkpoints' only or 'saves' only. */
export const savingOf = (s: Pick<GameSettings, 'saving'>): SavingRule => (s.saving === 'checkpoints' || s.saving === 'saves' ? s.saving : 'both');
/** SV: the settings with a Saving rule, stored only when it is not 'both' (as the loader keeps it). */
export function withSaving(s: GameSettings, rule: SavingRule): GameSettings {
  const out = { ...s };
  if (rule === 'checkpoints' || rule === 'saves') out.saving = rule;
  else delete out.saving;
  return out;
}
export const SAVING_RULES: readonly { value: SavingRule; label: string; note: string }[] = [
  {
    value: 'both',
    label: 'Checkpoints and saves',
    note: 'Players can save at any time (quicksave and six save slots) and come back to checkpoints after dying.',
  },
  {
    value: 'checkpoints',
    label: 'Checkpoints only',
    note: 'No saving: players come back to the latest checkpoint after dying (the quicksave keys and Save game say so).',
  },
  {
    value: 'saves',
    label: 'Saves only',
    note: 'Players save and load (quicksave and six save slots); checkpoints do nothing when playing alone. Co-op keeps its checkpoints.',
  },
];

/** The weapon Quick Melee falls back on when the player carries no close-up weapon. */
export const FALLBACK_MELEE: WeaponId = 'knife';

/**
 * The close-up weapon Quick Melee swings, from what the player carries: the creator's choice when carried, else the
 * first close-up weapon that is not the plain knife (a themed map's sword or spear), else the knife; null: none carried.
 */
export function meleeFor(owned: Iterable<WeaponId>, pick?: WeaponId): WeaponId | null {
  const list = [...owned];
  if (pick && list.includes(pick) && isMelee(pick)) return pick;
  const melee = ALL_WEAPON_IDS.filter((w) => list.includes(w) && isMelee(w));
  return melee.find((w) => w !== 'knife') ?? melee[0] ?? null;
}

// ---------------------------------------------------------------- presets

export type GameModePreset = 'standard' | 'classic' | 'paintball' | 'survival';

/** What a preset sets: exactly these rules (anything else stays as the creator left it). */
interface PresetRules {
  gore: boolean;
  paintball: boolean;
  reloading: boolean;
  viewKick: boolean;
  /** Aiming down the sights (false: hip-fire only). */
  aim: boolean;
  stuckHelp: boolean;
  softlocks: boolean;
  /** The difficulty the game starts on, when the preset sets one. */
  startsOn?: Difficulty;
}

export const GAME_MODE_PRESETS: readonly { id: GameModePreset; name: string; note: string; rules: PresetRules }[] = [
  {
    id: 'standard',
    name: 'Standard',
    note: 'The game as it comes: magazines and reloading, aiming down the sights, recoil, blood, and help for a player who is stuck.',
    rules: { gore: true, paintball: false, reloading: true, viewKick: true, aim: true, stuckHelp: true, softlocks: true },
  },
  {
    id: 'classic',
    name: 'Classic',
    note: 'An old-school shooter: no reloading (guns fire straight from their ammunition), no aiming down the sights and no view kick.',
    rules: { gore: true, paintball: false, reloading: false, viewKick: false, aim: false, stuckHelp: true, softlocks: true },
  },
  {
    id: 'paintball',
    name: 'Paintball',
    note: 'Family-friendly: every gun shoots blue and green paint balls and there is no blood, for every player. Damage stays the same.',
    rules: { gore: false, paintball: true, reloading: true, viewKick: true, aim: true, stuckHelp: true, softlocks: true },
  },
  {
    id: 'survival',
    name: 'Survival',
    note: 'No safety nets: starts on Hard, no route shown to a player who is stuck and no top-ups after dying.',
    rules: { gore: true, paintball: false, reloading: true, viewKick: true, aim: true, stuckHelp: false, softlocks: false, startsOn: 'hard' },
  },
];

/** The rules a preset looks at, as the settings have them now. */
function rulesOf(s: GameSettings): PresetRules {
  return {
    gore: goreOn(s),
    paintball: paintballOn(s),
    reloading: reloadingOn(s),
    viewKick: s.viewKick !== false,
    aim: s.aim.mode !== 'off',
    stuckHelp: s.stuckHelp !== false,
    softlocks: s.preventResourceSoftlocks === true,
  };
}

/** The preset these settings match, or 'custom'. */
export function presetOf(s: GameSettings): GameModePreset | 'custom' {
  const now = rulesOf(s);
  for (const p of GAME_MODE_PRESETS) {
    const { startsOn, ...rules } = p.rules;
    if ((Object.keys(rules) as (keyof typeof rules)[]).every((k) => rules[k] === now[k]) && (!startsOn || s.difficulty.default === startsOn)) return p.id;
  }
  return 'custom';
}

/**
 * The settings with a preset's rules, each stored as the project keeps it (only what differs from an older project's
 * play is written; the loader reads the same).
 */
export function withPreset(s: GameSettings, id: GameModePreset): GameSettings {
  const p = GAME_MODE_PRESETS.find((x) => x.id === id);
  if (!p) return s;
  const r = p.rules;
  let out: GameSettings = withRule(s, 'gore', r.gore);
  out = withRule(out, 'paintball', r.paintball);
  out = withRule(out, 'reloading', r.reloading);
  out = withRule(out, 'viewKick', r.viewKick);
  out = withRule(out, 'stuckHelp', r.stuckHelp);
  out = withRule(out, 'preventResourceSoftlocks', r.softlocks);
  if (!r.aim && out.aim.mode !== 'off') out = { ...out, aim: { ...out.aim, mode: 'off' } };
  if (r.aim && out.aim.mode === 'off') out = { ...out, aim: { ...out.aim, mode: 'hold' } };
  if (r.startsOn) out = { ...out, difficulty: { ...out.difficulty, default: r.startsOn } };
  return out;
}

/** A switch rule, stored only when it differs from how a project without it plays (the loader keeps the same). */
export type SwitchRule = 'gore' | 'paintball' | 'reloading' | 'quickMelee' | 'viewKick' | 'stuckHelp' | 'preventResourceSoftlocks' | 'doorsStayOpen';
/** What each switch rule is when it is missing. */
const MISSING: Record<SwitchRule, boolean> = {
  gore: true,
  paintball: false,
  reloading: true,
  quickMelee: true,
  viewKick: true,
  stuckHelp: true,
  preventResourceSoftlocks: false,
  doorsStayOpen: false,
};
export function withRule(s: GameSettings, rule: SwitchRule, on: boolean): GameSettings {
  const out = { ...s } as GameSettings & Record<SwitchRule, boolean | undefined>;
  if (on === MISSING[rule]) delete out[rule];
  else out[rule] = on;
  return out;
}

// ---------------------------------------------------------------- themed starting loadouts

export interface Loadout {
  id: string;
  name: string;
  /** The weapon in hand at the start. */
  ranged: WeaponId;
  /** The close-up weapon Quick Melee swings. */
  melee: WeaponId;
}

/**
 * One choice for the whole game: a theme's gun (or bow) in hand and its close-up weapon for Quick Melee. All real
 * weapons of the game and its weapon library, each with its own look, sound and numbers. Medieval, ancient,
 * prehistoric, sci-fi and western are the map generator's own themed starts (src/project/generator/themes.ts).
 */
export const LOADOUTS: readonly Loadout[] = [
  { id: 'military', name: 'Military: pistol and tactical knife', ranged: 'pistol', melee: 'tactical_knife' as WeaponId },
  { id: 'medieval', name: 'Medieval: shortbow and sword', ranged: 'shortbow', melee: 'arming_sword' as WeaponId },
  { id: 'ancient', name: 'Ancient: shortbow and short sword', ranged: 'shortbow', melee: 'short_sword' as WeaponId },
  { id: 'prehistoric', name: 'Prehistoric: improvised bow and spear', ranged: 'crudebow', melee: 'spear' as WeaponId },
  { id: 'scifi', name: 'Sci-fi: energy pistol and energy sword', ranged: 'energy_pistol' as WeaponId, melee: 'energy_sword' as WeaponId },
  { id: 'western', name: 'Western: antique revolver and Bowie knife', ranged: 'antique_revolver' as WeaponId, melee: 'bowie_knife' as WeaponId },
  { id: 'horror', name: 'Horror: pistol and survival knife', ranged: 'pistol', melee: 'survival_knife' as WeaponId },
  // COMBAT (owner 2026-12-12): the map generator's Fantasy / Medieval theme: an enchanted crossbow and an enchanted sword.
  { id: 'fantasy', name: 'Fantasy: fantasy crossbow and enchanted sword', ranged: 'fantasyxbow', melee: 'enchanted_sword' as WeaponId },
  { id: 'classic', name: 'Classic: pistol and knife', ranged: 'pistol', melee: 'knife' },
];

/** A loadout with any weapon the game does not have replaced: the pistol for the gun, the knife for the close-up one. */
export function resolveLoadout(l: Loadout): Loadout {
  return {
    ...l,
    ranged: isWeapon(l.ranged) && !isMelee(l.ranged) ? l.ranged : 'pistol',
    melee: isWeapon(l.melee) && isMelee(l.melee) ? l.melee : FALLBACK_MELEE,
  };
}

/** The loadout these settings use: one of LOADOUTS, 'auto' (nothing chosen: each map's own, else the ticked weapons) or 'custom'. */
export function loadoutOf(s: GameSettings): string {
  const { startWeapon, meleeWeapon } = s.player;
  if (!startWeapon && !meleeWeapon) return 'auto';
  const l = LOADOUTS.map(resolveLoadout).find((x) => x.ranged === startWeapon && x.melee === meleeWeapon);
  return l ? l.id : 'custom';
}

/**
 * The settings with a loadout: its gun in hand and its close-up weapon for Quick Melee, and those two the only weapons
 * ticked to start with (the Weapons tab shows the same ticks). 'auto' clears both choices and leaves the ticks.
 */
export function withLoadout(s: GameSettings, id: string): GameSettings {
  if (id === 'auto') {
    const { startWeapon: _s, meleeWeapon: _m, ...player } = s.player;
    return { ...s, player };
  }
  const found = LOADOUTS.find((x) => x.id === id);
  if (!found) return s;
  const l = resolveLoadout(found);
  let weapons = s.weapons;
  const ticked = new Set<WeaponId>(ALL_WEAPON_IDS.filter((w) => weaponSettingsOf(s, w).start));
  for (const w of new Set<WeaponId>([...ticked, l.ranged, l.melee])) {
    const want = w === l.ranged || w === l.melee;
    if (weaponSettingsOf(s, w).start !== want) weapons = withWeaponSettings(weapons, w, { ...weaponSettingsOf({ weapons }, w), start: want });
  }
  return { ...s, weapons, player: { ...s.player, startWeapon: l.ranged, meleeWeapon: l.melee } };
}
