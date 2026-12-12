// SAVE (owner, 2026-12-12): "When a user changes the game or project name and saves it, the saved file can continue
// using the default name 'My Game'". The game's title and the project's name (Save, Open, Backup) stay together.
import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';

vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
import { EditorStore, type EditorState } from './store';
import { DEFAULT_PROJECT_NAME, nameFollowsTitle, titleNameFor, withGameTitle } from '../project/naming';
import { packageFileName } from '../project/package';
import { generatePack } from '../project/pack/generate';
import { DEFAULT_PACK_OPTIONS } from '../project/pack/save';
import { createProjectFromTemplate } from '../project/templates';
import type { Project } from '../project/types';

function open(p: Project): EditorStore {
  const s = new EditorStore();
  const inner = s as unknown as { state: EditorState };
  inner.state = { ...inner.state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id };
  return s;
}
const named = (name: string, title: string): Project => {
  const p = createProjectFromTemplate(name, 'empty');
  return { ...p, name, settings: { ...p.settings, title } };
};

describe('SAVE: the game title and the project name', () => {
  test('a new project starts with the two the same', () => {
    const p = createProjectFromTemplate(DEFAULT_PROJECT_NAME, 'empty');
    expect(p.settings.title).toBe(p.name);
    expect(nameFollowsTitle(p)).toBe(true);
  });

  test('changing the game title renames the project while they are together (or it is still "My Game")', () => {
    expect(withGameTitle(named('My Game', 'My Game'), 'Projectile Fest')).toMatchObject({ name: 'Projectile Fest', settings: { title: 'Projectile Fest' } });
    expect(withGameTitle(named('Raid', 'Raid'), 'Raid II')).toMatchObject({ name: 'Raid II', settings: { title: 'Raid II' } });
    expect(withGameTitle(named('My Game', 'Old title'), 'New title')).toMatchObject({ name: 'New title' });
    // Named apart on purpose: only the title changes.
    expect(withGameTitle(named('Demo build', 'Projectile Fest'), 'Projectile Fest: Demo')).toMatchObject({
      name: 'Demo build',
      settings: { title: 'Projectile Fest: Demo' },
    });
    // An empty title never empties the name.
    expect(withGameTitle(named('Raid', 'Raid'), '')).toMatchObject({ name: 'Raid', settings: { title: '' } });
  });

  test('the store: the Game title box renames the project, and the backup file is named after it', () => {
    const s = open(createProjectFromTemplate('My Game', 'empty'));
    s.setGameTitle('Projectile Fest');
    const p = s.getState().project!;
    expect(p.name).toBe('Projectile Fest');
    expect(p.settings.title).toBe('Projectile Fest');
    expect(packageFileName(p.name)).toBe('Projectile Fest.sfm');
    // One undo step puts both back.
    s.undo();
    expect(s.getState().project!.name).toBe('My Game');
  });

  test('a project saved before the fix ("My Game", its game titled otherwise) is saved by its title', () => {
    expect(titleNameFor(named('My Game', 'Night Raid'))).toBe('Night Raid');
    expect(titleNameFor(named('My Game', 'My Game'))).toBeNull();
    expect(titleNameFor(named('Own name', 'Night Raid'))).toBeNull();
    const s = open(named('My Game', 'Night Raid'));
    // (No project database here: Save names the project before writing it, which is what is tested.)
    void s.save().catch(() => false);
    expect(s.getState().project!.name).toBe('Night Raid');
    expect(s.getState().project!.settings.title).toBe('Night Raid');
  });

  test('the Game Generator names a new project after its game', () => {
    const r = generatePack(createProjectFromTemplate('My Game', 'empty'), {
      title: 'Dead Harbour',
      seed: 'SAVE-T1',
      theme: 'zombie',
      campaign: { ...DEFAULT_PACK_OPTIONS.campaign, count: 1 },
      horde: 0,
      deathmatch: 0,
      team: 0,
      music: false,
    });
    expect(r.project.name).toBe('Dead Harbour');
    expect(r.project.settings.title).toBe('Dead Harbour');
    // A fresh project the creator named keeps its name (its game takes the title).
    const mine = generatePack(createProjectFromTemplate('Rich', 'empty'), { title: 'Harbour', seed: 'SAVE-T3', horde: 1, deathmatch: 0, team: 0, campaign: { ...DEFAULT_PACK_OPTIONS.campaign, enabled: false } });
    expect(mine.project.name).toBe('Rich');
    expect(mine.project.settings.title).toBe('Harbour');
    // Into a project with its own name and maps: nothing renamed.
    const own = createProjectFromTemplate('My own project', 'starter-room');
    const r2 = generatePack(
      { ...own, levels: [...own.levels, { ...own.levels[0], id: 'lv_extra', name: 'Extra' }] },
      { title: 'Other', seed: 'SAVE-T2', horde: 1, deathmatch: 0, team: 0, campaign: { ...DEFAULT_PACK_OPTIONS.campaign, enabled: false } },
    );
    expect(r2.project.name).toBe('My own project');
  }, 120_000);
});
