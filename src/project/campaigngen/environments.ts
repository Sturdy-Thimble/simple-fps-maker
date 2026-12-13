/**
 * ENV (owner, 2026-12-13, section 6: "A campaign should feel like a connected series of environments rather than the
 * same map repeatedly rearranged"): what each mission's map is built as, when the campaign asks for varied
 * environments (CampaignSettings.environments 'varied'; absent or 'classic': every mission exactly as before).
 *
 * From the mission's place and where it sits in the campaign (0 the first … 1 the last):
 * - buildings (an office tower, a hotel, a hospital, a factory…) become Single buildings whose floors grow over the
 *   campaign (two floors early, up to five late; a tall office tower, hotel or apartment block late in the campaign a
 *   Skyscraper when the generator has one);
 * - towns and cities become the Town or City structure;
 * - underground places (bunkers, labs, mines, catacombs, metro and car parks) get levels under the map (two late on), and
 *   some buildings mid-campaign a basement of the kind their theme suits;
 * - liquids where the place calls for them (lots in water works, swamps, docks and volcanic places), pits in mines,
 *   foundries, excavations, hellish and volcanic places, and in the boss's set piece;
 * - the last mission a size bigger (a large final environment).
 * A campaign description's environment words (readMapDescription: "flooded", "lava", "underground labs") are laid over
 * every mission. Deterministic: from the mission's code.
 */
import { hashString } from '../../music/rng';
import { readMapDescription } from '../generator/describe';
import type { GenOptions } from '../generator';
import { SIZE_IDS, type SizeId } from '../generator/rules';
import { STRUCTURE_IDS } from '../generator/structure';
import type { UndergroundKind } from '../generator/envgen';

const BUILDINGS = new Set([
  'office_tower',
  'hotel',
  'apartment_block',
  'city_hospital',
  'hospital',
  'dark_hospital',
  'school',
  'government_building',
  'asylum',
  'haunted_house',
  'research_site',
  'research_station',
  'lab',
  'military_prison',
  'prison',
  'mall',
  'monastery',
  'cathedral',
  'palace',
  'wizard_tower',
  'factory',
  'power_plant',
  'chemical_plant',
  'water_treatment',
  'foundry',
  'ai_core',
  'corrupted_base',
]);
/** Buildings that may rise into a skyscraper late in a campaign. */
const TALL = new Set(['office_tower', 'hotel', 'apartment_block', 'government_building']);
const CITIES = new Set(['downtown', 'megacity', 'collapsed_city']);
const TOWNS = new Set(['village', 'frontier_town', 'mining_town', 'ghost_town', 'suburb', 'settlement', 'harbour_town', 'walled_town', 'survivor_camp']);
/** Places that are underground by nature, and what lies under them. */
const UNDER: Readonly<Record<string, Exclude<UndergroundKind, 'auto'>>> = {
  bunker: 'bunker',
  command_bunker: 'bunker',
  shelter_vault: 'bunker',
  lab: 'lab',
  research_site: 'lab',
  research_station: 'lab',
  mine: 'mine',
  mining_outpost: 'mine',
  catacombs: 'caves',
  tomb: 'caves',
  necropolis: 'caves',
  dungeon: 'caves',
  buried_city: 'caves',
  subway_station: 'tunnels',
  parking_garage: 'parking',
  water_treatment: 'sewer',
};
/** What a building's basement is, by theme. */
const BASEMENT_BY_THEME: Readonly<Record<string, Exclude<UndergroundKind, 'auto'>>> = {
  urban: 'parking',
  zombie: 'sewer',
  horror: 'tunnels',
  military: 'bunker',
  scifi: 'lab',
  industrial: 'tunnels',
  postapoc: 'sewer',
  fantasy: 'caves',
  ancient: 'caves',
  hell: 'caves',
};
const WET = new Set(['water_treatment', 'swamp', 'naval_yard', 'river_delta', 'harbour_town', 'river_valley', 'jungle_valley']);
const VOLCANIC = new Set(['volcanic_valley', 'hell_foundry', 'demon_fortress', 'infernal_temple', 'foundry']);
const PITTED = new Set(['mine', 'foundry', 'hell_foundry', 'catacombs', 'dig_site', 'excavation', 'construction_site', 'volcanic_valley', 'refinery', 'chemical_plant', 'demon_fortress', 'infernal_temple', 'mining_outpost']);

