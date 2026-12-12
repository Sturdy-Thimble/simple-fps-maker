// GM (owner, 2026-12-12): Game settings → Game mode: the rules, presets and themed loadouts are the project's own
// settings (no copy), kept through save and load, and the API and the other tabs see the same values.
import { describe, expect, it } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation } from '../api/automation';
import { createProjectFromTemplate } from './templates';
import { normalizeProject } from './normalize';
import { defaultSettings } from './defaults';
import {
  GAME_MODE_PRESETS,
  LOADOUTS,
  goreOn,
  loadoutOf,
  meleeFor,
  paintballOn,
  presetOf,
  quickMeleeOn,
  reloadingOn,
  resolveLoadout,
  withLoadout,
  withPreset,
  withRule,
} from './gameMode';
import { isMelee, isWeapon, normalizeRules, startWeapons, weaponSettingsOf, WEAPON_AMMO } from './rules';
import type { GameSettings, WeaponId } from './types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
function open(): void {
  const p = createProjectFromTemplate('Game mode', 'empty');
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
const settings = () => store.getState().project!.settings;
const reload = () => normalizeProject(JSON.parse(JSON.stringify(store.getState().project))).project!.settings;

describe('Game mode rules', () => {
  it('a project without them plays exactly as before: gore on, no paintball for all, reloading on, quick melee on', () => {
    const s = defaultSettings('', 'x');
    expect([goreOn(s), paintballOn(s), reloadingOn(s), quickMeleeOn(s)]).toEqual([true, false, true, true]);
    for (const k of ['gore', 'paintball', 'reloading', 'quickMelee']) expect(k in s).toBe(false);
  });

  it('each rule is kept through save and reload, stored only when it differs from before; junk is dropped', () => {
    open();
    store.updateGameSettings('t', (s) => withRule(withRule(withRule(withRule(s, 'gore', false), 'paintball', true), 'reloading', false), 'quickMelee', false));
    const back = reload();
    expect(back.gore).toBe(false);
    expect(back.paintball).toBe(true);
    expect(back.reloading).toBe(false);
    expect(back.quickMelee).toBe(false);
    // Turned back to as before: nothing stored.
    store.updateGameSettings('t', (s) => withRule(withRule(withRule(withRule(s, 'gore', true), 'paintball', false), 'reloading', true), 'quickMelee', true));
    for (const k of ['gore', 'paintball', 'reloading', 'quickMelee']) expect(k in settings()).toBe(false);
    for (const k of ['gore', 'paintball', 'reloading', 'quickMelee']) expect(k in reload()).toBe(false);
    // A file with nonsense in them reads as before.
    const raw = JSON.parse(JSON.stringify(store.getState().project));
    raw.settings = { ...raw.settings, gore: 'no', paintball: 1, reloading: 'off', quickMelee: null };
    const junk = normalizeProject(raw).project!.settings;
    expect([goreOn(junk), paintballOn(junk), reloadingOn(junk), quickMeleeOn(junk)]).toEqual([true, false, true, true]);
  });

  it('the quick melee weapon is kept through save and reopen; a bad one is dropped', () => {
    expect(normalizeRules({ player: { meleeWeapon: 'arming_sword' } }).player.meleeWeapon).toBe('arming_sword');
    expect('meleeWeapon' in normalizeRules({}).player).toBe(false);
    expect('meleeWeapon' in normalizeRules({ player: { meleeWeapon: 7 } }).player).toBe(false);
    expect('meleeWeapon' in normalizeRules({ player: { meleeWeapon: 'Not An Id!' } }).player).toBe(false);
  });

  it('the API and the Game mode controls change the same settings, both ways', () => {
    open();
    expect(automation.gameSettings()).toMatchObject({ gore: true, paintball: false, reloading: true, quickMelee: true });
    automation.setGameSettings({ gore: false, reloading: false });
    // What Game mode reads is what the API wrote.
    expect(goreOn(settings())).toBe(false);
    expect(reloadingOn(settings())).toBe(false);
    // And what Game mode writes, the API reads.
    store.updateGameSettings('t', (s) => withRule(s, 'paintball', true));
    expect(automation.gameSettings()).toMatchObject({ gore: false, paintball: true, reloading: false, quickMelee: true });
    automation.setGameSettings({ gore: true, paintball: false, reloading: true });
    for (const k of ['gore', 'paintball', 'reloading']) expect(k in settings()).toBe(false);
    expect(() => automation.setGameSettings({ reloading: 'no' as unknown as boolean })).toThrow('setGameSettings: reloading must be true or false');
    automation.setGameSettings({ player: { meleeWeapon: 'arming_sword' as WeaponId } });
    expect(settings().player.meleeWeapon).toBe('arming_sword');
    expect(() => automation.setGameSettings({ player: { meleeWeapon: 'pistol' } })).toThrow(/close-up weapon/);
    automation.setGameSettings({ player: { meleeWeapon: null as unknown as WeaponId } });
    expect('meleeWeapon' in settings().player).toBe(false);
  });
});

describe('Game mode presets', () => {
  it('Standard is what a new game is; each preset sets real rules, matches itself, and leaves the rest alone', () => {
    const base = defaultSettings('', 'x');
    for (const p of GAME_MODE_PRESETS) {
      const s = withPreset(base, p.id);
      expect(presetOf(s), p.id).toBe(p.id);
      // Nothing but the rules changes: weapons, enemies, the player's numbers stay.
      expect(s.weapons).toBe(base.weapons);
      expect(s.enemies).toBe(base.enemies);
      expect(s.player).toBe(base.player);
    }
    const classic = withPreset(base, 'classic');
    expect(reloadingOn(classic)).toBe(false);
    expect(classic.aim.mode).toBe('off');
    expect(classic.viewKick).toBe(false);
    const paint = withPreset(base, 'paintball');
    expect(paintballOn(paint)).toBe(true);
    expect(goreOn(paint)).toBe(false);
    const survival = withPreset(base, 'survival');
    expect(survival.difficulty.default).toBe('hard');
    expect(survival.stuckHelp).toBe(false);
    // Back to Standard from Classic: reloading, aiming and recoil come back.
    const std = withPreset(classic, 'standard');
    expect([reloadingOn(std), std.aim.mode !== 'off', std.viewKick !== false]).toEqual([true, true, true]);
    // A rule changed after a preset makes it Custom; the rule stays as set.
    expect(presetOf(withRule(classic, 'gore', false))).toBe('custom');
  });

  it('no two presets are the same', () => {
    const base = defaultSettings('', 'x');
    const seen = new Set(GAME_MODE_PRESETS.map((p) => JSON.stringify(withPreset(base, p.id))));
    expect(seen.size).toBe(GAME_MODE_PRESETS.length);
  });
});

describe('themed starting loadouts', () => {
  it('every loadout is a real gun or bow with ammunition and a real close-up weapon (no knife renamed)', () => {
    for (const l of LOADOUTS) {
      expect(isWeapon(l.ranged), l.id).toBe(true);
      expect(isMelee(l.ranged), l.id).toBe(false);
      expect(WEAPON_AMMO[l.ranged], l.id).toBeTruthy();
      expect(isWeapon(l.melee), l.id).toBe(true);
      expect(isMelee(l.melee), l.id).toBe(true);
      expect(resolveLoadout(l)).toEqual(l);
    }
    const byId = Object.fromEntries(LOADOUTS.map((l) => [l.id, [l.ranged, l.melee]]));
    expect(byId.medieval).toEqual(['shortbow', 'arming_sword']);
    expect(byId.prehistoric).toEqual(['crudebow', 'spear']);
    expect(byId.scifi).toEqual(['energy_pistol', 'energy_sword']);
    expect(byId.western).toEqual(['antique_revolver', 'bowie_knife']);
  });

  it('a loadout ticks its two weapons only, puts the gun in hand and the blade on Quick Melee; Automatic clears both', () => {
    const base = defaultSettings('', 'x');
    const s = withLoadout(base, 'medieval');
    expect(startWeapons(s).sort()).toEqual(['arming_sword', 'shortbow']);
    expect(s.player.startWeapon).toBe('shortbow');
    expect(s.player.meleeWeapon).toBe('arming_sword');
    expect(loadoutOf(s)).toBe('medieval');
    expect(weaponSettingsOf(s, 'pistol').start).toBe(false);
    // The creator's own change afterwards is theirs: the loadout shows as their own choice.
    expect(loadoutOf({ ...s, player: { ...s.player, startWeapon: 'shotgun' } })).toBe('custom');
    const auto = withLoadout(s, 'auto');
    expect('startWeapon' in auto.player || 'meleeWeapon' in auto.player).toBe(false);
    expect(loadoutOf(auto)).toBe('auto');
    expect(loadoutOf(base)).toBe('auto');
  });

  it('a weapon the game does not have falls back: the pistol for the gun, the knife for the blade', () => {
    expect(resolveLoadout({ id: 'x', name: 'x', ranged: 'no_gun' as WeaponId, melee: 'no_blade' as WeaponId })).toMatchObject({
      ranged: 'pistol',
      melee: 'knife',
    });
    // A gun given as the blade, or a blade as the gun, is refused the same way.
    expect(resolveLoadout({ id: 'x', name: 'x', ranged: 'knife', melee: 'pistol' })).toMatchObject({ ranged: 'pistol', melee: 'knife' });
  });

  it('Quick Melee swings the chosen blade when carried, else the best one carried, else the knife', () => {
    expect(meleeFor(['knife', 'pistol', 'arming_sword'] as WeaponId[], 'arming_sword' as WeaponId)).toBe('arming_sword');
    expect(meleeFor(['knife', 'pistol', 'spear'] as WeaponId[])).toBe('spear');
    expect(meleeFor(['knife', 'pistol'] as WeaponId[])).toBe('knife');
    expect(meleeFor(['pistol'] as WeaponId[])).toBeNull();
    // The choice not carried: the best one carried.
    expect(meleeFor(['knife', 'pistol'] as WeaponId[], 'arming_sword' as WeaponId)).toBe('knife');
  });

  it('the settings type has the new fields as optional (older projects need none)', () => {
    const s: GameSettings = defaultSettings('', 'x');
    expect(s.player.meleeWeapon).toBeUndefined();
  });
});
