/**
 * ENV (owner, 2026-12-13, sections 7 and 10: "The generator must understand detailed user descriptions"): the Generate
 * window's "Describe the map" box. A rule-based reader that runs in the page (no AI, no network, like the campaign
 * reader in request/interpret.ts, whose genre words and number words it reuses): it finds the size, the mode, the
 * players, the theme, the place, the structure and its floors, levels under the map, liquids, pits and a few style
 * words, and turns them into generator options. Each choice keeps the words it came from; things the generator cannot
 * make are said plainly rather than ignored.
 *
 * "Generate a massive five-floor corporate skyscraper with underground laboratories, flooded maintenance corridors,
 * toxic waste pits, rooftop access, and interconnected office floors."
 */
import { GENRE_WORDS, NUMBER_WORDS } from '../request/words';
import type { GenOptions } from './index';
import { placeKindById } from './places';
import { SIZE_IDS } from './rules';
import { STRUCTURE_IDS } from './structure';
import type { LiquidKind, UndergroundKind } from './envgen';

export interface Understood {
  /** The words it came from, as written. */
  words: string;
  /** What it set, in plain words ("Size: Huge"). */
  meaning: string;
}
export interface MapReading {
  /** Options to lay over the window's current ones (only what the description named). */
  options: Partial<GenOptions>;
  understood: Understood[];
  /** Asked for but not something the generator makes, in plain words. */
  cannot: string[];
}

type Hit = { re: RegExp; set: (m: RegExpMatchArray) => void };

/** A number written as digits or a word ("5", "five", "twelve"). */
function numberOf(s: string): number | null {
  const t = s.toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  return NUMBER_WORDS[t] ?? null;
}
const NUM = '(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen)';

/** "no lava", "without water", "not underground": the words just before a match say no. */
function negated(text: string, at: number): boolean {
  const before = text.slice(Math.max(0, at - 24), at).toLowerCase();
  return /\b(no|without|not|never|avoid|minus|zero)\s+(?:any\s+|more\s+)?(?:\w+\s+)?$/.test(before);
}

/** Place words → a place kind id per theme (the first suits a description that names no theme). */
const PLACE_WORDS: [RegExp, string[]][] = [
  [/\b(skyscraper|high-?rise|office tower|office block|corporate (?:tower|headquarters|hq|building|offices?)|offices?)\b/i, ['office_tower']],
  [/\bhotel\b/i, ['hotel']],
  [/\b(apartments?|flats|tower block|apartment block)\b/i, ['apartment_block']],
  [/\bhospital\b/i, ['city_hospital', 'hospital', 'dark_hospital']],
  [/\b(mall|shopping (?:centre|center|mall))\b/i, ['mall']],
  [/\b(prison|jail|penitentiary)\b/i, ['military_prison', 'prison']],
  [/\bschool\b/i, ['school']],
  [/\b(parking garage|car park|parking structure)\b/i, ['parking_garage']],
  [/\b(subway|metro|underground station)\b/i, ['subway_station']],
  [/\b(government building|city hall|ministry)\b/i, ['government_building']],
  [/\bconstruction site\b/i, ['construction_site']],
  [/\bdowntown\b/i, ['downtown']],
  [/\bairport\b/i, ['airport']],
  [/\b(bunker)\b/i, ['command_bunker', 'bunker']],
  [/\b(research (?:facility|site|lab|labs|laboratory|station|complex)|laborator(?:y|ies)|labs?)\b/i, ['research_site', 'lab', 'research_station', 'research_colony', 'research_park']],
  [/\b(military base|army base|barracks|forward base|armou?ry)\b/i, ['forward_base']],
  [/\b(weapons depot|munitions depot)\b/i, ['weapons_depot']],
  [/\b(shipyard|naval yard|docks?)\b/i, ['naval_yard']],
  [/\b(space station)\b/i, ['space_station']],
  [/\b(starship|spaceship)\b/i, ['starship']],
  [/\bcastle\b/i, ['castle']],
  [/\bdungeon\b/i, ['dungeon']],
  [/\bcathedral\b/i, ['cathedral']],
  [/\btemple\b/i, ['temple_complex', 'infernal_temple']],
  [/\btomb\b/i, ['tomb']],
  [/\bpalace\b/i, ['palace']],
  [/\bfactory\b/i, ['factory']],
  [/\brefinery\b/i, ['refinery']],
  [/\b(power plant|power station|reactor)\b/i, ['power_plant']],
  [/\b(mine|mining facility|mines)\b/i, ['mine', 'mining_outpost', 'mining_town']],
  [/\bfoundry\b/i, ['foundry', 'hell_foundry']],
  [/\b(warehouses?|warehouse district)\b/i, ['warehouse_district']],
  [/\b(chemical plant|chemical works)\b/i, ['chemical_plant']],
  [/\b(water treatment|treatment works|pumping station)\b/i, ['water_treatment']],
  [/\basylum\b/i, ['asylum']],
  [/\b(haunted house|mansion)\b/i, ['haunted_house']],
  [/\b(vault|fallout shelter)\b/i, ['shelter_vault']],
  [/\bswamp\b/i, ['swamp']],
  [/\b(volcano|volcanic)\b/i, ['volcanic_valley']],
  [/\bcatacombs?\b/i, ['catacombs']],
];

