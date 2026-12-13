/**
 * COMBAT (owner 2026-12-12): what a weapon's data says about it beyond its numbers.
 *
 * - its category (src/project/feel.ts feelKindOf: pistol, revolver, shotgun, sniper…);
 * - whether two can be carried, one in each hand (dual), and how far apart the two hands' shots come;
 * - how its bullets go on through enemies (penetration);
 * - how its swing works (melee: a knife's quick slash, a sword's sweep, an axe's chop, a club's blow, a spear's thrust);
 * - how its pellets lose damage with distance (falloff).
 *
 * Each one comes as the weapon's kind gives it (worked out here from its base, library kind, group, tags, profile and
 * numbers). A weapon library pack may set its own in the weapon's data, a Weapon Studio design its own, and the creator
 * may change it in Game settings → Weapons. Adding a weapon needs data only: nothing here names one weapon.
 *
 * Nothing here imports the game (only types), so the editor, the rules and the game all read the same defaults.
 */
import type { FeelKind } from './feel';

// ---------------------------------------------------------------- dual wielding

/**
 * Two of it at once, one in each hand (the dual-wielding code reads this). `allowed`: it can be carried two at once.
 * `cadence`: seconds between one hand's shot and the other's when both fire (each hand still waits its own time
 * between its own shots).
 */
export interface DualMeta {
  allowed: boolean;
  cadence: number;
}

/**
 * Categories that can be carried two at once as they come: pistols, revolvers, compact firearms and SMGs, shotguns and
 * assault rifles (and their energy cousins). Never as they come: launchers, bows, crossbows, snipers, machine guns,
 * miniguns, thrown and melee weapons (a weapon's own data may still allow one).
 */
export const DUAL_KINDS: ReadonlySet<FeelKind> = new Set<FeelKind>([
  'pistol',
  'heavy-pistol',
  'revolver',
  'flintlock',
  'energy-pistol',
  'smg',
  'shotgun',
  'auto-shotgun',
  'double',
  'rifle',
  'burst-rifle',
  'energy',
  'beam',
  'alien',
]);

/** Tags of a weapon that is already drawn as a pair (two pistols in one picture): it cannot be doubled again. */
const PAIRED = ['akimbo', 'two guns', 'dual'];

/**
 * The seconds between the two hands' shots as they come: 0.8 of the weapon's own wait, so two together fire a quarter
 * faster than one, not twice as fast (owner, 2026-12-12: dual fire must "feel deliberate and controllable rather than
 * automatically producing an excessively fast machine-gun effect"; half the wait gave two assault rifles 20 rounds a
 * second). A weapon's own `dual.cadence` (pack data, Game settings) still sets any other pace.
 */
export const dualCadence = (rate: number): number => Math.max(1 / 60, Math.round(rate * 800) / 1000);

/** A weapon's dual wielding as it comes, from its category, tags and seconds between shots. */
export function dualDefault(kind: FeelKind, tags: readonly string[] | undefined, rate: number): DualMeta {
  const t = (tags ?? []).map((x) => x.toLowerCase());
  const paired = PAIRED.some((p) => t.includes(p));
  const magic = kind === 'magic' && t.some((x) => x === 'wand' || x === 'scepter' || x === 'pistol' || x === 'revolver');
  return { allowed: !paired && (DUAL_KINDS.has(kind) || magic), cadence: dualCadence(rate) };
}

// ---------------------------------------------------------------- penetration

/**
 * Bullets that go on through an enemy into the next one behind it. `enemies`: how many more after the first (0: none;
 * never unlimited). `keep`: percent of the damage it keeps for each enemy after the first (70: the second takes 70 %,
 * the third 49 %). `walls`: cells of wall, floor or ceiling it can go through (0: they stop it; only a weapon set for it).
 * An enemy is never hit twice by one bullet; a boss (armoured) or a barrel stops it.
 */
export interface PenetrationMeta {
  enemies: number;
  keep: number;
  walls: number;
}

export const PENETRATION_LIMITS = { enemies: [0, 8], keep: [5, 100], walls: [0, 2] } as const;

/**
 * A weapon's penetration as it comes: snipers and high-powered rifles go through; nothing else does (bows and
 * crossbows keep theirs in `archery.pierce`, the same idea for arrows and bolts).
 */
export function penetrationDefault(kind: FeelKind, base: string): PenetrationMeta | undefined {
  if (kind === 'anti-materiel') return { enemies: 3, keep: 80, walls: 0 };
  if (kind === 'sniper' || (base === 'sniper' && kind === 'energy-heavy')) return { enemies: 2, keep: 70, walls: 0 };
  if (kind === 'semi-sniper' || kind === 'lever') return { enemies: 1, keep: 60, walls: 0 };
  if (kind === 'battle-rifle') return { enemies: 1, keep: 50, walls: 0 };
  return undefined;
}

