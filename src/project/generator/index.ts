/**
 * The built-in map generator: a map code plus settings in, a normal map out, the same on every machine and in exported
 * games. No AI, no network, no Math.random or clock: every choice comes from a generator seeded by the code and the
 * settings. Each map is planned as a graph (plan.ts), built with the editor's own operations (geometry.ts), filled by
 * its mode's rules (populate.ts), then checked with the editor's own map checks (check.ts). A map that fails is tried
 * again with the next variation, up to a limit.
 */
import { Rng, hashString } from '../../music/rng';
import { cleanAmount, cleanLiquidKinds, cleanPlayers, cleanUnderground, emptyEnvReport, envRng, isUndergroundKind, type EnvReport, type LiquidKind, type UndergroundKind } from './envgen';
import { liquidsPass } from './liquids';
import { addUnderground } from './underground';
import { createLevel } from '../defaults';
import { setMapTypes, type MapType } from '../mapTypes';
import { OPEN, SKY, type Difficulty, type Environment, type Level, type WeaponId, type WeatherKind } from '../types';
import type { StoryDocument, StorySequence } from '../story';
import type { Dialogue, Speaker } from '../dialogue';
import type { MoodId } from '../../music/types';
import { allThemes, mixedArms, placeKit, themeById, themeKit, themeLoadout, type ThemeKit } from './catalog';
import { armsForEra, fitsEra, loadoutForEra, type ArmsEra } from './eraArms';
import type { MissionBrief } from './brief';
import { briefKey, briefTune, idPart } from './briefing';
import { layoutSignature, mostAlike, type LayoutSignature } from './signature';
import { GRAMMAR, formsFor, placeKindById, placeKindsFor, placeTitle, type PlaceKind } from './places';
import { originalName, seedFor } from '../originality';
import { assignHeights, buildGeometry, capFeatures, mirrorFloor, placeRects, untwinRooms, type AreaLook, type Built, type ZoneLook } from './geometry';
import { FORM_IDS, planMap, type Plan } from './plan';
import { populate, UPSTAIRS, type Placed } from './populate';
import { balanceSupplies, hordeHealth, SUPPLY_BALANCE, type PlacedSupply } from './supplies';
import { RULES, cleanEnemyDensity, keepStarts, thingBudget as densityBudget, type EnemyDensity, type GenMode, type SizeId } from './rules';
import { LAYOUT_IDS, LAYOUTS, ROOM_ARCHETYPES, personalityOf, type LayoutId, type Personality } from './archetypes';
import { assignArchetypes, validatePlan } from './graph';
import { SETTING_IDS, type SettingId, type ThemeProfile } from './themes';
import { checkMap, type CheckResult } from './check';
import { scoreLevel, type Score } from './score';
import { pickMusic, type MusicPick } from './music';
import { START_REPAIR, fairStartsOn } from './spawns';
import { HORDE_PASS, hordeLayout, pickStyle } from './horde';
import { buildStoreys, fitUnderStoreys, STOREY_SWITCH, storeyHint, storeyLevels, type StoreyPart } from './storeys';
import { buildWings } from './wings';
import { groundStyleOf, shapeBuilding } from './building';
import { COVER_PASS, coverPass } from './versus';
import { arenaSetup } from './arena/setup';
import { gatherSupplies } from './arena/supplies';
import { clearWays, fitBudget, thingBudget } from './arena/budget';
import { checkGenerated } from '../playable/gate';
import { repairGeneratedSpawns } from '../playable/spawnGate';
import { repairMap } from '../playable/repair';
import { jumpBypasses } from '../playable/bypass';
import { inMode, navFrom, type PlayableReuse } from '../playable';
import { areaHint, clearlyEvener, DEFAULT_DENSITY, isDensity, placeGenerated, type CheckpointDensity, type GeneratedCheckpoints } from '../checkpointgen';
import { CK_UPPER } from '../checkpointgen/analyse';
import { CK_ROOM, makeRoomForCheckpoints } from './ckroom';
import { checkpointsOf } from '../checkpoints';
import { tooRoundabout } from './route';
import { placePowerups, type PlacedPower } from './powerups';
import { isDuration, type PowerDuration } from '../powers';
import { characterVoice } from '../voices';
import {
  BUILT_UP,
  DEFAULT_FLOORS,
  TOWER_FOOTPRINT,
  TOWER_TRIES,
  structureSetting,
  cleanFloors,
  isDensity as isBuildingDensity,
  isStructure,
  storeyTarget,
  structureReport,
  structureSize,
  streets,
  type BuildingDensity,
  type StructureId,
  type StructureReport,
} from './structure';

export type { GenMode, SizeId, SettingId };
export type WeaponChoice = 'theme' | 'game' | 'any';
export type LightMood = 'auto' | 'day' | 'dusk' | 'night' | 'dark';

export interface GenOptions {
  /** A theme id (themes()), or 'random'. */
  theme: string;
  mode: GenMode;
  setting: SettingId | 'random';
  size: SizeId;
  /** 1 (simple) … 5 (epic). */
  complexity: number;
  difficulty: Difficulty;
  weapons: WeaponChoice;
  /** A second theme mixed into one zone, or null. */
  mixIn: string | null;
  boss: boolean;
  /** Deathmatch and team: add monsters too. */
  monsters: boolean;
  /** Horde and deathmatch: one map for both (deathmatch starts on a horde map, horde entries on a deathmatch map). */
  hybrid: boolean;
  weather: WeatherKind | 'auto';
  mood: LightMood;
  maze: boolean;
  /** The map code. */
  code: string;
  music: boolean;
  musicMood: MoodId | 'auto';
  /** 0 (sensible) … 100 (wild): only the randomizer uses it. */
  chaos: number;
  /** How the areas hang together: a layout pattern, or 'auto'. */
  layout: LayoutId;
  /** A design personality ('tactical', 'explorer'…), two joined with '+', or 'auto'. */
  personality: string;
  /** Designer-guided: the major layout drawn as rows of letters (see PlanInput.sketch), or null. */
  sketch: string[] | null;
  /**
   * The theme was left to chance (Surprise me, Random map, Endless with any theme) rather than picked; theme 'random'
   * counts too. With Weapons = Theme the weapons are then a random mix from every theme (mixedArms).
   */
  themeByChance?: boolean;
  /** A mission from the campaign planner (brief.ts): the place, its condition and mood, its story. Absent: as always. */
  brief?: MissionBrief;
  /**
   * ERA (campaigns): the world's weapons era; 'old' hands out no firearms or explosives, 'powder' no explosives or
   * energy weapons (eraArms.ts). Absent or 'modern': the theme's weapons, as always.
   */
  armsEra?: ArmsEra;
  /** ERA: the world's own theme, whose ranged weapons are used when the place's theme has none of the era. */
  armsTheme?: string;
  /** ERA: the era was asked for outright (a description's "no guns"): the world's own theme's weapons are filtered too. */
  armsEraStrict?: boolean;
  /** DESC: weapons that grow stronger through a campaign: the strongest power (1 … 5) this map hands out. Absent: all. */
  armsTierCap?: number;
  /** Campaign and co-op: what the map is a map of, a place kind id (places.ts), or 'auto' (one of the theme's, from the code). */
  place?: string;
  /** Campaign and co-op: the place's outline (plan.ts FORM_IDS: 'L', 'H', 'comb', 'cloister'…), or 'auto' (one that suits the place). */
  form?: string;
  /** MPH: horde maps: the survival style (horde.ts HORDE_STYLES), or 'auto' (from the code). */
  hordeStyle?: string;
  /** ARENA: deathmatch, team and horde: a proper name for the place the arena reinterprets (a campaign's own name for it). */
  placeName?: string;
  /**
   * Campaign and co-op: how easy the map is to find your way round (owner spec Part 7). 'straightforward' (the default:
   * one clear main way, 0-1 keys on small and medium maps and at most 2 on large ones, each key by the main way after
   * its door is seen, short side branches, no maze), 'exploring' (more side rooms and keys, still clear) or 'complex'
   * (every key the complexity allows, long loops and backtracking).
   */
  route?: RouteId;
  /** LVL (owner spec 7, guidance): campaign and co-op: a trail of small health vials along the way on (off by default). */
  breadcrumbs?: boolean;
  /**
   * CKGEN (owner checkpoint spec 5.6): campaign and co-op: checkpoints on the main way, 'off' | 'few' | 'normal' (the
   * default) | 'many'. Placed from their own random stream after the layout, so they never move a wall or an object.
   */
  checkpoints?: CheckpointDensity;
  /** DENS: how many enemies: 'sparse' | 'normal' | 'increased' | 'heavy' (absent: normal). Counts and group sizes only; never health, damage or speed. */
  enemyDensity?: EnemyDensity;
  /**
   * DENS: campaigns only: where this mission sits in its campaign, 0 (the first) to 1 (the last); absent for a single
   * map. The enemy density's extras grow smoothly over a campaign (populate). Not part of the map's seed.
   */
  campaignStep?: number;
  /**
   * PWR (owner spec, 2026-12-11): power-ups placed where they help (before hard fights, in battles, off the main way),
   * each lasting this long ('15' | '30' | '60' seconds, 'round' or 'game'); absent: off (the default), and the map is
   * made exactly as without it. Placed from their own random stream after the map is made: never part of its seed.
   */
  powerups?: PowerDuration;
  /**
   * GAMEPLAY (owner, 2026-12-11: "generate the gameplay first, let users create the story"): false places no notes or
   * documents to read (a gameplay-only campaign; the creator adds their own story afterwards). Absent or true: the map
   * is made exactly as before.
   */
  notes?: boolean;
  /**
   * STRUCT (owner, 2026-12-12): what the map is built as: 'building' (one building of `floors` floors), 'town'
   * (separate buildings among streets and yards) or 'city' (blocks between crossing streets, buildings of 2 to
   * `floors` floors; Large or Huge). It sets the setting. Absent or 'auto': the map is made exactly as before.
   */
  structure?: StructureId | 'auto';
  /** STRUCT: Single building: its floors (1 to 5); Town and City: the tallest building's (2 to 5). */
  floors?: number;
  /** STRUCT: Town and City: how much of the ground is built on. */
  buildings?: BuildingDensity;
  /**
   * ENV (owner, 2026-12-13): water and harmful liquids (liquids.ts): 'some' where the place calls for it, 'lots' a big
   * part of the map. Absent or 'off': the map is made exactly as before.
   */
  liquids?: 'some' | 'lots';
  /** ENV: the liquids the creator named (a description's "lava", "flooded"); absent: the theme's and the place's own. */
  liquidKinds?: LiquidKind[];
  /** ENV: pits, trenches, open shafts and collapsed floors, with the bridges and walkways over them. Absent: none. */
  pits?: 'some' | 'lots';
  /** ENV: levels under the map reached by stairs (underground.ts): 'basement' one, 'deep' two. Absent: none. */
  underground?: 'basement' | 'deep';
  /** ENV: what the levels under the map are (absent or 'auto': what suits the theme and the place). */
  undergroundKind?: UndergroundKind;
  /** ENV: deathmatch, team and horde: the players the map is made for (2 to 16). Absent: as the size suits. */
  players?: number;
  /**
   * UPF (owner, 2026-12-13: "upper floors need to become actual playable spaces with a reason to exist"): 'full' builds
   * the floors above as connected, purposeful places (rooms joined on each floor, more than one way between them, floors
   * that differ, keys, switches, checkpoints and rewards up there). Absent: the floors above are made as before.
   */
  upperFloors?: 'full';
}