/** Underground words → the kind of level under the map. */
const UNDER_WORDS: [RegExp, UndergroundKind][] = [
  [/\bsewers?\b/i, 'sewer'],
  [/\b(underground|subterranean|below-?ground) (?:lab|labs|laborator(?:y|ies)|research)/i, 'lab'],
  [/\b(underground|subterranean) (?:bunker|shelter)/i, 'bunker'],
  [/\b(underground (?:parking|car park|garage)|parking (?:garage|structure|level)s? (?:under|below)|basement (?:parking|car park))/i, 'parking'],
  [/\b(mine shafts?|mine workings|underground mine)\b/i, 'mine'],
  [/\b(caves?|caverns?|cave system)\b/i, 'caves'],
  [/\b(maintenance (?:tunnels?|corridors?|network)|service tunnels?|utility tunnels?|tunnel network|tunnels)\b/i, 'tunnels'],
];

/** Liquid words. */
const LIQUID_WORDS: [RegExp, LiquidKind][] = [
  [/\b(toxic(?: waste| sludge| water)?|radioactive|nuclear waste|biohazard)\b/i, 'toxic'],
  [/\b(lava|magma|molten)\b/i, 'lava'],
  [/\b(acid|acidic|chemical spills?|chemicals)\b/i, 'acid'],
  [/\b(slime|sludge|ooze)\b/i, 'slime'],
  [/\b(deep water|swim(?:ming)?|reservoirs?|flooded pits?|underwater|lakes?)\b/i, 'deep'],
  [/\b(water|flooded|flooding|floods?|pools?|puddles|wet|drainage|rivers?|canals?|shallow)\b/i, 'water'],
];

const SIZE_WORDS: [RegExp, string][] = [
  [/\b(massive|colossal|gigantic|sprawling|enormous|gargantuan|immense)\b/i, 'massive'],
  [/\b(huge|very large|giant|vast)\b/i, 'huge'],
  [/\b(large|big)\b/i, 'large'],
  [/\b(medium|mid-?sized|average-sized)\b/i, 'medium'],
  [/\b(small|tiny|compact|little|short)\b/i, 'small'],
];
const SIZE_NAMES: Record<string, string> = { small: 'Small', medium: 'Medium', large: 'Large', huge: 'Huge', massive: 'Massive' };

