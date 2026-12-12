// GM (owner, 2026-12-12): the Quick melee key: G in both layouts, a key no other action uses, changeable like the others.
import { describe, expect, it } from 'vitest';
import { GAME_ACTIONS, actionOfKey, bindingsOf, schemeKeys } from './prefs';

describe('the Quick melee key', () => {
  it('is G in both layouts, and G does nothing else there', () => {
    for (const scheme of ['standard', 'alternative'] as const) {
      const keys = schemeKeys(scheme);
      expect(keys.melee).toEqual(['KeyG']);
      const users = GAME_ACTIONS.filter((a) => keys[a.id].includes('KeyG')).map((a) => a.id);
      expect(users).toEqual(['melee']);
      expect(actionOfKey(keys, 'KeyG')).toBe('melee');
    }
  });

  it("the player's own keys win: one who gave G to another action keeps it, and Quick melee waits for a key", () => {
    const b = bindingsOf({ scheme: 'standard', keys: { jump: ['KeyG'] } });
    expect(actionOfKey(b, 'KeyG')).toBe('jump');
    expect(b.melee).toEqual([]);
    // Set like any other action: theirs.
    const own = bindingsOf({ scheme: 'standard', keys: { melee: ['KeyV'] } });
    expect(actionOfKey(own, 'KeyV')).toBe('melee');
    expect(own.melee).toEqual(['KeyV']);
    // Keys set before Quick melee existed (no G anywhere): G is Quick melee.
    expect(bindingsOf({ scheme: 'standard', keys: { jump: ['KeyK'] } }).melee).toEqual(['KeyG']);
  });
});