export const ROUTE_IDS = ['straightforward', 'exploring', 'complex'] as const;
export type RouteId = (typeof ROUTE_IDS)[number];
/** Shown when a map had to be made simpler than asked so that it can surely be finished. */
export const SIMPLIFIED_NOTE = 'Simplified this map to ensure it is playable.';

export const DEFAULT_OPTIONS: GenOptions = {
  theme: 'horror',
  mode: 'campaign',
  setting: 'random',
  size: 'medium',
  complexity: 3,
  difficulty: 'medium',
  weapons: 'theme',
  mixIn: null,
  boss: false,
  monsters: false,
  hybrid: false,
  weather: 'auto',
  mood: 'auto',
  maze: false,
  code: 'AAAA-AAAA',
  music: true,
  musicMood: 'auto',
  chaos: 20,
  layout: 'auto',
  personality: 'auto',
  sketch: null,
};

/** What the generator needs from the project (so the core never reads the editor). */
export interface GenContext {
  /** Weapons the player starts with. */
  startArms: string[];
  /** "My game's weapons": what the game already uses. */
  gameArms: string[];
  /**
   * Campaign and co-op: the layouts of maps made just before (a run's, an endless run's, a campaign's). A variation
   * too much like one of them is passed over for another (signature.ts).
   */
  avoid?: LayoutSignature[];
}