export function readMapDescription(text: string): MapReading {
  const t = String(text ?? '').slice(0, 4000);
  const o: Partial<GenOptions> = {};
  const understood: Understood[] = [];
  const cannot: string[] = [];
  const said = (m: RegExpMatchArray | null, meaning: string) => {
    if (m) understood.push({ words: m[0].trim(), meaning });
  };
  const find = (re: RegExp): RegExpMatchArray | null => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of t.matchAll(g)) if (!negated(t, m.index ?? 0)) return m;
    return null;
  };
  const findNo = (re: RegExp): RegExpMatchArray | null => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of t.matchAll(g)) if (negated(t, m.index ?? 0)) return m;
    return null;
  };
  const sizes = SIZE_IDS as readonly string[];
  const structures = STRUCTURE_IDS as readonly string[];

  // Mode and players.
  const modeHits: Hit[] = [
    { re: /\b(team deathmatch|tdm|team (?:battle|match|game)|red (?:vs\.?|versus|against) blue|\d+\s*v(?:s\.?)?\s*\d+)\b/i, set: (m) => ((o.mode = 'team'), said(m, 'Mode: Team')) },
    { re: /\b(deathmatch|free[- ]for[- ]all|ffa|arena shooter)\b/i, set: (m) => ((o.mode = 'deathmatch'), said(m, 'Mode: Deathmatch')) },
    { re: /\b(horde|survival (?:mode|arena|map|match)|waves? of (?:enemies|monsters|zombies|demons)|wave-based|last stand)\b/i, set: (m) => ((o.mode = 'horde'), said(m, 'Mode: Horde')) },
    { re: /\b(co-?op|cooperative|for (?:a )?team of players)\b/i, set: (m) => ((o.mode = 'coop'), said(m, 'Mode: Co-op')) },
    { re: /\b(campaign|single[- ]player|mission)\b/i, set: (m) => ((o.mode = 'campaign'), said(m, 'Mode: Campaign')) },
  ];
  for (const h of modeHits) {
    const m = find(h.re);
    if (m) {
      h.set(m);
      break;
    }
  }
  const vs = find(/\b(\d+)\s*v(?:s\.?)?\s*(\d+)\b/i);
  const pl = find(new RegExp(`\\b(?:for\\s+)?${NUM}[- ]?(?:players?|people|friends)\\b`, 'i'));
  const players = vs ? Number(vs[1]) + Number(vs[2]) : pl ? numberOf(pl[1]) : null;
  if (players && players >= 2) {
    o.players = Math.min(16, players);
    said(vs ?? pl, `Players: ${o.players}`);
  }

  // Size.
  for (const [re, id] of SIZE_WORDS) {
    const m = find(re);
    if (!m) continue;
    const size = sizes.includes(id) ? id : id === 'massive' ? 'huge' : null;
    if (!size) continue;
    o.size = size as GenOptions['size'];
    said(m, `Size: ${SIZE_NAMES[size]}`);
    break;
  }

  // Theme (the campaign reader's genre words: the theme ids).
  let best: [string, number, string] | null = null;
  for (const [theme, words] of Object.entries(GENRE_WORDS)) {
    let score = 0;
    let first = '';
    for (const [w, weight] of words) {
      const m = find(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
      if (m) {
        score += weight;
        first ||= m[0];
      }
    }
    if (score > 0 && (!best || score > best[1])) best = [theme, score, first];
  }
  if (best) {
    o.theme = best[0];
    understood.push({ words: best[2], meaning: `Theme: ${best[0]}` });
  }

  // Place (by the theme when one was found).
  for (const [re, ids] of PLACE_WORDS) {
    const m = find(re);
    if (!m) continue;
    const kinds = ids.map((id) => placeKindById(id)).filter((k): k is NonNullable<typeof k> => !!k);
    const kind = (o.theme && kinds.find((k) => k.theme === o.theme)) || kinds[0];
    if (!kind) continue;
    o.place = kind.id;
    o.theme ??= kind.theme;
    said(m, `Place: ${kind.name}`);
    break;
  }

  // Structure and floors.
  const floorsM = find(new RegExp(`\\b${NUM}[- ](?:floors?|stor(?:ey|y|eys|ies))(?:[- ](?:tall|high))?\\b`, 'i'));
  const floors = floorsM ? numberOf(floorsM[1]) : null;
  const tower = find(/\b(skyscraper|high-?rise|tower block|office tower|tall tower)\b/i);
  const city = find(/\b(city|downtown|urban streets|city blocks?|metropolis)\b/i);
  const town = find(/\b(town|village|streets and (?:yards|alleys)|several buildings|multiple buildings|multi-building|compound of buildings)\b/i);
  const single = find(/\b(building|complex|facility|tower|block|mansion|headquarters|hq)\b/i);
  if (tower && structures.includes('tower') && (floors === null || floors >= 6)) {
    o.structure = 'tower' as GenOptions['structure'];
    said(tower, 'Structure: Skyscraper');
  } else if (city && (o.mode ?? 'campaign') !== 'deathmatch') {
    o.structure = 'city';
    said(city, 'Structure: City');
  } else if (town) {
    o.structure = 'town';
    said(town, 'Structure: Town');
  } else if (tower || single || (floors && floors >= 2)) {
    o.structure = 'building';
    said(tower ?? single ?? floorsM, 'Structure: Single building');
  }
  if (floors && o.structure) {
    const max = (o.structure as string) === 'tower' ? 12 : 5;
    const min = o.structure === 'building' ? 1 : (o.structure as string) === 'tower' ? 6 : 2;
    if (floors > max && o.structure === 'building' && structures.includes('tower')) {
      o.structure = 'tower' as GenOptions['structure'];
      understood.push({ words: floorsM![0], meaning: 'Structure: Skyscraper (more than 5 floors)' });
    }
    const cap = (o.structure as string) === 'tower' ? 12 : 5;
    o.floors = Math.max(min, Math.min(cap, floors));
    said(floorsM, `Floors: ${o.floors}`);
    if (floors > cap) cannot.push(`${floors} floors: the most the generator builds is ${cap}, so it makes ${cap}.`);
  } else if (o.structure === 'building' && tower) o.floors = 5;
  if (o.structure && o.mode && o.mode !== 'campaign' && o.mode !== 'coop') {
    cannot.push('Buildings with floors above are made on campaign and co-op maps; this mode gets an arena of the place.');
  }
  const roof = find(/\b(rooftops?|roof access|on the roof|roof deck|helipad)\b/i);
  if (roof) {
    if (!o.structure) {
      o.structure = structures.includes('tower') ? ('tower' as GenOptions['structure']) : 'building';
      o.floors ??= (o.structure as string) === 'tower' ? 6 : 3;
    }
    said(roof, 'Rooftop: the top floor opens onto the roof');
  }

  // Levels under the map.
  const deepUnder = find(/\b(deep underground|deep (?:sewers?|tunnels?|basements?|mines?|bunkers?|labs?|laborator(?:y|ies))|deeper (?:level|facility|complex|levels)|sub-?basements?|several levels (?:under|below)|multi-level underground|two (?:basement|underground) levels)\b/i);
  const under = find(/\b(underground|basements?|below ground|beneath (?:it|the building|the city|the tower)|under the (?:building|city|tower|map)|subterranean|sewers?|tunnel networks?|maintenance tunnels?|service tunnels?)\b/i);
  let kind: UndergroundKind | null = null;
  let kindWords: RegExpMatchArray | null = null;
  for (const [re, k] of UNDER_WORDS) {
    const m = find(re);
    if (m) {
      kind = k;
      kindWords = m;
      break;
    }
  }
  if (findNo(/\b(underground|basements?|sewers?|tunnels?)\b/i) && !under) {
    // "no underground": nothing under the map (the default).
  } else if (deepUnder || under) {
    o.underground = deepUnder ? 'deep' : 'basement';
    said(deepUnder ?? under ?? kindWords, o.underground === 'deep' ? 'Underground: two levels under the map' : 'Underground: a level under the map');
    if (kind) {
      o.undergroundKind = kind;
      said(kindWords, `Under the map: ${kind}`);
    }
    // An underground mine, sewer or cave map with no building: the whole map may be underground instead.
    if (!o.structure && (kind === 'caves' || kind === 'mine') && find(/\b(cave system|entirely underground|underground map)\b/i)) {
      o.setting = 'caves';
      delete o.underground;
      delete o.undergroundKind;
      understood.push({ words: 'underground map', meaning: 'Setting: Caves (the whole map underground)' });
    }
  }

  // Liquids.
  const kinds: LiquidKind[] = [];
  for (const [re, k] of LIQUID_WORDS) {
    const m = find(re);
    if (m && !kinds.includes(k)) {
      kinds.push(k);
      said(m, `Liquid: ${k === 'deep' ? 'deep water' : k === 'toxic' ? 'toxic waste' : k}`);
    }
  }
  if (kinds.length) {
    o.liquidKinds = kinds;
    o.liquids = find(/\b(lots of|full of|heavily|everywhere|completely flooded|mostly flooded|rivers? of|seas? of|lakes? of)\b/i) ? 'lots' : 'some';
  }
  const dry = findNo(/\b(water|liquids?|lava|acid|slime|hazards?)\b/i);
  if (dry && !kinds.length) o.liquids = undefined;

  // Pits.
  const pits = find(/\b(pits?|chasms?|open shafts?|shafts?|trenches?|collapsed floors?|holes in the floor|sinkholes?|crevasses?)\b/i);
  if (pits) {
    o.pits = find(/\b(many|lots of|full of) (?:pits|chasms|shafts|holes|trenches)\b/i) ? 'lots' : 'some';
    said(pits, 'Pits: pits and shafts with ways across and out');
  }

  // Layout and style words.
  const maze = find(/\b(maze|labyrinth(?:ine)?|twisty|winding corridors)\b/i);
  if (maze) {
    o.maze = true;
    said(maze, 'Maze: more corridors and turns');
  }
  const complex = find(/\b(complex|intricate|interconnected|sprawling|non-?linear|lots of routes|multiple routes)\b/i);
  const simple = find(/\b(simple|straightforward|linear|easy to navigate)\b/i);
  if (complex) {
    o.complexity = 4;
    o.route = 'exploring';
    said(complex, 'Complexity: Complex, with more ways round');
  } else if (simple) {
    o.complexity = 2;
    o.route = 'straightforward';
    said(simple, 'Complexity: Standard, one clear way');
  }
  const epic = find(/\b(epic|set-?piece|grand)\b/i);
  if (epic) {
    o.complexity = 5;
    said(epic, 'Complexity: Epic');
  }
  const secrets = find(/\b(secrets?|hidden (?:areas?|rooms?)|exploration|optional (?:areas?|routes?))\b/i);
  if (secrets) {
    o.route = o.route === 'straightforward' ? 'exploring' : (o.route ?? 'exploring');
    said(secrets, 'Layout: Exploring (side rooms and secrets)');
  }
  const boss = find(/\b(boss|final (?:fight|battle|showdown))\b/i);
  if (boss) {
    o.boss = true;
    said(boss, 'Boss: a boss fight before the exit');
  }
  for (const [re, d] of [
    [/\b(easy|casual|relaxed)\b/i, 'easy'],
    [/\b(hard|difficult|tough|challenging)\b/i, 'hard'],
    [/\b(insane|nightmare|brutal|punishing)\b/i, 'insane'],
  ] as [RegExp, GenOptions['difficulty']][]) {
    const m = find(re);
    if (m) {
      o.difficulty = d;
      said(m, `Difficulty: ${d}`);
      break;
    }
  }
  for (const [re, mood] of [
    [/\b(pitch[- ]black|very dark|darkness|dark)\b/i, 'dark'],
    [/\b(night|at night|midnight)\b/i, 'night'],
    [/\b(dusk|sunset|twilight)\b/i, 'dusk'],
    [/\b(daylight|daytime|sunny|bright)\b/i, 'day'],
  ] as [RegExp, GenOptions['mood']][]) {
    const m = find(re);
    if (m) {
      o.mood = mood;
      said(m, `Light: ${mood}`);
      break;
    }
  }
  const outdoor = find(/\b(outdoors?|open air|wilderness|forest|countryside)\b/i);
  if (outdoor && !o.structure && !o.place) {
    o.setting = 'wilderness';
    said(outdoor, 'Setting: Wilderness');
  }
  const caves = find(/\b(cave system|caverns|entirely underground)\b/i);
  if (caves && !o.structure && !o.setting) {
    o.setting = 'caves';
    said(caves, 'Setting: Caves');
  }

  // Things the generator does not make.
  const elevator = find(/\b(elevators?|lifts? between floors|elevator shafts?)\b/i);
  if (elevator) cannot.push('Elevators between floors: floors are joined by stairs (and the odd lift inside a floor).');
  const vehicles = find(/\b(vehicles?|drivable|driv(?:e|ing) (?:a |the )?(?:cars?|trucks?|tanks?)|fly(?:ing)? (?:a |the )?helicopters?)\b/i);
  if (vehicles) cannot.push('Vehicles to drive or fly: the generator places them only as scenery, if the theme has them.');
  const open = find(/\b(open[- ]world|seamless world)\b/i);
  if (open) cannot.push('An open world: maps are separate levels (a campaign joins them in order).');

  return { options: o, understood, cannot };
}