/** The most bodies one shot of a weapon can hurt: its pellets, each going through its penetration, or a sweep's targets. */
export function hitsPerShot(w: { pellets: number; penetration?: PenetrationMeta; melee?: MeleeMeta }): number {
  const through = 1 + Math.max(0, w.penetration?.enemies ?? 0);
  const sweep = w.melee && w.melee.arc > 0 ? Math.max(1, w.melee.targets) : 1;
  return Math.max(1, w.pellets) * through * sweep;
}

// ---------------------------------------------------------------- melee

/** How a melee weapon swings. */
export type MeleeStyle = 'slash' | 'sweep' | 'chop' | 'blunt' | 'thrust' | 'punch' | 'saw';

/**
 * A melee weapon's swing. `arc`: its width in degrees; what is in reach within it can be hit (0: only what the aim line
 * crosses). `targets`: the most enemies one swing hits, each once. `knockback`: cells an enemy hit is pushed back.
 * `stagger`: percent chance an enemy hit flinches.
 */
export interface MeleeMeta {
  style: MeleeStyle;
  arc: number;
  targets: number;
  knockback: number;
  stagger: number;
}

export const MELEE_LIMITS = { arc: [0, 180], targets: [1, 8], knockback: [0, 3], stagger: [0, 100] } as const;

/** Each style as it comes. */
export const MELEE_STYLES: Record<MeleeStyle, { name: string; note: string; arc: number; targets: number; knockback: number; stagger: number }> = {
  slash: { name: 'Slash', note: 'A quick cut at what it is aimed at (knives and daggers).', arc: 0, targets: 1, knockback: 0, stagger: 0 },
  sweep: { name: 'Sweep', note: 'A wide swing that can catch several enemies in front, each once (swords).', arc: 100, targets: 3, knockback: 0, stagger: 0 },
  chop: { name: 'Chop', note: 'A slow, heavy blow at one enemy that often makes it flinch (axes).', arc: 0, targets: 1, knockback: 0.25, stagger: 35 },
  blunt: {
    name: 'Blunt blow',
    note: 'A heavy blow that knocks an enemy back and makes it stagger (clubs and hammers).',
    arc: 0,
    targets: 1,
    knockback: 0.6,
    stagger: 50,
  },
  thrust: { name: 'Thrust', note: 'A narrow, long-reaching stab straight ahead (spears).', arc: 0, targets: 1, knockback: 0.15, stagger: 0 },
  punch: { name: 'Punch', note: 'A short blow that pushes an enemy back (fists and knuckles).', arc: 0, targets: 1, knockback: 0.35, stagger: 40 },
  saw: { name: 'Saw', note: 'Cuts on and on while held (chainsaws and powered blades).', arc: 0, targets: 1, knockback: 0, stagger: 15 },
};
export const MELEE_STYLE_IDS = Object.keys(MELEE_STYLES) as MeleeStyle[];

/** Weapon Studio melee categories and their styles. */
const STUDIO_MELEE: Record<string, MeleeStyle> = {
  knife: 'slash',
  dagger: 'slash',
  sword: 'sweep',
  axe: 'chop',
  'battle-axe': 'chop',
  hammer: 'blunt',
  club: 'blunt',
  staff: 'blunt',
  improvised: 'blunt',
  spear: 'thrust',
};

/** What a melee weapon's style is worked out from: its id, base, library profile, group and tags (or a studio category). */
export interface MeleeSource {
  id: string;
  base: string;
  profile?: string;
  group?: string;
  tags?: readonly string[];
  category?: string;
}

/** How a melee weapon swings, from its data (never from one weapon's name alone). */
export function meleeStyleOf(s: MeleeSource): MeleeStyle {
  if (s.category && STUDIO_MELEE[s.category]) return STUDIO_MELEE[s.category];
  const words = [s.id.replace(/_/g, ' '), ...(s.tags ?? [])].join(' ').toLowerCase();
  const group = (s.group ?? '').toLowerCase();
  const has = (re: RegExp) => re.test(words);
  if (s.profile === 'chainsaw' || has(/\bchainsaw\b/)) return 'saw';
  if (s.profile === 'fist' && !has(/\b(blade|pata)\b/)) return 'punch';
  if (has(/\b(scythe|glaive|halberd|naginata|bardiche|poleaxe)\b/)) return 'sweep';
  if (has(/\b(spear|trident|pike|lance|javelin|thrust|pitchfork|tepoztopilli)\b/)) return 'thrust';
  // Knives and daggers (and other blades held like one): a quick cut.
  if (s.profile === 'knife' || (s.base === 'knife' && s.profile !== 'polearm')) return 'slash';
  if (/axes/.test(group) || has(/\b(axe|hatchet|tomahawk|cleaver|pickaxe)\b/)) return 'chop';
  if (
    /hammer|club|blunt/.test(group) ||
    has(
      /\b(hammer|club|mace|morningstar|flail|bat|pipe|staff|crowbar|wrench|baton|tonfa|blackjack|pan|plank|rebar|kanabo|maul|sledgehammer|shovel|chair|extinguisher|sign|whip)\b/,
    )
  )
    return 'blunt';
  if (
    /sword/.test(group) ||
    s.profile === 'sword' ||
    s.profile === 'energy' ||
    has(/\b(sword|blade|sabre|saber|katana|machete|cutlass|scimitar|falchion|rapier|khopesh|spatha)\b/)
  )
    return 'sweep';
  if (s.base === 'axe' && s.profile !== 'dual') return 'chop';
  return 'slash';
}

