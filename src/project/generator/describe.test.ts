import { describe, expect, it } from 'vitest';
import { readMapDescription } from './describe';
import { SIZE_IDS } from './rules';
import { STRUCTURE_IDS } from './structure';

const hasMassive = (SIZE_IDS as readonly string[]).includes('massive');
const hasTower = (STRUCTURE_IDS as readonly string[]).includes('tower');

describe('map description reader (ENV)', () => {
  it("reads the owner's example: size, floors, building, underground lab, flooding, toxic pits, rooftop", () => {
    const r = readMapDescription(
      'Generate a massive five-floor corporate skyscraper with underground laboratories, flooded maintenance corridors, toxic waste pits, rooftop access, and interconnected office floors.',
    );
    const o = r.options;
    expect(o.size).toBe(hasMassive ? 'massive' : 'huge');
    // Five floors: a Single building of five (a skyscraper is six floors or more).
    expect(o.structure).toBe('building');
    expect(o.floors).toBe(5);
    expect(o.place).toBe('office_tower');
    expect(o.underground).toBe('basement');
    expect(o.undergroundKind).toBe('lab');
    expect(o.liquidKinds).toEqual(expect.arrayContaining(['toxic', 'water']));
    expect(o.liquids).toBe('some');
    expect(o.pits).toBe('some');
    expect(o.route).toBe('exploring');
    expect(r.understood.length).toBeGreaterThan(6);
    for (const u of r.understood) expect(u.words.length).toBeGreaterThan(0);
  });

  it('a skyscraper of more than five floors is the Skyscraper structure when the generator has it', () => {
    const r = readMapDescription('a 10-storey skyscraper with a rooftop');
    if (hasTower) {
      expect(r.options.structure).toBe('tower');
      expect(r.options.floors).toBe(10);
    } else {
      expect(r.options.structure).toBe('building');
      expect(r.options.floors).toBe(5);
      expect(r.cannot.join(' ')).toMatch(/most the generator builds/);
    }
  });

  it('modes and players', () => {
    expect(readMapDescription('a small deathmatch arena for 6 players').options).toMatchObject({ mode: 'deathmatch', players: 6, size: 'small' });
    expect(readMapDescription('4v4 team deathmatch in a factory').options).toMatchObject({ mode: 'team', players: 8, place: 'factory' });
    expect(readMapDescription('horde survival map, waves of zombies in a mall').options).toMatchObject({ mode: 'horde', theme: 'zombie', place: 'mall' });
    expect(readMapDescription('a co-op mission in a castle').options.mode).toBe('coop');
  });

  it('liquids by kind, and no', () => {
    const lava = readMapDescription('a volcanic fortress with rivers of lava');
    expect(lava.options.liquidKinds).toContain('lava');
    expect(lava.options.liquids).toBe('lots');
    const sewer = readMapDescription('a city with deep sewers full of slime');
    expect(sewer.options.underground).toBe('deep');
    expect(sewer.options.undergroundKind).toBe('sewer');
    expect(sewer.options.liquidKinds).toContain('slime');
    const dry = readMapDescription('an office building with no water and no underground');
    expect(dry.options.liquidKinds).toBeUndefined();
    expect(dry.options.underground).toBeUndefined();
  });

  it('two levels under the map are not floors, ammo drops are not pits, a bunker place adds no basement', () => {
    const r = readMapDescription('a hospital with two levels under the map and ammo drops');
    expect(r.options.floors).toBeUndefined();
    expect(r.options.pits).toBeUndefined();
    const b = readMapDescription('a military bunker');
    expect(b.options.place).toBe('command_bunker');
    expect(b.options.underground).toBeUndefined();
  });

  it('says plainly what it cannot make', () => {
    const r = readMapDescription('a tower with elevators between floors and drivable cars');
    expect(r.cannot.some((c) => /Elevators/.test(c))).toBe(true);
    expect(r.cannot.some((c) => /Vehicles/.test(c))).toBe(true);
  });

  it('an empty description changes nothing', () => {
    expect(readMapDescription('')).toEqual({ options: {}, understood: [], cannot: [] });
  });
});
