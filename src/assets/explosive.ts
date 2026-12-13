/**
 * EX (owner 2026-12-12: "explosive weapon variety"): how an explosive weapon of the weapon library is thrown, laid or
 * fired, what it sticks to and how it goes off. A pack weapon has these in its own `explosive` block (data, not code
 * per weapon): it keeps its base's mechanics for everything else (a grenade launcher's magazine and reload, a plasma
 * gun's energy cells…), and the game (src/runtime/explosives.ts) flies, lays and sets off its shots by these numbers.
 *
 * A weapon without the block (every weapon before EX) plays exactly as it did.
 *
 * Nothing here imports the game's other modules, so every module can read it (as src/assets/weaponPacks.ts).
 */

/** How a charge goes off. */
export type Detonation = 'impact' | 'fuse' | 'proximity' | 'remote';
export const DETONATIONS: readonly Detonation[] = ['impact', 'fuse', 'proximity', 'remote'];

/** What a charge sticks to: nothing (it bounces), walls, floors and ceilings, those and bodies too, or it settles on a floor. */
export type Sticks = 'none' | 'surface' | 'any' | 'floor';
export const STICKS: readonly Sticks[] = ['none', 'surface', 'any', 'floor'];

export interface ExplosiveSpec {
  /**
   * impact: on touching anything (a wall, a floor, a body); fuse: `fuse` seconds after it leaves the weapon; proximity:
   * once armed, when an enemy or another player comes within `trigger`; remote: when its thrower presses the aim
   * control (right mouse button, the phone's aim button, a controller's left trigger) with the weapon in hand.
   */
  detonation: Detonation;
  /** Seconds to go off (fuse); for proximity and remote charges the longest they wait (absent or 0: until set off). */
  fuse?: number;
  /** What it sticks to (none when absent: it bounces, as a grenade does). */
  sticks?: Sticks;
  /** How much of its speed it keeps when it bounces (0 … 0.9; a grenade's 0.5 when absent). */
  bounce?: number;
  /** How fast it falls, times a grenade's (0: it flies straight; the base's when absent: a grenade falls, a rocket does not). */
  gravity?: number;
  /** Map units a second (its base's when absent). */
  speed?: number;
  /** Blast radius in map units (its base's when absent). */
  radius?: number;
  /** It goes off when it touches a body, whatever else it does (a grenade does). */
  touch?: boolean;
  /** Shots each pull of the trigger (a salvo), fanned out over `spread` radians either side. */
  salvo?: number;
  spread?: number;
  /** Proximity: how near (map units, from its edge) someone must come; seconds it takes to arm; seconds from tripping to the blast. */
  trigger?: number;
  arm?: number;
  delay?: number;
  /** The most of this weapon's charges one thrower has out at once: one more takes the oldest away. */
  most?: number;
  /** A cluster: it bursts into `count` bomblets, each with `share` of its damage and a blast of `radius`, going off within a second. */
  cluster?: { count: number; share: number; radius: number };
  /** A vortex: before it bursts it pulls bodies within its blast radius towards it for `seconds`, `strength` map units a second. */
  pull?: { seconds: number; strength: number };
  /** Thrown by hand (a stick of dynamite, a mine): it is thrown, not fired (no recoil). */
  thrown?: boolean;
  /** Rounds of its ammunition each throw or shot uses (1 when absent): a vortex charge takes a share of energy cells. */
  cost?: number;
  /**
   * Its own pictures: in flight (one, or several it turns through) and laid or stuck (one, or two that blink once it is
   * armed), `size` metres across. Pack files; URLs once read.
   */
  sprite?: { flying: string[]; rest?: string[]; size: number };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const files = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * A pack's `explosive` block as the game takes it: numbers kept within sensible bounds, pictures found with `url` (a
 * file in the pack's folder, '' when it is not there). A problem (an unknown detonation, a picture not there): its message.
 */
export function parseExplosive(raw: unknown, url: (file: string) => string): ExplosiveSpec | string {
  if (!isObj(raw)) return 'its explosive must be an object';
  const detonation = raw.detonation as Detonation;
  if (!DETONATIONS.includes(detonation)) return `its explosive.detonation must be one of ${DETONATIONS.join(', ')}`;
  const out: ExplosiveSpec = { detonation };
  if (raw.sticks !== undefined) {
    if (!STICKS.includes(raw.sticks as Sticks)) return `its explosive.sticks must be one of ${STICKS.join(', ')}`;
    out.sticks = raw.sticks as Sticks;
  }
  const opt = (k: keyof ExplosiveSpec, lo: number, hi: number) => {
    if (num(raw[k])) (out as unknown as Record<string, number>)[k] = clamp(raw[k] as number, lo, hi);
  };
  opt('fuse', 0, 120);
  opt('bounce', 0, 0.9);
  opt('gravity', 0, 4);
  opt('speed', 1, 120);
  opt('radius', 0, 8);
  opt('spread', 0, 0.6);
  opt('trigger', 0.2, 6);
  opt('arm', 0, 10);
  opt('delay', 0, 3);
  if (num(raw.salvo)) out.salvo = Math.round(clamp(raw.salvo, 1, 12));
  if (num(raw.most)) out.most = Math.round(clamp(raw.most, 1, 20));
  if (num(raw.cost) && raw.cost > 1) out.cost = Math.round(clamp(raw.cost, 1, 100));
  if (raw.touch === true) out.touch = true;
  if (raw.thrown === true) out.thrown = true;
  if (raw.cluster !== undefined) {
    const c = raw.cluster;
    if (!isObj(c) || !num(c.count) || !num(c.share) || !num(c.radius)) return 'its explosive.cluster needs count, share and radius';
    out.cluster = { count: Math.round(clamp(c.count, 1, 12)), share: clamp(c.share, 0, 2), radius: clamp(c.radius, 0.2, 6) };
  }
  if (raw.pull !== undefined) {
    const p = raw.pull;
    if (!isObj(p) || !num(p.seconds) || !num(p.strength)) return 'its explosive.pull needs seconds and strength';
    out.pull = { seconds: clamp(p.seconds, 0, 3), strength: clamp(p.strength, 0, 12) };
  }
  if (out.detonation === 'fuse' && !(out.fuse! > 0)) return 'a fuse charge needs explosive.fuse (seconds)';
  if (raw.sprite !== undefined) {
    const s = raw.sprite;
    const flying = isObj(s) ? files(s.flying) : [];
    if (!isObj(s) || !flying.length || !num(s.size) || s.size <= 0) return 'its explosive.sprite needs flying (one picture or a list) and size';
    const rest = files(s.rest);
    const lost = [...flying, ...rest].find((f) => !url(f));
    if (lost !== undefined) return `its explosive picture ${lost} is not in the pack’s folder`;
    out.sprite = { flying: flying.map(url), ...(rest.length ? { rest: rest.map(url) } : {}), size: clamp(s.size, 0.02, 2) };
  }
  return out;
}

/** Every picture URL of a charge's own (for exports and loading). */
export const explosiveUrls = (e: ExplosiveSpec | undefined): string[] => (e?.sprite ? [...e.sprite.flying, ...(e.sprite.rest ?? [])] : []);
