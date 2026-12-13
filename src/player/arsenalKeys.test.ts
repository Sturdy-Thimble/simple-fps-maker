// ARSENAL (owner, 2026-12-12): the weapon wheel and Dual-wield keys and buttons. New keys never take one a player bound
// (as GM-4 for Quick melee); the controller's RB opens the wheel when held and is still next weapon when tapped.
import { describe, expect, it } from 'vitest';
import { DEFAULT_BUTTONS, DEFAULT_PAD, Gamepads, normalizePadSettings, swapButton, type PadTarget } from './gamepad';
import { PAD_GAME_CONTROLS, padGameControls } from './padControls';
import { GAME_ACTIONS, actionOfKey, bindingsOf, schemeKeys } from './prefs';

describe('the weapon wheel and Dual-wield keys', () => {
  it('X holds the wheel and B is Dual-wield in both layouts, keys no other action uses', () => {
    for (const scheme of ['standard', 'alternative'] as const) {
      const keys = schemeKeys(scheme);
      expect(keys.wheel).toEqual(['KeyX']);
      expect(keys.dual).toEqual(['KeyB']);
      for (const [code, action] of [
        ['KeyX', 'wheel'],
        ['KeyB', 'dual'],
      ] as const) {
        expect(GAME_ACTIONS.filter((a) => keys[a.id].includes(code)).map((a) => a.id)).toEqual([action]);
        expect(actionOfKey(keys, code)).toBe(action);
      }
    }
  });

  it("a player's own keys win: X or B given to another action stays theirs, and the new action waits for a key", () => {
    const b = bindingsOf({ scheme: 'standard', keys: { jump: ['KeyX'], use: ['KeyB'] } });
    expect(actionOfKey(b, 'KeyX')).toBe('jump');
    expect(actionOfKey(b, 'KeyB')).toBe('use');
    expect(b.wheel).toEqual([]);
    expect(b.dual).toEqual([]);
    // Keys set before these existed (no X or B anywhere): the new keys are there.
    const old = bindingsOf({ scheme: 'standard', keys: { jump: ['KeyK'] } });
    expect(old.wheel).toEqual(['KeyX']);
    expect(old.dual).toEqual(['KeyB']);
    // The other actions keep their keys.
    expect(old.melee).toEqual(['KeyG']);
    expect(old.nextWeapon).toEqual(['KeyT']);
  });
});

/** A standard controller whose buttons and sticks the test sets. */
function stickPad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const axes = [0, 0, 0, 0];
  const pad = { id: 'Stick pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes, buttons } as unknown as Gamepad;
  const set = (i: number, on: boolean) => (buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
  return { source: () => [pad], set, axes };
}
function wheelGame() {
  const did: string[] = [];
  let open = false;
  const g: PadTarget = {
    controls: { forward: 0, strafe: 0, run: false, fire: false },
    paused: false,
    addLook: () => did.push('look'),
    jump: () => did.push('jump'),
    use: () => did.push('use'),
    reload: () => did.push('reload'),
    cycleWeapon: (d) => did.push(`cycle ${d}`),
    toggleFlashlight: () => did.push('light'),
    setAim: () => undefined,
    padLook: (dx, dy) => (dx || dy) && did.push('look'),
    openWheel: (s) => (did.push(`open ${s}`), (open = true)),
    closeWheel: (s) => (did.push(`close ${s}`), (open = false)),
    wheelStick: (x, y) => did.push(`stick ${x.toFixed(1)} ${y.toFixed(1)}`),
    get wheelOpen() {
      return open;
    },
  };
  return { g, did };
}

describe('the controller: RB is the weapon wheel', () => {
  it('RB by default; held it opens the wheel, the right stick points instead of looking, letting go closes it', () => {
    expect(DEFAULT_BUTTONS.wheel).toBe(5);
    expect(new Set(Object.values(DEFAULT_BUTTONS)).size).toBe(Object.values(DEFAULT_BUTTONS).length);
    const { source, set, axes } = stickPad();
    const pads = new Gamepads(source);
    const { g, did } = wheelGame();
    pads.poll(g, 1 / 60);
    set(5, true);
    for (let i = 0; i < 20; i++) pads.poll(g, 1 / 60);
    expect(did).toContain('open pad');
    expect(did).not.toContain('cycle 1');
    axes[2] = 1;
    pads.poll(g, 1 / 60);
    expect(did).toContain('stick 1.0 0.0');
    expect(did).not.toContain('look');
    set(5, false);
    pads.poll(g, 1 / 60);
    expect(did).toContain('close pad');
    expect(did).not.toContain('cycle 1');
  });

  it('a tap of RB is still the next weapon, as before', () => {
    const { source, set } = stickPad();
    const pads = new Gamepads(source);
    const { g, did } = wheelGame();
    pads.poll(g, 1 / 60);
    set(5, true);
    pads.poll(g, 1 / 60);
    pads.poll(g, 1 / 60);
    set(5, false);
    pads.poll(g, 1 / 60);
    expect(did).toContain('cycle 1');
    expect(did.some((d) => d.startsWith('open'))).toBe(false);
    // Y and D-pad right are next weapon as always.
    did.length = 0;
    set(3, true);
    pads.poll(g, 1 / 60);
    set(3, false);
    pads.poll(g, 1 / 60);
    set(15, true);
    pads.poll(g, 1 / 60);
    expect(did.filter((d) => d === 'cycle 1')).toHaveLength(2);
  });

  it('settings saved before the wheel keep every button; a player who put an action on RB keeps it, the wheel takes a free button', () => {
    const old = normalizePadSettings({ buttons: { fire: 7, aim: 6, jump: 0, use: 2, reload: 1, next: 3, prev: 4, light: 12, melee: 5 } });
    expect(old.buttons).toMatchObject({ fire: 7, aim: 6, jump: 0, use: 2, reload: 1, next: 3, prev: 4, light: 12, melee: 5 });
    expect(old.buttons.wheel).not.toBe(5);
    expect(new Set(Object.values(old.buttons)).size).toBe(Object.values(old.buttons).length);
    // Older still (no melee either): both new actions where they come.
    const older = normalizePadSettings({ buttons: { fire: 7, aim: 6, jump: 1, use: 2, reload: 0, next: 3, prev: 4, light: 12 } });
    expect(older.buttons).toMatchObject({ jump: 1, reload: 0, melee: 11, wheel: 5 });
    expect(normalizePadSettings(null)).toEqual(DEFAULT_PAD);
  });

  it('the controls list names it; moved, it is listed by its button', () => {
    expect(PAD_GAME_CONTROLS.some((c) => c.button === 'RB [R1]' && /weapon wheel/.test(c.does))).toBe(true);
    expect(padGameControls(DEFAULT_BUTTONS)).toBe(PAD_GAME_CONTROLS);
    const moved = padGameControls(swapButton(DEFAULT_BUTTONS, 'wheel', 15));
    expect(moved.find((c) => /weapon wheel/.test(c.does))?.button).toBe('D-pad right');
  });
});