export const DEFAULT_CONTEXT: GenContext = { startArms: ['knife', 'pistol'], gameArms: ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'] };

export interface GenSummary {
  /** "Medium haunted hospital, 2 floor levels, 3 keys, 46 enemies". */
  line: string;
  code: string;
  theme: string;
  themeName: string;
  setting: SettingId;
  settingName: string;
  mode: GenMode;
  size: SizeId;
  complexity: number;
  minutes: string;
  enemies: number;
  keys: number;
  secrets: number;
  levels: number;
  music: string | null;
  /** Campaign and co-op: the place the map is a map of, and its name. */
  place?: string;
  title?: string;
}

export interface GenResult {
  level: Level;
  /** Story documents for the notes placed on the map (added to the project with it). */
  documents: StoryDocument[];
  /** A brief's people: their dialogues and speakers; its ending: a story sequence (added to the project with the map). */
  dialogues?: Dialogue[];
  speakers?: Speaker[];
  sequences?: StorySequence[];
  music: MusicPick | null;
  summary: GenSummary;
  check: CheckResult;
  score: Score;
  /** The settings asked for (these and the code make the same map again). */
  options: GenOptions;
  /** What Random and Auto turned into. */
  resolved: { theme: string; setting: SettingId; layout: Exclude<LayoutId, 'auto'>; personality: string; place?: string; form?: string; hordeStyle?: string };
  /** Set when the map had to be made simpler than asked so it can surely be finished: SIMPLIFIED_NOTE. */
  simplified?: string;
  /** LVL (owner spec 6.2): the targeted repairs made to this variation before it passed the gate, one sentence each. */
  repaired?: string[];
  /** CKGEN: checkpoint notes in plain words (fewer than aimed for and why, fixes made); absent: none. */
  checkpointNotes?: string[];
  /** PWR: the power-ups the Power-ups option placed, where and why; absent: off or none. */
  powerups?: PlacedPower[];
  /** PWR: power-up notes in plain words (fewer than aimed for and why); absent: none. */
  powerupNotes?: string[];
  /** SUP: the supplies the balancing pass added or moved up (supplies.ts), and why; absent: none. */
  supplies?: PlacedSupply[];
  /** SUP: plain notes from the balancing pass (supplies short on a floor and why); absent: none. */
  supplyNotes?: string[];
  /**
   * VERT: the floors above the ground, one entry per walkable part (its floor, the room under it, its kind, its cells,
   * the flight of stairs that reaches it); absent: none.
   */
  storeys?: StoreyPart[];
  /** VERT: storeys tried and left out, and why, in plain words; absent: none. */
  storeyNotes?: string[];
  /** Which variation passed (0 = the first). */
  /** Campaign and co-op: the layout's signature (pass it in GenContext.avoid to keep the next maps from repeating it). */
  signature?: LayoutSignature;
  /** STRUCT: what a Single building, Town or City came out as (absent: no structure asked). */
  structure?: StructureReport;
  /** ENV: what the environment passes made (liquids, pits, levels under the map); absent: none were asked. */
  environment?: EnvReport;
  attempt: number;
  ok: boolean;
  /** Milliseconds it took. */
  ms: number;
}

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A map code from a 32-bit number: eight letters and digits, easy to read out ("K7QM-29XA"). */
export function codeFrom(n: number): string {
  let s = '';
  let v = n >>> 0;
  for (let k = 0; k < 8; k++) {
    s += CODE_LETTERS[v % CODE_LETTERS.length];
    v = Math.floor(v / CODE_LETTERS.length) ^ (Math.imul(k + 1, 0x9e3779b1) >>> 7);
  }
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** A tidy map code: upper case, only letters and digits (and one dash); any text works. */
export function cleanCode(code: string): string {
  const c = String(code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
  return c || 'AAAA-AAAA';
}

/** The next code in a run or an Endless chain (a running code). */
export function nextCode(code: string, n = 1): string {
  return codeFrom(hashString(`${cleanCode(code)}#${n}`));
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Fill in and tidy options. */
export function normalizeOptions(raw: Partial<GenOptions>): GenOptions {
  const o = { ...DEFAULT_OPTIONS, ...raw };
  // The owner spec writes the way round as layout: 'straightforward' | 'exploring' | 'complex'; those words on layout
  // mean route (an explicit route wins), and the floor plan is then left to the map.
  const spoken = (ROUTE_IDS as readonly string[]).includes(String(o.layout)) ? (String(o.layout) as RouteId) : null;
  const route: RouteId = ROUTE_IDS.includes(o.route as RouteId) ? (o.route as RouteId) : (spoken ?? 'straightforward');
  // STRUCT: a structure keeps the setting asked for when it can be made there (else, and on Random, its own), and sets
  // a city's size and layout; none: nothing here changes.
  const structure = isStructure(o.structure) ? o.structure : undefined;
  const built = structure
    ? {
        structure,
        floors: cleanFloors(o.floors ?? DEFAULT_FLOORS[structure], structure),
        buildings: isBuildingDensity(o.buildings) ? o.buildings : ('some' as const),
        setting: structureSetting(structure, o.setting),
        size: structureSize(structure, o.size),
        ...(structure === 'city' && (o.layout === 'auto' || !LAYOUT_IDS.includes(o.layout)) ? { layout: 'grid' as const } : {}),
      }
    : null;
  return withEnv({
    ...o,
    ...(built ?? { structure: undefined, floors: undefined, buildings: undefined }),
    complexity: clamp(Math.round(Number(o.complexity) || 3), 1, 5),
    chaos: clamp(Math.round(Number(o.chaos) || 0), 0, 100),
    code: cleanCode(o.code),
    mixIn: o.mixIn && o.mixIn !== o.theme ? o.mixIn : null,
    layout: built?.layout ?? (LAYOUT_IDS.includes(o.layout) ? o.layout : 'auto'),
    route,
    // A straightforward campaign is never a maze.
    maze: !!o.maze && !((o.mode === 'campaign' || o.mode === 'coop') && route === 'straightforward'),
    personality: String(o.personality || 'auto'),
    sketch: Array.isArray(o.sketch) && o.sketch.some((r) => /[RSEBYC]/i.test(String(r))) ? o.sketch.map((r) => String(r).slice(0, 12)).slice(0, 12) : null,
    // CKGEN: campaign and co-op only (Normal unless asked); deathmatch, team and horde never have checkpoints.
    checkpoints: o.mode === 'campaign' || o.mode === 'coop' ? (isDensity(o.checkpoints) ? o.checkpoints : DEFAULT_DENSITY) : undefined,
    enemyDensity: cleanEnemyDensity(o.enemyDensity),
    // PWR: kept only when it is one of the five durations (anything else: off).
    ...(isDuration(o.powerups) ? { powerups: o.powerups } : {}),
    // DENS: kept only when it is a finite number, clamped to 0..1.
    ...(typeof o.campaignStep === 'number' && Number.isFinite(o.campaignStep) ? { campaignStep: Math.min(1, Math.max(0, o.campaignStep)) } : {}),
  });
}

/** ENV: the environment options a map keeps: each only when it is on and known (absent: the map as before). */
const ENV_KEYS = ['liquids', 'liquidKinds', 'pits', 'underground', 'undergroundKind', 'players', 'upperFloors'] as const;
function withEnv(o: GenOptions): GenOptions {
  const env = {
    liquids: cleanAmount(o.liquids),
    liquidKinds: cleanLiquidKinds(o.liquidKinds),
    pits: cleanAmount(o.pits),
    underground: cleanUnderground(o.underground),
    undergroundKind: isUndergroundKind(o.undergroundKind) && o.undergroundKind !== 'auto' ? o.undergroundKind : undefined,
    players: cleanPlayers(o.players),
    upperFloors: o.upperFloors === 'full' ? ('full' as const) : undefined,
  };
  const out: GenOptions = { ...o, ...env };
  for (const k of ENV_KEYS) if (out[k] === undefined) delete out[k];
  // Named liquids with no amount: some.
  if (out.liquidKinds && !out.liquids) out.liquids = 'some';
  // A kind of underground with no levels asked: one.
  if (out.undergroundKind && !out.underground) out.underground = 'basement';
  return out;
}

/** The settings that change the map, in a fixed order (so the seed never depends on key order). */
function canonical(o: GenOptions): string {
  return [
    o.theme,
    o.mode,
    o.setting,
    o.size,
    o.complexity,
    // MPH: deathmatch and team maps are the same arena on every difficulty (only their monsters follow it).
    o.mode === 'deathmatch' || o.mode === 'team' ? 'any' : o.difficulty,
    o.weapons,
    o.mixIn ?? '-',
    o.boss,
    o.monsters,
    o.weather,
    o.mood,
    o.maze,
    o.layout,
    ...(o.hybrid && (o.mode === 'horde' || o.mode === 'deathmatch') ? ['hybrid'] : []),
    o.personality,
    (o.sketch ?? []).join('/'),
    ...(o.brief ? [briefKey(o.brief)] : []),
    ...(o.place && o.place !== 'auto' ? [`place:${o.place}`] : []),
    ...(o.form && o.form !== 'auto' ? [`form:${o.form}`] : []),
    ...(o.route && o.route !== 'straightforward' && (o.mode === 'campaign' || o.mode === 'coop') ? [`route:${o.route}`] : []),
    ...(o.mode === 'horde' && o.hordeStyle && o.hordeStyle !== 'auto' ? [`horde:${o.hordeStyle}`] : []),
    ...structureKey(o),
  ].join('|');
}

/** STRUCT: the tallest building's floors (the ground counted). */
const tallestOf = (parts: readonly { floor: number }[] | undefined) => 1 + Math.max(0, ...(parts ?? []).map((p) => p.floor));

/** BD (owner, 2026-12-12): how many of the ways into a room of a structure's building get a door ("most"). */
const BUILDING_DOORS = 0.85;

/** STRUCT: the structure's part of a map's seed (none: nothing, so every other map keeps its seed). */
function structureKey(o: GenOptions): string[] {
  return isStructure(o.structure) ? [`structure:${o.structure}:${o.floors ?? '-'}:${o.buildings ?? '-'}`] : [];
}

/** Which theme and setting a run of options really uses (Random resolved from the code). */
export function resolve(o: GenOptions): {
  theme: ThemeProfile;
  setting: SettingId;
  layout: Exclude<LayoutId, 'auto'>;
  personality: Personality;
  personalityId: string;
  /** The place the map is a map of (a brief's place kind), or none. */
  place: PlaceKind | null;
} {
  const rng = new Rng(hashString(`resolve|${o.code}|${o.mode}|${o.theme}|${o.setting}`));
  const themes = allThemes();
  const briefPlace = placeKindById(o.brief?.placeKind) ?? null;
  const theme = themeById(o.theme) ?? (briefPlace ? themeById(briefPlace.theme) : undefined) ?? themes[rng.int(0, Math.min(themes.length, 13) - 1)];
  // A place of another theme than the map's is still used (its rooms), as the campaign planner asked.
  const versus = o.mode !== 'campaign' && o.mode !== 'coop';
  // Campaign and co-op maps are maps *of* somewhere: the brief's place, the one asked for, else one of the theme's
  // (one that suits the setting asked for), from the code alone.
  let place = briefPlace;
  if (!place && !versus) {
    const kinds = placeKindsFor(theme.id);
    const asked = placeKindById(o.place);
    const fit = o.setting !== 'random' ? kinds.filter((k) => k.settings.includes(o.setting as SettingId)) : kinds;
    place = asked ?? (kinds.length ? new Rng(hashString(`place|${o.code}|${theme.id}|${o.setting}`)).pick(fit.length ? fit : kinds) : null);
  }
  let setting: SettingId;
  if (o.setting !== 'random' && SETTING_IDS.includes(o.setting)) setting = o.setting;
  else if (place) {
    const own = versus ? place.settings.filter((s) => s !== 'wilderness') : place.settings;
    setting = rng.pick(own.length ? own : versus ? ['arena' as const] : theme.settings);
  } else {
    const fits = versus ? [...theme.settings.filter((s) => s !== 'wilderness'), 'arena' as const] : theme.settings;
    setting = rng.pick(fits);
  }
  // The personality: as asked, else one that suits the mode (and the theme, for machine-filled ones).
  const industrial = ['industrial', 'scifi', 'military'].includes(theme.id);
  const byMode: Record<GenMode, string[]> = {
    campaign: ['hybrid', 'hybrid', 'explorer', 'tactical', 'expansive', ...(industrial ? ['labyrinth'] : [])],
    coop: ['hybrid', 'expansive', 'explorer'],
    horde: ['arena', 'expansive', 'tactical'],
    deathmatch: ['tactical', 'arena', 'expansive'],
    team: ['tactical', 'expansive'],
  };
  const personalityId = o.personality === 'auto' ? rng.pick(byMode[o.mode]) : o.personality;
  const base = personalityOf(personalityId);
  // The theme's architectural grammar leans the personality (campaign and co-op).
  const g = !versus && place ? GRAMMAR[theme.id] : undefined;
  const personality: Personality = g
    ? {
        ...base,
        plot: base.plot + (g.plot ?? 0),
        roomShare: base.roomShare + (g.roomShare ?? 0),
        width: base.width + (g.width ?? 0),
        loops: base.loops + (g.loops ?? 0),
        shapes: base.shapes + (g.shapes ?? 0),
        outdoor: Math.max(-1, Math.min(1, base.outdoor + (g.outdoor ?? 0))),
      }
    : base;
  // The layout: as asked, else one the personality likes that suits the mode.
  const suits = (l: LayoutId) => LAYOUTS[l].modes.includes(o.mode);
  const liked0 = personality.layouts.filter((l): l is Exclude<LayoutId, 'auto'> => l !== 'auto' && suits(l));
  // A place's own layouts first (a mall round its atrium, a tomb down one long way), when they suit the mode.
  const placeLiked = place ? place.layouts.filter(suits) : [];
  const both = placeLiked.filter((l) => liked0.includes(l));
  const liked = place ? (both.length ? both : placeLiked.length ? placeLiked : liked0) : liked0;
  const layout: Exclude<LayoutId, 'auto'> =
    o.layout !== 'auto' ? o.layout : rng.pick(liked.length ? liked : (LAYOUT_IDS.filter((l) => l !== 'auto' && suits(l)) as Exclude<LayoutId, 'auto'>[]));
  return { theme, setting, layout, personality, personalityId, place };
}

function zoneLook(kit: ThemeKit, rng: Rng, light: number): ZoneLook {
  const p = kit.presets;
  const anchor = rng.pick(p.rooms);
  const others = p.rooms.filter((x) => x.wall !== anchor.wall);
  const other = others.length ? rng.pick(others) : anchor;
  const hall = rng.pick(p.halls);
  const outdoor = rng.pick(p.outdoor);
  const cave = rng.pick(p.caves);
  const indoorCeil = (x: string, alt: string) => (x === SKY ? (alt === SKY ? 'ceil_concrete' : alt) : x);
  return {
    kit,
    wall: anchor.wall,
    accent: other.wall !== anchor.wall ? other.wall : hall.wall,
    floor: anchor.floor,
    alt: other.floor !== anchor.floor ? other.floor : hall.floor,
    corridor: hall.floor !== anchor.floor ? hall.floor : other.floor,
    ceiling: indoorCeil(anchor.ceiling, hall.ceiling),
    light,
    outdoor: { floor: outdoor.floor, wall: kit.theme.outdoorWall || outdoor.wall, preset: outdoor.id },
    cave: {
      wall: cave.wall,
      floor: cave.floor,
      ceiling: indoorCeil(cave.ceiling, 'ceil_cave'),
      preset: cave.id,
      tunnel: p.caves.find((x) => x.floor !== cave.floor)?.floor ?? (outdoor.floor !== cave.floor ? outdoor.floor : hall.floor),
    },
  };
}

function areaLooks(plan: Plan, zl: ZoneLook[], lookOf: number[], rng: Rng, dark: number, guide = 0): AreaLook[] {
  const out: AreaLook[] = [];
  const used = new Map<number, string>();
  for (const a of plan.areas) {
    const z = zl[lookOf[a.id]];
    const kit = z.kit;
    const role = a.role;
    const arch = a.archetype ? ROOM_ARCHETYPES[a.archetype] : undefined;
    // Straightforward (guide): the way on lit brighter and side ways dimmer (a key room stays a lit goal), with less of
    // the light/dark alternation, so the way on is the brighter way at a junction.
    const lean = a.main ? RULES.light.mainBoost + guide : guide && role !== 'key' && role !== 'exit' ? -guide : 0;
    const base = kit.theme.light.base + (RULES.light[role] ?? 0) + (arch?.light ?? 0) + lean + (a.depth % 2 === 0 ? 1 : -1) * (guide ? 2 : 5) + dark;
    const light = clamp(Math.round(base), a.main ? 22 : 14, 95);
    if (a.kind === 'yard') {
      out.push({
        preset: z.outdoor.preset,
        wall: z.outdoor.wall,
        floor: z.outdoor.floor,
        ceiling: SKY,
        light: clamp(light + 20, 30, 100),
        ceilingHeight: RULES.ceilings.yard,
      });
      continue;
    }
    if (a.kind === 'cave') {
      out.push({ preset: z.cave.preset, wall: z.cave.wall, floor: z.cave.floor, ceiling: z.cave.ceiling, light: clamp(light - 8, 14, 80), ceilingHeight: 12 });
      continue;
    }
    const list =
      role === 'boss'
        ? kit.presets.boss
        : role === 'hub' || a.big || role === 'mid'
          ? kit.presets.halls
          : role === 'side' || role === 'key'
            ? kit.presets.small
            : kit.presets.rooms;
    // No two linked rooms alike.
    const near = new Set(plan.links.filter((l) => l.a === a.id || l.b === a.id).map((l) => used.get(l.a === a.id ? l.b : l.a)));
    const choices = list.filter((p) => !near.has(p.id));
    const preset = rng.pick(choices.length ? choices : list);
    used.set(a.id, preset.id);
    const special = role === 'hub' || role === 'boss' || role === 'exit' || role === 'key';
    const byJob = arch?.height === 'tall' ? RULES.ceilings.big : arch?.height === 'low' ? RULES.ceilings.small : RULES.ceilings.room;
    const tall =
      role === 'boss'
        ? RULES.ceilings.hall + 4
        : a.big || role === 'hub' || role === 'mid'
          ? Math.max(RULES.ceilings.big, byJob)
          : role === 'side'
            ? Math.min(byJob, RULES.ceilings.room)
            : byJob;
    // Each room its own ceiling height round its kind's (never under a wall's height).
    const vary = role === 'boss' ? 0 : rng.pick(RULES.roomVary);
    out.push({
      preset: preset.id,
      wall: special ? z.accent : z.wall,
      floor: special ? z.alt : z.floor,
      ceiling: (role === 'hub' || role === 'mid') && preset.ceiling === SKY ? SKY : z.ceiling,
      light,
      ceilingHeight: Math.max(RULES.ceilings.small, tall + vary),
    });
  }
  return out;
}

function environmentFor(theme: ThemeProfile, o: GenOptions, rng: Rng): Environment {
  const e = theme.env;
  const sky = o.mood === 'day' ? 'sunny' : o.mood === 'dusk' ? 'dusk' : o.mood === 'night' || o.mood === 'dark' ? 'night' : rng.pick(e.skies);
  const weather = o.weather !== 'auto' ? o.weather : rng.pick(e.weather.length ? e.weather : ['none' as const]);
  return {
    sky,
    fogColor: e.fog,
    fogDensity: o.mood === 'dark' ? Math.min(100, e.fogDensity + 15) : e.fogDensity,
    ambientLight: o.mood === 'dark' ? Math.max(2, theme.light.ambient - 6) : o.mood === 'day' ? theme.light.ambient + 8 : theme.light.ambient,
    lightTint: theme.light.tint,
    music: null,
    rain: weather === 'storm' || (weather === 'none' && rng.chance(e.rain ?? 0)),
    ...(weather !== 'none' ? { weather, weatherStrength: rng.int(35, 70) } : {}),
  };
}

const MODE_TYPES: Record<GenMode, MapType[]> = {
  campaign: ['campaign', 'coop'],
  coop: ['coop', 'campaign'],
  horde: ['horde'],
  deathmatch: ['deathmatch'],
  team: ['team', 'deathmatch'],
};

/** Ids made from the code (the same every time), looking like the editor's own. */
function stableIds(level: Level, docs: StoryDocument[], seed: string): { level: Level; docs: StoryDocument[] } {
  const remap = new Map<string, string>();
  let n = 0;
  const id = (prefix: string) => {
    const h = hashString(`${seed}#${n++}`).toString(36).padStart(7, '0');
    const g = hashString(`${seed}@${n}`).toString(36).padStart(3, '0');
    return `${prefix}_${(h + g).slice(0, 10)}`;
  };
  remap.set(level.id, id('lvl'));
  for (const f of level.floors) {
    remap.set(f.id, id('flr'));
    for (const t of f.things) remap.set(t.id, id('thg'));
  }
  for (const d of docs) if (!d.id.startsWith('doc_b_')) remap.set(d.id, id('doc'));
  for (const e of level.story.events) remap.set(e.id, id('evt'));
  // (DQA-31: the cells hold no ids, only textures, heights, light and key colours, and are most of the map's text: they
  // are copied as they are, not searched for ids.)
  const bare = { ...level, floors: level.floors.map((f) => ({ ...f, cells: [] as typeof f.cells })) };
  const text = JSON.stringify({ level: bare, docs }).replace(/"([A-Za-z0-9_-]+)"/g, (m, k: string) => (remap.has(k) ? `"${remap.get(k)}"` : m));
  const out = JSON.parse(text) as { level: Level; docs: StoryDocument[] };
  out.level.floors.forEach((f, j) => (f.cells = JSON.parse(JSON.stringify(level.floors[j].cells))));
  return out;
}

/** Build one map for one variation. Exported for tests. */
export function buildOnce(
  o: GenOptions,
  ctx: GenContext,
  attempt: number,
): Omit<GenResult, 'ms' | 'attempt' | 'ok'> & { placed: Placed; plan: Plan; built: Built } {
  const { theme, setting, layout, personality, personalityId, place } = resolve(o);
  const seedText = `${o.code}|${canonical(o)}|${attempt}`;
  const rng = new Rng(hashString(seedText));
  // Campaign and co-op: the walls come from their own stream, from the settings that shape the place only, so the
  // weather, the light, the difficulty, the weapons or the music never move a wall (spec §20).
  const campaignLike = o.mode === 'campaign' || o.mode === 'coop';
  const srng = campaignLike
    ? new Rng(
        hashString(
          [
            'walls',
            o.code,
            theme.id,
            o.mode,
            setting,
            o.size,
            o.complexity,
            o.maze,
            layout,
            personalityId,
            place?.id ?? '-',
            o.mixIn ?? '-',
            (o.sketch ?? []).join('/'),
            JSON.stringify(o.brief?.spaces ?? []),
            attempt,
            ...structureKey(o),
          ].join('|'),
        ),
      )
    : rng;
  // The place's outline (its building form), from the walls' stream.
  const asked = FORM_IDS.find((x) => x === o.form);
  // (STRUCT: a city is its street grid, not a building's outline.)
  const form = campaignLike && place && o.structure !== 'city' ? (asked ?? srng.fork('form').pick(formsFor(place))) : undefined;
  const structure = isStructure(o.structure) ? o.structure : null;
  const townLike = structure === 'town' || structure === 'city';
  const kit = placeKit(themeKit(theme), place ?? undefined);
  const brief = o.brief;
  const tune = briefTune(brief);
  const mix = o.mixIn ? themeById(o.mixIn) : undefined;
  const mixKit = mix ? themeKit(mix) : null;
  const versus = o.mode !== 'campaign' && o.mode !== 'coop';
  const cx = RULES.complexity[o.complexity - 1];

  // ENV: a Skyscraper's floors are a tower's footprint (TOWER_FOOTPRINT: Medium up to Huge, Large for Massive; its
  // floors make up the size); every other map is laid out at its own size.
  const planSize: SizeId = structure === 'tower' ? TOWER_FOOTPRINT[o.size] : o.size;
  // ARENA: deathmatch, team and horde maps get an arena layout made for the mode (arena/), not a campaign plan.
  const arena = versus
    ? arenaSetup({
        mode: o.mode as 'deathmatch' | 'team' | 'horde',
        size: o.size,
        theme,
        kit,
        setting,
        place: o.place,
        placeName: o.placeName,
        hordeStyle: o.hordeStyle,
        hybrid: !!o.hybrid,
        ...(o.players ? { players: o.players } : {}),
        code: o.code,
        rng,
        dark: o.mood === 'dark' ? -15 : o.mood === 'day' ? 6 : 0,
      })
    : null;
  const plan = arena ? arena.plan : planMap(
    {
      mode: o.mode,
      setting,
      size: planSize,
      complexity: o.complexity,
      maze: o.maze,
      layout,
      personality,
      sketch: o.sketch ?? undefined,
      ...(campaignLike ? { route: o.route ?? 'straightforward' } : {}),
      ...(campaignLike && place ? { dense: true, big: GRAMMAR[theme.id]?.big ?? 0, ...(o.sketch?.length || !form ? {} : { form }) } : {}),
      ...(townLike ? { structure: structure!, density: o.buildings ?? 'some' } : {}),
    },
    srng.fork('plan'),
  );
  // (A Small place has smaller side rooms: Small and Large stay far apart in size, QA2-1.)
  // (STRUCT: a town's or a city's buildings fill more of their plots: bigger footprints, room for a stairwell.)
  if (!arena)
    placeRects(plan, srng.fork('rects'), personality.roomShare + (townLike ? BUILT_UP : 0), campaignLike && !!place, campaignLike && place && planSize === 'small' ? 0.3 : 0);
  // (STRUCT: a structure's floors are real floors: its rooms stand at street level, not on split levels.)
  if (!arena) assignHeights(plan, structure ? [0] : cx.heights, srng.fork('heights'), campaignLike && place ? 4 : o.complexity >= 2 ? 2 : 0, campaignLike && !!place);
  // Owner spec 7.2: no identical rooms side by side (after the heights: their stairs move walls back).
  if (!arena && campaignLike) untwinRooms(plan);
  if (!arena) assignArchetypes(plan, srng.fork('jobs'), personality, theme.id, [...(brief?.spaces ?? []), ...(place?.spaces ?? [])]);
  const planProblems = validatePlan(plan, o.mode);

  // Zone looks: one per zone, and the mixed-in theme's (its zone: the last one, or side rooms on one-zone maps).
  const dark = (o.mood === 'dark' ? -15 : o.mood === 'day' ? 6 : 0) + (tune?.light ?? 0);
  const lr = srng.fork('looks');
  const zl: ZoneLook[] = Array.from({ length: plan.zones }, () => zoneLook(kit, lr, theme.light.base + dark));
  const lookOf = plan.areas.map((a) => a.zone);
  if (mixKit) {
    zl.push(zoneLook(mixKit, lr, mixKit.theme.light.base + dark));
    const mixIdx = zl.length - 1;
    for (const a of plan.areas)
      if ((plan.zones > 1 && a.zone === plan.zones - 1) || (plan.zones === 1 && (a.role === 'side' || a.role === 'boss') && a.id !== plan.start))
        lookOf[a.id] = mixIdx;
  }
  // (Straightforward: the main way is lit brighter still, so the way on reads at a glance.)
  const looks0 = areaLooks(plan, zl, lookOf, lr, dark, campaignLike && o.route === 'straightforward' ? 9 : 0);
  // BD: a building made as a structure has the rooms its floors above have (a working hotel's guest rooms on the ground
  // too). Only the room style changes (its furniture); every map without a structure keeps its rooms.
  // (ENV: a Skyscraper's way in is its lobby.)
  const looks = structure
    ? looks0.map((l, id) => ({ ...l, preset: structure === 'tower' && id === plan.start ? 'atrium' : groundStyleOf(place?.id, l.preset) }))
    : looks0;

  // A map of a place has a name (the brief's title, else a made-up one for the place); others the theme and code.
  // The made-up name passes the originality check, else it is made again from the next seed stream (seedFor).
  const title = brief?.title?.trim()
    ? brief.title.trim()
    : campaignLike && place
      ? originalName((a) => {
          const nrng = new Rng(hashString(seedFor(`title|${o.code}|${place.id}`, a)));
          return placeTitle(
            place,
            (l) => nrng.pick(l),
            (lo, hi) => nrng.int(lo, hi),
          );
        }).name
      : `${theme.name} ${o.code}`;
  let level = createLevel(title.slice(0, 80), plan.W, plan.H);
  // ARENA: the arena's own cells (and its name, when it reinterprets a place).
  if (arena) level = { ...level, name: arena.name.slice(0, 80) };
  const built0 = arena ? arena.build(level.floors[0]) : buildGeometry(level.floors[0], {
    plan,
    zoneLooks: zl,
    looks,
    complexity: o.complexity,
    versus,
    rng: srng.fork('geometry'),
    lookOf,
    personality,
    propCap: Math.round(RULES.sizes[o.size].props * 0.6),
    outline: campaignLike && !!place,
    ...(structure === 'city' ? { flatYards: true } : {}),
    doorFirst: campaignLike && o.route !== 'complex',
    guide: campaignLike && o.route === 'straightforward' ? 9 : 0,
    // BD: a structure's buildings: doors on most ways into a room, rooms furnished by what they are.
    ...(structure && !versus ? { building: { doorChance: BUILDING_DOORS } } : {}),
  });
  // VERT (owner spec 3 and 6): floors above some rooms of campaign and co-op maps, each checked with the game's own
  // space before anything is placed on it; one that fails is left out (storeys.ts). Its own random stream, so nothing
  // else on the map moves.
  const storeyIn = arena
    ? null
    : {
        level,
        built: built0,
        plan,
        mode: o.mode,
        size: planSize,
        complexity: o.complexity,
        setting,
        rng: srng.fork('storeys'),
        ...(structure ? { target: storeyTarget(structure, o.floors ?? DEFAULT_FLOORS[structure], o.buildings ?? 'some') } : {}),
      };
  // BLD (owner, 2026-12-12): a Single building's floors are whole floors, joined room to room, with one or two
  // stairwells per wing (wings.ts); a building with no room for a stairwell is built as before.
  // UPF (owner, 2026-12-13: "upper floors need to become actual playable spaces with a reason to exist"): with
  // upperFloors 'full', a Campaign or Co-op map of Auto structure from Layered up, indoors, in a fortress, ruins or a
  // mixed place, gets whole floors the same way (Layered 3, Complex 4, Epic 5; Small 3 at most), and every whole-floor
  // building joins rooms side by side and its locked parts up there too. A map where that does not fit is made as
  // before (the old way's chance and choices).
  const fullUp =
    !!storeyIn && o.upperFloors === 'full' && !structure && o.complexity >= 3 && ['indoor', 'fortress', 'ruins', 'mixed'].includes(setting ?? 'indoor');
  const wingTarget =
    storeyIn && (structure === 'building' || structure === 'tower') && storeyIn.target
      ? { ...storeyIn.target, ...(o.upperFloors === 'full' ? { full: true } : {}) }
      : fullUp
        ? { floors: o.size === 'small' ? Math.min(3, o.complexity) : o.complexity, share: 1, exact: true, taller: false, full: true }
        : null;
  // (UPF, Auto structure: whole floors need rooms on level ground, and a Complex or Epic map's ground steps up and down;
  // so both are made, the old way on its own stream exactly as before, and the one with more floor up there is kept.)
  const upperCells = (m: { upper: readonly { cells: readonly { kind: string; floor: string }[] }[] } | null) =>
    m ? m.upper.reduce((t, f) => t + f.cells.filter((c) => c.kind === 'floor' && c.floor !== OPEN).length, 0) : 0;
  const storeyMade = !storeyIn
    ? null
    : fullUp && wingTarget
      ? (() => {
          const whole = buildWings({ ...storeyIn, rng: srng.fork('storeys-full') }, wingTarget);
          const old = buildStoreys(storeyIn);
          return whole && whole.parts.length && upperCells(whole) >= upperCells(old) * 0.8 ? whole : old;
        })()
      : wingTarget
        ? (buildWings(storeyIn, wingTarget) ?? buildStoreys(storeyIn))
        : buildStoreys(storeyIn);
  const built1: Built =
    storeyMade && storeyMade.parts.length
      ? {
          ...built0,
          floor: storeyMade.ground,
          lane: storeyMade.lane,
          upper: storeyMade.upper,
          storeys: storeyMade.parts,
          ...(storeyMade.space ? { space: storeyMade.space } : {}),
          ...(storeyMade.notes.length ? { storeyNotes: storeyMade.notes } : {}),
        }
      : storeyMade?.notes.length
        ? { ...built0, storeyNotes: storeyMade.notes }
        : built0;
  // STRUCT: a city's streets: sidewalks along the buildings, asphalt between (looks only: nothing moves).
  const built2: Built = structure === 'city' ? { ...built1, floor: streets(built1.floor, built1.owner, plan) } : built1;
  // ENV (owner, 2026-12-13): water, harmful liquids and pits (liquids.ts), before anything is placed, only when asked;
  // their own random stream, so nothing else on the map moves.
  const envPass =
    o.liquids || o.pits
      ? liquidsPass({
          built: built2,
          plan,
          mode: o.mode,
          theme,
          place: place ?? arena?.place ?? null,
          setting,
          size: o.size,
          ...(o.liquids ? { liquids: o.liquids } : {}),
          ...(o.liquidKinds ? { kinds: o.liquidKinds } : {}),
          ...(o.pits ? { pits: o.pits } : {}),
          ...(o.players ? { players: o.players } : {}),
          rng: envRng(seedText, 'liquids'),
        })
      : null;
  const built: Built = envPass ? envPass.built : built2;

  // GF: the theme left to chance: a mix of weapons from any theme, from the code alone (the same on every variation).
  const mixed = o.weapons === 'theme' && (o.themeByChance || !themeById(o.theme)) ? mixedArms(allArms(), new Rng(hashString(`arms|${o.code}|${o.mode}`))) : null;
  const arms0 = mixed ? mixed.arms : o.weapons === 'theme' ? kit.arms : o.weapons === 'any' ? allArms() : gameArms(ctx);
  // Theme weapons: the player starts with the theme's too (a sword and a bow on an ancient map, not a pistol), and a
  // mixed-in theme's strong weapon comes only when it shoots what the theme's weapons shoot.
  const loadout0 = mixed ? mixed.loadout : o.weapons === 'theme' ? themeLoadout(kit, ctx.startArms) : ctx.startArms;
  // ERA: a campaign in an old world: only the weapons of its era (the world's own theme's when the place has none).
  const eraTheme = o.armsEra && o.armsEra !== 'modern' && o.armsTheme ? themeById(o.armsTheme) : undefined;
  const ownArms = eraTheme && !o.armsEraStrict ? new Set(themeKit(eraTheme).arms.map((a) => a.id)) : undefined;
  const arms1 = o.armsEra && o.armsEra !== 'modern' ? armsForEra(arms0, o.armsEra, eraTheme ? themeKit(eraTheme).arms : [], ownArms) : arms0;
  const loadout = o.armsEra && o.armsEra !== 'modern' ? loadoutForEra(loadout0, arms1, o.armsEra) : loadout0;
  // DESC: a campaign whose weapons grow stronger: this map's strongest power (kept if it would leave nothing that shoots).
  const capped = o.armsTierCap ? arms1.filter((a) => a.tier <= o.armsTierCap!) : arms1;
  const arms = capped.some((a) => a.tier > 0 && !!a.ammo) ? capped : arms1;
  const kitAmmo = new Set(kit.arms.map((a) => a.ammo));
  const mixArms = mixKit ? mixKit.arms.filter((a) => a.tier >= 3 && kitAmmo.has(a.ammo) && (ownArms?.has(a.id) || (fitsEra(a.ammo, o.armsEra) && (!ownArms || !eraTheme || themeKit(eraTheme).arms.some((b) => b.ammo === a.ammo))))).slice(0, 1) : [];
  const placed = populate({
    plan,
    built,
    ...(o.notes === false ? { notes: false } : {}),
    mode: o.mode,
    difficulty: o.difficulty,
    complexity: o.complexity,
    size: o.size,
    enemyDensity: o.enemyDensity,
    campaignStep: o.campaignStep,
    arms: o.weapons === 'theme' && !mixed ? [...arms, ...mixArms.filter((a) => !arms.some((b) => b.id === a.id))] : arms,
    startArms: loadout,
    boss: o.boss,
    monsters: o.monsters,
    hybrid: o.hybrid,
    ...(o.players ? { players: o.players } : {}),
    rng: rng.fork('things'),
    personality,
    tune,
    designed: campaignLike && !!place,
    guide: campaignLike && o.route === 'straightforward',
    crumbs: campaignLike && !!o.breadcrumbs,
    wallRng: srng.fork('secrets'),
    placeInfo:
      campaignLike && place
        ? { theme: place.theme, where: brief?.title?.trim() || title.split(':')[0], noun: place.name.split(' ').slice(-1)[0].toLowerCase() }
        : null,
    story: brief
      ? {
          documents: brief.documents ?? [],
          characters: brief.characters ?? [],
          landmark: brief.landmark,
          bossName: (brief.characters ?? []).find((c) => !c.friendly)?.name,
        }
      : null,
  });
  // VERT (VQA: tall props through a floor above): standing props under a floor above no taller than the room under it.
  let floor = built.upper?.length ? fitUnderStoreys(placed.floor, built.upper) : placed.floor;
  // MPH: cover on deathmatch, team and horde maps (versus.ts): the longest sight lines broken where most of them cross.
  if (versus && COVER_PASS.on) floor = coverPass(floor, built, plan, rng.fork('cover')).floor;
  if (plan.mirrored) floor = capFeatures(mirrorTeam(floor), built.zoneLooks, rng.fork('features-mirrored'));
  // MPH: fair starts (spawns.ts): none in a foe's start's sight, in a dead end or right by a strong weapon.
  if (START_REPAIR.on && (o.mode === 'deathmatch' || o.mode === 'team' || (o.mode === 'horde' && o.hybrid))) floor = fairStartsOn(level, floor, plan, keepStarts(o.players)).floor;
  // MPH: horde maps: entries, sides and supplies by the survival style (horde.ts).
  const hordeStyle = o.mode === 'horde' ? pickStyle(o.hordeStyle, rng.fork('horde-style')) : o.mode === 'deathmatch' && o.hybrid ? 'arena' : null;
  if (hordeStyle && HORDE_PASS.on) floor = hordeLayout(level, floor, plan, o.size, hordeStyle, rng.fork('horde')).floor;
  // ARENA: horde health and ammunition gathered at the arena's few supply points (the amounts kept).
  // SUP (owner, 2026-12-14): first, enough health packs for the difficulty (Hard and Insane arenas had few or none).
  if (arena && o.mode === 'horde') floor = gatherSupplies(hordeHealth(floor, o.difficulty, seedText, arena.layout.supply).floor, arena.layout.supply);
  // ARENA: no standing prop by a stair or a doorway or leaving a narrow slot (bots stayed pinned there: MPH-15); then
  // the arena inside the frame-rate budget by construction (pairs of health packs become medkits, then the most
  // crowded decorations go), so a small arena never fails "too many things".
  if (arena) floor = fitBudget(clearWays(floor), thingBudget(o.size));

  const env0 = environmentFor(theme, o, rng.fork('environment'));
  const env = tune ? { ...env0, fogDensity: Math.max(0, Math.min(100, env0.fogDensity + tune.fog)) } : env0;
  // VERT: the ground, then any floors above it (storeys.ts), bottom to top.
  let uppers = placed.upper ?? built.upper ?? [];
  // BLD (owner, 2026-12-12): a Single building's floors above get what they are for (building.ts): each floor a role
  // from the building's identity, its rooms styled and furnished for it out of the frame-rate budget, a story detail,
  // and the keys of a wing with floors above taken up them. A building of several floors is a bigger place, so its
  // things budget grows with its floors (up to the next size's).
  // (Towns and cities: their buildings' floors furnished and named the same way; their keys stay where they are.)
  if ((structure || fullUp) && uppers.length && built.storeys?.length) {
    const base = placed.stats.budget ?? densityBudget(o.size, o.mode, o.enemyDensity);
    // (ENV: a Skyscraper's many floors up to two sizes' worth; a Massive map's own.)
    const next =
      structure === 'tower'
        ? o.size === 'small' ? 'large' : o.size === 'medium' ? 'huge' : 'massive'
        : o.size === 'small' ? 'medium' : o.size === 'medium' ? 'large' : o.size === 'massive' ? 'massive' : 'huge';
    // (A Massive building has no next size: its floors may take it a quarter past its own budget, as a Large building's
    // take it towards a Huge one's; before, its floors filled a budget with no room left and every variation failed.)
    const cap = o.size === 'massive' && next === 'massive' ? Math.round(base * 1.25) : densityBudget(next, o.mode, o.enemyDensity);
    const budget = Math.max(base, Math.min(cap, base + Math.round(RULES.sizes[o.size].props * 0.2 * uppers.length)));
    const used = floor.things.length + uppers.reduce((s, f) => s + f.things.length, 0);
    const shaped = shapeBuilding({
      plan,
      built,
      ground: floor,
      upper: uppers,
      parts: built.storeys,
      placeId: place?.id,
      rng: rng.fork('building'),
      budget: budget - used - 6,
      straightforward: o.route === 'straightforward',
      keys: structure === 'building' || structure === 'tower' || fullUp,
      ...(structure === 'tower' ? { tower: true } : {}),
      ...(o.upperFloors === 'full' ? { vary: true } : {}),
      ...(o.upperFloors === 'full' || o.size === 'massive' ? { fill: true } : {}),
    });
    floor = shaped.ground;
    uppers = shaped.upper;
    placed.stats.budget = budget;
  }
  level = { ...level, floors: [floor, ...uppers], environment: env, story: { ...level.story, events: placed.events } };
  // The map's own start weapons, when the theme's differ from the game's.
  const sameStart = loadout.length === ctx.startArms.length && loadout.every((w) => ctx.startArms.includes(w));
  if (!sameStart) level = { ...level, startWeapons: loadout as WeaponId[] };
  const types = [
    ...MODE_TYPES[o.mode],
    ...(o.hybrid && o.mode === 'horde' ? ['deathmatch' as const] : o.hybrid && o.mode === 'deathmatch' ? ['horde' as const] : []),
  ];
  level = setMapTypes(level, {
    campaign: false,
    coop: false,
    deathmatch: false,
    team: false,
    horde: false,
    ...Object.fromEntries(types.map((t) => [t, true])),
  });
  level = { ...level, description: '' };
  // A brief's documents keep ids made from the brief (regenerating the mission keeps the same documents).
  const mission = brief ? idPart(brief.missionId) : '';
  const docs: StoryDocument[] = placed.notes.map((n, k) => ({
    id: n.brief ? `doc_b_${mission}_${idPart(n.brief.id)}` : `doc_gen${k}`,
    name: n.title,
    kind: 'note',
    title: n.title,
    author: n.brief?.author ?? n.author ?? '',
    date: n.brief?.date ?? n.date ?? '',
    pages: [{ text: n.text, image: null }],
    style: 'paper',
    background: null,
    audio: null,
  }));
  // A brief's friendly people: a speaker each (the same across the campaign) and a dialogue of their lines.
  const speakers: Speaker[] = [];
  const dialogues: Dialogue[] = [];
  for (const pp of placed.people) {
    const c = pp.character;
    const spk = `spk_b_${idPart(c.id)}`;
    const dlg = `dlg_b_${mission}_${idPart(c.id)}`;
    // (VOICE: the person's own voice, from their id: the same one the campaign gives them everywhere else.)
    speakers.push({ id: spk, name: c.name.slice(0, 40), color: '#ffcf5a', portrait: null, style: 'box', speak: true, voice: characterVoice(c.id), pitch: 1, rate: 1, radio: false });
    dialogues.push({
      id: dlg,
      name: `${c.name} (${c.role})`.slice(0, 80),
      lines: c.lines.slice(0, 12).map((text, j) => ({
        id: `lin_b_${mission}_${idPart(c.id)}_${j}`,
        speaker: spk,
        text: String(text).slice(0, 400),
        audio: null,
        voiced: true,
        when: null,
        set: [],
        actions: [],
        choices: [],
        next: 'next' as const,
      })),
      pause: true,
      skippable: true,
    });
  }
  // A brief's ending: a story sequence shown when the map is finished.
  const sequences: StorySequence[] = brief?.ending
    ? [
        {
          id: `seq_b_${mission}_end`,
          name: `${brief.title || 'Mission'}: ending`.slice(0, 80),
          slides: [{ id: `sld_b_${mission}_end`, image: null, portrait: null, title: brief.title.slice(0, 80), text: brief.ending.slice(0, 1200), subtext: '', sound: null, narration: null, seconds: 8, fade: true }],
          music: null,
          narration: null,
          advance: 'click',
          // VOICE: read aloud by the campaign's narrator, if it has one.
          speak: !!brief.narrator,
          voice: brief.narrator ?? '',
          rate: 1,
          skippable: true,
        },
      ]
    : [];
  // Notes point at their documents.
  level = {
    ...level,
    floors: level.floors.map((fl) => ({
      ...fl,
      things: fl.things.map((t) => {
        const k = placed.notes.findIndex((n) => n.thing === t.id);
        if (k >= 0) return { ...t, props: { ...t.props, doc: docs[k].id } };
        const j = placed.people.findIndex((pp) => pp.thing === t.id);
        return j >= 0 ? { ...t, props: { ...t.props, dialogue: dialogues[j].id } } : t;
      }),
    })),
  };
  if (brief) {
    // The objective (shown when the map starts, with a marker on the exit) and the ending.
    const exitThing = level.floors.flatMap((fl) => fl.things).find((t) => t.type === 'exit');
    const objectives = brief.objective
      ? [{ id: 'obj_b_main', text: brief.objective.slice(0, 200), goal: 'exit' as const, thing: exitThing?.id ?? null, flag: null, event: null, optional: false, marker: true }]
      : [];
    level = { ...level, story: { ...level.story, ...(objectives.length ? { objectives } : {}), ...(sequences.length ? { outro: sequences[0].id } : {}) } };
  }
  // LVL (owner spec Stage 5 rule 5, guidance on by default; DQA-28): a Straightforward map with no brief still says
  // what to do, naming the goal, with its marker on the exit.
  if (campaignLike && o.route === 'straightforward' && !level.story.objectives?.length) {
    const exitThing = level.floors.flatMap((fl) => fl.things).find((t) => t.type === 'exit');
    const colors = plan.keys.map((k) => k.key);
    const text = colors.length ? `Find the ${colors.join(' and ')} key${colors.length > 1 ? 's' : ''}, then the exit` : 'Find the exit';
    if (exitThing)
      level = {
        ...level,
        story: { ...level.story, objectives: [{ id: 'obj_main', text, goal: 'exit' as const, thing: exitThing.id, flag: null, event: null, optional: false, marker: true }] },
      };
  }
  const ids = stableIds(level, docs, seedText);
  level = ids.level;
  const extra = brief ? { dialogues, speakers, sequences } : {};

  const music = o.music
    ? pickMusic({
        theme,
        mix: mix ?? null,
        mode: o.mode,
        setting,
        weather: env.weather ?? 'none',
        sky: env.sky,
        mood: o.musicMood,
        chaos: o.chaos,
        code: o.code,
        avoid: [],
      })
    : null;
  // LVL + PROG (owner spec Part 6): the strict playability gate. A map it cannot prove finishable fails like any other
  // check, so generateMap tries again, then simpler, then the safe fallback, and never hands it out.
  const story = { sequences, documents: ids.docs, speakers, dialogues };
  // SPWN-ED (owner spawn spec Phase 9): unsafe starts and landing spots moved to the nearest safe spot by the shared
  // spawn validator, then checked again; the gate below fails any spawn still unsafe. A safe map stays the same object.
  level = repairGeneratedSpawns(level, o.mode).level;
  // (What the gate builds, its space and walking navs, the jump check below uses again for the same map: PROG.)
  let gateReuse: PlayableReuse = {};
  let gate = checkGenerated(level, o.mode, story, gateReuse);
  let gateLevel = level;
  // LVL (owner spec 6.1-6.2): repair before making the map again. What the gate found is fixed where it is (PROG's
  // targeted repairs: a key moved to before its door, a switch put in for a door, a blocking prop taken away) and the
  // map checked again, a few repairs at most; only when that fails is the next variation made. (Campaign and co-op.)
  let repaired: string[] = [];
  if (!gate.ok && campaignLike) {
    const fix = repairMap(level, { mode: o.mode, story, strict: true }, 6);
    if (fix.result.ok && fix.done.length) {
      level = fix.level;
      gate = fix.result;
      repaired = fix.done;
    }
  }
  // SUP (owner, 2026-12-14): supplies balanced over the finished map, every floor of it (supplies.ts): each floor's
  // fights supplied on that floor (the ground's spare ones moved up first), no long stretch without a chance to heal or
  // restock, health after the big fights and by the way's progress points, a weapon on a busy floor, never short of
  // what clears the map in play. Campaign and co-op, on a map the gate passed; by the difficulty's numbers. Placed
  // before the checkpoints and the power-ups (which keep clear of them), so neither option moves anything else; only
  // pickups are added or moved, never a cell.
  // (The gate's space and nav stay good for a map whose cells are the gate's: these passes change only things. The
  // space is built from cells alone; a nav is taken only when its solid things are the same, playable navFrom.)
  let gateCells = gateLevel === level;
  let supplyPlaced: PlacedSupply[] = [];
  let supplyNotes: string[] = [];
  if (campaignLike && gate.ok && SUPPLY_BALANCE.on) {
    const W = level.width;
    const parts = UPSTAIRS.on ? (built.storeys ?? []) : [];
    // (Floors above: a part's own cells only, never its landing or the cells beside it, as populate's own rule.)
    const upperCells = level.floors.map((_, f) => {
      if (f === 0) return null;
      const mine = parts.filter((p) => p.floor === f);
      if (!mine.length) return null;
      const cells = new Set<number>();
      for (const p of mine) for (const k of p.cells) cells.add(k);
      for (const p of mine)
        for (const k of p.keep)
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cells.delete(k + dy * W + dx);
      return cells;
    });
    const depthAt = (f: number, k: number) => {
      if (f === 0) return plan.areas[built.owner[k]]?.depth ?? Infinity;
      const p = parts.find((q) => q.floor === f && q.cells.includes(k));
      return p ? plan.areas[p.area].depth : Infinity;
    };
    const sb = balanceSupplies(level, {
      mode: o.mode,
      difficulty: o.difficulty,
      seed: seedText,
      story,
      hint: storeyHint(areaHint(built.owner, W, plan.areas), level, plan, built.storeys ?? []),
      ...(gateCells ? { reuse: gateReuse } : {}),
      budget: placed.stats.budget ?? densityBudget(o.size, o.mode, o.enemyDensity),
      startArms: loadout,
      upperCells,
      depthAt,
      ammoDamage: placed.stats.ammoDamage,
      enemyHealth: placed.stats.enemyHealth,
    });
    level = sb.level;
    supplyPlaced = sb.placed;
    supplyNotes = sb.notes;
    placed.stats.ammoDamage += sb.ammoDamage;
    placed.stats.health += sb.health;
    placed.stats.weapons += sb.weapons;
  }
  // CKGEN (owner checkpoint spec Parts 5-7): checkpoints on the main way of a campaign or co-op map that passed the
  // gate. Their own checks run on the final map (one that fails is moved, or removed and the rest renumbered), then
  // the strict gate runs again on the map with them, so the map checked is the map handed out. If either were still
  // to fail, the map goes out as the gate passed it, without checkpoints (fewer is always safe), and says so.
  let checkpointNotes: string[] = [];
  if (campaignLike && gate.ok && o.checkpoints && o.checkpoints !== 'off') {
    const ckOpts = {
      mode: o.mode as 'campaign' | 'coop',
      story,
      density: o.checkpoints,
      size: o.size,
      seed: seedText,
      difficulty: o.difficulty,
      // (BLD: a Single building's own, bigger budget when its floors were furnished.)
      budget: placed.stats.budget ?? densityBudget(o.size, o.mode, o.enemyDensity),
      // (The areas of the ground, floors[0]: CKGEN reads the hint for floor 0 only.)
      hint: storeyHint(areaHint(built.owner, level.floors[0].width, plan.areas), level, plan, built.storeys ?? []),
    };
    const cp1 = placeGenerated(level, {
      ...ckOpts,
      // (DQA-30: where one is still wanted, also the spots only enemies crowd.)
      ...(CK_ROOM.on ? { room: true } : {}),
      // (DQA-31: the space and walking nav the gate built for this very map; CKGEN's analyse checks they are. After the
      // supplies, the same cells: taken where the solid things are the same, `from`.)
      ...(gateLevel === level ? { reuse: gateReuse } : gateCells ? { from: gateReuse } : {}),
    });
    // DQA-30 and QA2-6 (coordinator's ruling: make room, never loosen the checkpoint rules): fewer than aimed for, or
    // none before the boss, or a long stretch with none, and spots on the main way that only enemies crowd: those
    // enemies are moved by the enemy placer's own rules within their own areas (ckroom.ts) and the checkpoints placed
    // again on that map. Kept only when it has more checkpoints (or the one before the boss), or as many with the longest
    // stretch with none clearly shorter, never fewer, and scores no lower than the bar; else the map stays as it was.
    // The gate below checks whichever is kept; should it fail that, the first placing is checked instead.
    const withRoom = (first: GeneratedCheckpoints): GeneratedCheckpoints | null => {
      const room = makeRoomForCheckpoints(level, built, first.crowded ?? [], first.placed, placed.stats.quiet ?? [], CK_UPPER.on && STOREY_SWITCH.on);
      if (!room.moved.length) return null;
      // (Only enemies moved: the gate's space and walking nav are used again where they are the very same, DQA-31.)
      const cp = placeGenerated(room.level, { ...ckOpts, ...(gateCells ? { from: gateReuse } : {}) });
      const n = (c: GeneratedCheckpoints) => checkpointsOf(c.level).length;
      const boss = (c: GeneratedCheckpoints) => (c.beforeBoss === true ? 1 : 0);
      // (QA2-6: as many, with the longest stretch with none clearly shorter: a tenth and 15 steps at least.)
      const longest = (c: GeneratedCheckpoints) => Math.max(0, ...(c.gaps ?? []));
      const evener = clearlyEvener(longest(first), longest(cp));
      if (!cp.ok || n(cp) < n(first) || boss(cp) < boss(first)) return null;
      if (n(cp) === n(first) && boss(cp) === boss(first) && !evener) return null;
      // (A variation the bar would keep is never one it would then turn down.)
      const s0 = scoreLevel(level, o.mode, o.difficulty).total;
      const s1 = scoreLevel(room.level, o.mode, o.difficulty).total;
      if (s1 < s0 && s1 < RULES.bar) return null;
      const k = new Set(room.moved.map((m) => m.id)).size;
      return {
        ...cp,
        notes: [
          ...cp.notes,
          `To make room for a checkpoint, ${k} enem${k === 1 ? 'y was' : 'ies were'} moved a few steps within ${k === 1 ? 'its' : 'their'} room.`,
        ],
      };
    };
    /** The gate again on the map with its checkpoints: true when it is kept (or nothing was added). */
    const settle = (cp: GeneratedCheckpoints): boolean => {
      checkpointNotes = cp.notes;
      if (!cp.ok) {
        checkpointNotes = [...cp.notes, `Checkpoints left out: ${cp.report.failed[0]?.message ?? 'they did not pass their checks'}`];
        return false;
      }
      if (cp.level === level) return true;
      const againReuse: PlayableReuse = {};
      // (DQA-31: PROG's `from`: only pads were added, so the gate's space and navs are used again where they are the
      // very same; the check itself runs in full on the map with them. Enemies moved to make room change neither.)
      const again = checkGenerated(cp.level, o.mode, story, againReuse, gateCells ? gateReuse : undefined);
      if (!again.ok) {
        checkpointNotes = [...cp.notes, `Checkpoints left out: the map check failed with them (${again.failures[0]?.message ?? 'unknown'})`];
        return false;
      }
      level = cp.level;
      gate = again;
      gateReuse = againReuse;
      gateLevel = level;
      return true;
    };
    const cp2 = CK_ROOM.on && cp1.ok && cp1.crowded?.length ? withRoom(cp1) : null;
    if (!cp2 || !settle(cp2)) settle(cp1);
  }
  if (gateLevel === level) gateCells = true;
  // PWR (owner spec, 2026-12-11): the Power-ups option, on the map as handed out (its checkpoints too), placed by the
  // way through the gate proved (campaign and co-op) or over the arena. The checks below run on the map with them.
  let powerPlaced: PlacedPower[] = [];
  let powerNotes: string[] = [];
  if (o.powerups && (!campaignLike || gate.ok)) {
    const pw = placePowerups(level, {
      mode: o.mode,
      lasts: o.powerups,
      size: o.size,
      seed: seedText,
      difficulty: o.difficulty,
      story,
      ...(campaignLike ? { hint: storeyHint(areaHint(built.owner, level.floors[0].width, plan.areas), level, plan, built.storeys ?? []) } : {}),
      ...(gateCells ? { reuse: gateReuse } : {}),
      budget: densityBudget(o.size, o.mode, o.enemyDensity),
    });
    level = pw.level;
    powerPlaced = pw.placed;
    powerNotes = pw.notes;
  }
  // (After the supplies and power-ups: the gate's space, and its nav when the solid things are the same.)
  let late: PlayableReuse | null | undefined;
  const lateReuse = (): PlayableReuse | undefined => {
    if (gateLevel === level) return gateReuse;
    if (late === undefined) {
      late = null;
      if (gateCells && gateReuse.space) {
        const lv = inMode(level, o.mode === 'coop' ? 'coop' : 'campaign');
        const nav = navFrom(gateReuse, lv, gateReuse.space, o.difficulty);
        late = { level: lv, space: gateReuse.space, ...(nav ? { navs: { [o.difficulty]: nav } } : {}) };
      }
    }
    return late ?? undefined;
  };
  // (DQA-31: the gate's space, when the gate checked this very map; its cells are the same.)
  const check = checkMap(level, o.mode, placed.stats, ids.docs, o.size, o.hybrid, o.difficulty, {
    ...extra,
    ...(gateCells && gateReuse.space ? { space: gateReuse.space } : {}),
  });
  if (planProblems.length) check.failures.unshift(...planProblems.map((p) => `plan: ${p.message}`));
  // What the strict gate proves (every floor, keys people give, story events) the old walk-only reach check cannot
  // veto (DQA-13): its reach failures count only when the gate fails too. (Not thing-unreachable: for an enemy shut in
  // behind a wall it is still the only backstop for a kill-all objective, DQA-12.)
  if (gate.ok) check.failures = check.failures.filter((x) => !GEN_WALK_ONLY_REACH.test(x));
  for (const f of gate.failures) check.failures.push(`playable: ${f.message}`);
  // A key must open something (QA2-2): a key with no door of its colour is a fake goal.
  for (const fl of level.floors)
    for (const t of fl.things)
      if (t.type.startsWith('key_') && !level.floors.some((g) => g.cells.some((c) => c.door?.key === t.type.slice(4))))
        check.failures.push(`the ${t.type.slice(4)} key opens no door`);
  // LVL (DQA-25): every lock holds for a jumping player too (PROG's jumpBypasses, the game's own jumps). One that a
  // jump gets round fails like any other check, so the next variation is made.
  // (Only when there is a lock: a key door or a switch door. The check builds its own space and two navs.)
  const locked = level.floors.some((fl) => fl.cells.some((c) => !!c.door && (!!c.door.key || !!c.door.remote)));
  if (campaignLike && locked && !check.failures.length)
    for (const b of jumpBypasses(level, { mode: o.mode === 'coop' ? 'coop' : 'campaign', story, difficulty: o.difficulty, ...(lateReuse() ? { reuse: lateReuse() } : {}) }))
      if (!b.walkAround) {
        const j = b.jumps[0];
        check.failures.push(`a jump gets round the ${'key' in b.lock ? `${b.lock.key} door` : 'switch door'}${j ? ` (from ${j.from.x}, ${j.from.y})` : ''}`);
      }
  check.ok = check.failures.length === 0;
  const score = scoreLevel(level, o.mode, o.difficulty);
  // Floor levels: whole storeys (8 steps) the areas and balconies stand on.
  const storeys = new Set(plan.areas.map((a) => Math.round(a.floorHeight / 8)));
  for (const id of built.balconies.keys()) storeys.add(Math.round((plan.areas[id].floorHeight + 8) / 8));
  // VERT: and the floors above the ground.
  for (const z of storeyLevels(built.storeys ?? [])) storeys.add(z);
  const levelsUsed = storeys.size;
  const sizeName = RULES.sizes[o.size].name;
  const summary: GenSummary = {
    line: `${sizeName} ${campaignLike && place ? `${place.name.toLowerCase()} (${theme.name.toLowerCase()})` : `${theme.name.toLowerCase()} ${settingWord(setting)}`}, ${levelsUsed} floor level${levelsUsed === 1 ? '' : 's'}${placed.stats.keys ? `, ${placed.stats.keys} key${placed.stats.keys === 1 ? '' : 's'}` : ''}, ${placed.stats.enemies} enemies${placed.stats.secrets ? `, ${placed.stats.secrets} secret${placed.stats.secrets === 1 ? '' : 's'}` : ''}`,
    code: o.code,
    theme: theme.id,
    themeName: theme.name,
    setting,
    settingName: settingWord(setting),
    mode: o.mode,
    size: o.size,
    complexity: o.complexity,
    minutes: RULES.sizes[o.size].minutes,
    enemies: placed.stats.enemies,
    keys: placed.stats.keys,
    secrets: placed.stats.secrets,
    levels: levelsUsed,
    music: music ? `${music.name} (${music.mood})` : null,
    ...(campaignLike && place ? { place: place.name, title } : {}),
  };
  level = { ...level, description: summary.line };
  return {
    level,
    documents: ids.docs,
    ...extra,
    music,
    summary,
    check,
    score,
    ...(repaired.length ? { repaired } : {}),
    ...(checkpointNotes.length ? { checkpointNotes } : {}),
    ...(powerPlaced.length ? { powerups: powerPlaced } : {}),
    ...(powerNotes.length ? { powerupNotes: powerNotes } : {}),
    ...(supplyPlaced.length ? { supplies: supplyPlaced } : {}),
    ...(supplyNotes.length ? { supplyNotes } : {}),
    ...(envPass ? { environment: { ...emptyEnvReport(), ...envPass.report } } : {}),
    options: o,
    resolved: { theme: theme.id, setting, layout, personality: personalityId, ...(place ? { place: place.id } : arena?.place ? { place: arena.place.id } : {}), ...(form ? { form } : {}), ...(hordeStyle ? { hordeStyle } : {}) },
    placed,
    plan,
    built,
  };
}

function settingWord(s: SettingId): string {
  return { indoor: 'complex', town: 'town', wilderness: 'wilderness', caves: 'caves', fortress: 'fortress', ruins: 'ruins', arena: 'arena', mixed: 'outpost' }[
    s
  ];
}

function allArms() {
  const seen = new Set<string>();
  return allThemes()
    .flatMap((t) => themeKit(t).arms)
    .filter((a) => !seen.has(a.id) && (seen.add(a.id), true));
}

function gameArms(ctx: GenContext) {
  const all = allArms();
  const list = ctx.gameArms.map((id) => all.find((a) => a.id === id) ?? { id, tier: 2, ammo: null }).filter((a) => a.id);
  return list.length ? list : all.filter((a) => ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'].includes(a.id));
}

/** Team maps: mirror the left half's things onto the right, red starts becoming blue ones. */
function mirrorTeam(f: Level['floors'][number]): Level['floors'][number] {
  const m = mirrorFloor(f);
  const W = f.width;
  const left = m.things.filter((t) => t.type !== 'player_start');
  const start = f.things.find((t) => t.type === 'player_start');
  const flip = (a: number) => (((180 - a) % 360) + 360) % 360;
  const right = left
    .filter((t) => t.x < W / 2 - 0.5 || Math.floor(t.x) !== W - 1 - Math.floor(t.x))
    .map((t) => ({
      ...t,
      id: `${t.id}_m`,
      x: W - t.x,
      y: t.y,
      angle: flip(t.angle),
      type: t.type === 'start_red' ? ('start_blue' as const) : t.type,
      ...(t.links ? { links: t.links.map((p) => ({ x: W - 1 - p.x, y: p.y })) } : {}),
    }));
  return { ...m, things: [...left, ...right, ...(start ? [start] : [])] };
}

/** Make a map. Tries the next variation (up to a limit) until one passes every check; the best one if none does. */
/** For tests: a list to note why each variation was or was not taken (null in the app). */
export const GEN_DEBUG: { attempts: string[] | null; onAttempt?: ((r: ReturnType<typeof buildOnce>, attempt: number) => void) | null } = { attempts: null };

export function generateMap(raw: Partial<GenOptions>, ctx: GenContext = DEFAULT_CONTEXT, now: () => number = () => 0): GenResult {
  const o = normalizeOptions(raw);
  const t0 = now();
  let best: (ReturnType<typeof buildOnce> & { attempt: number }) | null = null;
  // Campaign and co-op with maps to avoid: a variation too like one of them counts against it (bounded: the tries).
  const avoid = (o.mode === 'campaign' || o.mode === 'coop') && ctx.avoid?.length ? ctx.avoid : null;
  const alikeOf = (r: ReturnType<typeof buildOnce>) => (avoid ? mostAlike(layoutSignature(r.level.floors[0], r.plan), avoid) : 0);
  const worth = (r: ReturnType<typeof buildOnce>) => r.score.total - (avoid ? Math.max(0, alikeOf(r) - 0.6) * 20 : 0);
  // VERT (STACK ON, CKORD-004): a variation with floors above that ends with no checkpoint at all (its stairs took the
  // only safe spots on the way) is not good enough while another may have them; the next is tried (none: the best kept).
  const padsLost = (r: ReturnType<typeof buildOnce>) =>
    (o.mode === 'campaign' || o.mode === 'coop') &&
    !!o.checkpoints &&
    o.checkpoints !== 'off' &&
    !!r.built.storeys?.length &&
    checkpointsOf(r.level).length === 0;
  // LVX (owner's level-design brief: a clear main way, no needless backtracking): a variation whose keys send the player
  // far off the way to the exit, for its Layout setting (route.ts), is not good enough while another may do better; the
  // next is tried (none: the best kept, as above).
  const roundabout = (r: ReturnType<typeof buildOnce>) => (o.mode === 'campaign' || o.mode === 'coop') && tooRoundabout(r.level, o.route);
  // A budget of variations, by work rather than by the clock (so the same code makes the same map on any machine):
  // smaller maps are quicker to make, so they get more tries.
  const tries0 = RULES.tries + (o.mode !== 'campaign' && o.mode !== 'coop' ? 0 : o.size === 'small' ? 4 : o.size === 'medium' ? 2 : 0);
  // (ENV: a Skyscraper's tries are few: each is many floors, every one checked; the best of them is kept.)
  const tries = o.structure === 'tower' ? Math.min(TOWER_TRIES, tries0) : tries0;
  // STRUCT: a Single building, Town or City short of the floors asked (the tallest building lower), or a town with no
  // building of floors above, or a city with few (under 3, or under three in ten of its buildings), is not good enough
  // while another variation may do better (none: the one that comes closest kept). No structure: always 0.
  const lacks = (r: ReturnType<typeof buildOnce>) => {
    if (!isStructure(o.structure) || (o.mode !== 'campaign' && o.mode !== 'coop')) return 0;
    const parts = r.built.storeys ?? [];
    const short = Math.max(0, (o.floors ?? 1) - tallestOf(parts));
    const rooms = r.plan.areas.filter((a) => a.kind === 'room').length;
    const multi = new Set(parts.map((p) => p.area)).size;
    const want = o.structure === 'city' ? Math.min(rooms, Math.max(3, Math.round(rooms * 0.3))) : o.structure === 'town' ? 1 : 0;
    return short * 100 + Math.max(0, want - multi);
  };
  // (Of those kept when none is good, one that is not roundabout before one that is: LVX.)
  let bestRoundabout = false;
  let bestLacks = 0;
  for (let attempt = 0; attempt < tries; attempt++) {
    const r = buildOnce(o, ctx, attempt);
    const rb = roundabout(r);
    const lk = lacks(r);
    const good = r.check.ok && r.score.total >= RULES.bar && (!avoid || alikeOf(r) < RULES.alike) && !padsLost(r) && !rb && lk === 0;
    GEN_DEBUG.onAttempt?.(r, attempt);
    GEN_DEBUG.attempts?.push(
      `${attempt}: check ${r.check.ok ? 'ok' : JSON.stringify(r.check.failures).slice(0, 300)} score ${r.score.total} pads ${padsLost(r)} roundabout ${rb} lacks ${lk}`,
    );
    if (good) return finish(r, attempt, true);
    if (
      !best ||
      (r.check.ok && !best.check.ok) ||
      (r.check.ok === best.check.ok && (lk !== bestLacks ? lk < bestLacks : rb !== bestRoundabout ? !rb : worth(r) > worth(best)))
    ) {
      best = { ...r, attempt };
      bestRoundabout = rb;
      bestLacks = lk;
    }
  }
  // None passed: simpler variations (fewer levels and keys, no maze), still from the same code, until one does.
  for (let k = 0; !best!.check.ok && k < 4; k++) {
    const simpler = { ...o, complexity: Math.max(1, o.complexity - 1 - k), maze: false, mixIn: k >= 2 ? null : o.mixIn };
    const r = buildOnce(simpler, ctx, 100 + k);
    if (r.check.ok) best = { ...r, attempt: 100 + k };
  }
  // Still none: the safe layout, simple by construction (one storey, no keys, no maze, one long way with side rooms),
  // in the same theme and mode. Never an unfinishable map: if even this fails, the result says so (ok false) and
  // nothing keeps it.
  for (let k = 0; !best!.check.ok && k < 4 && (o.mode === 'campaign' || o.mode === 'coop'); k++) {
    const safe: GenOptions = { ...o, complexity: 1, maze: false, mixIn: null, route: 'straightforward', form: 'linear', sketch: null, layout: 'line', boss: false };
    const r = buildOnce(safe, ctx, 200 + k);
    if (r.check.ok) best = { ...r, attempt: 200 + k };
  }
  return finish(best!, best!.attempt, best!.check.ok);
  function finish(r: ReturnType<typeof buildOnce>, attempt: number, ok: boolean): GenResult {
    const res = finish0(r, attempt, ok);
    if (!o.underground || !ok) return res;
    // ENV (owner, 2026-12-13): levels under the map (underground.ts), once it is made and checked; their own stream.
    const u = addUnderground({ result: res, options: o, ctx, generate: (raw, c) => generateMap(raw, c), rng: envRng(`${o.code}|${canonical(o)}`, 'underground') });
    const before = u.result.environment ?? emptyEnvReport();
    return { ...u.result, environment: { ...before, underground: u.report.underground, notes: [...before.notes, ...u.report.notes] } };
  }
  function finish0(r: ReturnType<typeof buildOnce>, attempt: number, ok: boolean): GenResult {
    const { placed: _p, plan: _pl, built: _b, ...rest } = r;
    const signature = o.mode === 'campaign' || o.mode === 'coop' ? layoutSignature(r.level.floors[0], r.plan) : undefined;
    return {
      ...rest,
      attempt,
      ok,
      ms: Math.max(0, now() - t0),
      ...(signature ? { signature } : {}),
      ...(ok && attempt >= 100 ? { simplified: SIMPLIFIED_NOTE } : {}),
      ...(r.built.storeys?.length ? { storeys: r.built.storeys } : {}),
      ...(r.built.storeyNotes?.length ? { storeyNotes: r.built.storeyNotes } : {}),
      ...(isStructure(o.structure) ? { structure: structureReport(o.structure, o.floors ?? 1, r.level, r.plan, r.built.storeys) } : {}),
    };
  }
}

/** A generated map's music again, avoiding some tracks ("Change music", a run's earlier maps), or in another mood. */
export function repickMusic(r: GenResult, avoid: string[], musicMood: MoodId | 'auto' = r.options.musicMood): MusicPick {
  const o = r.options;
  const theme = themeById(r.resolved.theme) ?? allThemes()[0];
  return pickMusic({
    theme,
    mix: o.mixIn ? (themeById(o.mixIn) ?? null) : null,
    mode: o.mode,
    setting: r.resolved.setting,
    weather: r.level.environment.weather ?? 'none',
    sky: r.level.environment.sky,
    mood: musicMood,
    chaos: o.chaos,
    code: o.code,
    avoid,
  });
}

/** The same map with other music (or none). */
export function withMusic(r: GenResult, m: MusicPick | null): GenResult {
  return { ...r, music: m, summary: { ...r.summary, music: m ? `${m.name} (${m.mood})` : null } };
}

export { allThemes, themeById } from './catalog';
export { SETTING_IDS, SETTING_INFO, THEMES } from './themes';
export { CLASSIC_SIZES, GEN_MODES, MODE_INFO, RULES, SIZE_IDS, roominess, sizeForPlayers, versusStarts } from './rules';

/** The old check's walk-only reach failures (checkMap): the strict gate vetoes them when it proves the map (DQA-13). */
export const GEN_WALK_ONLY_REACH = /^(cannot reach the |locked-no-key: |exit-unreachable: |unreachable: )/;
