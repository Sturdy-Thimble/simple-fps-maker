/**
 * COMBAT (owner 2026-12-12) through the automation API: a weapon's pellets, spread, falloff, penetration and swing can
 * be changed with setGameSettings (only what is changed is kept; null puts it back as it comes, or turns falloff off),
 * nonsense is refused with its name, and sfm.weapons() tells each library weapon's category, dual wielding,
 * penetration and swing.
 */
import { describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation } from './automation';
import { createProjectFromTemplate } from '../project/templates';

const inner = () => store as unknown as { state: EditorState };
// No pictures to load here (no page).
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function open(): void {
  const p = createProjectFromTemplate('Combat', 'empty');
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
  };
}
const weapons = () => store.getState().project!.settings.weapons;

describe('sfm.setGameSettings: shots and swings', () => {
  test('pellets, spread, falloff and penetration of a gun; the swing of a melee weapon; a library weapon too', () => {
    open();
    automation.setGameSettings({ weapons: { shotgun: { pellets: 10, spread: 6, falloff: { start: 6, end: 20, min: 40 } } } } as never);
    expect(weapons().shotgun).toMatchObject({ pellets: 10, spread: 6, falloff: { start: 6, end: 20, min: 40 } });
    automation.setGameSettings({ weapons: { pistol: { penetration: { enemies: 1 } } } } as never);
    expect(weapons().pistol.penetration).toEqual({ enemies: 1, keep: 70, walls: 0 });
    automation.setGameSettings({ weapons: { knife: { melee: { style: 'sweep', arc: 90 } } } } as never);
    expect(weapons().knife.melee).toEqual({ style: 'sweep', arc: 90, targets: 3, knockback: 0, stagger: 0 });
    automation.setGameSettings({ weapons: { club: { melee: { style: 'blunt', knockback: 1.2 } } } } as never);
    expect(weapons().club?.melee).toMatchObject({ style: 'blunt', knockback: 1.2 });
    // null: as it comes again (falloff: none at all).
    automation.setGameSettings({ weapons: { shotgun: { pellets: null, falloff: null } } } as never);
    expect('pellets' in weapons().shotgun).toBe(false);
    expect(weapons().shotgun.falloff).toBeNull();
    // Untouched weapons gain nothing.
    for (const k of ['pellets', 'spread', 'falloff', 'penetration', 'melee']) expect(k in weapons().rifle, k).toBe(false);
  });

  test('nonsense is refused with its name', () => {
    open();
    expect(() => automation.setGameSettings({ weapons: { shotgun: { pellets: 'many' } } } as never)).toThrow('weapons.shotgun.pellets must be a number');
    expect(() => automation.setGameSettings({ weapons: { shotgun: { pellets: 500 } } } as never)).toThrow('from 1 to 40');
    expect(() => automation.setGameSettings({ weapons: { shotgun: { falloff: { start: 5 } } } } as never)).toThrow(
      'weapons.shotgun.falloff.end must be a number',
    );
    expect(() => automation.setGameSettings({ weapons: { sniper: { penetration: { through: 2 } } } } as never)).toThrow('has no "through"');
    expect(() => automation.setGameSettings({ weapons: { knife: { melee: { style: 'whirl' } } } } as never)).toThrow('weapons.knife.melee.style');
  });

  test('sfm.weapons() tells each weapon’s category, dual wielding, penetration and swing', () => {
    open();
    const by = (id: string) => automation.weapons().find((w) => w.id === id)!;
    expect(by('hunting_rifle').combat).toMatchObject({ category: 'sniper', dual: { allowed: false }, penetration: { enemies: 2, keep: 70, walls: 0 } });
    expect(by('compact_pistol').combat).toMatchObject({ category: 'pistol', dual: { allowed: true } });
    expect(by('arming_sword').combat).toMatchObject({ category: 'melee', melee: { style: 'sweep', arc: 100, targets: 3 } });
    expect('penetration' in by('compact_pistol').combat!).toBe(false);
  });
});
