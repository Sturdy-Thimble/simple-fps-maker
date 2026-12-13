/**
 * BD (owner, 2026-12-12: "these buildings and other rooms have doors you can open and explore"): the door a room of a
 * generated building gets, by what the room is. A hotel room a hotel door, a flat a flat's door, a washroom a restroom
 * door, an office an office door, a ward a hospital door; a lab, a server room or a plant room a metal door (the theme's
 * own when its plain door is metal: a sci-fi station's, a factory's). A worn-out theme (a ruin, an abandoned hospital)
 * keeps its own battered door everywhere. Anything else: the theme's plain door, as before.
 */

/** Room styles with a door of their own. */
const OWN_DOOR: Readonly<Record<string, string>> = {
  guest_room: 'door_hotel',
  suite: 'door_hotel',
  hotel_room: 'door_hotel',
  housekeeping: 'door_office',
  hotel_bar: 'door_wood',
  restaurant: 'door_wood',
  library: 'door_wood',
  apartment: 'door_apartment',
  bathroom: 'door_bathroom',
  locker_room: 'door_bathroom',
  office: 'door_office',
  security: 'door_office',
  police: 'door_office',
  cafeteria: 'door_office',
  classroom: 'door_classroom',
  ward: 'door_hospital',
  clinic: 'door_hospital',
  operating: 'door_hospital',
  morgue: 'door_hospital',
};

/** Room styles behind a metal door. */
const METAL_ROOMS = new Set([
  'lab',
  'server',
  'reactor',
  'quarantine',
  'corrupted_lab',
  'command',
  'control',
  'generator',
  'engine',
  'factory',
  'maintenance',
  'storage',
  'racked_store',
  'warehouse',
  'armory',
  'bunker',
]);

/** Plain doors that are metal already (kept for a metal room). */
const METAL_DOORS = new Set(['door_metal', 'door_scifi', 'door_industrial', 'door_security', 'door_pressure', 'door_reinforced', 'door_keypad']);

/** Battered plain doors: the theme's mood, kept on every room. */
const WORN_DOORS = new Set(['door_hospital_old', 'door_broken', 'door_barricaded', 'door_cell']);

/** The door texture for a room of style `style`, given the theme's plain door. */
export function roomDoorTexture(style: string | undefined, themePlain: string): string {
  if (WORN_DOORS.has(themePlain) || !style) return themePlain;
  const own = OWN_DOOR[style];
  if (own) return own;
  if (METAL_ROOMS.has(style)) return METAL_DOORS.has(themePlain) ? themePlain : 'door_metal';
  return themePlain;
}
