// SV (owner, 2026-12-12, part 16): Game settings → Game mode → Saving: checkpoints and saves (as every game played
// before), checkpoints only, or saves only. Stored only when it is not both; older projects load as both.
import { describe, expect, it } from 'vitest';
import { createProject, defaultSettings } from './defaults';
import { SAVING_RULES, savingOf, withSaving } from './gameMode';
import { normalizeProject } from './normalize';

describe('the Saving rule', () => {
  it('is both when missing (every older project), and is stored only when it is not', () => {
    const s = defaultSettings('', 'x');
    expect(s.saving).toBeUndefined();
    expect(savingOf(s)).toBe('both');
    expect(withSaving(s, 'checkpoints').saving).toBe('checkpoints');
    expect(savingOf(withSaving(s, 'saves'))).toBe('saves');
    expect('saving' in withSaving(withSaving(s, 'saves'), 'both')).toBe(false);
    expect(savingOf({ saving: 'nonsense' as never })).toBe('both');
    expect(SAVING_RULES.map((r) => r.value)).toEqual(['both', 'checkpoints', 'saves']);
  });

  it('survives saving and opening the project; anything else loads as both', () => {
    const p = createProject('Saving rule');
    for (const rule of ['checkpoints', 'saves'] as const) {
      const out = normalizeProject(JSON.parse(JSON.stringify({ ...p, settings: { ...p.settings, saving: rule } }))).project;
      expect(out.settings.saving).toBe(rule);
    }
    const odd = normalizeProject(JSON.parse(JSON.stringify({ ...p, settings: { ...p.settings, saving: 'sometimes' } }))).project;
    expect(odd.settings.saving).toBeUndefined();
    expect(normalizeProject(JSON.parse(JSON.stringify(p))).project.settings.saving).toBeUndefined();
  });
});