export interface MissionPlace {
  /** The place kind id (places.ts). */
  kind: string;
  /** The theme the mission's map is made in. */
  theme: string;
}

/** The environment options of one mission (to lay over missionOptions). */
export function missionEnvironment(
  place: MissionPlace,
  step: number,
  last: boolean,
  boss: boolean,
  code: string,
  mapSize: SizeId,
  description?: string,
): Partial<GenOptions> {
  const roll = (salt: string) => (hashString(`env|${salt}|${code}`) % 1000) / 1000;
  const structures = STRUCTURE_IDS as readonly string[];
  const sizes = SIZE_IDS as readonly string[];
  const o: Partial<GenOptions> = {};

  // The last mission: a size bigger (a large final environment), within the sizes there are.
  const sizeIdx = sizes.indexOf(mapSize);
  if (last && sizeIdx >= 0 && sizeIdx < sizes.length - 1) o.size = sizes[sizeIdx + 1] as SizeId;

  // What the map is built as.
  if (BUILDINGS.has(place.kind)) {
    const floors = Math.max(2, Math.min(5, 2 + Math.round(step * 3) + (boss ? 1 : 0)));
    if (TALL.has(place.kind) && step >= 0.5 && structures.includes('tower')) {
      o.structure = 'tower' as GenOptions['structure'];
      o.floors = Math.min(10, 6 + Math.round((step - 0.5) * 8));
    } else {
      o.structure = 'building';
      o.floors = floors;
    }
  } else if (CITIES.has(place.kind)) {
    // A city is Large or bigger: on a smaller campaign it is a town (the same streets, closer together).
    const size = o.size ?? mapSize;
    o.structure = size === 'small' || size === 'medium' ? 'town' : 'city';
    o.floors = Math.max(3, Math.min(5, 3 + Math.round(step * 2)));
  } else if (TOWNS.has(place.kind)) {
    o.structure = 'town';
    o.floors = Math.max(2, Math.min(4, 2 + Math.round(step * 2)));
  }

  // Under the map.
  const under = UNDER[place.kind];
  if (under) {
    o.underground = step >= 0.6 || boss ? 'deep' : 'basement';
    o.undergroundKind = under;
  } else if (o.structure === 'building' && step >= 0.25 && step <= 0.85 && roll('basement') < 0.45) {
    o.underground = 'basement';
    o.undergroundKind = BASEMENT_BY_THEME[place.theme] ?? 'tunnels';
  }

  // Liquids and pits.
  o.liquids = WET.has(place.kind) || VOLCANIC.has(place.kind) ? 'lots' : 'some';
  if (VOLCANIC.has(place.kind)) o.liquidKinds = ['lava'];
  if (PITTED.has(place.kind) || (boss && roll('pits') < 0.6)) o.pits = 'some';

  // A campaign description's environment words, on every mission.
  if (description) {
    const d = readMapDescription(description).options;
    if (d.liquidKinds) o.liquidKinds = [...new Set([...(o.liquidKinds ?? []), ...d.liquidKinds])];
    if (d.liquids === 'lots') o.liquids = 'lots';
    if (d.pits) o.pits = d.pits;
    // Underground asked: every mission from the second quarter on has levels under it.
    if (d.underground && !o.underground && step >= 0.25) {
      o.underground = d.underground;
      if (d.undergroundKind) o.undergroundKind = d.undergroundKind;
    } else if (d.undergroundKind && o.underground) o.undergroundKind = d.undergroundKind;
  }
  // UPF: a varied campaign's floors above are whole, connected floors.
  o.upperFloors = 'full';
  return o;
}