/** A style's swing as it comes; a heavy weapon (60 damage or more a swing) knocks harder. */
export function meleeDefault(style: MeleeStyle, damage: number): MeleeMeta {
  const m = MELEE_STYLES[style];
  const heavy = damage >= 60 && m.knockback > 0 ? 1.5 : 1;
  return { style, arc: m.arc, targets: m.targets, knockback: Math.round(m.knockback * heavy * 100) / 100, stagger: m.stagger };
}

// ---------------------------------------------------------------- falloff

/** Damage falling off with distance: full up to `start` cells, down to `min` percent at `end` cells. */
export interface FalloffMeta {
  start: number;
  end: number;
  min: number;
}

/** Pellets lose damage with distance as they come (shotguns): full up to half their range, half damage at full range. */
export function falloffDefault(pellets: number, range: number): FalloffMeta | undefined {
  if (pellets <= 1 || !(range > 0)) return undefined;
  return { start: Math.round(range * 50) / 100, end: range, min: 50 };
}

// ---------------------------------------------------------------- reading saved and pack data

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, v));

/** Penetration from saved or pack data, or undefined when it is not one. */
export function readPenetration(v: unknown): PenetrationMeta | undefined {
  if (!isObj(v) || !num(v.enemies)) return undefined;
  return {
    enemies: Math.round(clamp(v.enemies, PENETRATION_LIMITS.enemies)),
    keep: Math.round(clamp(num(v.keep) ? v.keep : 70, PENETRATION_LIMITS.keep)),
    walls: Math.round(clamp(num(v.walls) ? v.walls : 0, PENETRATION_LIMITS.walls) * 100) / 100,
  };
}

/** A melee swing from saved or pack data (missing numbers: its style's), or undefined. */
export function readMelee(v: unknown): MeleeMeta | undefined {
  if (!isObj(v) || typeof v.style !== 'string' || !(v.style in MELEE_STYLES)) return undefined;
  const st = MELEE_STYLES[v.style as MeleeStyle];
  return {
    style: v.style as MeleeStyle,
    arc: Math.round(clamp(num(v.arc) ? v.arc : st.arc, MELEE_LIMITS.arc)),
    targets: Math.round(clamp(num(v.targets) ? v.targets : st.targets, MELEE_LIMITS.targets)),
    knockback: Math.round(clamp(num(v.knockback) ? v.knockback : st.knockback, MELEE_LIMITS.knockback) * 100) / 100,
    stagger: Math.round(clamp(num(v.stagger) ? v.stagger : st.stagger, MELEE_LIMITS.stagger)),
  };
}

/** Falloff from saved or pack data (end beyond start, min 0–100 %), or undefined. */
export function readFalloff(v: unknown): FalloffMeta | undefined {
  if (!isObj(v) || !num(v.start) || !num(v.end) || !num(v.min)) return undefined;
  const start = clamp(v.start, [0, 200]);
  const end = clamp(v.end, [0, 200]);
  if (!(end > start)) return undefined;
  return { start, end, min: Math.round(clamp(v.min, [0, 100])) };
}

/** Dual wielding from pack data, or undefined. */
export function readDual(v: unknown): DualMeta | undefined {
  if (!isObj(v) || typeof v.allowed !== 'boolean') return undefined;
  return { allowed: v.allowed, cadence: num(v.cadence) && v.cadence > 0 ? Math.min(5, v.cadence) : 0 };
}

/** Limits of the shot numbers a creator can change in Game settings → Weapons. */
export const SHOT_LIMITS = { pellets: [1, 40], spread: [0, 30] } as const;

/**
 * What a creator changed of a weapon's pellets, spread (degrees), falloff, penetration and swing (Game settings →
 * Weapons), read from a saved project: only fields that are there and make sense.
 */
export function readCombatSettings(
  r: Record<string, unknown>,
  melee: boolean,
): { pellets?: number; spread?: number; falloff?: FalloffMeta | null; penetration?: PenetrationMeta; melee?: MeleeMeta } {
  const out: { pellets?: number; spread?: number; falloff?: FalloffMeta | null; penetration?: PenetrationMeta; melee?: MeleeMeta } = {};
  if (melee) {
    const m = readMelee(r.melee);
    if (m) out.melee = m;
    return out;
  }
  if (num(r.pellets)) out.pellets = Math.round(clamp(r.pellets, SHOT_LIMITS.pellets));
  if (num(r.spread)) out.spread = Math.round(clamp(r.spread, SHOT_LIMITS.spread) * 100) / 100;
  // null: the creator turned the falloff off (a weapon that comes with one).
  if (r.falloff === null) out.falloff = null;
  else {
    const f = readFalloff(r.falloff);
    if (f) out.falloff = f;
  }
  const p = readPenetration(r.penetration);
  if (p) out.penetration = p;
  return out;
}
